/**
 * Pacioli (#136, task hh4): a Vietnamese household business's yearly PIT
 * settlement under the income method, a preview laid out as form
 * 02/CNKD-TNCN-QTT (Circular 89/2026; regional/vnHouseholdTax.ts has the
 * form, the bands and the reading).
 *
 * - **Section A** from S2c-HKD's own figures (the book engine, not re-read
 *   from the ledger), so the book, the card and the return agree: [09] its
 *   line 1, [10a]–[10e] its six kinds a–e, [11] = [09] − [10], [12] the
 *   band of the year's revenue, [13] = [11] × [12] (none at 1 billion or
 *   less, or on a loss; no 1 billion allowance: the lead's L-1).
 * - **[15]** is the provisional PIT Pacioli worked out for the year's
 *   quarters (each with its own status), after Decree 398/2026's 30 %:
 *   not what was paid, and said so.
 * - **Decree 398/2026** at the year, beside the form: 30 % off [13] while
 *   the year's revenue is 10 billion or less, and what is still due or
 *   overpaid after it.
 * - **Section B** from the stock ledger: each item's opening, in, out and
 *   closing values over the year; for 2026 the opening ties to 01/BK-HTK.
 *
 * Nothing posts or files. Pacioli never prepares personal returns (#132).
 */
import type { Fyo } from 'fyo';
import { Money } from 'pesa';
import { companyToday } from 'models/companyTimeZone';
import { goneGoodsAmounts } from 'models/inventory/goneGoods';
import { yearMoveAmounts } from 'models/inventory/yearMoveEntries';
import {
  stockBalance,
  stockLedger,
  stockValueTie,
} from 'models/inventory/stockReads';
import { VN_S2C_HKD } from 'regional/books/vnTT152';
import { WRITE_OFF_COST_WORDS } from 'regional/books/vnWriteOffCosts';
import type { WriteOffCostKind } from 'regional/books/vnWriteOffCosts';
import { HOUSEHOLD_OWNER_WORDS } from 'regional/vnHouseholdOwner';
import { basisWords, fillReturnWords } from 'regional/vnHouseholdReturns';
import {
  HOUSEHOLD_STOCK_LEDGER_WORDS,
  householdAmountWords,
  HOUSEHOLD_INCOME_READING,
  HOUSEHOLD_INCOME_SOURCES,
  HOUSEHOLD_INCOME_WORDS,
  HOUSEHOLD_PIT_REDUCTION,
  HOUSEHOLD_SETTLEMENT_FORM,
  HOUSEHOLD_SETTLEMENT_WORDS,
  HouseholdWords,
} from 'regional/vnHouseholdTax';
import { evaluateBook } from './books/engine';
import { taxCodeOf } from './companyProfile';
import { AgentToolError, fieldError } from './errors';
import {
  householdStatusSpans,
  householdTaxStatusHistory,
  householdTaxStatusOn,
  requireHousehold,
} from './household';
import { incomePit, pitReduction } from './householdIncomePit';
import { householdOpeningList } from './householdOpeningList';
import { householdTax, quarterOf, requireTaxYear } from './householdTax';
import { joinWords, lateBills } from './lateBills';
import { costNotByBank, NOT_BY_BANK_LIMITS_HOUSEHOLD } from './notByBank';
import { wrongAmountList } from './wrongAmounts';
import { moneyToString } from './money';
import { AgentCallStore } from './store';
import { getCurrencyMinorUnit } from 'utils/currency';
import { companyCurrency } from './helpers';

const ddmmyyyy = (d: string) =>
  `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

const amountText = (m: Money) => householdAmountWords(moneyToString(m));

export type HouseholdSettlementNote =
  | 'notIncomeYear'
  | 'mixedYear'
  | 'band'
  | 'underOnIncome'
  | 'loss'
  | 'outsideCosts'
  | 'costsNotPaid'
  | 'costsLetOff'
  | 'costsNotPaidBack'
  | 'ownerToCheck'
  | 'provisionalWorkedOut'
  | 'reduction398'
  | 'reductionNone10bn'
  | 'afterReduction'
  | 'overAfterReduction'
  | 'refundOwner'
  | 'smallOverpaid'
  | 'settlementDue'
  | 'taxCodeMissing'
  | 'inProgress'
  | 'lateBills'
  | 'wrongAmounts'
  | 'notCovered';

const WRITE_OFF_NOTES: Record<WriteOffCostKind, HouseholdSettlementNote> = {
  notPaid: 'costsNotPaid',
  letOff: 'costsLetOff',
  letOffIncome: 'costsLetOff',
  notPaidBack: 'costsNotPaidBack',
};

const TAX_CODE_MISSING: HouseholdWords = {
  en: 'The tax code isn’t set: add it in Settings → Company.',
  vi: 'Chưa có mã số thuế: hãy nhập ở Cài đặt → Công ty.',
  pl: 'Brak numeru podatkowego: dodaj go w Ustawienia → Firma.',
};
const IN_PROGRESS: HouseholdWords = {
  en: '{year} isn’t over: the figures run to {date}.',
  vi: 'Năm {year} chưa kết thúc: số liệu tính đến ngày {date}.',
  pl: 'Rok {year} jeszcze trwa: kwoty do {date}.',
};

/**
 * 02/CNKD-TNCN-QTT's [17]–[20] from [13]–[16]: [17] = [13] − [14] − [15]
 * − [16] when that is 0 or more; [18] = [17] when it is `exemptUpTo` or
 * less; [19] = [17] − [18]; [20] the overpayment when it is negative.
 */
export function settleLines(
  l13: Money,
  l14: Money,
  l15: Money,
  l16: Money,
  exemptUpTo: number
) {
  const zero = l13.mul(0);
  const left = l13.sub(l14).sub(l15).sub(l16);
  const l17 = left.isNegative() ? zero : left;
  const l18 = l17.gt(zero.add(exemptUpTo)) ? zero : l17;
  return {
    left,
    l17,
    l18,
    l19: l17.sub(l18),
    l20: left.isNegative() ? left.neg() : zero,
  };
}

/**
 * Task vn8 (Decree 252/2026 Art. 29(4)(b)): the year's overpayment when it
 * is more than 0 and `upTo` or less, so offset against the next period's
 * tax, not refunded; else null. `left` is [13] − [14] − [15] − [16]; `cut`
 * Decree 398's 30 % (pitReduction). The year's overpayment is the one
 * after the 30 % when the 30 % block shows one (it applies, isn't 0, and
 * leaves an overpayment), else [20] (the lead's L-2). `on` says which.
 */
export function overpaidOffset(
  left: Money,
  cut: { applies: boolean; amount: Money } | null,
  upTo: number
) {
  const shown = !!cut && cut.applies && !cut.amount.isZero();
  // When the block shows, its figure is the year's: overpaid when negative
  // (then [20] is 0 or less than it; still due means nothing overpaid).
  const after = shown ? left.sub(cut.amount) : null;
  const l20 = left.isNegative() ? left.neg() : left.mul(0);
  const amount = after ? after.neg() : l20;
  if (!amount.isPositive() || amount.gt(upTo)) return null;
  const on: '20' | 'reduction' = after ? 'reduction' : '20';
  return { amount, on };
}

/**
 * A year's revenue, costs by kind and taxable income from S2c-HKD, to
 * `asOf`: the settlement's Section A and the methods side by side (task
 * vn12) read the same.
 */
export async function householdIncomeBook(
  fyo: Fyo,
  yearStart: string,
  asOf: string
) {
  const zero = fyo.pesa(0);
  const book = await evaluateBook(
    { fyo, store: new AgentCallStore(fyo) },
    VN_S2C_HKD,
    { fromDate: yearStart, toDate: asOf }
  );
  const totalOf = (key: string) => {
    const s = book.sections.find((x) => x.key === key);
    const row = s?.rows.find((r) => r.kind === 'groupTotal');
    return row ? fyo.pesa(row.cells.amount || '0') : zero;
  };
  const revenue = totalOf('revenue');
  const kinds = new Map(
    HOUSEHOLD_SETTLEMENT_FORM.lines
      .filter((l) => l.kind)
      .map((l) => [l.code, totalOf(`cost|${l.kind!}`)])
  );
  const costs = [...kinds.values()].reduce((a, x) => a.add(x), zero);
  return {
    book,
    revenue,
    kinds,
    costs,
    outside: totalOf('cost|outside'),
    income: revenue.sub(costs),
  };
}

/**
 * The household's PIT settlement for `year` (02/CNKD-TNCN-QTT), a preview.
 * Refused for a year outside the household tax table, one not started,
 * and a company that isn't a household. A year whose status on 31/12 isn't
 * PIT on taxable income has no form (`form: null`, said).
 */
export async function householdIncomeSettlement(
  fyo: Fyo,
  yearAsked: number,
  today?: string
) {
  await requireHousehold(fyo);
  const year = Number(yearAsked);
  if (!Number.isInteger(year))
    throw fieldError('year', `"${yearAsked}" is not a year.`);
  requireTaxYear('year', `${year}-01-01`, `${year}-12-31`);
  const day = today ?? (await companyToday(fyo));
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  if (yearStart > day)
    throw fieldError(
      'year',
      `${year} hasn't started (today is ${day}). Nothing was worked out.`
    );
  const inProgress = yearEnd > day;
  const asOf = inProgress ? day : yearEnd;
  const F = HOUSEHOLD_SETTLEMENT_FORM;
  const decimals = getCurrencyMinorUnit(companyCurrency(fyo))?.decimals ?? 0;
  const zero = fyo.pesa(0);
  const money = (m: Money) => moneyToString(m);
  const notes: { key: HouseholdSettlementNote; words: HouseholdWords }[] = [];
  const note = (
    key: HouseholdSettlementNote,
    w: HouseholdWords,
    vars: Record<string, string | HouseholdWords> = {}
  ) => notes.push({ key, words: fillReturnWords(w, vars) });

  const profile = await taxCodeOf(fyo);
  const taxCode = profile?.value ?? null;
  const company =
    ((
      await fyo.db.getSingleValues({
        fieldname: 'companyName',
        parent: 'AccountingSettings',
      })
    )[0]?.value as string) || null;
  const dueDate = `${year + 1}-03-31`;
  const due = {
    date: dueDate,
    basis: F.dueBasis,
    basisWords: basisWords(F.dueBasis),
    words: fillReturnWords(HOUSEHOLD_INCOME_WORDS.settlementDue, {
      date: ddmmyyyy(dueDate),
    }),
  };
  const status =
    (await householdTaxStatusOn(fyo, yearEnd)).inForce?.status ?? null;
  const base = {
    year,
    period: { from: yearStart, to: yearEnd, inProgress, asOf },
    preview: true as const,
    posted: false as const,
    filed: false as const,
    reading: HOUSEHOLD_INCOME_READING,
    sources: HOUSEHOLD_INCOME_SOURCES,
    header: {
      taxpayer: company,
      taxCode,
      taxCodeLabel: profile?.label ?? 'MST',
      pitMethod: 'taxableIncome' as const,
      status,
    },
    due,
    note: 'Preview only: nothing is posted or filed, and Pacioli never prepares personal returns.',
  };
  if (status !== 'taxableIncome') {
    note('notIncomeYear', HOUSEHOLD_INCOME_WORDS.notIncomeYear, {
      year: String(year),
    });
    return {
      ...base,
      form: null,
      formWords: null,
      reason: 'notIncomeYear' as const,
      notes,
    };
  }
  if (!taxCode) note('taxCodeMissing', TAX_CODE_MISSING);
  if (inProgress)
    note('inProgress', IN_PROGRESS, {
      year: String(year),
      date: ddmmyyyy(day),
    });
  const spans = householdStatusSpans(
    await householdTaxStatusHistory(fyo),
    yearStart,
    yearEnd
  );
  if (spans.some((s) => s.status !== 'taxableIncome'))
    note('mixedYear', HOUSEHOLD_INCOME_WORDS.mixedYear, {
      year: String(year),
    });

  // Issue 301: bills whose part for goods is in another year's costs.
  const late = await lateBills(fyo, yearStart, yearEnd);
  if (late.length) note('lateBills', joinWords(late.map((x) => x.words)));
  // Issue 312: receipts whose books have a bill's part in the wrong place.
  const wrong = await wrongAmountList(fyo, yearEnd, { isReturn: true });
  if (wrong)
    note(
      'wrongAmounts',
      joinWords([
        ...wrong.lines.map((x) => x.words),
        ...(wrong.advice ? [wrong.advice] : []),
      ])
    );

  // Section A from S2c-HKD over the year (to today while it runs).
  const { book, revenue, kinds, costs, outside, income } =
    await householdIncomeBook(fyo, yearStart, asOf);
  const line4 = book.sections
    .find((x) => x.key === 'tax')
    ?.rows.find((r) => r.kind === 'payablePit')?.cells.amount;
  const pit = incomePit(income, revenue, decimals);

  // [15]: the year's quarters, each with its own status's figure, after
  // the 30 % (the quarters' differences add up to the year's).
  let provisional = zero;
  let provisionalGross = zero;
  for (let q = quarterOf(yearStart); q.from <= asOf; ) {
    const t = await householdTax(
      fyo,
      q.from,
      q.to < asOf ? q.to : asOf,
      'year'
    );
    const gross = fyo.pesa(t.totals.pit);
    provisionalGross = provisionalGross.add(gross);
    provisional = provisional.add(
      t.reduction ? fyo.pesa(t.reduction.net) : gross
    );
    if (q.to >= yearEnd) break;
    const next = new Date(`${q.to}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    q = quarterOf(next.toISOString().slice(0, 10));
  }

  const yearTax = await householdTax(fyo, yearStart, asOf, 'year');
  const line13 = pit.pit;
  const line14 = zero;
  const line15 = provisional;
  const line16 = zero;
  const {
    left,
    l17: line17,
    l18: line18,
    l19: line19,
    l20: line20,
  } = settleLines(line13, line14, line15, line16, F.exemptUpTo);

  const figures: Record<string, Money | string> = {
    '09': revenue,
    '09a': revenue,
    '09b': zero,
    '09c': zero,
    '10': costs,
    ...Object.fromEntries(kinds),
    '11': income,
    '12': pit.percent,
    '13': line13,
    '14': line14,
    '15': line15,
    '16': line16,
    '17': line17,
    '18': line18,
    '19': line19,
    '20': line20,
  };
  // Task vn8 (vs1 FU 6): [18]'s basis, on the line and on its own.
  const exempt = {
    upTo: money(zero.add(F.exemptUpTo)),
    basis: F.exemptBasis,
    basisWords: basisWords(F.exemptBasis),
    url: F.exemptUrl,
    words: fillReturnWords(HOUSEHOLD_SETTLEMENT_WORDS.exempt, {
      basis: basisWords(F.exemptBasis),
    }),
  };
  const lines = F.lines.map((l) => {
    const v = figures[l.code];
    return {
      code: l.code,
      sub: !!l.sub,
      words: l.words,
      amount: typeof v === 'string' ? null : money(v),
      ...(typeof v === 'string' ? { percent: v } : {}),
      ...(l.code === '18' ? { basis: exempt.basisWords, url: exempt.url } : {}),
    };
  });

  // Notes on the figures.
  note('band', HOUSEHOLD_INCOME_WORDS.band, {
    rate: pit.percent,
    revenue: amountText(revenue),
  });
  if (pit.under) note('underOnIncome', HOUSEHOLD_INCOME_WORDS.underOnIncome);
  else if (pit.loss) note('loss', HOUSEHOLD_INCOME_WORDS.loss);
  if (!outside.isZero())
    note('outsideCosts', HOUSEHOLD_INCOME_WORDS.outsideCosts, {
      amount: amountText(outside),
    });
  // Issue 272: payments closed for less, in [10] through S2c-HKD.
  const closedForLess = book.sections.find(
    (x) => x.key === 'costs'
  )?.writeOffCosts;
  for (const { kind, amount } of closedForLess ?? [])
    note(WRITE_OFF_NOTES[kind], WRITE_OFF_COST_WORDS[kind], {
      amount: householdAmountWords(amount),
    });
  // Issue 138 (task vn9): entries that may be the owner's own money.
  const toCheck = book.beside?.toCheck;
  if (toCheck?.count) {
    const { count, unanswered } = toCheck;
    const { settlement, settlementOne, settlementOpen, settlementAnswered } =
      HOUSEHOLD_OWNER_WORDS;
    const base = count === 1 ? settlementOne : settlement;
    const more = unanswered ? settlementOpen : settlementAnswered;
    note(
      'ownerToCheck',
      unanswered === count
        ? base
        : {
            en: `${base.en} ${more.en}`,
            vi: `${base.vi} ${more.vi}`,
            pl: `${base.pl} ${more.pl}`,
          },
      {
        count: String(count),
        open: String(unanswered),
        amount: householdAmountWords(toCheck.total),
      }
    );
  }
  note('provisionalWorkedOut', HOUSEHOLD_INCOME_WORDS.provisionalWorkedOut);

  // Decree 398/2026 at the year: 30 % off [13]; still due or overpaid.
  const cut = pitReduction(line13, revenue, year, decimals);
  let reduction = null as null | {
    percent: string;
    basis: string;
    applies: boolean;
    amount: string;
    net: string;
    /** [13] − [14] − [15] − [16] − the reduction: > 0 still due. */
    stillDue: string;
    overpaid: string;
  };
  if (cut) {
    const after = left.sub(cut.amount);
    reduction = {
      percent: HOUSEHOLD_PIT_REDUCTION.percent,
      basis: HOUSEHOLD_PIT_REDUCTION.basis,
      applies: cut.applies,
      amount: money(cut.amount),
      net: money(cut.net),
      stillDue: money(after.isNegative() ? zero : after),
      overpaid: money(after.isNegative() ? after.neg() : zero),
    };
    if (!cut.applies) {
      note('reductionNone10bn', HOUSEHOLD_INCOME_WORDS.reductionNone10bn, {
        date: ddmmyyyy(yearTax.reduction?.lostOn ?? asOf),
      });
    } else if (!cut.amount.isZero()) {
      note('reduction398', HOUSEHOLD_INCOME_WORDS.reduction398);
      if (after.isNegative())
        note(
          'overAfterReduction',
          HOUSEHOLD_SETTLEMENT_WORDS.overAfterReduction,
          { amount: amountText(after.neg()) }
        );
      else
        note('afterReduction', HOUSEHOLD_SETTLEMENT_WORDS.afterReduction, {
          amount: amountText(after),
        });
    }
  }
  // Task vn8: 50,000 or less overpaid is offset, not the owner's choice.
  const small = overpaidOffset(left, cut, F.offsetUpTo);
  const offset = small && {
    amount: money(small.amount),
    on: small.on,
    upTo: money(zero.add(F.offsetUpTo)),
    basis: F.offsetBasis,
    basisWords: basisWords(F.offsetBasis),
    url: F.offsetUrl,
    /**
     * Product/UX vn8 ask 2 S3-1: the note's words with {amount} left for
     * the page to fill in the reader's number format.
     */
    template: fillReturnWords(HOUSEHOLD_SETTLEMENT_WORDS.smallOverpaid, {
      basis: basisWords(F.offsetBasis),
    }),
  };
  if (offset)
    note('smallOverpaid', HOUSEHOLD_SETTLEMENT_WORDS.smallOverpaid, {
      amount: amountText(small.amount),
      basis: offset.basisWords,
    });
  else note('refundOwner', HOUSEHOLD_SETTLEMENT_WORDS.refundOwner);
  note('settlementDue', HOUSEHOLD_INCOME_WORDS.settlementDue, {
    date: ddmmyyyy(dueDate),
  });
  note('notCovered', HOUSEHOLD_SETTLEMENT_WORDS.notCovered);

  // Section B: the stock ledger over the year, one row per item.
  const prevEnd = `${year - 1}-12-31`;
  const byItem = new Map<
    string,
    { opening: Money; in: Money; out: Money; closing: Money }
  >();
  const row = (item: string) => {
    const r = byItem.get(item) ?? {
      opening: zero,
      in: zero,
      out: zero,
      closing: zero,
    };
    byItem.set(item, r);
    return r;
  };
  for (const b of (await stockBalance(fyo, { asOf: prevEnd })).rows)
    row(b.item).opening = row(b.item).opening.add(b.value);
  for (const b of (await stockBalance(fyo, { asOf })).rows)
    row(b.item).closing = row(b.item).closing.add(b.value);
  for (const e of await stockLedger(fyo, {
    fromDate: yearStart,
    toDate: asOf,
  })) {
    const r = row(e.item);
    // A bill's discount (issue 221) lowers what came in; nothing went out.
    // Issue 404: what goods sent back leave the stock at is all in what went out.
    if (e.quantity < 0 || e.average) r.out = r.out.sub(e.valueChange);
    else r.in = r.in.add(e.valueChange);
  }
  // Issues 287, 221: a bill's part for goods that had left this year is in
  // what came in and in what went out, as in [10a].
  for (const g of [
    ...(await goneGoodsAmounts(fyo, yearStart, asOf)),
    // Issue 301: and the entries that move such a part to a later year.
    ...(await yearMoveAmounts(fyo, yearStart, asOf)),
  ]) {
    const r = row(g.item);
    r.in = r.in.add(g.amount);
    r.out = r.out.add(g.amount);
  }
  const bRows = [...byItem]
    .filter(([, r]) =>
      [r.opening, r.in, r.out, r.closing].some((m) => !m.isZero())
    )
    .sort(([a], [b]) => a.localeCompare(b, 'vi'))
    .map(([item, r], i) => ({
      no: i + 1,
      item,
      opening: money(r.opening),
      in: money(r.in),
      out: money(r.out),
      closing: money(r.closing),
    }));
  const sumB = (k: 'opening' | 'in' | 'out' | 'closing') =>
    [...byItem.values()].reduce((a, r) => a.add(r[k]), zero);
  const bTotals = {
    opening: { code: F.sectionB.totals.opening, value: money(sumB('opening')) },
    in: { code: F.sectionB.totals.in, value: money(sumB('in')) },
    out: { code: F.sectionB.totals.out, value: money(sumB('out')) },
    closing: { code: F.sectionB.totals.closing, value: money(sumB('closing')) },
  };
  // task hh6 (hh4 follow-up 7): no item, but the stock accounts hold
  // something: goods kept by journal entries, said.
  const bLedger = bRows.length ? null : (await stockValueTie(fyo, asOf)).ledger;
  const bLedgerOnly =
    bLedger && !bLedger.isZero()
      ? {
          asOf,
          stockAccounts: money(bLedger),
          words: fillReturnWords(HOUSEHOLD_STOCK_LEDGER_WORDS.ledgerOnly, {
            amount: householdAmountWords(money(bLedger)),
            date: ddmmyyyy(asOf),
          }),
        }
      : null;

  // Checks (a failing one is said on the page; a passing one is not).
  // Product/UX hh4 ask 2 S3-1: `items` carry the figures for the page to
  // word and format in the reader's language; `differences` stay for agents.
  const checks: {
    id: string;
    ties: boolean;
    differences: string[];
    items: { shown: string; worked: string | null }[];
    words?: HouseholdWords;
  }[] = book.checks.map((c) => ({
    items: [],
    id: `book:${c.id}`,
    ties: c.ties,
    differences: c.differences,
  }));
  const ledgerRevenue = fyo.pesa(yearTax.yearToDate.revenue);
  checks.push({
    id: 'revenue',
    ties: ledgerRevenue.eq(revenue),
    items: ledgerRevenue.eq(revenue)
      ? []
      : [{ shown: money(revenue), worked: money(ledgerRevenue) }],
    differences: ledgerRevenue.eq(revenue)
      ? []
      : [`[09] ${money(revenue)}, the year's revenue ${money(ledgerRevenue)}`],
  });
  const line4Ties = line4 !== undefined && fyo.pesa(line4).eq(line13);
  checks.push({
    id: 'line4',
    ties: line4Ties,
    items: line4Ties ? [] : [{ shown: money(line13), worked: line4 ?? null }],
    differences: line4Ties
      ? []
      : [`[13] ${money(line13)}, S2c-HKD line 4 ${line4 ?? '(none)'}`],
  });
  const bFlow = sumB('opening').add(sumB('in')).sub(sumB('out'));
  checks.push({
    id: 'stockFlow',
    ties: bFlow.eq(sumB('closing')),
    items: bFlow.eq(sumB('closing'))
      ? []
      : [{ shown: money(bFlow), worked: money(sumB('closing')) }],
    differences: bFlow.eq(sumB('closing'))
      ? []
      : [
          `[31] + [32] − [33] = ${money(bFlow)}, [34] ${money(
            sumB('closing')
          )}`,
        ],
  });
  if (year === 2026) {
    // Not a household on 1 January (it became one later): no list to tie.
    const list = await householdOpeningList(fyo, prevEnd).catch(
      (e: unknown) => {
        if (e instanceof AgentToolError) return null;
        throw e;
      }
    );
    const listStock = list
      ? fyo.pesa(list.sections[0].totals.value.value)
      : sumB('opening');
    const ties = listStock.eq(sumB('opening'));
    checks.push({
      id: 'openingList',
      ties,
      items: [],
      differences: ties
        ? []
        : [
            `[31] ${money(sumB('opening'))}, 01/BK-HTK [09] ${money(
              listStock
            )}`,
          ],
      ...(ties
        ? {}
        : {
            words: fillReturnWords(HOUSEHOLD_SETTLEMENT_WORDS.openingTie, {
              book: amountText(sumB('opening')),
              list: amountText(listStock),
              prev: String(year - 1),
            }),
          }),
    });
  }

  return {
    ...base,
    form: F.code,
    formWords: F.title,
    reason: null,
    band: { percent: pit.percent, basis: pit.basis },
    lines,
    /** The same figures by code, for agents. */
    codes: Object.fromEntries(
      lines.map((l) => [l.code, l.amount ?? l.percent])
    ),
    /** The provisional PIT before the 30 % (for the reader's check). */
    provisionalBeforeReduction: money(provisionalGross),
    outsideCosts: money(outside),
    refundCodes: F.refundCodes,
    reduction,
    /** Task vn8 (vs1 FU 6): [18]'s 50,000 exemption and its basis. */
    exempt,
    /**
     * Task vn8: the year overpaid by 50,000 or less: offset against the
     * next period's tax, not refunded (Decree 252/2026 Art. 29(4)(b)); `on`
     * '20' or 'reduction' (the 30 % block's overpaid). Null otherwise.
     */
    offset,
    sectionB: {
      words: F.sectionB.words,
      columns: F.sectionB.columns,
      rows: bRows,
      totals: bTotals,
      /** task hh6: the stock ledger's items only, said. */
      note: HOUSEHOLD_STOCK_LEDGER_WORDS.sectionB,
      ledgerOnly: bLedgerOnly,
    },
    checks,
    notes,
    // The page's own notice says it, with links; the note is for agents.
    ...(wrong ? { wrongAmounts: wrong } : {}),
    /** Issue 293: big purchases paid in cash, this year's and last's. */
    notByBank: (
      await costNotByBank(
        fyo,
        [
          { fromDate: yearStart, toDate: yearEnd },
          { fromDate: `${year - 1}-01-01`, toDate: `${year - 1}-12-31` },
        ],
        day
      )
    ).flatMap((v) =>
      !v ? [] : v.unread ? v : { ...v, note: NOT_BY_BANK_LIMITS_HOUSEHOLD }
    ),
  };
}

export type HouseholdIncomeSettlement = Awaited<
  ReturnType<typeof householdIncomeSettlement>
>;
