/**
 * Issue 235 round 2: the United States' tax calendar (spec 02 §5.2, §4.4).
 * Read-only.
 *
 * - Form 941 deposits: get_deposit_schedule's dues, each with its own
 *   allocation (paid, paidOn, status, daysLate) mapped per §4.4. A year the
 *   rates table lacks (PAYROLL_YEAR_UNKNOWN): get_payroll_liabilities'
 *   941 accounts at asOf less the earlier years' unpaid dues, accruing,
 *   undated, "Pacioli has no <year> payroll rates".
 * - FUTA: get_form_940's quarters; a carried quarter is no obligation, it
 *   is said as rolled into the next.
 * - Sales tax: per liability account (get_sales_tax_liability), with the
 *   jurisdictions' tax as a breakdown; dated by the stated frequency and
 *   due day for that account, else undated with the fact. Held sales tax
 *   (a template row with a payment account) is listed as becoming payable,
 *   never in the account's obligations.
 * - State and local payroll: get_payroll_liabilities' other agencies,
 *   closing at asOf, undated ("state the due day").
 * - Corporate income tax (a C corporation): a stated annual estimate in
 *   four instalments (the 15th of the 4th, 6th, 9th and 12th months of the
 *   tax year, IRS Publication 542) and a stated balance due; otherwise
 *   unknown. Other entity types have none (said in words).
 */
import type { Fyo } from 'fyo';
import { statedFiscalYear } from 'models/fiscalYear';
import { organizationTypeOn } from 'models/organizationType';
import { ZERO, Units } from '../../decimal';
import { getSalesTaxLiabilityTool } from '../../tools/salesTax';
import {
  getDepositScheduleTool,
  getForm940Tool,
  getPayrollLiabilitiesTool,
} from '../../tools/usPayrollTaxes';
import { ReadTool, ToolContext } from '../../types';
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

export type SalesTaxFrequency = 'monthly' | 'quarterly' | 'annual';
export interface SalesTaxStatement {
  account: string;
  frequency: SalesTaxFrequency;
  /** Day of the month after the period: 1–31 (a shorter month: its last), or "last". */
  dueDay: number | 'last';
}
export interface UsFacts {
  depositSchedule?: 'monthly' | 'semiweekly';
  salesTax?: SalesTaxStatement[];
  corporateTax?: {
    annualEstimate?: Units;
    balanceDue?: { amount: Units; dueDate: string };
  };
}

const PUB15 =
  'IRS Publication 15 (2026) §11: the deposit schedule (monthly or semiweekly), as get_deposit_schedule applies it';
const F940 =
    'Instructions for Form 940 (2026): a quarter’s FUTA over $500 is deposited by the last day of the next month; $500 or less is carried',
  PUB542 =
    'IRS Publication 542: a corporation’s estimated tax in four instalments, by the 15th day of the 4th, 6th, 9th and 12th months of its tax year';

/** The US calendar (§5.2). */
export async function unitedStates(
  ctx: ToolContext,
  asOf: string,
  facts: UsFacts,
  cash: CashSets,
  ans: CountryAnswer
): Promise<void> {
  const { fyo } = ctx;
  const currency = String(fyo.singles.SystemSettings?.currency ?? 'USD');
  const win = windowStart(asOf);
  const payPart = payPartWith(cash, ans.issues);
  // Called as vn.ts calls its tools: run directly, inside this read.
  const tools: Record<string, ReadTool> = {
    get_payroll_liabilities: getPayrollLiabilitiesTool,
    get_deposit_schedule: getDepositScheduleTool,
    get_form_940: getForm940Tool,
    get_sales_tax_liability: getSalesTaxLiabilityTool,
  };
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await tools[tool].run(ctx, input as never)) as Record<string, unknown>;

  ans.choices.depositSchedule = facts.depositSchedule
    ? { value: facts.depositSchedule, from: 'argument' }
    : { value: null, from: 'none' };
  ans.choices.salesTax = facts.salesTax?.length
    ? { value: facts.salesTax, from: 'argument' }
    : { value: null, from: 'none' };
  ans.choices.corporateTax = facts.corporateTax
    ? {
        value: {
          ...(facts.corporateTax.annualEstimate !== undefined
            ? { annualEstimate: money(facts.corporateTax.annualEstimate) }
            : {}),
          ...(facts.corporateTax.balanceDue
            ? {
                balanceDue: {
                  amount: money(facts.corporateTax.balanceDue.amount),
                  dueDate: facts.corporateTax.balanceDue.dueDate,
                },
              }
            : {}),
        },
        from: 'argument',
      }
    : { value: null, from: 'none' };

  // ------------------------------------------------------- payroll (941)
  let liabilities: Record<string, unknown> | null = null;
  try {
    liabilities = await read('get_payroll_liabilities', {
      from: win,
      to: asOf,
    });
  } catch (e) {
    if (!refusalCode(e)) throw e;
  }
  type Agency = {
    agency: string;
    form: string | null;
    accounts: { account: string; closing: string }[];
    closing: string;
  };
  const agencies = ((liabilities?.agencies ?? []) as Agency[]).filter(
    (a) => a.accounts.length
  );
  const f941 = agencies.find((a) => a.agency === 'IRS' && a.form === '941');
  const f940 = agencies.find((a) => a.agency === 'IRS' && a.form === '940');
  const firstYear = +win.slice(0, 4);
  const lastYear = +asOf.slice(0, 4);
  const items941: Obligation[] = [];
  let missingYear: number | null = null;
  if (f941) {
    ans.coveredAccounts.push(...f941.accounts.map((a) => a.account));
    for (let y = firstYear; y <= lastYear; y++) {
      let sched: Record<string, unknown>;
      try {
        sched = await read('get_deposit_schedule', {
          year: y,
          asOf,
          ...(facts.depositSchedule ? { stated: facts.depositSchedule } : {}),
        });
      } catch (e) {
        const code = refusalCode(e);
        if (code !== 'PAYROLL_YEAR_UNKNOWN') {
          if (!code) throw e;
          ans.obligations.push(
            unknownItem(
              `us-941-${y}`,
              'Form 941',
              `Form 941 deposits ${y}`,
              f941,
              code,
              'what the refusal asks for'
            )
          );
          continue;
        }
        missingYear = y;
        continue;
      }
      const schedule = sched.schedule as { value: string | null; note: string };
      if (!schedule.value) {
        ans.obligations.push(
          unknownItem(
            `us-941-${y}`,
            'Form 941',
            `Form 941 deposits ${y}`,
            f941,
            'DEPOSIT_SCHEDULE_UNKNOWN',
            'the deposit schedule (monthly or semiweekly): pass depositSchedule',
            schedule.note
          )
        );
        continue;
      }
      for (const d of (sched.dues ?? []) as {
        kind: string;
        from: string;
        to: string;
        amount: string;
        due: string;
        paid: string;
        paidOn: string | null;
        status: string;
        daysLate: number | null;
      }[]) {
        if (d.status === 'none') continue;
        // Paid deposits whose day is before the window: out of it.
        if (d.due < win && d.status === 'paid') continue;
        const o = obligation({
          id: `us-941-${d.from}`,
          kind: 'Form 941 deposit',
          label: `Form 941 deposit ${
            d.from === d.to ? d.from : `${d.from} to ${d.to}`
          }`,
          country: 'US',
          period: { from: d.from, to: d.to },
          accounts: f941.accounts.map((a) => a.account),
          amount: u(d.amount),
          currency,
          basis: 'owed',
          method: 'returnTool',
          source: `get_deposit_schedule ${y} (${d.kind}; status ${d.status})`,
          date: {
            used: d.due,
            basis: 'rule',
            source: PUB15,
            lawDay: d.due,
            onWeekend: false,
          },
          layer: 2,
          queue: 'us-941',
          extra: {
            depositStatus: d.status,
            ...(d.paidOn ? { paidOn: d.paidOn } : {}),
            ...(d.daysLate !== null ? { daysLate: d.daysLate } : {}),
          },
        });
        // §4.4: the tool's own allocation.
        o.paid = u(d.paid);
        items941.push(o);
      }
    }
    if (missingYear !== null) {
      // §5.2: the 941 accounts' closing less the earlier dues still open.
      const closing = sum(f941.accounts.map((a) => u(a.closing)));
      const earlier = sum(items941.map(unpaidOf));
      const rest = closing - earlier;
      if (rest > ZERO)
        items941.push(
          obligation({
            id: `us-941-${missingYear}`,
            kind: 'Form 941 deposit',
            label: `Form 941 ${missingYear} so far`,
            country: 'US',
            period: { from: `${missingYear}-01-01`, to: asOf },
            accounts: f941.accounts.map((a) => a.account),
            amount: rest,
            currency,
            basis: 'accruing',
            method: 'ledgerMovement',
            source: `get_payroll_liabilities: the Form 941 accounts’ closing at ${asOf} less the earlier years’ open deposits`,
            date: {
              used: null,
              basis: 'none',
              reason: `Pacioli has no ${missingYear} payroll rates (PAYROLL_YEAR_UNKNOWN)`,
            },
            layer: 2,
            queue: 'us-941',
            fact: `Pacioli has no ${missingYear} payroll rates`,
          })
        );
    }
    ans.obligations.push(...items941);
    ans.ties.push({
      queue: 'us-941',
      accounts: f941.accounts.map((a) => a.account),
      balance: sum(
        await Promise.all(
          f941.accounts.map((a) => creditBalance(fyo, a.account, asOf))
        )
      ),
      unpaid: sum(items941.map(unpaidOf)),
    });
  }

  // ------------------------------------------------------- FUTA (940)
  if (f940) {
    ans.coveredAccounts.push(...f940.accounts.map((a) => a.account));
    const items: Obligation[] = [];
    for (let y = firstYear; y <= lastYear; y++) {
      let f: Record<string, unknown>;
      try {
        f = await read('get_form_940', { year: y, asOf });
      } catch (e) {
        const code = refusalCode(e);
        if (!code) throw e;
        if (code !== 'PAYROLL_YEAR_UNKNOWN')
          ans.obligations.push(
            unknownItem(
              `us-940-${y}`,
              'FUTA',
              `FUTA ${y}`,
              f940,
              code,
              'what the refusal asks for'
            )
          );
        continue;
      }
      if (f.applies === false) continue;
      for (const q of (f.quarters ?? []) as {
        quarter: string;
        amountDue: string;
        due: string | null;
        paid: string;
        status: string;
        daysLate: number | null;
        liability: string;
      }[]) {
        if (q.status === 'carried') {
          if (u(q.liability) > ZERO)
            ans.issues.push({
              code: 'FUTA_CARRIED',
              quarter: q.quarter,
              amount: q.liability,
              message: `FUTA for ${q.quarter} (${q.liability}) is $500 or less with what came before: carried into the next quarter, not deposited now.`,
            });
          continue;
        }
        if (u(q.amountDue) === ZERO || !q.due) continue;
        if (q.due < win && q.status === 'paid') continue;
        const o = obligation({
          id: `us-940-${q.quarter}`,
          kind: 'FUTA',
          label: `FUTA ${q.quarter}`,
          country: 'US',
          period: null,
          accounts: f940.accounts.map((a) => a.account),
          amount: u(q.amountDue),
          currency,
          basis: 'owed',
          method: 'returnTool',
          source: `get_form_940 ${y} quarters (${q.quarter}; status ${q.status})`,
          date: {
            used: q.due,
            basis: 'rule',
            source: F940,
            lawDay: q.due,
            onWeekend: false,
          },
          layer: 2,
          queue: 'us-940',
          extra: {
            depositStatus: q.status,
            ...(q.daysLate !== null ? { daysLate: q.daysLate } : {}),
          },
        });
        o.paid = u(q.paid);
        items.push(o);
      }
    }
    ans.obligations.push(...items);
    ans.ties.push({
      queue: 'us-940',
      accounts: f940.accounts.map((a) => a.account),
      balance: sum(
        await Promise.all(
          f940.accounts.map((a) => creditBalance(fyo, a.account, asOf))
        )
      ),
      unpaid: sum(items.map(unpaidOf)),
    });
  }

  // ------------------------------------------- state and local payroll
  for (const a of agencies.filter((x) => x.agency !== 'IRS'))
    for (const acc of a.accounts) {
      ans.coveredAccounts.push(acc.account);
      const closing = await creditBalance(fyo, acc.account, asOf);
      if (closing === ZERO) continue;
      ans.obligations.push(
        obligation({
          id: `us-payroll-${acc.account}`,
          kind: 'state payroll',
          label: `${a.agency}: ${acc.account}`,
          country: 'US',
          period: null,
          accounts: [acc.account],
          amount: closing,
          currency,
          basis: 'owed',
          method: 'ledgerMovement',
          source: `get_payroll_liabilities (${a.agency}): ${acc.account}’s closing at ${asOf}`,
          date: {
            used: null,
            basis: 'none',
            reason: `state the due day for ${a.agency.replace(/^State: /, '')}`,
          },
          layer: 2,
          queue: null,
          fact: `the due day for ${a.agency.replace(/^State: /, '')}`,
        })
      );
    }

  // ---------------------------------------------------------- sales tax
  const pairs = await heldTaxPairs(fyo);
  const holding = new Set(pairs.map((p) => p.holding));
  type SalesRead = {
    accounts: { account: string; invoiceTax: string }[];
    jurisdictions: {
      jurisdiction: string | null;
      account: string;
      tax: string;
    }[];
  };
  let st = null as SalesRead | null;
  try {
    st = (await read('get_sales_tax_liability', {
      fromDate: win,
      toDate: asOf,
    })) as unknown as SalesRead;
  } catch (e) {
    if (!refusalCode(e)) throw e;
  }
  const stated = new Map((facts.salesTax ?? []).map((x) => [x.account, x]));
  const salesAccounts = [
    ...new Set([
      ...(st?.accounts ?? []).map((a) => a.account),
      ...[...stated.keys()],
    ]),
  ]
    .filter((a) => !holding.has(a))
    .sort();
  for (const account of salesAccounts) {
    ans.coveredAccounts.push(account);
    const breakdown = (st?.jurisdictions ?? [])
      .filter((j) => j.account === account)
      .map((j) => ({ jurisdiction: j.jurisdiction, tax: j.tax }));
    const statement = stated.get(account);
    const balance = await creditBalance(fyo, account, asOf);
    if (!statement) {
      if (balance === ZERO) continue;
      ans.obligations.push(
        obligation({
          id: `us-sales-${account}`,
          kind: 'sales tax',
          label: account,
          country: 'US',
          period: null,
          accounts: [account],
          amount: balance,
          currency,
          basis: 'owed',
          method: 'returnTool',
          source: `get_sales_tax_liability: ${account}’s closing at ${asOf}`,
          date: {
            used: null,
            basis: 'none',
            reason: `state the filing frequency for ${account}`,
          },
          layer: 1,
          queue: null,
          fact: `the filing frequency and due day for ${account} (salesTax)`,
          extra: { byJurisdiction: breakdown },
        })
      );
      ans.ties.push({
        queue: `us-sales-${account}`,
        accounts: [account],
        balance,
        unpaid: balance,
      });
      continue;
    }
    const step =
      statement.frequency === 'monthly'
        ? 1
        : statement.frequency === 'quarterly'
        ? 3
        : 12;
    // Periods aligned to the calendar (quarters from January, the year
    // from January), as a state's filing periods are.
    // The first is the period running at the window's start, when it began
    // before it: it ends inside the window (verifier r2 S2-1).
    const periods: { from: string; to: string; key: string }[] = [];
    let start = monthOf(win);
    while ((+start.slice(5, 7) - 1) % step !== 0) start = addMonths(start, -1);
    for (let m = start; m <= monthOf(asOf); m = addMonths(m, 1)) {
      const mm = +m.slice(5, 7) - 1;
      if (mm % step !== 0) continue;
      const end = monthEnd(addMonths(m, step - 1));
      periods.push({
        from: `${m}-01`,
        to: end,
        key:
          step === 1
            ? m
            : step === 3
            ? `${m.slice(0, 4)}-Q${mm / 3 + 1}`
            : m.slice(0, 4),
      });
    }
    // Before the first period: the opening item.
    const first = periods[0]?.from ?? `${monthOf(win)}-01`;
    const items: Obligation[] = [];
    for (const p of periods) {
      const to = p.to <= asOf ? p.to : asOf;
      let tax = ZERO;
      let byJurisdiction: { jurisdiction: string | null; tax: string }[] = [];
      try {
        const r = (await read('get_sales_tax_liability', {
          fromDate: p.from,
          toDate: to,
        })) as unknown as SalesRead & {
          accounts: { account: string; invoiceTax: string }[];
        };
        tax = u(
          r.accounts.find((a) => a.account === account)?.invoiceTax ?? '0'
        );
        byJurisdiction = r.jurisdictions
          .filter((j) => j.account === account)
          .map((j) => ({ jurisdiction: j.jurisdiction, tax: j.tax }));
      } catch (e) {
        if (!refusalCode(e)) throw e;
      }
      // §4.5: held tax released into the account in the period is its tax.
      const released = await releasedInto(account, p.from, to);
      tax += released;
      if (tax === ZERO) continue;
      const nextMonth = addMonths(monthOf(p.to), 1);
      const last = +monthEnd(nextMonth).slice(8, 10);
      const day =
        statement.dueDay === 'last' ? last : Math.min(statement.dueDay, last);
      const used = `${nextMonth}-${String(day).padStart(2, '0')}`;
      const ended = p.to <= asOf;
      items.push(
        obligation({
          id: `us-sales-${account}-${p.key}`,
          kind: 'sales tax',
          label: `${account} ${p.key}${ended ? '' : ' so far'}`,
          country: 'US',
          period: { from: p.from, to: p.to },
          accounts: [account],
          amount: tax,
          currency,
          basis: ended ? 'owed' : 'accruing',
          method: 'returnTool',
          source: `get_sales_tax_liability ${p.from} to ${to}: ${account}’s invoice tax`,
          date: {
            used,
            basis: 'stated',
            source: `stated in the call (salesTax: ${statement.frequency}, due day ${statement.dueDay} of the next month)`,
            onWeekend: isWeekend(used),
          },
          layer: 1,
          queue: `us-sales-${account}`,
          extra: {
            byJurisdiction,
            ...(released !== ZERO ? { heldReleased: money(released) } : {}),
            ...(ended ? {} : { soFar: true, to }),
          },
        })
      );
    }
    const openingAmount = await creditBalance(fyo, account, dayBefore(first));
    const opening =
      openingAmount > ZERO
        ? obligation({
            id: `us-sales-${account}-opening`,
            kind: 'sales tax',
            label: `${account} owed before ${first}`,
            country: 'US',
            period: null,
            accounts: [account],
            amount: openingAmount,
            currency,
            basis: 'owed',
            method: 'ledgerMovement',
            source: `${account}’s credit balance on ${dayBefore(first)}`,
            date: {
              used: null,
              basis: 'none',
              reason: 'an earlier period: its due day is not read here',
            },
            layer: 1,
            queue: `us-sales-${account}`,
          })
        : null;
    const payments: Payment[] = [];
    const corrections: Correction[] = [];
    for (const doc of await ledgerDocs(fyo, [account], first, asOf)) {
      if (doc.schemaName === 'SalesInvoice' || doc.schemaName === 'Payment')
        continue;
      const debit = -doc.rows
        .filter((r) => r.account === account)
        .reduce((a, r) => a + r.credit - r.debit, ZERO);
      if (debit <= ZERO) continue;
      const p = payPart(doc, [account], null);
      if (p.pay > ZERO) payments.push({ ...refOf(doc), amount: p.pay });
      if (p.correction > ZERO)
        corrections.push({
          ...refOf(doc),
          amount: p.correction,
          why: `debited against ${p.mixed.join(', ') || 'other accounts'}`,
        });
    }
    const { overpaid } = allocate(opening, items, payments, corrections);
    if (overpaid > ZERO)
      ans.overpaid.push({ queue: `us-sales-${account}`, amount: overpaid });
    if (opening) ans.obligations.push(opening);
    ans.obligations.push(...items);
    ans.ties.push({
      queue: `us-sales-${account}`,
      accounts: [account],
      balance,
      unpaid: sum(
        [opening, ...items].filter((o): o is Obligation => !!o).map(unpaidOf)
      ),
    });
  }
  // Held sales tax: becomes payable on payment (§4.5, §8.4).
  for (const p of pairs) {
    const docs = await heldByDocument(fyo, p.holding, asOf);
    const balance = await creditBalance(fyo, p.holding, asOf);
    ans.coveredAccounts.push(p.holding);
    if (balance === ZERO && !docs.length) continue;
    ans.held.push({
      account: p.holding,
      releasedTo: p.releasedTo,
      side: 'output',
      held: balance,
      documents: docs,
      inReturn: false,
      note: `held until the customer pays: it becomes payable then, in ${p.releasedTo}’s period of the payment, and is in no obligation before`,
    });
  }

  // ----------------------------------------------- corporate income tax
  const org = await organizationTypeOn(fyo, asOf);
  const fy = await statedFiscalYear(fyo);
  if (org !== 'c-corp') {
    ans.assumptions.push(
      `No US corporate income tax is listed: the company is a ${
        org ?? 'company of no stated type'
      }, which ${
        org === 'nonprofit' || org === 'private-foundation'
          ? 'is exempt (its own excise and unrelated business income tax are not read)'
          : 'passes its income to its owners: their own estimated tax (1040-ES) is a personal return, outside Pacioli'
      }.`
    );
  } else {
    const ct = facts.corporateTax ?? {};
    if (ct.annualEstimate !== undefined && fy) {
      // The tax year holding asOf: its start's month is month 1.
      const startMonth = fy.start.slice(5, 7);
      let yStart = `${asOf.slice(0, 4)}-${startMonth}`;
      if (`${yStart}-01` > asOf) yStart = addMonths(yStart, -12);
      const quarter = ct.annualEstimate / 4n;
      // Lead r3 S4 (a): what they are, true for any tax year and any asOf.
      const listed = [3, 5, 8, 11]
        .map((n) => `${addMonths(yStart, n)}-15`)
        .filter((d) => d >= asOf);
      const notCounted = `this tax year's estimated instalments (due ${listed.join(
        ', '
      )}) are not counted: the year's tax isn't known until it ends`;
      for (const [i, n] of [3, 5, 8, 11].entries()) {
        const due = `${addMonths(yStart, n)}-15`;
        if (due < asOf) continue;
        ans.obligations.push(
          obligation({
            id: `us-estimated-${due}`,
            kind: 'corporate estimated tax',
            label: `Corporate estimated tax, instalment ${i + 1}`,
            country: 'US',
            period: null,
            accounts: [],
            amount: i === 3 ? ct.annualEstimate - quarter * 3n : quarter,
            currency,
            basis: 'stated',
            method: 'stated',
            source: `stated in the call (corporateTax.annualEstimate ${money(
              ct.annualEstimate
            )}), a quarter each`,
            date: {
              used: due,
              basis: 'rule',
              source: PUB542,
              lawDay: due,
              onWeekend: isWeekend(due),
            },
            layer: 3,
            queue: null,
            // §4.5: a future period's tax: in the calendar and the
            // forecast, not in the spendable layers.
            extra: {
              notInLayers: notCounted,
            },
          })
        );
      }
      ans.assumptions.push(
        'Corporate estimated-tax instalments already due are not listed: Pacioli does not see whether they were paid.'
      );
    } else
      ans.obligations.push(
        obligation({
          id: 'us-estimated',
          kind: 'corporate estimated tax',
          label: 'Corporate estimated tax',
          country: 'US',
          period: null,
          accounts: [],
          amount: null,
          currency,
          basis: 'unknown',
          method: null,
          source: 'Pacioli does not compute US corporate income tax',
          date: {
            used: null,
            basis: 'none',
            reason: 'no annual estimate stated',
          },
          layer: 3,
          queue: null,
          reason: 'Pacioli does not compute US corporate income tax',
          fact: 'the year’s estimated tax (corporateTax.annualEstimate)',
        })
      );
    if (ct.balanceDue)
      ans.obligations.push(
        obligation({
          id: 'us-balance-due',
          kind: 'corporate balance due',
          label: 'Balance due with the corporate return',
          country: 'US',
          period: null,
          accounts: [],
          amount: ct.balanceDue.amount,
          currency,
          basis: 'stated',
          method: 'stated',
          source: 'stated in the call (corporateTax.balanceDue)',
          date: {
            used: ct.balanceDue.dueDate,
            basis: 'stated',
            source: 'stated in the call (corporateTax.balanceDue.dueDate)',
          },
          layer: 3,
          queue: null,
        })
      );
  }

  ans.lateCharges.push({
    kinds: ['Form 941 deposit', 'FUTA', 'corporate estimated tax'],
    rate: 'not computed',
    source:
      'IRS failure-to-deposit and underpayment penalties depend on how late and on the preparer’s reading: Pacioli states none.',
  });
  ans.cannotKnow.push(
    'Owners’ personal estimated tax (1040-ES) for sole proprietors, S corporations and partnerships: a personal return, outside Pacioli.',
    'State sales tax filing frequencies and due days: each state sets its own; Pacioli reads only what is stated.',
    'Payroll run outside Pacioli: only what the payroll accounts show.'
  );

  /** Held tax a document other than the invoice moved into `account`. */
  async function releasedInto(account: string, from: string, to: string) {
    const from_ = pairs
      .filter((p) => p.releasedTo === account)
      .map((p) => p.holding);
    if (!from_.length) return ZERO;
    let total = ZERO;
    for (const doc of await ledgerDocs(fyo, from_, from, to)) {
      if (doc.schemaName === 'SalesInvoice') continue;
      const moved = -sum(from_.map((h) => netCredit(doc, h)));
      const into = netCredit(doc, account);
      if (moved > ZERO && into > ZERO) total += into < moved ? into : moved;
    }
    return total;
  }

  function unknownItem(
    id: string,
    kind: string,
    label: string,
    agency: Agency,
    code: string,
    fact: string,
    reason?: string
  ): Obligation {
    return obligation({
      id,
      kind,
      label,
      country: 'US',
      period: null,
      accounts: agency.accounts.map((a) => a.account),
      amount: null,
      currency,
      basis: 'unknown',
      method: null,
      source: kind === 'FUTA' ? 'get_form_940' : 'get_deposit_schedule',
      date: { used: null, basis: 'none', reason: reason ?? code },
      layer: 2,
      queue: null,
      code,
      reason: reason ?? code,
      fact,
    });
  }
}

function refOf(doc: LedgerDoc) {
  return { schemaName: doc.schemaName, name: doc.name, date: doc.date };
}
export type { Fyo };
