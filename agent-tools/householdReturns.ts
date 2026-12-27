/**
 * Pacioli (#135, task hh3): a Vietnamese household business's returns'
 * figures, a preview, laid out as the forms (regional/vnHouseholdReturns.ts):
 *
 * - `householdReturn`: for a year, a quarter or a month, which form is due
 *   (01/TKN-CNKD at 1 billion or less a year; 01/CNKD for each period from
 *   the one the year passes 1 billion; none before it), and its Section A
 *   from VN-1's `householdTax`, so the figures are the tax card's and
 *   S2a-HKD's. The crossing period carries the year from 1 January (L-2).
 * - `householdReturnsCalendar`: the year's returns so far, with due dates.
 * - `householdPaymentAccounts` / `setHouseholdPaymentAccount`: 01/BK-STK,
 *   the bank accounts and e-wallets, from the chart's Bank accounts and the
 *   details the agent records (each change a row; the lead's L-1).
 *
 * Nothing posts or files. Pacioli never says "filed" or "late", only "due
 * by"; it never prepares personal returns (#132).
 */
import type { Fyo } from 'fyo';
import { Money } from 'pesa';
import { companyTimeZone, companyToday, dateIn } from 'models/companyTimeZone';
import {
  BKSTK_STATUS_WORDS,
  BkstkStatus,
  CNKD_COLUMNS,
  CNKD_TOTALS,
  basisWords,
  fillReturnWords,
  HOUSEHOLD_MONTHLY_ABOVE,
  HOUSEHOLD_RETURN_DUE,
  HOUSEHOLD_RETURN_FORM_WORDS,
  HOUSEHOLD_RETURN_READING,
  HOUSEHOLD_RETURN_SOURCES,
  HOUSEHOLD_RETURN_WORDS,
  GIVEN_BACK_SMALL_WHAT,
  HouseholdReturnForm,
  HouseholdReturnNote,
  RETURN_GROUP_ROWS,
  RETURN_ROW_OF_GROUP,
  TKN_COLUMNS,
  TKN_LINES,
} from 'regional/vnHouseholdReturns';
import {
  HOUSEHOLD_TAX_WORDS,
  HOUSEHOLD_VAT_CUT,
  HOUSEHOLD_SETTLEMENT_FORM,
  HOUSEHOLD_TAX_CHECKED,
  HOUSEHOLD_SECTOR_GROUPS,
  householdAmountWords,
  HouseholdWords,
} from 'regional/vnHouseholdTax';
import { revenueVouchers } from './books/revenue';
import { taxCodeOf } from './companyProfile';
import { AgentToolError, fieldError } from './errors';
import { householdTaxStatusOn, requireHousehold } from './household';
import {
  householdIncomeSettlement,
  HouseholdIncomeSettlement,
} from './householdIncomeTax';
import {
  householdTax,
  HouseholdTaxResult,
  listWords,
  parseQuarter,
  quarterOf,
  requireTaxYear,
  sectorGroupRow,
} from './householdTax';
import { moneyToString } from './money';
import { maskSecret } from './secretInputs';
import { LEFTOVER_YEAR_WORDS } from './leftoverDiscounts';

export const HOUSEHOLD_PAYMENT_ACCOUNT = 'HouseholdPaymentAccount';

/* ------------------------------------------------------------------ */
/* Periods                                                             */
/* ------------------------------------------------------------------ */

export type ReturnPeriodKind = 'year' | 'quarter' | 'month';
export interface ReturnPeriod {
  kind: ReturnPeriodKind;
  key: string;
  from: string;
  to: string;
  /** The return's due day for this period. */
  due: string;
  dueBasis: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const ddmmyyyy = (d: string) =>
  `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** "2026-07" to its days; null when it isn't a month. */
export function parseMonth(text: string): ReturnPeriod | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(text);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  return {
    kind: 'month',
    key: text,
    from: `${text}-01`,
    to: iso(new Date(Date.UTC(y, mo, 0))),
    // Decree 68 Art. 8(3)(b): the 20th of the next month.
    due: iso(new Date(Date.UTC(y, mo, 20))),
    dueBasis: HOUSEHOLD_RETURN_DUE.month,
  };
}

export function quarterPeriod(key: string): ReturnPeriod | null {
  const q = parseQuarter(key);
  if (!q) return null;
  return {
    kind: 'quarter',
    key: q.quarter,
    from: q.from,
    to: q.to,
    due: q.due,
    dueBasis: HOUSEHOLD_RETURN_DUE.quarter,
  };
}

export function yearPeriod(year: number): ReturnPeriod {
  return {
    kind: 'year',
    key: String(year),
    from: `${year}-01-01`,
    to: `${year}-12-31`,
    // Decree 68 Art. 8(1)(a): by 31 January of the next year.
    due: `${year + 1}-01-31`,
    dueBasis: HOUSEHOLD_RETURN_DUE.notice,
  };
}

/** The quarter or month a day is in. */
function periodOfDay(day: string, kind: 'quarter' | 'month'): ReturnPeriod {
  return kind === 'month'
    ? parseMonth(day.slice(0, 7))!
    : quarterPeriod(quarterOf(day).quarter)!;
}

const periodWords = (p: ReturnPeriod): HouseholdWords => {
  if (p.kind === 'year')
    return { en: p.key, vi: `năm ${p.key}`, pl: `rok ${p.key}` };
  if (p.kind === 'quarter') {
    const [y, q] = p.key.split('-Q');
    return { en: `Q${q} ${y}`, vi: `quý ${q}/${y}`, pl: `${q}. kwartał ${y}` };
  }
  const [y, m] = p.key.split('-');
  return { en: `${m}/${y}`, vi: `tháng ${m}/${y}`, pl: `${m}/${y}` };
};

/**
 * Monthly or quarterly for a year: monthly when last year's revenue (the
 * revenue accounts, as the threshold reads them) was over 50 billion đồng
 * (Decree 68 Art. 10(1); the lead's L-4, a reading).
 */
export async function filingKind(fyo: Fyo, year: number) {
  const vouchers = await revenueVouchers(
    fyo,
    `${year - 1}-01-01`,
    `${year - 1}-12-31`
  );
  let last = fyo.pesa(0);
  for (const v of vouchers) last = last.add(v.net);
  const monthly = last.gt(fyo.pesa(HOUSEHOLD_MONTHLY_ABOVE));
  return {
    kind: monthly ? ('month' as const) : ('quarter' as const),
    lastYearRevenue: moneyToString(last),
    basis: HOUSEHOLD_RETURN_DUE.period,
  };
}

/**
 * Task vn8 (hh2 FU 8, #140): the year's revenue to `asOf`, voucher by
 * voucher, as householdTax adds it up. `crossings`: each day it went from
 * the threshold or less to over it (the first is the year's first
 * crossing; `yearToDate.crossedOn` is the last). `overAt(day)`: over at
 * the end of that day. `firstOver(from, kind)`: the first period from the
 * one `from` is in, to asOf, whose end (or asOf) is over: the period whose
 * 01/CNKD carries the year from 1 January.
 */
async function yearRun(fyo: Fyo, year: number, asOf: string, threshold: Money) {
  const vouchers = await revenueVouchers(fyo, `${year}-01-01`, asOf);
  const crossings: string[] = [];
  let running = fyo.pesa(0);
  for (const v of vouchers) {
    const was = running.gt(threshold);
    running = running.add(v.net);
    if (!was && running.gt(threshold)) crossings.push(v.date);
  }
  const overAt = (day: string) =>
    vouchers
      .filter((v) => v.date <= day)
      .reduce((a, v) => a.add(v.net), fyo.pesa(0))
      .gt(threshold);
  const firstOver = (from: string, kind: 'quarter' | 'month') => {
    let p: ReturnPeriod | null = periodOfDay(from, kind);
    while (p && p.from <= asOf && Number(p.key.slice(0, 4)) === year) {
      if (overAt(p.to < asOf ? p.to : asOf)) return p;
      p = kind === 'month' ? addMonth(p.key) : addQuarter(p.key);
    }
    return null;
  };
  return { crossings, overAt, firstOver };
}

/* ------------------------------------------------------------------ */
/* The return for a period                                             */
/* ------------------------------------------------------------------ */

/** A difference a check found: what the return shows, what it should. */
interface CheckItem {
  row?: string;
  shown: string;
  worked: string;
  percent?: string;
}
interface CheckLine {
  id: string;
  ties: boolean;
  differences: string[];
  items: CheckItem[];
}

interface Note {
  /** Issue 388's is the tax's own, with its invoices. */
  key: HouseholdReturnNote | 'leftoverDiscounts';
  words: HouseholdWords;
  invoices?: string[];
}

const W = HOUSEHOLD_RETURN_WORDS;
const note = (
  key: HouseholdReturnNote,
  vars: Record<string, string | HouseholdWords> = {}
): Note => ({ key, words: fillReturnWords(W[key], vars) });

const groupRow = (n: number) => RETURN_GROUP_ROWS.find((r) => r.n === n)!;
const groupRowWords = (n: number): HouseholdWords => {
  const r = groupRow(n);
  return { en: r.en, vi: r.vi, pl: r.pl };
};

type Grp = HouseholdTaxResult['groups'][number];

/**
 * The household's return for a period (`year`, `quarter` "2026-Q3" or
 * `month` "2026-07"), a preview. Refused for a year outside the table and
 * for a company that is not a household.
 */
export async function householdReturn(
  fyo: Fyo,
  asked: { year?: number; quarter?: string; month?: string },
  today?: string
) {
  await requireHousehold(fyo);
  const day = today ?? (await companyToday(fyo));
  let period: ReturnPeriod | null = null;
  let field = 'year';
  if (asked.quarter !== undefined) {
    field = 'quarter';
    period = quarterPeriod(asked.quarter);
    if (!period)
      throw fieldError(
        'quarter',
        `"${asked.quarter}" is not a quarter; write it as 2026-Q3.`
      );
  } else if (asked.month !== undefined) {
    field = 'month';
    period = parseMonth(asked.month);
    if (!period)
      throw fieldError(
        'month',
        `"${asked.month}" is not a month; write it as 2026-07.`
      );
  } else if (asked.year !== undefined) {
    period = yearPeriod(asked.year);
  } else {
    throw fieldError('year', 'Give a year, a quarter or a month.');
  }
  const year = requireTaxYear(field, period.from, period.to);
  if (period.from > day)
    throw fieldError(
      field,
      `${period.key} hasn't started (today is ${day}). Nothing was worked out.`
    );
  const yearStart = `${year}-01-01`;
  const inProgress = period.to > day;
  const asOf = inProgress ? day : period.to;
  const filing = await filingKind(fyo, year);
  const profile = await taxCodeOf(fyo);
  const taxCode = profile?.value ?? null;
  const company =
    ((
      await fyo.db.getSingleValues({
        fieldname: 'companyName',
        parent: 'AccountingSettings',
      })
    )[0]?.value as string) || null;

  // The year so far (to the period's end, or today): over 1 bn or not, and
  // where it last passed it.
  const yearTax = await householdTax(fyo, yearStart, asOf, field, day);
  const notes: Note[] = [];
  const base = {
    period: { ...period, words: periodWords(period), inProgress, asOf },
    filing,
    preview: true as const,
    filed: false as const,
    reading: HOUSEHOLD_RETURN_READING,
    sources: HOUSEHOLD_RETURN_SOURCES,
    checked: HOUSEHOLD_TAX_CHECKED,
    header: {
      taxpayer: company,
      taxCode,
      taxCodeLabel: profile?.label ?? 'MST',
      pitMethod: yearTax.pitMethod,
      status: yearTax.status,
    },
    note: 'Preview only: nothing is posted or filed, and Pacioli never prepares personal returns.',
  };
  if (!taxCode) notes.push(note('taxCodeMissing'));
  if (inProgress)
    notes.push(
      note('inProgress', { period: periodWords(period), date: ddmmyyyy(day) })
    );

  const threshold = fyo.pesa(yearTax.threshold.amount);

  /* ---------------- the year: the notice, or none ---------------- */
  if (period.kind === 'year') {
    if (yearTax.yearToDate.over) {
      // The period of the year's first return (task vn8, #140: from the
      // first crossing, not the last, as the calendar lists them).
      const run = await yearRun(fyo, year, asOf, threshold);
      const crossing = run.crossings.length
        ? run.firstOver(run.crossings[0], filing.kind)
        : null;
      notes.push(note('over', { crossing: periodWords(crossing!) }));
      return {
        ...base,
        form: null,
        reason: 'over' as const,
        crossing: crossing && { ...crossing, words: periodWords(crossing) },
        notes,
      };
    }
    // Issue 388: its revenue by line of business has the same fault.
    const leftover = yearTax.notes.find((n) => n.key === 'leftoverDiscounts');
    if (leftover)
      notes.push({
        key: 'leftoverDiscounts',
        words: LEFTOVER_YEAR_WORDS,
        invoices: leftover.invoices,
      });
    return {
      ...base,
      form: '01/TKN-CNKD' as HouseholdReturnForm,
      formWords: HOUSEHOLD_RETURN_FORM_WORDS['01/TKN-CNKD'],
      reason: null,
      due: dueOf(period),
      ...(await tknSection(fyo, yearTax, period, notes, day)),
      notes: [...notes, note('revenueOnly'), note('notCovered')],
    };
  }

  /* ---------------- a quarter or a month ---------------- */
  if (filing.kind !== period.kind)
    notes.push(
      note(filing.kind === 'month' ? 'monthly' : 'quarterly', {
        period: periodWords(period),
      })
    );
  else if (filing.kind === 'month') notes.push(note('monthly'));
  const tax = await householdTax(fyo, period.from, asOf, field, day);
  const over = tax.yearToDate.over;
  const overBefore = tax.yearToDate.overBefore;
  if (!over && !overBefore) {
    // Before the crossing: the crossing period carries it; else the notice.
    const yearEnd = `${year}-12-31` < day ? `${year}-12-31` : day;
    const yearNow = await householdTax(fyo, yearStart, yearEnd, field, day);
    // Task vn8 (#140): the first return after this period, from the next
    // crossing after it (not the year's last crossing).
    const run = yearNow.yearToDate.over
      ? await yearRun(fyo, year, yearEnd, threshold)
      : null;
    const periodTo = period.to;
    const next = run?.crossings.find((d) => d > periodTo);
    const later = run && next ? run.firstOver(next, filing.kind) : null;
    if (later && later.from > period.to) {
      notes.push(
        note('beforeCrossing', {
          period: periodWords(period),
          crossing: periodWords(later),
        })
      );
      return {
        ...base,
        form: null,
        reason: 'beforeCrossing' as const,
        crossing: { ...later, words: periodWords(later) },
        notes,
      };
    }
    const notice = yearPeriod(year);
    notes.push(
      note('under', {
        period: periodWords(period),
        date: ddmmyyyy(notice.due),
      })
    );
    return {
      ...base,
      form: null,
      reason: 'under' as const,
      notice: { ...notice, words: periodWords(notice) },
      notes,
    };
  }

  const catchUp = tax.flags.catchUp;
  if (catchUp) {
    // Task vn8 (#140): over at the end of an earlier period means an
    // earlier return; this one is over again, not the year's first.
    const run = await yearRun(fyo, year, asOf, threshold);
    let again = false;
    for (
      let p: ReturnPeriod | null = periodOfDay(yearStart, filing.kind);
      p && p.to < period.from;
      p = filing.kind === 'month' ? addMonth(p.key) : addQuarter(p.key)
    )
      if (run.overAt(p.to)) again = true;
    notes.push(
      note(again ? 'crossingSpanAgain' : 'crossingSpan', {
        date: ddmmyyyy(tax.yearToDate.crossedOn ?? period.from),
      })
    );
  }
  if (tax.flags.backUnder) notes.push(note('backUnder'));
  // #136 (task hh4): the income method's provisional PIT fills [15]–[17]
  // (the lead's L-2); Decree 398/2026's 30 % under the totals (L-5). Their
  // words are the tax card's.
  for (const n of tax.notes)
    if (
      n.key === 'provisionalOnIncome' ||
      n.key === 'reductionLost' ||
      n.key === 'reductionNone10bn' ||
      n.key === 'reduction398' ||
      // Task vn12 (#188): the VAT at the full rate; 2027's meals.
      n.key === 'vatCut' ||
      n.key === 'vatCutEntered' ||
      n.key === 'vatCutEnteredBack' ||
      n.key === 'vatCutMissing' ||
      n.key === 'vatCutDropped' ||
      n.key === 'vatCutPartDates' ||
      n.key === 'vatCutOtherKind' ||
      n.key === 'cutReturned' ||
      n.key === 'cutReturnMayBeLow' ||
      n.key === 'cutReturnNoSale' ||
      n.key === 'cutReturn2025' ||
      n.key === 'returnOfYearWithoutVat' ||
      n.key === 'returnsKeepUnder' ||
      n.key === 'mealsExempt' ||
      n.key === 'leftoverDiscounts'
    )
      notes.push({
        key: n.key,
        words: n.words,
        ...(n.invoices ? { invoices: n.invoices } : {}),
      });
  // Task vn12 (#188): [14] is after the cut, nothing of it in [19].
  if (tax.vatCut && Number(tax.vatCut.cut) !== 0)
    notes.push(note('vatCutColumn'));
  // Issue 188: so [14] isn't the rate times [11].
  if (tax.cutReturned)
    notes.push(
      note('cutReturnedColumn', {
        full: householdAmountWords(tax.cutReturned.full),
        amount: householdAmountWords(tax.cutReturned.amount),
        lessCut:
          tax.vatCut && Number(tax.vatCut.cut) !== 0
            ? fillReturnWords(HOUSEHOLD_TAX_WORDS.lessCut, {
                cut: householdAmountWords(tax.vatCut.cut),
              })
            : '',
      })
    );
  const section = cnkdSection(fyo, tax, catchUp, notes);
  notes.push(note('notCovered'));
  return {
    ...base,
    form: '01/CNKD' as HouseholdReturnForm,
    formWords: HOUSEHOLD_RETURN_FORM_WORDS['01/CNKD'],
    reason: null,
    due: dueOf(period),
    /** The days [11] and [15] cover: from 1 January in the crossing period. */
    span: catchUp
      ? { from: yearStart, to: asOf }
      : { from: period.from, to: asOf },
    ...section,
    vatCut: vatCutForm(fyo, tax),
    notes,
  };
}

/**
 * Task vn12 (#188): Form 01 of Decree 174/2025's Appendix III, part II, to
 * go with 01/CNKD (Art. 1(6)): a preview from the revenue the owner
 * entered, one row per sector group (the form asks for each product or
 * service, which Pacioli doesn't know). null with nothing entered, and
 * where the VAT only comes back.
 */
function vatCutForm(fyo: Fyo, tax: HouseholdTaxResult) {
  const c = tax.vatCut;
  if (!c || !c.lines.length) return null;
  const rows = HOUSEHOLD_SECTOR_GROUPS.flatMap((g) => {
    const ls = c.lines.filter((l) => l.group === g);
    if (!ls.length) return [];
    const sum = (k: 'entered' | 'cut') =>
      moneyToString(ls.reduce((a, l) => a.add(fyo.pesa(l[k])), fyo.pesa(0)));
    return [
      {
        group: g,
        words: sectorGroupRow(g).words,
        /** (3) */ revenue: sum('entered'),
        /** (4) */ percent: ls[0].vatPercent,
        /** (5) */ percentAfter: ls[0].vatPercentAfter,
        /** (6) */ cut: sum('cut'),
      },
    ];
  });
  const total = (k: 'revenue' | 'cut') =>
    moneyToString(rows.reduce((a, r) => a.add(fyo.pesa(r[k])), fyo.pesa(0)));
  return {
    /** The VAT before the cut, what it takes off, and after it ([14]). */
    full: c.full,
    cut: c.cut,
    net: c.net,
    form: '01' as const,
    source: { text: HOUSEHOLD_VAT_CUT.text, url: HOUSEHOLD_VAT_CUT.url },
    periods: [...new Set(c.lines.map((l) => l.period))],
    rows,
    /** [07] and [08]. */
    totals: { revenue: total('revenue'), cut: total('cut') },
  };
}

export type HouseholdReturnResult = Awaited<ReturnType<typeof householdReturn>>;

function dueOf(p: ReturnPeriod) {
  const basis = basisWords(p.dueBasis);
  return {
    date: p.due,
    basis: p.dueBasis,
    basisWords: basis,
    words: fillReturnWords(W.due, { date: ddmmyyyy(p.due), basis }),
  };
}

/** Revenue with no group or no line: the noGroup note, and its amount. */
function noGroupNote(
  fyo: Fyo,
  tax: HouseholdTaxResult,
  span: 'period' | 'year'
) {
  const pick = (r: { revenue: string; revenueYearToDate: string }) =>
    span === 'year' ? r.revenueYearToDate : r.revenue;
  const parts = [
    ...tax.unassigned.map((u) => ({ line: u.businessLine, amount: pick(u) })),
    ...(tax.noLine
      ? [{ line: '(chưa phân ngành nghề)', amount: pick(tax.noLine) }]
      : []),
  ].filter((p) => Number(p.amount) !== 0);
  if (!parts.length) return null;
  let total = fyo.pesa(0);
  for (const p of parts) total = total.add(fyo.pesa(p.amount));
  return {
    amount: moneyToString(total),
    lines: parts,
    note: note('noGroup', {
      amount: householdAmountWords(moneyToString(total)),
      lines: listWords(
        parts.map((p) => {
          const a = householdAmountWords(p.amount);
          return {
            en: `"${p.line}" ${a.en}`,
            vi: `"${p.line}" ${a.vi}`,
            pl: `"${p.line}" ${a.pl}`,
          };
        })
      ),
    }),
  };
}

/**
 * 01/CNKD Section A from VN-1's figures. Each row: [11] the group's revenue
 * over the span (the year so far in the crossing period, L-2), [12] = [13]
 * = 0 (all revenue taxed at its group's rate, as VN-1 works it out), [14]
 * VN-1's VAT, [15] = [11], [16] the allowance used over the span, [17]
 * VN-1's PIT. Agents have no row (L-3).
 */
function cnkdSection(
  fyo: Fyo,
  tax: HouseholdTaxResult,
  catchUp: boolean,
  notes: Note[]
) {
  const zero = fyo.pesa(0);
  const P = (s: string | null) => (s === null ? null : fyo.pesa(s));
  const byRow = new Map<number, Grp[]>();
  let agents: Grp | null = null;
  for (const g of tax.groups) {
    const n = RETURN_ROW_OF_GROUP[g.group];
    if (n === null) agents = g;
    else byRow.set(n, [...(byRow.get(n) ?? []), g]);
  }
  const pitOnRevenue = tax.pitMethod === 'revenue';
  const rows = [...byRow.keys()]
    .sort((a, b) => a - b)
    .map((n) => {
      const gs = byRow.get(n)!;
      let revenue = zero;
      let deducted = zero;
      let vat: Money | null = zero;
      let pit = zero;
      for (const g of gs) {
        revenue = revenue.add(
          catchUp ? P(g.revenueYearToDate)! : P(g.revenue)!
        );
        // #136: the income method takes no allowance ([16] = 0).
        if (pitOnRevenue)
          deducted = deducted.add(
            catchUp
              ? P(g.allowanceUsed)!
              : P(g.allowanceUsed)!.sub(P(g.allowanceUsedBefore)!)
          );
        vat = vat === null || g.vat === null ? null : vat.add(P(g.vat)!);
        pit = pit.add(P(g.pit)!);
      }
      const r = groupRow(n);
      return {
        row: `1.${n}`,
        letter: r.letter,
        words: groupRowWords(n),
        groups: gs.map((g) => g.group),
        rates: gs.map((g) => ({
          group: g.group,
          vatPercent: g.vatPercent,
          pitPercent: g.pitPercent,
        })),
        cells: {
          revenue: moneyToString(revenue),
          notSubject: moneyToString(zero),
          zeroRated: moneyToString(zero),
          vat: vat === null ? null : moneyToString(vat),
          taxableRevenue: moneyToString(revenue),
          deducted: moneyToString(deducted),
          pit: moneyToString(pit),
        } as Record<string, string | null>,
      };
    })
    // A group with revenue earlier in the year but none here: no row.
    .filter((r) =>
      Object.values(r.cells).some((v) => v !== null && Number(v) !== 0)
    );
  const sum = (k: string) => {
    let t = zero;
    for (const r of rows) if (r.cells[k] !== null) t = t.add(P(r.cells[k])!);
    return moneyToString(t);
  };
  const totalVat = sum('vat');
  const totalPit = sum('pit');
  const totals = {
    total: {
      ...CNKD_TOTALS.total,
      revenue: sum('revenue'),
      vat: totalVat,
      taxableRevenue: sum('taxableRevenue'),
      deducted: sum('deducted'),
      pit: totalPit,
    },
    // No exemption is worked out (said in notCovered).
    exempted: {
      ...CNKD_TOTALS.exempted,
      vat: moneyToString(zero),
      pit: moneyToString(zero),
    },
    due: { ...CNKD_TOTALS.due, vat: totalVat, pit: totalPit },
  };

  // The closing line: the allowance left for later periods.
  let used = zero;
  for (const g of tax.groups) used = used.add(P(g.allowanceUsed)!);
  const left = pitOnRevenue
    ? moneyToString(P(tax.allowance.amount)!.sub(used))
    : null;
  if (left !== null)
    notes.push(note('allowanceLeft', { amount: householdAmountWords(left) }));

  if (agents) {
    const a = catchUp ? agents.revenueYearToDate : agents.revenue;
    if (Number(a) !== 0)
      notes.push(note('agentsNoRow', { amount: householdAmountWords(a) }));
  }
  const leasing = rows.find((r) => r.groups.includes('leasing'));
  if (leasing && Number(leasing.cells.revenue) !== 0)
    notes.push(
      note('leasingRealEstate', {
        row: leasing.row,
        amount: householdAmountWords(leasing.cells.revenue!),
      })
    );
  const unplaced = noGroupNote(fyo, tax, catchUp ? 'year' : 'period');
  if (unplaced) notes.push(unplaced.note);

  // Checks: the rows add up; each row's PIT is ([15] − [16]) × its rate
  // within 1 đồng per group (VN-1 rounds the year's figure, then takes a
  // difference); the rows and what has no row make the period's revenue.
  // PUX hh3 ask 2 S3-2: each difference also as data (`items`), for the
  // page to say in the reader's language; `differences` stays for agents.
  const checks: CheckLine[] = [];
  const pitCheck: string[] = [];
  const pitItems: CheckItem[] = [];
  // #136: the income method's provisional is [15] × the rate ([16] = 0);
  // a period going back under gives back the year's earlier figure.
  if (pitOnRevenue || !tax.flags.backUnder)
    for (const r of rows)
      if (r.rates.length === 1) {
        const want = P(r.cells.taxableRevenue)!
          .sub(P(r.cells.deducted)!)
          .mul(Number(r.rates[0].pitPercent))
          .div(100);
        if (want.sub(P(r.cells.pit)!).abs().gt(fyo.pesa(1))) {
          pitCheck.push(
            `${r.row}: PIT ${String(r.cells.pit)}, ([15] − [16]) × ${
              r.rates[0].pitPercent
            }% = ${moneyToString(want)}`
          );
          pitItems.push({
            row: r.row,
            shown: r.cells.pit!,
            worked: moneyToString(want),
            percent: r.rates[0].pitPercent,
          });
        }
      }
  checks.push({
    id: 'pitRate',
    ties: !pitCheck.length,
    differences: pitCheck,
    items: pitItems,
  });
  let placed = fyo.pesa(totals.total.revenue);
  if (agents)
    placed = placed.add(
      P(catchUp ? agents.revenueYearToDate : agents.revenue)!
    );
  if (unplaced) placed = placed.add(P(unplaced.amount)!);
  const whole = catchUp ? P(tax.yearToDate.revenue)! : periodRevenue(fyo, tax);
  checks.push({
    id: 'revenue',
    ties: placed.eq(whole),
    differences: placed.eq(whole)
      ? []
      : [`rows ${moneyToString(placed)} ≠ revenue ${moneyToString(whole)}`],
    items: placed.eq(whole)
      ? []
      : [{ shown: moneyToString(placed), worked: moneyToString(whole) }],
  });

  // #136 (task hh4, the lead's L-5): Decree 398/2026's 30 % (its form 01;
  // form 03 pays it back in the period the year passes 10 billion), under
  // the totals, as the tax card works it out.
  const r398 = tax.reduction;
  const reduction =
    r398 && !(P(totalPit)!.isZero() && P(r398.amount)!.isZero())
      ? {
          percent: r398.percent,
          applies: r398.applies,
          amount: r398.amount,
          net: r398.net,
          payBack: r398.payBack,
          lostOn: r398.lostOn,
          basis: r398.basis,
        }
      : null;
  return {
    columns: CNKD_COLUMNS,
    rows,
    totals,
    reduction,
    allowanceLeft: left,
    agents: agents
      ? {
          revenue: catchUp ? agents.revenueYearToDate : agents.revenue,
          row: null,
        }
      : null,
    unplaced: unplaced && { amount: unplaced.amount, lines: unplaced.lines },
    complete: !unplaced && tax.totals.complete,
    checks,
  };
}

/** The period's revenue (the groups, what has no group, no line). */
function periodRevenue(fyo: Fyo, tax: HouseholdTaxResult) {
  let t = fyo.pesa(0);
  for (const g of tax.groups) t = t.add(fyo.pesa(g.revenue));
  for (const u of tax.unassigned) t = t.add(fyo.pesa(u.revenue));
  if (tax.noLine) t = t.add(fyo.pesa(tax.noLine.revenue));
  return t;
}

/**
 * 01/TKN-CNKD Section A: I.1 [08] one line per sector group (1)–(6) with
 * (2) its revenue for the year, (3) = (4) = 0; I.3 [10] agents; [13] the
 * total. The tax columns stay empty (the form's note). A year that was
 * over 1 billion in some period and ended at or under it: the givenBack note.
 */
const leadingSpace = (w: HouseholdWords): HouseholdWords => ({
  en: ` ${w.en}`,
  vi: ` ${w.vi}`,
  pl: ` ${w.pl}`,
});

async function tknSection(
  fyo: Fyo,
  yearTax: HouseholdTaxResult,
  period: ReturnPeriod,
  notes: Note[],
  day: string
) {
  const zero = fyo.pesa(0);
  const P = (s: string) => fyo.pesa(s);
  const byRow = new Map<number, Money>();
  let agents = zero;
  for (const g of yearTax.groups) {
    const n = RETURN_ROW_OF_GROUP[g.group];
    if (n === null) agents = agents.add(P(g.revenueYearToDate));
    else byRow.set(n, (byRow.get(n) ?? zero).add(P(g.revenueYearToDate)));
  }
  const lines = [...byRow.keys()]
    .sort((a, b) => a - b)
    .map((n) => ({
      line: TKN_LINES.fixed.code,
      group: n,
      words: groupRowWords(n),
      cells: {
        revenue: moneyToString(byRow.get(n)!),
        notSubject: moneyToString(zero),
        zeroRated: moneyToString(zero),
      },
    }));
  const unplaced = noGroupNote(fyo, yearTax, 'year');
  if (unplaced) notes.push(unplaced.note);
  const total = P(yearTax.yearToDate.revenue);
  const agentLine = agents.isZero()
    ? null
    : {
        line: TKN_LINES.agents.code,
        words: {
          en: TKN_LINES.agents.en,
          vi: TKN_LINES.agents.vi,
          pl: TKN_LINES.agents.pl,
        },
        cells: {
          revenue: moneyToString(agents),
          notSubject: moneyToString(zero),
          zeroRated: moneyToString(zero),
        },
      };
  let placed = zero;
  for (const l of lines) placed = placed.add(P(l.cells.revenue));
  placed = placed.add(agents);
  if (unplaced) placed = placed.add(P(unplaced.amount));

  // A year over 1 bn in some period that ended at or under it (verdict-v1
  // S2-1, VN-1's reading): the period after the last one the year was over
  // at its end gives the declared tax back on its own 01/CNKD (negative
  // figures), so the notice asks nothing back again; it names that return.
  let givenBack: {
    declaredThrough: string;
    by: string;
    vat: string;
    pit: string | null;
    /** Task vn8: the taxes given back at 50,000 or less, offset; or null. */
    offset: {
      taxes: ('vat' | 'pit')[];
      upTo: string;
      basis: string;
      basisWords: HouseholdWords;
      url: string;
    } | null;
  } | null = null;
  // Task vn8 (#140): from the year's first crossing, not its last.
  const first = yearTax.yearToDate.crossedOn
    ? (
        await yearRun(
          fyo,
          Number(period.key),
          yearTax.toDate,
          P(yearTax.threshold.amount)
        )
      ).crossings[0]
    : undefined;
  if (first) {
    const kind = (await filingKind(fyo, Number(period.key))).kind;
    let p = periodOfDay(first, kind);
    // Sweep 12-19 (hh3 FU 14): PIT is always a figure here (since #136 the
    // income method's is the provisional PIT), so the note never reads
    // "— đồng PIT"; the view keeps `pit: string | null` for its readers.
    let last: {
      through: string;
      vat: string;
      pit: string;
      cut: string | null;
    } | null = null;
    while (p.to <= period.to && p.from <= yearTax.toDate) {
      const cum = await householdTax(
        fyo,
        period.from,
        p.to < yearTax.toDate ? p.to : yearTax.toDate,
        'fromDate',
        day
      );
      if (cum.yearToDate.over)
        last = {
          through: p.key,
          vat: cum.totals.vat,
          pit: cum.totals.pit,
          cut: cum.vatCut?.cut ?? null,
        };
      const next = parseMonth(p.key) ? addMonth(p.key) : addQuarter(p.key);
      if (!next) break;
      p = next;
    }
    const by =
      last &&
      (parseMonth(last.through)
        ? addMonth(last.through)
        : addQuarter(last.through));
    if (last && by && by.from <= period.to) {
      const F = HOUSEHOLD_SETTLEMENT_FORM;
      const taxes = smallTaxes(P(last.vat), P(last.pit), F.offsetUpTo);
      givenBack = {
        declaredThrough: last.through,
        by: by.key,
        vat: last.vat,
        pit: last.pit,
        offset: taxes && {
          taxes,
          upTo: moneyToString(zero.add(F.offsetUpTo)),
          basis: F.offsetBasis,
          basisWords: basisWords(F.offsetBasis),
          url: F.offsetUrl,
        },
      };
      notes.push(
        note('givenBack', {
          through: periodWords(
            (parseMonth(last.through) ?? quarterPeriod(last.through))!
          ),
          by: periodWords(by),
          vat: householdAmountWords(last.vat),
          pit: householdAmountWords(last.pit),
          // Task vn12 (#188): what comes back is at the full rate too.
          cut:
            period.from <= HOUSEHOLD_VAT_CUT.through && !P(last.vat).isZero()
              ? leadingSpace(
                  Number(last.cut)
                    ? fillReturnWords(HOUSEHOLD_TAX_WORDS.vatCutGivenBack, {
                        amount: householdAmountWords(last.cut!),
                      })
                    : HOUSEHOLD_TAX_WORDS.vatCutGivenBackFull
                )
              : '',
        })
      );
      if (givenBack.offset)
        notes.push(
          note('givenBackSmall', {
            what: GIVEN_BACK_SMALL_WHAT[
              taxes!.length === 2 ? 'both' : taxes![0]
            ],
            basis: givenBack.offset.basisWords,
          })
        );
    }
  }
  return {
    columns: TKN_COLUMNS,
    lines,
    agents: agentLine,
    total: {
      ...TKN_LINES.total,
      revenue: moneyToString(total),
    },
    unplaced: unplaced && { amount: unplaced.amount, lines: unplaced.lines },
    givenBack,
    complete: !unplaced,
    checks: [
      {
        id: 'revenue',
        ties: placed.eq(total),
        differences: placed.eq(total)
          ? []
          : [
              `lines ${moneyToString(placed)} ≠ revenue ${moneyToString(
                total
              )}`,
            ],
        items: placed.eq(total)
          ? []
          : [{ shown: moneyToString(placed), worked: moneyToString(total) }],
      },
    ],
  };
}

/**
 * Task vn8 (Decree 252/2026 Art. 29(4)(b); the lead's L-1: each tax on
 * its own): the taxes given back that are more than 0 and `upTo` or less,
 * offset against the next period's tax, not refunded; null when none.
 */
export function smallTaxes(vat: Money, pit: Money | null, upTo: number) {
  const small = (m: Money | null) => !!m && m.isPositive() && !m.gt(upTo);
  const taxes = (
    [
      ['vat', vat],
      ['pit', pit],
    ] as const
  )
    .filter(([, m]) => small(m))
    .map(([k]) => k);
  return taxes.length ? taxes : null;
}

function addQuarter(key: string): ReturnPeriod | null {
  const y = Number(key.slice(0, 4));
  const q = Number(key.slice(6));
  return quarterPeriod(q === 4 ? `${y + 1}-Q1` : `${y}-Q${q + 1}`);
}
function addMonth(key: string): ReturnPeriod | null {
  const y = Number(key.slice(0, 4));
  const m = Number(key.slice(5));
  return parseMonth(
    m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  );
}

/* ------------------------------------------------------------------ */
/* The year's returns                                                  */
/* ------------------------------------------------------------------ */

/**
 * The returns a year needs so far (to today): the yearly notice at 1
 * billion or less, or 01/CNKD for each period from the crossing one; and
 * 01/BK-STK. Each with its due day and `when` (past; next: the earliest
 * due from today on; later). Pacioli doesn't know what was filed: it never says filed or late.
 */
export async function householdReturnsCalendar(
  fyo: Fyo,
  year: number,
  today?: string
) {
  await requireHousehold(fyo);
  requireTaxYear('year', `${year}-01-01`, `${year}-12-31`);
  const day = today ?? (await companyToday(fyo));
  if (`${year}-01-01` > day)
    throw fieldError('year', `${year} hasn't started (today is ${day}).`);
  const asOf = `${year}-12-31` < day ? `${year}-12-31` : day;
  const filing = await filingKind(fyo, year);
  const yearTax = await householdTax(fyo, `${year}-01-01`, asOf, 'year');
  const entries: {
    /** The page's `?return=`: the period's key, or "2026-bkstk". */
    key: string;
    form: HouseholdReturnForm;
    formWords: HouseholdWords;
    period: {
      kind: ReturnPeriodKind;
      key: string;
      from: string;
      to: string;
      words: HouseholdWords;
    };
    due: string;
    dueBasis: string;
    dueBasisWords: HouseholdWords;
    dueWords: HouseholdWords;
    when: 'past' | 'next' | 'later';
    accounts?: number;
    missing?: number;
  }[] = [];
  const add = (form: HouseholdReturnForm, p: ReturnPeriod, words = W.due) =>
    entries.push({
      key:
        form === '01/BK-STK'
          ? `${year}-bkstk`
          : form === '02/CNKD-TNCN-QTT'
          ? `${year}-qtt`
          : p.key,
      form,
      formWords: HOUSEHOLD_RETURN_FORM_WORDS[form],
      period: {
        kind: p.kind,
        key: p.key,
        from: p.from,
        to: p.to,
        words: periodWords(p),
      },
      due: p.due,
      dueBasis: p.dueBasis,
      dueBasisWords: basisWords(p.dueBasis),
      dueWords: fillReturnWords(words, {
        date: ddmmyyyy(p.due),
        basis: basisWords(p.dueBasis),
      }),
      when: p.due < day ? 'past' : 'later',
    });
  // verdict-v1 S2-1: 01/CNKD for each period from the first crossing that
  // has one (the year over at its end, or the day before it: as
  // householdReturn gives it), whatever the year end; the notice when the
  // year ends (so far) at 1 billion or less.
  const first = await firstCrossing(fyo, year, asOf);
  let firstDue: ReturnPeriod | null = null;
  if (first) {
    let p: ReturnPeriod | null = periodOfDay(first, filing.kind);
    while (p && p.from <= asOf) {
      const to = p.to < asOf ? p.to : asOf;
      const t = await householdTax(fyo, p.from, to, 'year');
      if (t.yearToDate.over || t.yearToDate.overBefore) {
        add('01/CNKD', p);
        firstDue ??= p;
      }
      p = filing.kind === 'month' ? addMonth(p.key) : addQuarter(p.key);
      if (p && Number(p.key.slice(0, 4)) !== year) break;
    }
  }
  if (!yearTax.yearToDate.over) add('01/TKN-CNKD', yearPeriod(year));
  firstDue ??= yearPeriod(year);
  // 01/BK-STK: households at 1 billion or less by 31/07/2026 (Circular 50
  // Art. 4(2)); otherwise with the year's first return (Circular 18 Art.
  // 4(1)(d)). Over by 31/07: the year passed 1 billion on or before it.
  const under = !(first && first <= HOUSEHOLD_RETURN_DUE.bkstkUnder.date);
  const bk: ReturnPeriod =
    under && year === 2026
      ? {
          ...yearPeriod(year),
          due: HOUSEHOLD_RETURN_DUE.bkstkUnder.date,
          dueBasis: HOUSEHOLD_RETURN_DUE.bkstkUnder.basis,
        }
      : {
          ...yearPeriod(year),
          due: firstDue.due,
          dueBasis: HOUSEHOLD_RETURN_DUE.bkstkFirst,
        };
  // Task vn12: Circular 18 Art. 4(1)(d) asks a household already trading for
  // it once, with 2026's first return; "the first return of the year" is a
  // new household's. So from 2027 one that traded before has the row only
  // while an account isn't recorded as notified, and the words say once.
  const bankList = await householdPaymentAccounts(fyo, day);
  const traded =
    year > 2026 &&
    (await revenueVouchers(fyo, '1900-01-01', `${year - 1}-12-31`)).length > 0;
  if (!traded || bankList.toNotify > 0)
    add(
      '01/BK-STK',
      bk,
      under && year === 2026 ? W.due : traded ? W.dueIfNotSent : W.dueWithFirst
    );
  // #136 (task hh4): the PIT settlement, for a year whose status on 31/12
  // is PIT on taxable income (as known today), by 31/03 of the next year.
  if (
    (await householdTaxStatusOn(fyo, `${year}-12-31`)).inForce?.status ===
    'taxableIncome'
  )
    add('02/CNKD-TNCN-QTT', {
      ...yearPeriod(year),
      due: `${year + 1}-03-31`,
      dueBasis: HOUSEHOLD_SETTLEMENT_FORM.dueBasis,
    });
  const bkEntry = entries.find((e) => e.form === '01/BK-STK');
  if (bkEntry) {
    bkEntry.accounts = bankList.rows.length;
    bkEntry.missing = bankList.rows.filter((r) => r.missing).length;
  }
  entries.sort(
    (a, b) => a.due.localeCompare(b.due) || a.form.localeCompare(b.form)
  );
  // The next one due (S3-1): the earliest due date from today on, every
  // return due that day. Nothing says filed or late.
  const nextDue = entries.find((e) => e.due >= day)?.due;
  for (const e of entries) if (e.due === nextDue) e.when = 'next';
  return {
    year,
    asOf,
    filing,
    over: yearTax.yearToDate.over,
    entries,
    preview: true as const,
    filed: false as const,
    sources: HOUSEHOLD_RETURN_SOURCES,
    note: 'Due dates only: Pacioli files nothing and doesn’t know what was filed.',
  };
}

/** The first day the year's revenue went over the threshold, to asOf. */
/** The day the year first passed 1 billion (to asOf), or null. */
async function firstCrossing(fyo: Fyo, year: number, asOf: string) {
  const tax = await householdTax(fyo, `${year}-01-01`, asOf, 'year');
  const threshold = fyo.pesa(tax.threshold.amount);
  let running = fyo.pesa(0);
  for (const v of await revenueVouchers(fyo, `${year}-01-01`, asOf)) {
    running = running.add(v.net);
    if (running.gt(threshold)) return v.date;
  }
  return tax.yearToDate.crossedOn;
}

/* ------------------------------------------------------------------ */
/* 01/BK-STK: the bank accounts and e-wallets                          */
/* ------------------------------------------------------------------ */

interface PaymentAccountRow {
  name: string;
  account: string;
  kind: 'bank' | 'eWallet';
  number: string;
  holder: string;
  institution: string;
  notifiedOn: string | null;
  closedOn: string | null;
  setBy: string;
  setAt: string;
  reason: string | null;
  toolCall: string | null;
}

const dateText = (v: unknown) =>
  v instanceof Date
    ? iso(v)
    : typeof v === 'string' && v
    ? v.slice(0, 10)
    : null;

async function paymentAccountRows(fyo: Fyo): Promise<PaymentAccountRow[]> {
  const raw = (await fyo.db.getAllRaw(HOUSEHOLD_PAYMENT_ACCOUNT, {
    fields: [
      'name',
      'account',
      'kind',
      'number',
      'holder',
      'institution',
      'notifiedOn',
      'closedOn',
      'setBy',
      'setAt',
      'reason',
      'toolCall',
    ],
  })) as Record<string, unknown>[];
  return raw
    .map((r) => ({
      name: String(r.name),
      account: String(r.account),
      kind: r.kind === 'eWallet' ? ('eWallet' as const) : ('bank' as const),
      number: String(r.number ?? ''),
      holder: String(r.holder ?? ''),
      institution: String(r.institution ?? ''),
      notifiedOn: dateText(r.notifiedOn),
      closedOn: dateText(r.closedOn),
      setBy: String(r.setBy ?? ''),
      setAt:
        r.setAt instanceof Date ? r.setAt.toISOString() : String(r.setAt ?? ''),
      reason: (r.reason as string) || null,
      toolCall: (r.toolCall as string) || null,
    }))
    .sort((a, b) => Number(a.name) - Number(b.name));
}

const sameDetails = (a: PaymentAccountRow, b: PaymentAccountRow) =>
  a.kind === b.kind &&
  a.number === b.number &&
  a.holder === b.holder &&
  a.institution === b.institution;

/**
 * [09] for an account's rows on a day (the rows set on or before it):
 * closed (closedOn on or before the day, or the ledger account disabled);
 * first notice (never notified); details changed (the latest details
 * differ from those last notified); otherwise notified on that day.
 */
export function paymentAccountStatus(
  rows: PaymentAccountRow[],
  disabled: boolean,
  day: string
): { status: BkstkStatus; notifiedOn: string | null } {
  const latest = rows[rows.length - 1];
  const notified = [...rows].reverse().find((r) => r.notifiedOn);
  if (disabled || (latest?.closedOn && latest.closedOn <= day))
    return { status: 'closed', notifiedOn: notified?.notifiedOn ?? null };
  if (!notified) return { status: 'first', notifiedOn: null };
  if (!sameDetails(latest, notified))
    return { status: 'changed', notifiedOn: notified.notifiedOn };
  return { status: 'notified', notifiedOn: notified.notifiedOn };
}

/**
 * 01/BK-STK on a day: each Bank-type ledger account (not a group; a
 * disabled one only once it has details), with its details as last set,
 * who set them and when, and [09]. `reveal`: the whole number (the owner's
 * page); otherwise its last four (agents, a viewer).
 */
export async function householdPaymentAccounts(
  fyo: Fyo,
  asOf?: string,
  reveal = false
) {
  await requireHousehold(fyo);
  const day = asOf ?? (await companyToday(fyo));
  const accounts = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'accountType', 'isGroup', 'disabled'],
      filters: { accountType: 'Bank' },
    })) as Record<string, unknown>[]
  )
    .filter((a) => !a.isGroup)
    .map((a) => ({ name: String(a.name), disabled: !!a.disabled }))
    .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  // verdict-v1 S4-3: the day a row was set, in the company's zone (setAt
  // is a UTC timestamp), so a row set late in the evening west of UTC
  // counts on its own day.
  const zone = (await companyTimeZone(fyo)).timeZone;
  const all = (await paymentAccountRows(fyo)).filter(
    (r) => dateIn(new Date(r.setAt), zone) <= day
  );
  const rows = accounts
    .map((a) => {
      const mine = all.filter((r) => r.account === a.name);
      if (a.disabled && !mine.length) return null;
      const latest = mine[mine.length - 1] ?? null;
      if (!latest)
        return {
          account: a.name,
          details: null,
          missing: true,
          status: 'first' as BkstkStatus,
          statusWords: BKSTK_STATUS_WORDS.first,
          notifiedOn: null,
          setBy: null,
          setAt: null,
          history: 0,
          words: fillReturnWords(W.bkstkMissing, { account: a.name }),
        };
      const st = paymentAccountStatus(mine, a.disabled, day);
      return {
        account: a.name,
        details: {
          kind: latest.kind,
          number: reveal ? latest.number : maskSecret(latest.number),
          holder: latest.holder,
          institution: latest.institution,
          closedOn: latest.closedOn,
        },
        missing: false,
        status: st.status,
        statusWords:
          st.status === 'notified'
            ? fillReturnWords(BKSTK_STATUS_WORDS.notified, {
                date: ddmmyyyy(st.notifiedOn!),
              })
            : BKSTK_STATUS_WORDS[st.status],
        notifiedOn: st.notifiedOn,
        setBy: latest.setBy,
        setAt: latest.setAt,
        history: mine.length,
        words: null,
      };
    })
    .filter(<T>(r: T | null): r is T => r !== null);
  return {
    form: '01/BK-STK' as HouseholdReturnForm,
    formWords: HOUSEHOLD_RETURN_FORM_WORDS['01/BK-STK'],
    asOf: day,
    rows,
    /** Rows the next 01/BK-STK carries: first notice, changed or closed. */
    toNotify: rows.filter((r) => r.status !== 'notified').length,
    complete: rows.every((r) => !r.missing),
    words: rows.length ? W.bkstk : W.bkstkNone,
    numbers: reveal ? 'whole' : 'lastFour',
    preview: true as const,
    sent: false as const,
    sources: {
      form: HOUSEHOLD_RETURN_SOURCES.bkstk,
      decree: HOUSEHOLD_RETURN_SOURCES.decree,
      // task hh6: both read on the Gazette's signed texts.
      kind: 'primary' as const,
      readOn: HOUSEHOLD_RETURN_SOURCES.readOn,
    },
    note: 'The details are what the agent recorded; notifiedOn is the owner’s own statement. Nothing is signed or sent.',
  };
}

export interface PaymentAccountInput {
  account: string;
  kind: 'bank' | 'eWallet';
  number: string;
  holder: string;
  institution: string;
  notifiedOn?: string | null;
  closedOn?: string | null;
}

/**
 * Record a Bank-type account's details for 01/BK-STK (a new row; the
 * history stays). Refused for an account that isn't a Bank ledger account
 * (or is a group), for empty details, for a company that is not a
 * household. Master data: nothing posts, nothing is sent.
 */
export async function setHouseholdPaymentAccount(
  fyo: Fyo,
  input: PaymentAccountInput,
  by: { agentId: string; reason: string; toolCall: string | null }
) {
  await requireHousehold(fyo);
  const acc =
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountType', 'isGroup', 'accountNumber'],
        filters: { name: input.account },
      })) as Record<string, unknown>[]
    )[0] ??
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountType', 'isGroup', 'accountNumber'],
        filters: { accountNumber: input.account },
      })) as Record<string, unknown>[]
    )[0];
  if (!acc)
    throw fieldError(
      'account',
      `No ledger account "${input.account}". Nothing was recorded.`,
      'NOT_FOUND'
    );
  if (acc.accountType !== 'Bank' || acc.isGroup)
    throw fieldError(
      'account',
      `"${String(acc.name)}" is not a bank ledger account (accountType ${String(
        acc.accountType || 'none'
      )}${
        acc.isGroup ? ', a group' : ''
      }): 01/BK-STK lists the Bank accounts. Nothing was recorded.`,
      'BUSINESS_RULE_VIOLATION',
      { reason: 'NOT_BANK_ACCOUNT' }
    );
  const clean = (k: 'number' | 'holder' | 'institution', max: number) => {
    const v = String(input[k] ?? '').trim();
    if (!v) throw fieldError(k, `${k} is empty. Nothing was recorded.`);
    if (v.length > max)
      throw fieldError(
        k,
        `${k} is longer than ${max} characters. Nothing was recorded.`
      );
    return v;
  };
  const number = clean('number', 64).replace(/\s+/g, '');
  const holder = clean('holder', 140);
  const institution = clean('institution', 140);
  if (input.notifiedOn && input.closedOn && input.closedOn < input.notifiedOn)
    throw fieldError(
      'closedOn',
      'closedOn is before notifiedOn. Nothing was recorded.'
    );
  const today = await companyToday(fyo);
  for (const f of ['notifiedOn', 'closedOn'] as const)
    if (input[f] && input[f]! > today)
      throw fieldError(
        f,
        `${f} ${String(
          input[f]
        )} is after today (${today}). Nothing was recorded.`
      );
  const doc = fyo.doc.getNewDoc(HOUSEHOLD_PAYMENT_ACCOUNT, {
    account: String(acc.name),
    kind: input.kind,
    number,
    holder,
    institution,
    notifiedOn: input.notifiedOn ?? null,
    closedOn: input.closedOn ?? null,
    setBy: by.agentId,
    setAt: new Date(),
    reason: by.reason,
    toolCall: by.toolCall,
  });
  await doc.sync();
  const list = await householdPaymentAccounts(fyo, today);
  const row = list.rows.find((r) => r.account === String(acc.name));
  if (!row)
    throw new AgentToolError(
      'EXECUTION_ERROR',
      'The row was saved but is not listed.'
    );
  return { saved: String(doc.name), account: row, toNotify: list.toNotify };
}

/* ------------------------------------------------------------------ */
/* The Household page's returns card                                   */
/* ------------------------------------------------------------------ */

/** "2026", "2026-Q3" or "2026-07" to the return's period argument. */
export function returnArg(key: string) {
  if (/^\d{4}$/.test(key)) return { year: Number(key) };
  if (/^\d{4}-Q[1-4]$/.test(key)) return { quarter: key };
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) return { month: key };
  return null;
}

const TABLE_YEARS = (() => {
  const out: number[] = [];
  const last = Number(HOUSEHOLD_TAX_CHECKED.through.slice(0, 4));
  for (let y = Number(HOUSEHOLD_TAX_CHECKED.from.slice(0, 4)); y <= last; y++)
    out.push(y);
  return out;
})();

const TABLE_ONLY: HouseholdWords = {
  en: 'Pacioli’s household tax table covers {years} only, so this card stays on {year}.',
  vi: 'Bảng thuế hộ kinh doanh của Pacioli chỉ có năm {years}, nên thẻ này vẫn hiển thị năm {year}.',
  pl: 'Tabela Pacioli dla gospodarstw obejmuje tylko rok {years}, więc ta karta zostaje przy roku {year}.',
};
const NOT_IN_TABLE: HouseholdWords = {
  en: '{year} isn’t in Pacioli’s household tax table, which covers {years} only. No return is worked out.',
  vi: 'Năm {year} không có trong bảng thuế hộ kinh doanh của Pacioli (chỉ có năm {years}). Chưa tính tờ khai.',
  pl: 'Roku {year} nie ma w tabeli Pacioli dla gospodarstw (tylko {years}). Nie policzono deklaracji.',
};

/**
 * The page's returns card (Product/UX hh3 ask 1): the year's list, one
 * return opened, and the bank list (the whole numbers for the owner only,
 * `reveal`, lead L-1).
 *
 * The year shown (S2-2) is the year of the next return due: of the table's
 * years up to today's, the earliest with a return due today or later, else
 * the latest. So in January 2027 it is still 2026 (its notice and Q4 are
 * due by 31/01), and after that, while 2027 isn't in the table, 2026 stays
 * with `tableOnly` said. The return opened: `asked` ("2026", "2026-Q3",
 * "2026-07" or "2026-bkstk": the bank list), or the next one due. An
 * `asked` that isn't one, hasn't started or is refused falls back to the
 * default, named in `askedIgnored` (never an error). One of another year
 * brings that year's list with it (task vn12: 2026's after 31/01/2027), and
 * `years` names the return each year opens on.
 */
export async function householdReturnsCard(
  fyo: Fyo,
  today: string,
  asked: string | undefined,
  reveal: boolean
) {
  const todayYear = Number(today.slice(0, 4));
  const bank = await householdPaymentAccounts(fyo, today, reveal);
  const years = TABLE_YEARS.filter((y) => y <= todayYear);
  const yearsWords = TABLE_YEARS.join(', ');
  const base = {
    tableYears: TABLE_YEARS,
    bank,
    reading: HOUSEHOLD_RETURN_READING,
  };
  if (!years.length)
    return {
      ...base,
      year: todayYear,
      years: [],
      tableOnly: null,
      calendar: null,
      openedKey: null,
      opened: null,
      settlement: null,
      askedIgnored: asked ?? null,
      refused: {
        reason: 'YEAR_NOT_IN_TABLE',
        year: todayYear,
        words: fillReturnWords(NOT_IN_TABLE, {
          year: String(todayYear),
          years: yearsWords,
        }),
      },
    };
  const calendars = new Map<
    number,
    Awaited<ReturnType<typeof householdReturnsCalendar>>
  >();
  const calendarOf = async (y: number) => {
    if (!calendars.has(y))
      calendars.set(y, await householdReturnsCalendar(fyo, y, today));
    return calendars.get(y)!;
  };
  let year = years[years.length - 1];
  for (const y of years)
    if ((await calendarOf(y)).entries.some((e) => e.due >= today)) {
      year = y;
      break;
    }
  const nextYear = year;
  let calendar = await calendarOf(year);
  const toYear = async (y: number) => {
    year = y;
    calendar = await calendarOf(y);
  };
  const yearAsked = Number((asked ?? '').slice(0, 4));
  const tableOnly = TABLE_YEARS.includes(todayYear)
    ? null
    : fillReturnWords(TABLE_ONLY, { years: yearsWords, year: String(year) });

  /** The return a year opens on: the next one due, else its last. */
  const firstOf = (c: typeof calendar) => {
    const returns = c.entries.filter((e) => e.form !== '01/BK-STK');
    return returns.find((e) => e.due >= today) ?? returns[returns.length - 1];
  };
  const fallback = firstOf(calendar)?.key ?? String(year);
  let settlement: HouseholdIncomeSettlement | null = null;
  const open = async (key: string) => {
    if (key === `${year}-bkstk`) return null;
    // #136 (task hh4): 02/CNKD-TNCN-QTT, opened on its own.
    if (key === `${year}-qtt`) {
      if (!calendar.entries.some((e) => e.key === key))
        throw fieldError('return', `"${key}" has no settlement.`);
      settlement = await householdIncomeSettlement(fyo, year, today);
      return null;
    }
    const arg = returnArg(key);
    if (!arg) throw fieldError('return', `"${key}" is not a period.`);
    return householdReturn(fyo, arg, today);
  };
  let openedKey = fallback;
  let askedIgnored: string | null = null;
  let opened: Awaited<ReturnType<typeof householdReturn>> | null = null;
  if (asked && asked !== fallback) {
    // A bank list of another year, a period not started or not in the
    // table: refused by `open`, so the default instead.
    const bankOfOther =
      /^\d{4}-(bkstk|qtt)$/.test(asked) && !years.includes(yearAsked);
    try {
      if (bankOfOther) throw fieldError('return', 'not this year');
      // Task vn12 (follow-up 3): the list follows the return asked for.
      if (years.includes(yearAsked)) await toYear(yearAsked);
      opened = await open(asked);
      openedKey = asked;
    } catch (e) {
      if (!(e instanceof AgentToolError)) throw e;
      askedIgnored = asked;
      await toYear(nextYear);
    }
  }
  if (openedKey === fallback) opened = await open(fallback);
  const yearChoice: { year: number; key: string }[] = [];
  for (const y of years) {
    const key = firstOf(await calendarOf(y))?.key;
    if (key) yearChoice.push({ year: y, key });
  }
  return {
    ...base,
    year,
    /** Each year with a return, and the one it opens on (a choice of two or more). */
    years: yearChoice,
    tableOnly: year === nextYear ? tableOnly : null,
    calendar,
    openedKey,
    opened,
    /** #136: 02/CNKD-TNCN-QTT when it is the one opened. */
    // (Set inside `open`, which TypeScript's narrowing doesn't follow.)
    settlement: settlement as HouseholdIncomeSettlement | null,
    askedIgnored,
    refused: null,
  };
}
