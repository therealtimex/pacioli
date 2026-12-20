/**
 * Issue 235 round 2: Singapore's tax calendar (spec 02 §5.3, the §7.3
 * worked example). Read-only.
 *
 * - The accounts by name (the SG chart): GST-Output, GST-Input, Accr-CPF,
 *   Income Tax Payable. One missing: its obligation is unknown
 *   (ACCOUNT_NOT_IN_CHART), as get_sg_form_cs_headline does.
 * - GST: get_gst_f5_return's Box 8 (exact, to the cent) for each GST period
 *   (the stated length, aligned to the financial year's end); the running
 *   one from its start to asOf. Due one month after the period's end
 *   (IRAS); a weekend is flagged, not moved. Box 8 claimable is a credit.
 *   Held GST is in Box 8 of the period it is released in (the F5 reads it
 *   so); `heldReleased` says how much of it was.
 * - CPF, both shares: the month's credits to Accr-CPF, pay-by the 14th of
 *   the next month moved past a weekend (CPF Board); the legal day, the
 *   month's last, is in the note.
 * - CIT: Income Tax Payable's balance, all years of assessment, estimated;
 *   due one month after a stated Notice of Assessment, or by a stated GIRO
 *   plan, else undated.
 * - Filing dates: ECI within 3 months of the financial year's end; Form
 *   C-S/C on 30 November of the year of assessment.
 */
import {
  FilingStretch,
  filingPeriods,
  savedFiling,
} from 'models/taxFilingChoices';
import { filingWords } from '../../taxFilingFrequency';
import { statedFiscalYear } from 'models/fiscalYear';
import { ZERO, Units } from '../../decimal';
import { dueDateOf as sgCitDueDateOf } from '../../sgCit';
import { getGstF5ReturnTool } from '../../tools/sgGstF5';
import { ToolContext } from '../../types';
import {
  addMonths,
  allocate,
  CashSets,
  Correction,
  creditBalance,
  dayBefore,
  heldByDocument,
  heldTaxPairs,
  isWeekend,
  LedgerDoc,
  ledgerDocs,
  money,
  monthEnd,
  monthOf,
  netCredit,
  Obligation,
  obligation,
  Payment,
  payPartWith,
  refusalCode,
  sum,
  u,
  unpaidOf,
} from './common';
import type { CountryAnswer } from './vn';
import { windowStart } from './vn';

export interface SgFacts {
  /** The GST period in months: 1, 3 or 6. */
  gstPeriodMonths?: 1 | 3 | 6;
  cit?: {
    noticeDate?: string;
    giro?: { date: string; amount: Units }[];
  };
}

const SOURCES = {
  gst: 'IRAS: a GST return and its payment are due one month after the end of the accounting period',
  cpf: 'CPF Board: contributions for a month are due by its last day; paid by the 14th of the next month, no late interest is charged',
  cit: 'IRAS: the tax on a Notice of Assessment is due within one month of its date, unless paid by GIRO instalments',
  eci: 'IRAS: Estimated Chargeable Income within 3 months of the financial year end (waived when revenue is S$5 million or less and the ECI is nil)',
  formCs:
    'IRAS: Form C-S/C-S (Lite)/C is due on 30 November of the year of assessment',
  lateGst:
    'IRAS: a 5% penalty on GST unpaid by its due date, then 2% a month after 60 days, capped at 50% of the tax',
  lateCit:
    'IRAS: a 5% penalty on tax unpaid by its due date, then 1% a month after 60 days, capped at 12% of the tax',
  lateCpf:
    'CPF Board: late payment interest of 1.5% a month on late contributions',
};
const NAMES = {
  out: 'GST-Output',
  inp: 'GST-Input',
  cpf: 'Accr-CPF',
  cit: 'Income Tax Payable',
};

/** The SG calendar (§5.3). */
export async function singapore(
  ctx: ToolContext,
  asOf: string,
  facts: SgFacts,
  cash: CashSets,
  ans: CountryAnswer
): Promise<void> {
  const { fyo } = ctx;
  const currency = String(fyo.singles.SystemSettings?.currency ?? 'SGD');
  const win = windowStart(asOf);
  const payPart = payPartWith(cash, ans.issues);
  const fy = await statedFiscalYear(fyo);
  const has = async (name: string) =>
    !!(
      await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { name, isGroup: false } as never,
      })
    ).length;
  const missing = (key: keyof typeof NAMES) =>
    `${NAMES[key]} is not in the chart (ACCOUNT_NOT_IN_CHART): Pacioli reads the SG chart’s accounts by name`;

  // #235 round 4: a period passed in the call wins; else the owner's saved
  // stretches (the GST F5 page); else none.
  const savedGst = facts.gstPeriodMonths ? null : await savedFiling(fyo);
  const gstStretches = savedGst?.stretches ?? [];
  ans.choices.gstPeriodMonths = facts.gstPeriodMonths
    ? { value: facts.gstPeriodMonths, from: 'argument' }
    : gstStretches.length
    ? {
        value: gstStretches,
        from: 'saved',
        words: filingWords('gstPeriod', gstStretches),
        savedOn: savedGst?.savedOn ?? null,
        actionId: savedGst?.actionId ?? null,
      }
    : { value: null, from: 'none' };
  ans.choices.sgCit = facts.cit
    ? {
        value: {
          ...(facts.cit.noticeDate ? { noticeDate: facts.cit.noticeDate } : {}),
          ...(facts.cit.giro
            ? {
                giro: facts.cit.giro.map((g) => ({
                  date: g.date,
                  amount: money(g.amount),
                })),
              }
            : {}),
        },
        from: 'argument',
      }
    : { value: null, from: 'none' };

  // ------------------------------------------------------------------ GST
  const pairs = await heldTaxPairs(fyo);
  const [hasOut, hasInp] = [await has(NAMES.out), await has(NAMES.inp)];
  if (!hasOut || !hasInp)
    ans.obligations.push(
      unknown(
        'sg-gst',
        'GST',
        'GST',
        [],
        1,
        missing(hasOut ? 'inp' : 'out'),
        'ACCOUNT_NOT_IN_CHART',
        `the GST accounts ${NAMES.out} and ${NAMES.inp}`
      )
    );
  else if ((!facts.gstPeriodMonths && !gstStretches.length) || !fy)
    ans.obligations.push(
      unknown(
        'sg-gst',
        'GST',
        'GST',
        [NAMES.out, NAMES.inp],
        1,
        fy
          ? 'the GST accounting period is not saved or stated'
          : 'the company has no financial year to align GST periods to',
        'GST_PERIOD_UNKNOWN',
        'the GST accounting period (gstPeriodMonths: 1, 3 or 6)'
      )
    );
  else {
    const gstAccounts = [NAMES.out, NAMES.inp];
    ans.coveredAccounts.push(...gstAccounts);
    let stretches: FilingStretch[] = gstStretches;
    if (facts.gstPeriodMonths) {
      const k = facts.gstPeriodMonths;
      const fyEndMonth = +fy.end.slice(5, 7);
      // A period ends in a month m with (m − the year's end month) mod k = 0.
      const startsIn = (m: string) =>
        (((+m.slice(5, 7) - 1 - fyEndMonth) % k) + k) % k === 0;
      let first = monthOf(win);
      while (!startsIn(first)) first = addMonths(first, -1);
      stretches = [{ from: first, months: k }];
    } else if (stretches[0].from > monthOf(win))
      ans.assumptions.push(
        `The GST accounting period is saved from ${stretches[0].from}: GST before it is in the opening item, undated.`
      );
    const gstPeriods = filingPeriods(stretches, monthOf(win), monthOf(asOf));
    const items: Obligation[] = [];
    const releasing = pairs
      .filter((p) => p.releasedTo === NAMES.out)
      .map((p) => p.holding);
    for (const per of gstPeriods) {
      const m = per.from;
      const from = `${m}-01`;
      const end = monthEnd(per.to);
      const to = end <= asOf ? end : asOf;
      const ended = end <= asOf;
      let box8: Units | null = null;
      let code: string | null = null;
      try {
        const r = (await getGstF5ReturnTool.run(ctx, {
          fromDate: from,
          toDate: to,
        } as never)) as { boxes: { box: number; exact: string | null }[] };
        const b = r.boxes.find((x) => x.box === 8);
        box8 = b?.exact != null ? u(b.exact) : null;
      } catch (e) {
        code = refusalCode(e);
        if (!code) throw e;
      }
      const key = per.months === 1 ? m : `${from} to ${end}`;
      if (box8 === null) {
        items.push(
          unknown(
            `sg-gst-${m}`,
            'GST',
            `GST ${key}`,
            gstAccounts,
            1,
            code ?? 'Box 8 not given',
            code ?? 'F5_BOX8_MISSING',
            'what get_gst_f5_return asks for'
          )
        );
        continue;
      }
      const released = await releasedInto(releasing, from, to);
      const amount = box8;
      if (amount === ZERO) continue;
      const due = monthEnd(addMonths(monthOf(end), 1));
      items.push(
        obligation({
          id: `sg-gst-${m}`,
          kind: 'GST',
          label: `GST ${key}${ended ? '' : ' so far'}`,
          country: 'SG',
          period: { from, to: end },
          accounts: gstAccounts,
          amount,
          currency,
          basis: ended ? 'owed' : 'accruing',
          method: 'returnTool',
          source: `get_gst_f5_return ${from} to ${to}: Box 8 (exact)${
            released !== ZERO
              ? `, which holds ${money(released)} of held GST released in it`
              : ''
          }`,
          date: {
            used: due,
            basis: 'rule',
            source: SOURCES.gst,
            lawDay: due,
            onWeekend: isWeekend(due),
            ...(isWeekend(due)
              ? {
                  note: 'IRAS’s due day falls on a weekend: whether it moves is not confirmed, so it is not moved',
                }
              : {}),
          },
          layer: 1,
          queue: 'sg-gst',
          extra: {
            ...(released !== ZERO ? { heldReleased: money(released) } : {}),
            ...(ended ? {} : { soFar: true, to }),
          },
        })
      );
    }
    // The first listed period's first day (none: a saved stretch starting
    // after asOf, so everything to asOf is before it).
    const firstDay = gstPeriods.length
      ? `${gstPeriods[0].from}-01`
      : dayAfter(asOf);
    const openingAmount = sum(
      await Promise.all(
        gstAccounts.map((a) => creditBalance(fyo, a, dayBefore(firstDay)))
      )
    );
    const opening =
      openingAmount > ZERO
        ? obligation({
            id: 'sg-gst-opening',
            kind: 'GST',
            label: `GST owed before ${firstDay}`,
            country: 'SG',
            period: null,
            accounts: gstAccounts,
            amount: openingAmount,
            currency,
            basis: 'owed',
            method: 'ledgerMovement',
            source: `${NAMES.out} and ${
              NAMES.inp
            }: their balance on ${dayBefore(firstDay)}`,
            date: {
              used: null,
              basis: 'none',
              reason: 'an earlier period: its due day is not read here',
            },
            layer: 1,
            queue: 'sg-gst',
          })
        : null;
    const { payments, corrections } = await paid(gstAccounts, firstDay);
    const { overpaid } = allocate(opening, items, payments, corrections);
    if (overpaid > ZERO)
      ans.overpaid.push({ queue: 'sg-gst', amount: overpaid });
    if (opening) ans.obligations.push(opening);
    ans.obligations.push(...items);
    ans.ties.push({
      queue: 'sg-gst',
      accounts: gstAccounts,
      balance: sum(
        await Promise.all(gstAccounts.map((a) => creditBalance(fyo, a, asOf)))
      ),
      unpaid: sum(
        [opening, ...items]
          .filter((o): o is Obligation => !!o)
          .map((o) =>
            o.amount !== null && o.amount < ZERO ? o.amount : unpaidOf(o)
          )
      ),
    });
  }
  // Held GST: payable once the customer pays (§4.5, §8.4).
  for (const p of pairs) {
    ans.coveredAccounts.push(p.holding);
    const balance = await creditBalance(fyo, p.holding, asOf);
    const docs = await heldByDocument(fyo, p.holding, asOf);
    if (balance === ZERO && !docs.length) continue;
    ans.held.push({
      account: p.holding,
      releasedTo: p.releasedTo,
      side: 'output',
      held: balance,
      documents: docs,
      inReturn: false,
      note: `held until the customer pays: it becomes payable then, in the GST period of the payment, and is in no obligation before`,
    });
  }

  // ------------------------------------------------------------------ CPF
  if (!(await has(NAMES.cpf)))
    ans.obligations.push(
      unknown(
        'sg-cpf',
        'CPF',
        'CPF',
        [],
        2,
        missing('cpf'),
        'ACCOUNT_NOT_IN_CHART',
        `the CPF account ${NAMES.cpf}`
      )
    );
  else {
    ans.coveredAccounts.push(NAMES.cpf);
    const items: Obligation[] = [];
    const docs = await ledgerDocs(fyo, [NAMES.cpf], win, asOf);
    for (let m = monthOf(win); m <= monthOf(asOf); m = addMonths(m, 1)) {
      const amount = sum(
        docs
          .filter((d) => monthOf(d.date) === m)
          .map((d) => netCredit(d, NAMES.cpf))
          .filter((x) => x > ZERO)
      );
      if (amount === ZERO) continue;
      const next = addMonths(m, 1);
      let used = `${next}-14`;
      while (isWeekend(used)) used = dayAfter(used);
      const ended = monthEnd(m) <= asOf;
      items.push(
        obligation({
          id: `sg-cpf-${m}`,
          kind: 'CPF',
          label: `CPF ${m}${ended ? '' : ' so far'}`,
          country: 'SG',
          period: { from: `${m}-01`, to: monthEnd(m) },
          accounts: [NAMES.cpf],
          amount,
          currency,
          basis: ended ? 'owed' : 'accruing',
          method: 'ledgerMovement',
          source: `${NAMES.cpf}: the month’s credits (both shares)`,
          date: {
            used,
            basis: 'rule',
            source: SOURCES.cpf,
            lawDay: monthEnd(m),
            onWeekend: false,
            note: `The legal due day is ${monthEnd(
              m
            )}; the CPF Board charges no interest when paid by the 14th of the next month, moved here past a weekend (public holidays are not in Pacioli, so it may be a day early).`,
          },
          layer: 2,
          queue: 'sg-cpf',
        })
      );
    }
    const firstDay = `${monthOf(win)}-01`;
    const openingAmount = await creditBalance(
      fyo,
      NAMES.cpf,
      dayBefore(firstDay)
    );
    const opening =
      openingAmount > ZERO
        ? obligation({
            id: 'sg-cpf-opening',
            kind: 'CPF',
            label: `CPF owed before ${firstDay}`,
            country: 'SG',
            period: null,
            accounts: [NAMES.cpf],
            amount: openingAmount,
            currency,
            basis: 'owed',
            method: 'ledgerMovement',
            source: `${NAMES.cpf}: its balance on ${dayBefore(firstDay)}`,
            date: {
              used: null,
              basis: 'none',
              reason: 'an earlier month: its due day is not read here',
            },
            layer: 2,
            queue: 'sg-cpf',
          })
        : null;
    const { payments, corrections } = await paid([NAMES.cpf], firstDay);
    const { overpaid } = allocate(opening, items, payments, corrections);
    if (overpaid > ZERO)
      ans.overpaid.push({ queue: 'sg-cpf', amount: overpaid });
    if (opening) ans.obligations.push(opening);
    ans.obligations.push(...items);
    ans.ties.push({
      queue: 'sg-cpf',
      accounts: [NAMES.cpf],
      balance: await creditBalance(fyo, NAMES.cpf, asOf),
      unpaid: sum(
        [opening, ...items].filter((o): o is Obligation => !!o).map(unpaidOf)
      ),
    });
  }

  // ------------------------------------------------------------------ CIT
  if (!(await has(NAMES.cit)))
    ans.obligations.push(
      unknown(
        'sg-cit',
        'CIT',
        'CIT',
        [],
        3,
        missing('cit'),
        'ACCOUNT_NOT_IN_CHART',
        `the tax account ${NAMES.cit}`
      )
    );
  else {
    ans.coveredAccounts.push(NAMES.cit);
    const balance = await creditBalance(fyo, NAMES.cit, asOf);
    const giro = (facts.cit?.giro ?? []).filter((g) => g.date >= asOf);
    if (giro.length) {
      for (const [i, g] of giro.entries())
        ans.obligations.push(
          obligation({
            id: `sg-cit-giro-${g.date}`,
            kind: 'CIT',
            label: `CIT GIRO instalment ${i + 1}`,
            country: 'SG',
            period: null,
            accounts: [NAMES.cit],
            amount: g.amount,
            currency,
            basis: 'stated',
            method: 'stated',
            source: 'stated in the call (sgCit.giro)',
            date: {
              used: g.date,
              basis: 'stated',
              source: 'stated in the call (sgCit.giro)',
            },
            layer: 3,
            queue: null,
          })
        );
      ans.assumptions.push(
        `CIT is listed as the stated GIRO instalments from ${asOf} on; those before are taken as deducted. ${
          NAMES.cit
        }’s balance is ${money(balance)}.`
      );
    } else if (balance > ZERO) {
      const notice = facts.cit?.noticeDate;
      const due = notice ? sameDayNextMonth(notice) : null;
      ans.obligations.push(
        obligation({
          id: 'sg-cit',
          kind: 'CIT',
          label: 'CIT, balance, all YAs',
          country: 'SG',
          period: null,
          accounts: [NAMES.cit],
          amount: balance,
          currency,
          basis: 'estimated',
          method: 'ledgerMovement',
          source: `${NAMES.cit}: its balance at ${asOf}, every year of assessment together`,
          date: due
            ? {
                used: due,
                basis: 'stated',
                source: `${SOURCES.cit}; the Notice of Assessment dated ${
                  notice ?? ''
                } (stated)`,
                onWeekend: isWeekend(due),
              }
            : {
                used: null,
                basis: 'none',
                reason: 'the Notice of Assessment date, or a GIRO plan',
              },
          layer: 3,
          queue: null,
          ...(due
            ? {}
            : {
                fact: 'the Notice of Assessment date, or a GIRO plan (sgCit)',
              }),
        })
      );
    }
  }

  // ----------------------------------------------------------- filing dates
  if (fy) {
    // The last financial year ended before asOf (a stored year never rolls).
    const step = (e: string, n: number) => monthEnd(addMonths(monthOf(e), n));
    let e = fy.end;
    while (e >= asOf) e = step(e, -12);
    while (step(e, 12) < asOf) e = step(e, 12);
    const ya = +e.slice(0, 4) + 1;
    const eci = step(e, 3);
    const cs = sgCitDueDateOf(ya);
    if (eci >= asOf)
      ans.filingDates.push({
        form: 'ECI',
        for: `the financial year ending ${e}`,
        due: eci,
        source: SOURCES.eci,
      });
    if (cs >= asOf)
      ans.filingDates.push({
        form: 'Form C-S/C',
        for: `YA ${ya} (the financial year ending ${e})`,
        due: cs,
        source: SOURCES.formCs,
      });
    ans.filingDates.sort((a, b) => String(a.due).localeCompare(String(b.due)));
  }

  ans.lateCharges.push(
    {
      kinds: ['GST'],
      rate: '5%, then 2% a month after 60 days, capped at 50%',
      source: SOURCES.lateGst,
    },
    {
      kinds: ['CIT'],
      rate: '5%, then 1% a month after 60 days, capped at 12%',
      source: SOURCES.lateCit,
    },
    { kinds: ['CPF'], rate: '1.5% a month', source: SOURCES.lateCpf }
  );
  ans.cannotKnow.push(
    'CIT by year of assessment: Income Tax Payable is read as one balance unless the owner splits it.',
    'Singapore public holidays: Pacioli moves a CPF pay-by day past weekends only.'
  );

  // --------------------------------------------------------------- helpers
  async function releasedInto(holding: string[], from: string, to: string) {
    if (!holding.length) return ZERO;
    let total = ZERO;
    for (const doc of await ledgerDocs(fyo, holding, from, to)) {
      if (doc.schemaName === 'SalesInvoice') continue;
      const moved = -sum(holding.map((h) => netCredit(doc, h)));
      const into = netCredit(doc, NAMES.out);
      if (moved > ZERO && into > ZERO) total += into < moved ? into : moved;
    }
    return total;
  }

  /** Documents other than invoices debiting the accounts: payments, corrections. */
  async function paid(accounts: string[], from: string) {
    const payments: Payment[] = [];
    const corrections: Correction[] = [];
    for (const doc of await ledgerDocs(fyo, accounts, from, asOf)) {
      if (['SalesInvoice', 'PurchaseInvoice'].includes(doc.schemaName))
        continue;
      const debit = -sum(accounts.map((a) => netCredit(doc, a)));
      if (debit <= ZERO) continue;
      const p = payPart(doc, accounts, null);
      if (p.pay > ZERO) payments.push({ ...refOf(doc), amount: p.pay });
      if (p.correction > ZERO)
        corrections.push({
          ...refOf(doc),
          amount: p.correction,
          why: `debited against ${p.mixed.join(', ') || 'other accounts'}`,
        });
    }
    return { payments, corrections };
  }

  function unknown(
    id: string,
    kind: string,
    label: string,
    accounts: string[],
    layer: 1 | 2 | 3,
    reason: string,
    code: string,
    fact: string
  ): Obligation {
    return obligation({
      id,
      kind,
      label,
      country: 'SG',
      period: null,
      accounts,
      amount: null,
      currency,
      basis: 'unknown',
      method: null,
      source: reason,
      date: { used: null, basis: 'none', reason },
      layer,
      queue: null,
      reason,
      code,
      fact,
    });
  }
}

function refOf(doc: LedgerDoc) {
  return { schemaName: doc.schemaName, name: doc.name, date: doc.date };
}
function dayAfter(d: string) {
  return new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);
}
/** The same day a month later (a shorter month: its last day). */
function sameDayNextMonth(d: string) {
  const next = addMonths(monthOf(d), 1);
  const last = monthEnd(next);
  const day = `${next}-${d.slice(8, 10)}`;
  return day > last ? last : day;
}
