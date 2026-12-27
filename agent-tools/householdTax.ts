/**
 * Pacioli (#134, task hh2): a Vietnamese household business's VAT and PIT
 * as a % of revenue, as a preview (regional/vnHouseholdTax.ts has the
 * table and the reading).
 *
 * - **The owner's setup for a year** (HouseholdTaxSetup): each business
 *   line's sector group, and how the 1-billion allowance is spread over the
 *   groups. Only the owner sets it, an approver action (POST
 *   /api/approvals/settings `householdTaxSetup`), recorded as
 *   `set_household_tax_setup`. Each save adds a row; the year's latest is
 *   in force, the rows are its history. No agent tool sets it.
 * - **The figures** (`householdTax`): cumulative over the calendar year,
 *   so the quarter revenue passes 1 billion carries the year's VAT so far,
 *   and the allowance is used once a year. A period's tax is the year's
 *   tax to its last day less the year's tax to the day before it starts.
 *   Revenue with no sector group gets no figure (Circular 69 Art. 5(2) in
 *   words, the lead's L-c). Nothing is stored, posted or filed.
 */
import type { Fyo } from 'fyo';
import { Money } from 'pesa';
import { withDbTransaction } from 'models/dbTransaction';
import { companyToday } from 'models/companyTimeZone';
import { storedOrganizationType } from 'models/organizationType';
import { getCurrencyMinorUnit } from 'utils/currency';
import { HOUSEHOLD_THRESHOLDS } from 'regional/vnHousehold';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import {
  HOUSEHOLD_INCOME_READING,
  HOUSEHOLD_INCOME_SOURCES,
  HOUSEHOLD_INCOME_WORDS,
  HOUSEHOLD_PIT_REDUCTION,
  HOUSEHOLD_SECTOR_GROUPS,
  HOUSEHOLD_SECTOR_GROUP_ROWS,
  HOUSEHOLD_TAX_CHECKED,
  HOUSEHOLD_TAX_READING,
  HOUSEHOLD_TAX_SOURCES,
  HOUSEHOLD_TAX_WORDS,
  HOUSEHOLD_METHOD_LAW33,
  HOUSEHOLD_METHOD_TAKE_BACK,
  HOUSEHOLD_VAT_CUT,
  HouseholdSectorGroup,
  HouseholdSectorGroupRow,
  HouseholdWords,
  householdMethodLimitWords,
  householdMethodRule,
  householdAmountWords,
} from 'regional/vnHouseholdTax';
import {
  businessLineShares,
  NO_BUSINESS_LINE,
  revenueVouchers,
} from './books/revenue';
import { fieldError } from './errors';
import { companyCurrency } from './helpers';
import {
  householdTaxStatusCorrectable,
  householdTaxStatusOn,
  requireHousehold,
} from './household';
import {
  VAT_CUT_GROUPS,
  VatCutFigures,
  vatCutFigures,
  vatCutKindFor,
  vatCutPeriod,
  vatCutPeriodsOf,
  vatCutRows,
  vatPercentAfterCut,
} from './householdVatCut';
import {
  CutReturn,
  cutReturns,
  returnKey,
  SaleYear,
} from './householdCutReturns';
import {
  LEFTOVER_HOUSEHOLD_WORDS,
  leftoversInReport,
} from './leftoverDiscounts';
import { moneyToString } from './money';
import { recordApproverAction } from './selfApproval';

export const HOUSEHOLD_TAX_SETUP = 'HouseholdTaxSetup';

const ROW = new Map(HOUSEHOLD_SECTOR_GROUP_ROWS.map((r) => [r.key, r]));
export const sectorGroupRow = (g: HouseholdSectorGroup) => ROW.get(g)!;

/** The groups by PIT rate, highest first (the table's order on a tie). */
export const GROUPS_BY_PIT: readonly HouseholdSectorGroup[] = [
  ...HOUSEHOLD_SECTOR_GROUPS,
].sort(
  (a, b) => Number(ROW.get(b)!.pitPercent) - Number(ROW.get(a)!.pitPercent)
);

const fill = (w: HouseholdWords, vars: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(w).map(([k, v]) => [
      k,
      v.replace(/\{(\w+)\}/g, (_, x: string) => vars[x] ?? `{${x}}`),
    ])
  ) as HouseholdWords;

/* ------------------------------------------------------------------ */
/* The table's years                                                   */
/* ------------------------------------------------------------------ */

/** Refused (YEAR_NOT_IN_TABLE) unless every day is in the checked table. */
export function requireTaxYear(field: string, ...days: string[]): number {
  const checked = HOUSEHOLD_TAX_CHECKED;
  const out = days.find((d) => d < checked.from || d > checked.through);
  if (out) {
    const year = out.slice(0, 4);
    throw fieldError(
      field,
      `${year} is not in Pacioli's household tax table, which is checked from ${checked.from} through ${checked.through}; Pacioli refuses a year the table lacks. Nothing was worked out.`,
      'VALIDATION_ERROR',
      {
        reason: 'YEAR_NOT_IN_TABLE',
        checked,
        words: fill(HOUSEHOLD_TAX_WORDS.yearNotInTable, { year }),
      }
    );
  }
  return Number(days[0].slice(0, 4));
}

export function inTaxTable(...days: string[]): boolean {
  const c = HOUSEHOLD_TAX_CHECKED;
  return days.every((d) => d >= c.from && d <= c.through);
}

/* ------------------------------------------------------------------ */
/* The owner's setup                                                   */
/* ------------------------------------------------------------------ */

export interface HouseholdTaxSetupRow {
  year: number;
  lines: { businessLine: string; sectorGroup: HouseholdSectorGroup }[];
  /**
   * Product/UX hh2 S2-2: lowestTax, the highest PIT rate first, following
   * the revenue all year (no amounts); own, the owner's amounts.
   */
  allowanceMode: HouseholdAllowanceMode;
  allowances: { sectorGroup: HouseholdSectorGroup; amount: string }[];
  approverId: string;
  reason: string;
  actionId: string | null;
  /** The order it was recorded in (1, 2, …). */
  seq: number;
}

export const HOUSEHOLD_ALLOWANCE_MODES = ['lowestTax', 'own'] as const;
export type HouseholdAllowanceMode = typeof HOUSEHOLD_ALLOWANCE_MODES[number];

/** Every setup recorded for a year, in the order recorded. */
export async function householdTaxSetupHistory(
  fyo: Fyo,
  year: number
): Promise<HouseholdTaxSetupRow[]> {
  const names = (
    (await fyo.db.getAllRaw(HOUSEHOLD_TAX_SETUP, {
      fields: ['name'],
      filters: { year: String(year) },
    })) as { name: string }[]
  )
    .map((r) => String(r.name))
    .sort((a, b) => Number(a) - Number(b));
  const out: HouseholdTaxSetupRow[] = [];
  for (const name of names) {
    const doc = await fyo.doc.getDoc(HOUSEHOLD_TAX_SETUP, name);
    out.push({
      year: Number(doc.year),
      lines: ((doc.lines ?? []) as Record<string, unknown>[]).map((l) => ({
        businessLine: String(l.businessLine ?? ''),
        sectorGroup: l.sectorGroup as HouseholdSectorGroup,
      })),
      allowanceMode:
        (doc.allowanceMode as HouseholdAllowanceMode) || 'lowestTax',
      allowances: ((doc.allowances ?? []) as Record<string, unknown>[]).map(
        (a) => ({
          sectorGroup: a.sectorGroup as HouseholdSectorGroup,
          amount: moneyToString(a.amount as Money),
        })
      ),
      approverId: String(doc.approverId ?? ''),
      reason: String(doc.reason ?? ''),
      actionId: (doc.actionId as string) || null,
      seq: Number(name),
    });
  }
  return out;
}

/** The year's setup in force (the latest recorded), or null. */
export async function householdTaxSetupFor(
  fyo: Fyo,
  year: number
): Promise<HouseholdTaxSetupRow | null> {
  return (await householdTaxSetupHistory(fyo, year)).pop() ?? null;
}

type SetupKey = Pick<
  HouseholdTaxSetupRow,
  'lines' | 'allowances' | 'allowanceMode'
>;
const sameSetup = (a: SetupKey, b: SetupKey) => {
  const key = (s: SetupKey) =>
    JSON.stringify([
      s.allowanceMode,
      [...s.lines]
        .map((l) => [l.businessLine, l.sectorGroup])
        .sort((x, y) => x[0].localeCompare(y[0])),
      [...s.allowances]
        .map((x) => [x.sectorGroup, Number(x.amount)])
        .sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
    ]);
  return key(a) === key(b);
};

export async function setHouseholdTaxSetup(
  fyo: Fyo,
  input: {
    year: number;
    lines: { businessLine: string; sectorGroup: string }[];
    allowanceMode?: string | null;
    allowances?: { sectorGroup: string; amount: string }[] | null;
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  year: number;
  allowanceMode: HouseholdAllowanceMode;
  changed: boolean;
  actionId: string | null;
}> {
  await requireHousehold(fyo, 'Nothing was changed.');
  const year = Number(input.year);
  if (!Number.isInteger(year))
    throw fieldError(
      'householdTaxSetup.year',
      `"${input.year}" is not a year. Nothing was changed.`
    );
  requireTaxYear('householdTaxSetup.year', `${year}-01-01`);
  const isGroup = (g: string): g is HouseholdSectorGroup =>
    (HOUSEHOLD_SECTOR_GROUPS as readonly string[]).includes(g);
  const seen = new Set<string>();
  const lines = input.lines.map((l, i) => {
    const businessLine = String(l.businessLine ?? '').trim();
    const at = `householdTaxSetup.lines[${i}]`;
    if (!businessLine || businessLine === NO_BUSINESS_LINE)
      throw fieldError(
        `${at}.businessLine`,
        `A business line needs its name, as on the items (Item.businessLine); "${NO_BUSINESS_LINE}" is revenue with no line, which takes no group. Nothing was changed.`
      );
    if (seen.has(businessLine))
      throw fieldError(
        `${at}.businessLine`,
        `"${businessLine}" is named twice: a business line takes one sector group for the year. Nothing was changed.`
      );
    seen.add(businessLine);
    if (!isGroup(l.sectorGroup))
      throw fieldError(
        `${at}.sectorGroup`,
        `"${
          l.sectorGroup
        }" is not a sector group (${HOUSEHOLD_SECTOR_GROUPS.join(
          ', '
        )}). Nothing was changed.`
      );
    return { businessLine, sectorGroup: l.sectorGroup };
  });
  const used = new Set(lines.map((l) => l.sectorGroup));
  const limit = fyo.pesa(allowanceOn(`${year}-12-31`).amount);
  let total = fyo.pesa(0);
  const groupsSeen = new Set<string>();
  const allowances = (input.allowances ?? []).map((a, i) => {
    const at = `householdTaxSetup.allowances[${i}]`;
    if (!isGroup(a.sectorGroup))
      throw fieldError(
        `${at}.sectorGroup`,
        `"${
          a.sectorGroup
        }" is not a sector group (${HOUSEHOLD_SECTOR_GROUPS.join(
          ', '
        )}). Nothing was changed.`
      );
    if (!used.has(a.sectorGroup))
      throw fieldError(
        `${at}.sectorGroup`,
        `No business line is in the group "${a.sectorGroup}", so it takes no allowance. Nothing was changed.`
      );
    if (groupsSeen.has(a.sectorGroup))
      throw fieldError(
        `${at}.sectorGroup`,
        `The group "${a.sectorGroup}" is named twice. Nothing was changed.`
      );
    groupsSeen.add(a.sectorGroup);
    const amount = fyo.pesa(String(a.amount ?? ''));
    if (amount.isNegative() || !/^\d+(\.\d+)?$/.test(String(a.amount)))
      throw fieldError(
        `${at}.amount`,
        `"${a.amount}" is not an amount of đồng of 0 or more. Nothing was changed.`
      );
    total = total.add(amount);
    return { sectorGroup: a.sectorGroup, amount: moneyToString(amount) };
  });
  if (total.gt(limit))
    throw fieldError(
      'householdTaxSetup.allowances',
      `The allowances add up to ${moneyToString(
        total
      )}, more than ${moneyToString(
        limit
      )} đồng a year (Decree 68/2026 Art. 4(3)). Nothing was changed.`,
      'VALIDATION_ERROR',
      {
        reason: 'ALLOWANCE_OVER_LIMIT',
        words: fill(
          {
            en: 'The allowances add up to {total}, more than 1 billion đồng a year (Decree 68/2026 Art. 4(3)). Nothing was changed.',
            vi: 'Tổng mức trừ là {total}, vượt 01 tỷ đồng/năm (Nghị định 68/2026 Điều 4 khoản 3). Chưa thay đổi gì.',
            pl: 'Odliczenia sumują się do {total}, ponad 1 mld đồng rocznie (dekret 68/2026 art. 4 ust. 3). Niczego nie zmieniono.',
          },
          { total: moneyToString(total) }
        ),
      }
    );
  // Product/UX hh2 S2-2: the mode; with no mode given, own when amounts
  // are given, else lowestTax.
  const mode = input.allowanceMode ?? (allowances.length ? 'own' : 'lowestTax');
  if (!(HOUSEHOLD_ALLOWANCE_MODES as readonly string[]).includes(mode))
    throw fieldError(
      'householdTaxSetup.allowanceMode',
      `"${mode}" is not an allowance spread (lowestTax or own). Nothing was changed.`
    );
  const allowanceMode = mode as HouseholdAllowanceMode;
  if (allowanceMode === 'lowestTax' && allowances.length)
    throw fieldError(
      'householdTaxSetup.allowances',
      'The lowest-tax spread takes no amounts: it follows the revenue (highest PIT rate first). Give allowanceMode own with the amounts, or no amounts. Nothing was changed.'
    );
  if (allowanceMode === 'own' && !allowances.length)
    throw fieldError(
      'householdTaxSetup.allowances',
      'Your own spread needs the amounts per group. Nothing was changed.'
    );
  const inForce = await householdTaxSetupFor(fyo, year);
  if (inForce && sameSetup(inForce, { lines, allowances, allowanceMode }))
    return { year, allowanceMode, changed: false, actionId: null };
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_household_tax_setup',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: {
        year,
        lines,
        allowanceMode,
        allowances,
        before: inForce
          ? {
              lines: inForce.lines,
              allowanceMode: inForce.allowanceMode,
              allowances: inForce.allowances,
            }
          : null,
      },
    });
    const doc = fyo.doc.getNewDoc(HOUSEHOLD_TAX_SETUP, {
      year,
      allowanceMode,
      approverId: input.approverId,
      reason: input.reason,
      actionId: id,
    });
    for (const l of lines) await doc.append('lines', l);
    for (const a of allowances)
      await doc.append('allowances', {
        sectorGroup: a.sectorGroup,
        amount: fyo.pesa(a.amount),
      });
    await doc.sync();
    return id;
  });
  return { year, allowanceMode, changed: true, actionId };
}

/* ------------------------------------------------------------------ */
/* The figures: pure parts                                             */
/* ------------------------------------------------------------------ */

/** The threshold in force on a day: also the PIT allowance (Decree 141 Art. 1(1)). */
function allowanceOn(day: string) {
  const row = HOUSEHOLD_THRESHOLDS.filter(
    (r) => r.inForce && r.from <= day
  ).pop()!;
  return { amount: row.amount, basis: row.basis, basisWords: row.basisWords };
}

const max0 = (m: Money, zero: Money) => (m.isNegative() ? zero : m);
const minOf = (a: Money, b: Money) => (a.lt(b) ? a : b);

/**
 * The allowance used by each group, for the year's revenue by group so far
 * (Decree 68 Art. 4(3)): first as the owner chose (each group up to its
 * revenue), then what is left, highest PIT rate first, until it is used up
 * or every group's revenue is covered. Without a choice, all of it goes
 * highest PIT rate first (the lead's L-a).
 */
export function spreadAllowance(
  revenue: Map<HouseholdSectorGroup, Money>,
  allowance: Money,
  chosen: Map<HouseholdSectorGroup, Money> | null
): Map<HouseholdSectorGroup, Money> {
  const zero = allowance.mul(0);
  const used = new Map<HouseholdSectorGroup, Money>();
  let left = allowance;
  const take = (g: HouseholdSectorGroup, cap: Money) => {
    const room = max0(revenue.get(g) ?? zero, zero).sub(used.get(g) ?? zero);
    const t = max0(minOf(minOf(cap, room), left), zero);
    if (t.isZero()) return;
    used.set(g, (used.get(g) ?? zero).add(t));
    left = left.sub(t);
  };
  if (chosen)
    for (const g of HOUSEHOLD_SECTOR_GROUPS)
      if (chosen.has(g)) take(g, chosen.get(g)!);
  for (const g of GROUPS_BY_PIT) take(g, left);
  return used;
}

export interface TaxAt {
  over: boolean;
  allowance: Map<HouseholdSectorGroup, Money>;
  /** null: the group's VAT rate is unconfirmed. */
  vat: Map<HouseholdSectorGroup, Money | null>;
  pit: Map<HouseholdSectorGroup, Money>;
}

/** rate % of an amount, in the currency's minor unit (pesa's rounding, half to even, as money elsewhere). */
const pct = (m: Money, percent: string, decimals: number) =>
  m.mul(Number(percent)).div(100).clip(decimals);

/**
 * The year's tax to a day, from the year's revenue by group to that day and
 * its whole revenue (with what has no group): VAT on each group's revenue
 * once the whole is over the threshold, PIT on each group's revenue above
 * its share of the allowance.
 */
export function taxAt(
  revenue: Map<HouseholdSectorGroup, Money>,
  total: Money,
  threshold: Money,
  chosen: Map<HouseholdSectorGroup, Money> | null,
  decimals: number
): TaxAt {
  const zero = threshold.mul(0);
  const over = total.gt(threshold);
  const allowance = spreadAllowance(revenue, threshold, chosen);
  const vat = new Map<HouseholdSectorGroup, Money | null>();
  const pit = new Map<HouseholdSectorGroup, Money>();
  for (const [g, rev] of revenue) {
    const row = sectorGroupRow(g);
    vat.set(
      g,
      row.vatUnconfirmed
        ? null
        : over
        ? pct(rev, row.vatPercent, decimals)
        : zero
    );
    pit.set(
      g,
      pct(
        max0(rev.sub(allowance.get(g) ?? zero), zero),
        row.pitPercent,
        decimals
      )
    );
  }
  return { over, allowance, vat, pit };
}

/* ------------------------------------------------------------------ */
/* The figures for a period                                            */
/* ------------------------------------------------------------------ */

const dayBefore = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
};

/** The calendar quarter of a day: its first and last day, and its label. */
export function quarterOf(day: string) {
  const y = Number(day.slice(0, 4));
  const q = Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1;
  const from = `${y}-${String(q * 3 - 2).padStart(2, '0')}-01`;
  const end = new Date(Date.UTC(y, q * 3, 0)).toISOString().slice(0, 10);
  // Decree 68 Art. 8(3)(a): the last day of the next quarter's first month.
  const due = new Date(Date.UTC(y, q * 3 + 1, 0)).toISOString().slice(0, 10);
  return { quarter: `${y}-Q${q}`, from, to: end, due };
}

/** "2026-Q3" to its days, or null when it isn't one. */
export function parseQuarter(text: string) {
  const m = /^(\d{4})-Q([1-4])$/.exec(text);
  if (!m) return null;
  return quarterOf(`${m[1]}-${String(Number(m[2]) * 3).padStart(2, '0')}-01`);
}

const ddmmyyyy = (d: string) =>
  `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** A quarter key ("2026-Q3") in each language, for the notes. */
const quarterWords = (key: string): HouseholdWords => {
  const [y, q] = [key.slice(0, 4), key.slice(6)];
  return { en: `Q${q} ${y}`, vi: `quý ${q}/${y}`, pl: `${q} kw. ${y}` };
};
const spanWords = (from: string, to: string): HouseholdWords => {
  const pl = (d: string) => ddmmyyyy(d).replace(/\//g, '.');
  return {
    en: `${ddmmyyyy(from)}–${ddmmyyyy(to)}`,
    vi: `${ddmmyyyy(from)}–${ddmmyyyy(to)}`,
    pl: `${pl(from)}–${pl(to)}`,
  };
};
/** "1.234.567" for the words (vi grouping; the page formats its own). */
/** "2026-Q4" or "2026-12" in words. */
export const vatCutPeriodWords = (key: string): HouseholdWords => {
  if (key.includes('Q')) return quarterWords(key);
  const [y, m] = key.split('-');
  return { en: `${m}/${y}`, vi: `tháng ${m}/${y}`, pl: `${m}/${y}` };
};
export const listWords = (xs: HouseholdWords[], by = ', '): HouseholdWords => ({
  en: xs.map((x) => x.en).join(by),
  vi: xs.map((x) => x.vi).join(by),
  pl: xs.map((x) => x.pl).join(by),
});

export const amountText = (m: Money) => householdAmountWords(moneyToString(m));

export interface HouseholdTaxNoteView {
  key: HouseholdTaxNote;
  words: HouseholdWords;
  /** Issue 388: the sales that `leftoverDiscounts` is about. */
  invoices?: string[];
}

export type HouseholdTaxNote =
  // #136 (task hh4): the income method's provisional PIT, ND398's 30 %.
  | 'provisionalOnIncome'
  | 'underOnIncome'
  | 'reduction398'
  | 'reductionLost'
  | 'reductionNone10bn'
  | 'mustSwitch'
  | 'noGroup'
  | 'noLine'
  | 'lowestTaxChosen'
  | 'defaultSpread'
  | 'chosenSpread'
  | 'under'
  | 'catchUp'
  | 'backUnder'
  | 'allowanceMoved'
  | 'overLimit'
  // Task vn12 (#188, #189): 2027's method limit, the VAT cut.
  | 'methodUnsure'
  | 'methodTakeBack'
  | 'lastYearOver'
  | 'vatCut'
  | 'vatCutEntered'
  | 'vatCutEnteredBack'
  | 'vatCutMissing'
  | 'vatCutDropped'
  | 'vatCutPartDates'
  | 'vatCutOtherKind'
  // Issue 188: goods back after the period of their sale.
  | 'cutReturned'
  | 'cutReturnMayBeLow'
  | 'cutReturnNoSale'
  | 'cutReturn2025'
  | 'returnOfYearWithoutVat'
  | 'returnsKeepUnder'
  | 'mealsExempt'
  // Issue 388.
  | 'leftoverDiscounts'
  | 'pitOnIncome'
  | 'notSubject';

type CutBase = Omit<
  Parameters<typeof vatCutFigures>[1],
  'fromDate' | 'over' | 'overBefore'
>;

/** Issue 188: a year's entered amounts that fit the books, over or not. */
const fittingLines = (fyo: Fyo, base: CutBase) =>
  vatCutFigures(fyo, {
    ...base,
    fromDate: `${base.year}-01-01`,
    over: true,
    overBefore: false,
  }).lines;

/** A year before, for goods of it that come back; null: not in the table. */
async function saleYear(
  fyo: Fyo,
  year: number,
  threshold: Money,
  decimals: number
): Promise<SaleYear | null> {
  const [from, to] = [`${year}-01-01`, `${year}-12-31`];
  if (!inTaxTable(from, to)) return null;
  const vouchers = await revenueVouchers(fyo, from, to);
  const shares = await businessLineShares(fyo, vouchers);
  const groupOf = new Map(
    ((await householdTaxSetupFor(fyo, year))?.lines ?? []).map((l) => [
      l.businessLine,
      l.sectorGroup,
    ])
  );
  const sum = (of: { net: Money }[]) =>
    of.reduce((n, v) => n.add(v.net), fyo.pesa(0));
  const kind = vatCutKindFor(
    sum(await revenueVouchers(fyo, `${year - 1}-01-01`, `${year - 1}-12-31`))
  );
  return {
    over: sum(vouchers).gt(threshold),
    kind,
    lines:
      from > HOUSEHOLD_VAT_CUT.through
        ? []
        : fittingLines(fyo, {
            rows: await vatCutRows(fyo, year),
            kind,
            year,
            toDate: to,
            today: to,
            parts: vouchers.flatMap((v) =>
              (shares.get(v) ?? []).map((x) => ({
                date: v.date,
                group: groupOf.get(x.line) ?? null,
                net: x.net,
              }))
            ),
            decimals,
          }),
    groupOf,
  };
}

/**
 * The household's VAT and PIT for fromDate..toDate (both in the table's
 * year), as a preview. Refused for a year outside the table, and for a
 * company that is not a household.
 */
export async function householdTax(
  fyo: Fyo,
  fromDate: string,
  toDate: string,
  field = 'fromDate',
  /** The company's day (default: today in its zone). */
  today?: string,
  /**
   * Task vn12 (#112): the figures by this PIT method whatever the status
   * says (householdTaxMethods.ts); default: the status's.
   */
  method?: 'revenue' | 'taxableIncome'
) {
  await requireHousehold(fyo);
  if (fromDate > toDate)
    throw fieldError(
      field,
      `fromDate ${fromDate} is after toDate ${toDate}. Nothing was worked out.`
    );
  const year = requireTaxYear(field, fromDate, toDate);
  if (Number(toDate.slice(0, 4)) !== year)
    throw fieldError(
      field,
      `${fromDate}..${toDate} spans two years; the household's tax is worked out within one calendar year. Nothing was worked out.`
    );
  const yearStart = `${year}-01-01`;
  const decimals = getCurrencyMinorUnit(companyCurrency(fyo))?.decimals ?? 0;
  const zero = fyo.pesa(0);
  const money = (m: Money) => moneyToString(m);
  const limit = allowanceOn(toDate);
  const threshold = fyo.pesa(limit.amount);

  const setup = await householdTaxSetupFor(fyo, year);
  const groupOf = new Map(
    (setup?.lines ?? []).map((l) => [l.businessLine, l.sectorGroup])
  );
  const chosen =
    setup?.allowanceMode === 'own' && setup.allowances.length
      ? new Map(
          setup.allowances.map((a) => [a.sectorGroup, fyo.pesa(a.amount)])
        )
      : null;

  const vouchers = await revenueVouchers(fyo, yearStart, toDate);
  const shares = await businessLineShares(fyo, vouchers);
  // Each share with its day and group (null: no group).
  const parts: {
    date: string;
    line: string;
    group: HouseholdSectorGroup | null;
    net: Money;
    /** Its voucher (householdCutReturns.ts). */
    key: string;
  }[] = [];
  for (const v of vouchers)
    for (const s of shares.get(v) ?? [])
      parts.push({
        key: returnKey(v),
        date: v.date,
        line: s.line,
        group: groupOf.get(s.line) ?? null,
        net: s.net,
      });

  const cut = (through: string | null, of = parts) => {
    const byGroup = new Map<HouseholdSectorGroup, Money>();
    const byLine = new Map<string, Money>();
    let total = zero;
    if (through)
      for (const p of of) {
        if (p.date > through) continue;
        total = total.add(p.net);
        if (p.group)
          byGroup.set(p.group, (byGroup.get(p.group) ?? zero).add(p.net));
        else byLine.set(p.line, (byLine.get(p.line) ?? zero).add(p.net));
      }
    return { byGroup, byLine, total };
  };
  const before = cut(fromDate > yearStart ? dayBefore(fromDate) : null);
  const end = cut(toDate);
  const A = taxAt(end.byGroup, end.total, threshold, chosen, decimals);
  const B = taxAt(before.byGroup, before.total, threshold, chosen, decimals);

  const { inForce } = await householdTaxStatusOn(fyo, toDate);
  const status = inForce?.status ?? null;
  const pitOnRevenue = method
    ? method === 'revenue'
    : status !== 'taxableIncome';

  // hh2 FU 8 (task hh3): the last day the year's revenue went from 1 bn
  // or less to over it, up to toDate. A year that crosses, goes back under
  // after a return and crosses again keys on the later crossing.
  // #136 (task hh4): the same for ND398's 10 billion, to toDate.
  const reductionLimit = fyo.pesa(HOUSEHOLD_PIT_REDUCTION.revenueLimit);
  let crossedOn: string | null = null;
  let lostOn: string | null = null;
  let running = zero;
  for (const v of vouchers) {
    const wasOver = running.gt(threshold);
    const wasOverLimit = running.gt(reductionLimit);
    running = running.add(v.net);
    if (!wasOver && running.gt(threshold)) crossedOn = v.date;
    if (!wasOverLimit && running.gt(reductionLimit)) lostOn = v.date;
  }

  // #136 (task hh4, the lead's L-2): under the income method the
  // provisional PIT is each group's PIT rate on revenue × its revenue, no
  // allowance, once the year is over 1 billion; cumulative as VAT, so the
  // crossing period carries the year from 1 January.
  const provisional = (t: TaxAt, byGroup: Map<HouseholdSectorGroup, Money>) =>
    new Map(
      [...byGroup].map(([g, rev]) => [
        g,
        t.over ? pct(rev, sectorGroupRow(g).pitPercent, decimals) : zero,
      ])
    );
  const pitA = pitOnRevenue ? A.pit : provisional(A, end.byGroup);
  const pitB = pitOnRevenue ? B.pit : provisional(B, before.byGroup);

  // Last year's revenue: the method for this year (#136), and whether the
  // household files by quarter or by month.
  let lastYear = zero;
  for (const v of await revenueVouchers(
    fyo,
    `${year - 1}-01-01`,
    `${year - 1}-12-31`
  ))
    lastYear = lastYear.add(v.net);

  // Task vn12 (#188): the temporary cut, for the revenue the owner entered.
  const cutYear = fromDate <= HOUSEHOLD_VAT_CUT.through;
  const cutRows = cutYear
    ? await vatCutRows(fyo, year)
    : new Map<string, never>();
  const cutBase = {
    rows: cutRows,
    kind: vatCutKindFor(lastYear),
    year,
    toDate,
    today: today ?? (await companyToday(fyo)),
    parts,
    decimals,
  };
  const vatCut: VatCutFigures | null = cutYear
    ? vatCutFigures(fyo, {
        ...cutBase,
        fromDate,
        over: A.over,
        overBefore: B.over,
      })
    : null;

  // Issue 188: goods that came back after the period of their sale.
  const back = await cutReturns(fyo, {
    year,
    vouchers,
    shares,
    groupOf,
    rows: cutRows,
    decimals,
    percentOf: (g) => sectorGroupRow(g).vatPercent,
    soldIn: (y) =>
      y === year
        ? Promise.resolve({
            over: A.over,
            kind: cutBase.kind,
            lines: cutYear ? fittingLines(fyo, cutBase) : [],
            groupOf,
          })
        : saleYear(fyo, y, threshold, decimals),
  });
  // It follows the VAT, as the cut does: nothing while the year is at 1
  // billion or less, and the period that passes it takes the earlier ones.
  const counts = (r: { date: string }) => r.date >= fromDate || !B.over;
  const addedOf = (g?: HouseholdSectorGroup) => {
    const upTo = (day: string | null) =>
      back.added.reduce(
        (n, r) =>
          day && r.date <= day && (!g || r.group === g) ? n.add(r.amount) : n,
        zero
      );
    return (A.over ? upTo(toDate) : zero).sub(
      B.over ? upTo(dayBefore(fromDate)) : zero
    );
  };
  const addedBack = addedOf();

  const groups = HOUSEHOLD_SECTOR_GROUPS.filter(
    (g) => end.byGroup.has(g) || before.byGroup.has(g)
  ).map((g) => {
    const row: HouseholdSectorGroupRow = sectorGroupRow(g);
    const revenue = (end.byGroup.get(g) ?? zero).sub(
      before.byGroup.get(g) ?? zero
    );
    const vatA = A.vat.get(g);
    const vatB = B.vat.get(g) ?? zero;
    const vatFull = vatA === null || vatA === undefined ? null : vatA.sub(vatB);
    const cutHere = vatCut?.byGroup.get(g) ?? zero;
    const added = addedOf(g);
    const vat = vatFull === null ? null : vatFull.sub(cutHere).add(added);
    const pit = (pitA.get(g) ?? zero).sub(pitB.get(g) ?? zero);
    return {
      group: g,
      words: row.words,
      vatPercent: row.vatPercent,
      pitPercent: row.pitPercent,
      vatBasis: row.vatBasis,
      pitBasis: row.pitBasis,
      ...(row.reading ? { reading: row.reading } : {}),
      ...(row.vatUnconfirmed ? { vatUnconfirmed: row.vatUnconfirmed } : {}),
      businessLines: [...groupOf]
        .filter(([, x]) => x === g)
        .map(([line]) => line)
        .sort((a, b) => a.localeCompare(b, 'vi')),
      revenue: money(revenue),
      revenueYearToDate: money(end.byGroup.get(g) ?? zero),
      allowanceUsed: money(A.allowance.get(g) ?? zero),
      /** #135: the allowance the group had used the day before fromDate. */
      allowanceUsedBefore: money(B.allowance.get(g) ?? zero),
      /** After the cut the owner entered, if any (#188). */
      vat: vat === null ? null : money(vat),
      ...(vatFull !== null && !cutHere.isZero()
        ? { vatFull: money(vatFull), vatCut: money(cutHere) }
        : {}),
      ...(vatFull !== null && !added.isZero()
        ? { vatFull: money(vatFull), vatCutBack: money(added) }
        : {}),
      pit: money(pit),
    };
  });
  // Product/UX hh2 S2-3: a named line with no group (the owner's form)
  // apart from revenue with no business line (the agent's, on the items).
  const lineRevenue = (line: string) => ({
    revenue: money(
      (end.byLine.get(line) ?? zero).sub(before.byLine.get(line) ?? zero)
    ),
    revenueYearToDate: money(end.byLine.get(line) ?? zero),
  });
  const noLine = end.byLine.has(NO_BUSINESS_LINE)
    ? lineRevenue(NO_BUSINESS_LINE)
    : null;
  const unassigned = [...end.byLine.keys()]
    .filter((line) => line !== NO_BUSINESS_LINE)
    .map((line) => ({
      businessLine: line,
      ...lineRevenue(line),
    }))
    .filter((u) => Number(u.revenueYearToDate) !== 0)
    .sort((a, b) => a.businessLine.localeCompare(b.businessLine, 'vi'));
  const hasNoLine = !!noLine && Number(noLine.revenueYearToDate) !== 0;

  let vatTotal = zero;
  let pitTotal = zero;
  for (const g of groups) {
    if (g.vat !== null) vatTotal = vatTotal.add(fyo.pesa(g.vat));
    pitTotal = pitTotal.add(fyo.pesa(g.pit));
  }
  // #136 (task hh4, the lead's L-5): Decree 398/2026's 30 % off the PIT,
  // both methods, tax years 2026–2027, while the year's revenue is 10
  // billion or less; cumulative as the tax, so the period the year passes
  // 10 billion pays back the reductions taken (a negative reduction).
  const R = HOUSEHOLD_PIT_REDUCTION;
  const reductionYear = year >= R.fromYear && year <= R.throughYear;
  const sumOf = (m: Map<HouseholdSectorGroup, Money>) =>
    [...m.values()].reduce((a, x) => a.add(x), zero);
  const reductionAt = (pit: Money, total: Money) =>
    reductionYear && !total.gt(reductionLimit)
      ? pct(pit, R.percent, decimals)
      : zero;
  const reducedA = reductionAt(sumOf(pitA), end.total);
  const reducedB = reductionAt(sumOf(pitB), before.total);
  const reductionAmount = reducedA.sub(reducedB);
  const lostInPeriod =
    reductionYear &&
    end.total.gt(reductionLimit) &&
    !before.total.gt(reductionLimit);
  const reduction = reductionYear
    ? {
        percent: R.percent,
        basis: R.basis,
        revenueLimit: money(reductionLimit),
        /** False once the year's revenue to toDate is over 10 billion. */
        applies: !end.total.gt(reductionLimit),
        /** The period's reduction; negative when earlier ones are paid back. */
        amount: money(reductionAmount),
        /** The PIT after it. */
        net: money(pitTotal.sub(reductionAmount)),
        /** Only in the period the year passes 10 billion: form 03's figure. */
        payBack: lostInPeriod ? money(reducedB) : null,
        /** The day the year's revenue passed 10 billion (to toDate). */
        lostOn: end.total.gt(reductionLimit) ? lostOn : null,
        sources: {
          reduction: HOUSEHOLD_INCOME_SOURCES.reduction,
          resolution: HOUSEHOLD_INCOME_SOURCES.resolution,
        },
      }
    : null;

  // #136 (task hh4, the lead's L-4): last year over the limit and still
  // PIT on revenue: this year it must be on taxable income. Task vn12
  // (#189): the limit is the year's own, and between 2027's two limits
  // nothing is a must.
  const mustSwitch =
    status === 'revenuePercent' &&
    householdMethodRule(year, lastYear.float) === 'income';
  const vatComplete =
    !unassigned.length &&
    !hasNoLine &&
    !groups.some((g) => g.vat === null && Number(g.revenueYearToDate) !== 0);

  const notes: HouseholdTaxNoteView[] = [];
  const note = (
    key: HouseholdTaxNote,
    vars: Record<string, string | HouseholdWords> = {}
  ) =>
    notes.push({
      key,
      words: fillReturnWords(
        key in HOUSEHOLD_INCOME_WORDS
          ? HOUSEHOLD_INCOME_WORDS[key as keyof typeof HOUSEHOLD_INCOME_WORDS]
          : HOUSEHOLD_TAX_WORDS[key as keyof typeof HOUSEHOLD_TAX_WORDS],
        vars
      ),
    });
  if (unassigned.length)
    note('noGroup', {
      year: String(year),
      lines: unassigned
        .map((u) => `"${u.businessLine}" ${u.revenueYearToDate}`)
        .join(', '),
    });
  if (hasNoLine) note('noLine', { amount: noLine!.revenueYearToDate });
  const under = !A.over && !B.over;
  // The period the year passes 1 bn (not over the day before it, over at
  // its end) carries the year's earlier revenue (hh2 FU 8: not keyed on
  // the year's first crossing).
  const catchUp = A.over && !B.over && before.total.gt(zero);
  const backUnder = B.over && !A.over;
  if (under) note('under');
  // Task vn12: Decree 68 Art. 8(1)(b), by the owner's own estimate.
  // Said in the first quarter of 2027 on: its return is the one in question.
  if (
    under &&
    year >= HOUSEHOLD_METHOD_LAW33.fromYear &&
    fromDate <= `${year}-03-31` &&
    lastYear.gt(threshold)
  )
    note('lastYearOver', { date: ddmmyyyy(quarterOf(`${year}-03-31`).due) });
  if (under && !pitOnRevenue) note('underOnIncome');
  if (catchUp) note('catchUp', { date: ddmmyyyy(crossedOn!) });
  if (backUnder) note('backUnder');
  if (pitOnRevenue && (A.over || B.over))
    note(
      !setup
        ? 'defaultSpread'
        : setup.allowanceMode === 'own'
        ? 'chosenSpread'
        : 'lowestTaxChosen'
    );
  // Verifier hh2 v1 S3: a group whose share of the allowance shrank in
  // the period (another group's revenue took it) owes PIT on its earlier
  // revenue; said, as the period shows it with little or no revenue.
  if (pitOnRevenue && A.over) {
    const moved = groups.filter(
      (g) =>
        g.pit !== null &&
        fyo.pesa(g.pit).gt(zero) &&
        (A.allowance.get(g.group) ?? zero).lt(B.allowance.get(g.group) ?? zero)
    );
    if (moved.length)
      notes.push({
        key: 'allowanceMoved',
        words: Object.fromEntries(
          (['en', 'vi', 'pl'] as const).map((l) => [
            l,
            HOUSEHOLD_TAX_WORDS.allowanceMoved[l].replace(
              '{groups}',
              moved.map((g) => `“${g.words[l]}”`).join(', ')
            ),
          ])
        ) as HouseholdWords,
      });
  }
  const q = quarterOf(toDate);
  const isQuarter = q.from === fromDate && q.to === toDate;
  if (!pitOnRevenue && !under)
    note('provisionalOnIncome', {
      period: isQuarter ? quarterWords(q.quarter) : spanWords(fromDate, toDate),
      date: ddmmyyyy(`${year + 1}-03-31`),
    });
  if (status === 'notSubject' && A.over) note('notSubject');
  const overLimit =
    pitOnRevenue && householdMethodRule(year + 1, end.total.float) === 'income';
  // Task vn12 (#189): the year whose method is unsure, this one or the next.
  const unsureFor =
    householdMethodRule(year, lastYear.float) === 'unsure'
      ? year
      : householdMethodRule(year + 1, end.total.float) === 'unsure'
      ? year + 1
      : null;
  // A change made on Pacioli's advice, while it can still be taken back.
  const latest = await householdTaxStatusCorrectable(fyo, undefined, today);
  const takeBack =
    unsureFor === HOUSEHOLD_METHOD_LAW33.fromYear &&
    latest?.status === 'taxableIncome' &&
    latest.until &&
    // Not when the correction would be refused (an earlier run's lock).
    latest.to.includes('revenuePercent')
      ? latest
      : null;
  const methodUnsure =
    !mustSwitch && unsureFor !== null && (pitOnRevenue || !!takeBack);
  // Product/UX hh4 Q4: one notice; mustSwitch replaces overLimit.
  if (mustSwitch) note('mustSwitch', householdMethodLimitWords(year));
  else if (overLimit) note('overLimit', householdMethodLimitWords(year + 1));
  if (methodUnsure)
    note('methodUnsure', {
      year: String(unsureFor - 1),
      next: String(unsureFor),
    });
  if (takeBack)
    note('methodTakeBack', {
      day: ddmmyyyy(takeBack.effectiveFrom),
      until: ddmmyyyy(HOUSEHOLD_METHOD_TAKE_BACK.through),
    });
  // Task vn12 (#188): the figure is at the full rate; no cut after 2026.
  // Once the owner entered some, what that took off instead.
  const fullVat = vatTotal.add(vatCut?.total ?? zero).sub(addedBack);
  if (vatCut && !vatCut.total.isZero())
    note(vatCut.total.isNegative() ? 'vatCutEnteredBack' : 'vatCutEntered', {
      amount: amountText(vatCut.total.abs()),
      full: amountText(fullVat.abs()),
      // Both given back or both owed: then it is added to what is said.
      plusBack:
        !addedBack.isZero() &&
        addedBack.isNegative() === vatCut.total.isNegative()
          ? fillReturnWords(HOUSEHOLD_TAX_WORDS.plusBack, {
              back: amountText(addedBack.abs()),
            })
          : '',
    });
  if (vatCut?.dropped.length) {
    const sum = vatCut.dropped.reduce((a, l) => a.add(fyo.pesa(l.cut)), zero);
    note('vatCutDropped', {
      amount: amountText(sum),
      list: listWords(
        vatCut.dropped.map((l) =>
          fillReturnWords(HOUSEHOLD_TAX_WORDS.vatCutDroppedLine, {
            group: sectorGroupRow(l.group).words,
            period: vatCutPeriodWords(l.period),
            entered: amountText(fyo.pesa(l.entered)),
            revenue: amountText(fyo.pesa(l.revenue)),
          })
        ),
        '; '
      ),
    });
  }
  if (vatCut?.lines.length && vatCut.missing.length)
    note('vatCutMissing', {
      periods: listWords(vatCut.missing.map(vatCutPeriodWords)),
    });
  if (vatCut?.partDates.length && !vatTotal.isZero())
    note('vatCutPartDates', {
      periods: listWords(vatCut.partDates.map(vatCutPeriodWords)),
    });
  if (vatCut?.otherKind.length)
    note('vatCutOtherKind', {
      periods: listWords(vatCut.otherKind.map(vatCutPeriodWords)),
      kind: HOUSEHOLD_TAX_WORDS[
        vatCut.kind === 'month' ? 'vatCutByMonth' : 'vatCutByQuarter'
      ],
    });
  // Issue 188: what came back later than the period of its sale.
  const names = (rows: { name: string }[]) =>
    [...new Set(rows.map((r) => r.name))].join(', ');
  const sum = (rows: CutReturn[]) =>
    rows.reduce((n, r) => n.add(r.amount), zero);
  if (A.over) {
    const added = back.added.filter(counts);
    if (added.length)
      note('cutReturned', {
        documents: names(added),
        amount: amountText(sum(added)),
      });
    const low = back.mayBeLow.filter(counts);
    if (low.length)
      note('cutReturnMayBeLow', {
        documents: names(low),
        amount: amountText(sum(low)),
      });
    const unsaid = back.noSale.filter(counts);
    if (unsaid.length) note('cutReturnNoSale', { documents: names(unsaid) });
    const of2025 = back.sold2025.filter(counts);
    if (of2025.length) note('cutReturn2025', { documents: names(of2025) });
  }
  // The year without the returns of some of its credit notes.
  const without = (gone: (key: string) => boolean) => {
    const rest = parts.filter((p) => !gone(p.key));
    const at = (day: string | null) => {
      const c = cut(day, rest);
      const t = taxAt(c.byGroup, c.total, threshold, chosen, decimals);
      let vat = zero;
      for (const v of t.vat.values()) if (v) vat = vat.add(v);
      return {
        total: c.total,
        over: t.over,
        vat,
        pit: sumOf(pitOnRevenue ? t.pit : provisional(t, c.byGroup)),
      };
    };
    return {
      end: at(toDate),
      before: at(fromDate > yearStart ? dayBefore(fromDate) : null),
    };
  };
  const pitPart = (key: 'andPit' | 'andPitDue', pit: Money) =>
    pit.isPositive()
      ? fillReturnWords(HOUSEHOLD_TAX_WORDS[key], { pit: amountText(pit) })
      : '';
  if (A.over)
    for (const from of [...back.notOver].sort()) {
      const theirs = (key: string) => back.earlier.get(key) === from;
      const docs = vouchers.filter((v) => theirs(returnKey(v)) && counts(v));
      if (!docs.length) continue;
      const w = without(theirs);
      const vat = w.end.vat
        .sub(w.before.vat)
        .sub(fullVat)
        .sub(
          sum(
            back.added.filter(
              (r) =>
                counts(r) &&
                theirs(returnKey({ date: r.date, referenceName: r.name }))
            )
          )
        );
      const pit = w.end.pit.sub(w.before.pit).sub(pitTotal);
      if (vat.isPositive() || pit.isPositive())
        note('returnOfYearWithoutVat', {
          year: String(from),
          documents: names(docs.map((v) => ({ name: v.referenceName }))),
          vat: amountText(vat),
          andPit: pitPart('andPit', pit),
        });
    }
  else if (back.earlier.size) {
    // They alone keep the year at 1 billion or less.
    const { end: w } = without((key) => back.earlier.has(key));
    if (w.over)
      note('returnsKeepUnder', {
        documents: names(
          vouchers
            .filter((v) => back.earlier.has(returnKey(v)))
            .map((v) => ({ name: v.referenceName }))
        ),
        revenue: amountText(w.total),
        vat: amountText(w.vat),
        andPit: pitPart('andPitDue', w.pit),
      });
  }
  if (vatCut && vatCut.total.isZero() && !vatTotal.isZero())
    notes.push({
      key: 'vatCut',
      words: vatTotal.isNegative()
        ? HOUSEHOLD_TAX_WORDS.vatCutBack
        : HOUSEHOLD_TAX_WORDS.vatCut,
    });
  // Law 33/2026 Art. 3(1): meals are in the production and food group.
  if (
    year >= HOUSEHOLD_METHOD_LAW33.fromYear &&
    groups.some(
      (g) => g.group === 'production' && g.pit !== null && Number(g.pit) !== 0
    )
  )
    note('mealsExempt');
  // The tax is worked out from the year's revenue so far.
  const leftover = await leftoversInReport(
    fyo,
    { fromDate: yearStart, toDate },
    ['SalesInvoice'],
    'inTaxReports'
  );
  if (leftover.length)
    notes.push({
      key: 'leftoverDiscounts',
      words: LEFTOVER_HOUSEHOLD_WORDS,
      invoices: leftover,
    });
  if (reduction && !pitTotal.isZero()) {
    if (lostInPeriod)
      note('reductionLost', {
        date: ddmmyyyy(lostOn!),
        amount: amountText(reducedB),
      });
    else if (!reduction.applies)
      note('reductionNone10bn', { date: ddmmyyyy(lostOn!) });
    else if (!reductionAmount.isZero()) note('reduction398');
  }

  return {
    fromDate,
    toDate,
    year,
    ...(isQuarter ? { quarter: q.quarter } : {}),
    currency: 'VND',
    preview: true,
    reading: HOUSEHOLD_TAX_READING,
    /** #136: the income method's reading (VN-Q2), when it is in force. */
    incomeReading: pitOnRevenue ? null : HOUSEHOLD_INCOME_READING,
    status,
    pitMethod: pitOnRevenue ? 'revenue' : 'taxableIncome',
    threshold: {
      amount: money(threshold),
      basis: limit.basis,
      basisWords: limit.basisWords,
    },
    yearToDate: {
      revenue: money(end.total),
      over: A.over,
      /** #135: whether the year was over the threshold the day before fromDate. */
      overBefore: B.over,
      crossedOn,
    },
    groups,
    /** Named business lines with no sector group (the owner chooses one). */
    unassigned,
    /** Revenue whose items have no business line (the agent gives one). */
    noLine: hasNoLine ? noLine : null,
    /**
     * The days the VAT column covers: the year so far in the quarter the
     * year passes 1 billion, or goes back under it (Product/UX hh2 Q4).
     */
    vatSpan:
      catchUp || backUnder
        ? { from: yearStart, to: toDate }
        : { from: fromDate, to: toDate },
    /**
     * #136 (Product/UX hh4 S2-1): the days the PIT column covers; under
     * the income method the VAT's (the provisional catches up as VAT).
     */
    pitSpan:
      !pitOnRevenue && (catchUp || backUnder)
        ? { from: yearStart, to: toDate }
        : { from: fromDate, to: toDate },
    reduction,
    mustSwitch: mustSwitch
      ? {
          year: year - 1,
          revenue: money(lastYear),
          words: fillReturnWords(
            HOUSEHOLD_INCOME_WORDS.mustSwitch,
            householdMethodLimitWords(year)
          ),
          /** For a viewer or named approver, who can't open Settings. */
          factWords: fillReturnWords(
            HOUSEHOLD_INCOME_WORDS.mustSwitchFact,
            householdMethodLimitWords(year)
          ),
        }
      : null,
    flags: {
      under,
      catchUp,
      backUnder,
      overLimit: overLimit && !mustSwitch,
      mustSwitch,
      /** Task vn12 (#189): between the two limits; no method is named. */
      methodUnsure,
    },
    /**
     * Task vn12 (#188): the cut in this VAT, for the revenue the owner
     * entered as invoiced with it; null after 2026. `lines`: Form 01's.
     * Pacioli never says a sale is eligible.
     */
    vatCut: vatCut && {
      kind: vatCut.kind,
      full: money(fullVat),
      cut: money(vatCut.total),
      net: money(vatTotal),
      lines: vatCut.lines,
      dropped: vatCut.dropped,
      missing: vatCut.missing,
      partDates: vatCut.partDates,
      otherKind: vatCut.otherKind,
    },
    /**
     * Issue 188: goods sold with the cut that came back in a later period:
     * only the reduced VAT comes off, `amount` less than at the full rate.
     * null: none here.
     */
    cutReturned: addedBack.isZero()
      ? null
      : {
          full: money(fullVat),
          amount: money(addedBack),
          net: money(vatTotal),
        },
    totals: {
      /** After the cut the owner entered, if any. */
      vat: money(vatTotal),
      /** #136: under the income method, the provisional PIT. */
      pit: money(pitTotal),
      /** False when some revenue has no group or no confirmed VAT rate. */
      complete: vatComplete,
    },
    allowance: {
      amount: money(threshold),
      /** default: never saved (Pacioli's); lowestTax or own: the owner's. */
      mode: setup ? setup.allowanceMode : 'default',
      chosen: !!setup,
      setBy: setup
        ? { approverId: setup.approverId, actionId: setup.actionId }
        : null,
      used: groups.map((g) => ({
        group: g.group,
        amount: g.allowanceUsed,
      })),
    },
    notes,
    ...(isQuarter
      ? {
          due: {
            date: q.due,
            words: fill(HOUSEHOLD_TAX_WORDS.due, { date: ddmmyyyy(q.due) }),
          },
        }
      : {}),
    table: {
      checked: HOUSEHOLD_TAX_CHECKED,
      sources: HOUSEHOLD_TAX_SOURCES,
    },
    note: 'Preview only: nothing is posted or filed, and Pacioli never prepares personal returns.',
  };
}

export type HouseholdTaxResult = Awaited<ReturnType<typeof householdTax>>;

/**
 * The year's setup for the owner's form (Product/UX hh2 data contract):
 * each business line (from the items, the year's revenue and the setup)
 * with its revenue for the year to `day` and its group, revenue with no
 * business line as its own amount, the spread chosen, the seven groups,
 * and the lowest-tax split of today's revenue (to fill "my own amounts").
 */
export async function householdTaxSetupView(fyo: Fyo, day: string) {
  if ((await storedOrganizationType(fyo)) !== 'household') return null;
  const year = Number(day.slice(0, 4));
  const inTable = inTaxTable(day);
  const setup = inTable ? await householdTaxSetupFor(fyo, year) : null;
  // Task vn12 (follow-up 2): nothing saved for this year yet: last year's
  // groups, for the form to open with. No figure uses them until a save,
  // and the allowance split isn't carried over (it follows the year's own).
  const last =
    inTable && !setup ? await householdTaxSetupFor(fyo, year - 1) : null;
  const lastGroupOf = new Map(
    (last?.lines ?? []).map((l) => [l.businessLine, l.sectorGroup])
  );
  const zero = fyo.pesa(0);
  const revenueByLine = new Map<string, Money>();
  const vouchers = await revenueVouchers(fyo, `${year}-01-01`, day);
  const shares = await businessLineShares(fyo, vouchers);
  for (const v of vouchers)
    for (const sh of shares.get(v) ?? [])
      revenueByLine.set(
        sh.line,
        (revenueByLine.get(sh.line) ?? zero).add(sh.net)
      );
  const items = (
    (await fyo.db.getAllRaw('Item', { fields: ['businessLine'] })) as {
      businessLine?: string;
    }[]
  )
    .map((r) => String(r.businessLine ?? '').trim())
    .filter(Boolean);
  const lines = [
    ...new Set([
      ...items,
      ...[...revenueByLine.keys()].filter((l) => l !== NO_BUSINESS_LINE),
      ...(setup?.lines ?? []).map((l) => l.businessLine),
    ]),
  ].sort((a, b) => a.localeCompare(b, 'vi'));
  const groupOf = new Map(
    (setup?.lines ?? []).map((l) => [l.businessLine, l.sectorGroup])
  );
  const byGroup = new Map<HouseholdSectorGroup, Money>();
  for (const [line, g] of groupOf)
    byGroup.set(
      g,
      (byGroup.get(g) ?? zero).add(revenueByLine.get(line) ?? zero)
    );
  // Product/UX hh2 ask 2 S3-4: a year before any allowance row (2025) has
  // none; nothing to spread then.
  const limit = HOUSEHOLD_THRESHOLDS.some(
    (r) => r.inForce && r.from <= `${year}-12-31`
  )
    ? fyo.pesa(allowanceOn(`${year}-12-31`).amount)
    : zero;
  const lowest = spreadAllowance(byGroup, limit, null);
  const noLine = revenueByLine.get(NO_BUSINESS_LINE) ?? zero;
  return {
    year,
    asOf: day,
    inTable,
    checked: HOUSEHOLD_TAX_CHECKED,
    allowanceLimit: moneyToString(limit),
    groups: HOUSEHOLD_SECTOR_GROUP_ROWS.map((r) => ({
      group: r.key,
      words: r.words,
      short: r.short,
      examples: r.examples,
      vatPercent: r.vatPercent,
      pitPercent: r.pitPercent,
    })),
    lines: lines.map((businessLine) => ({
      businessLine,
      revenueYearToDate: moneyToString(revenueByLine.get(businessLine) ?? zero),
      sectorGroup: groupOf.get(businessLine) ?? null,
      lastYearGroup: lastGroupOf.get(businessLine) ?? null,
    })),
    /** The year `lastYearGroup` is from; null: this year has its own. */
    lastYear: last?.lines.length ? year - 1 : null,
    /** Revenue whose items have no business line: not a row (the agent's). */
    noLineRevenue: noLine.isZero() ? null : moneyToString(noLine),
    /** null: never saved (Pacioli's default, the lowest tax). */
    allowanceMode: setup?.allowanceMode ?? null,
    allowances: setup?.allowances ?? [],
    lowestTaxSplit: [...lowest].map(([sectorGroup, amount]) => ({
      sectorGroup,
      amount: moneyToString(amount),
    })),
    setBy: setup
      ? {
          approverId: setup.approverId,
          reason: setup.reason,
          actionId: setup.actionId,
        }
      : null,
  };
}

/** A year's revenue by sector group, from `from` to `to`. */
export async function householdGroupRevenue(
  fyo: Fyo,
  year: number,
  from: string,
  to: string
): Promise<Map<HouseholdSectorGroup, Money>> {
  const setup = await householdTaxSetupFor(fyo, year);
  const groupOf = new Map(
    (setup?.lines ?? []).map((l) => [l.businessLine, l.sectorGroup])
  );
  const vouchers = await revenueVouchers(fyo, from, to);
  const shares = await businessLineShares(fyo, vouchers);
  const out = new Map<HouseholdSectorGroup, Money>();
  for (const v of vouchers)
    for (const s of shares.get(v) ?? []) {
      const g = groupOf.get(s.line);
      if (g) out.set(g, (out.get(g) ?? fyo.pesa(0)).add(s.net));
    }
  return out;
}

/**
 * Task vn12 (#188): what the owner can enter from a quarter's card: every
 * period its VAT covers (`span`: the quarter, or the year so far where the
 * year passes 1 billion in it, whatever the tax status was before; its
 * months for a monthly filer), each group with revenue, and what was
 * entered last (`seen`: that row, which a save names). null after 2026.
 *
 * `crossedOn`: the day the year passed 1 billion. The return of that
 * period carries the VAT of the ones before it, so theirs is its due date;
 * with none, no return has VAT and nothing is late.
 */
export async function householdVatCutEntry(
  fyo: Fyo,
  span: { from: string; to: string },
  kind: 'quarter' | 'month',
  today: string,
  crossedOn: string | null
) {
  if (span.to > HOUSEHOLD_VAT_CUT.through) return null;
  const year = Number(span.from.slice(0, 4));
  const all = vatCutPeriodsOf(year, kind);
  const first = crossedOn
    ? all.find((p) => p.from <= crossedOn && crossedOn <= p.to) ?? null
    : null;
  const { history } = await householdTaxStatusOn(fyo, today);
  const statusOn = (day: string) =>
    history.filter((h) => h.effectiveFrom <= day).pop()?.status ?? null;
  const rows = await vatCutRows(fyo, year);
  const periods = [];
  for (const p of all) {
    if (p.from < span.from || p.to > span.to || p.from > today) continue;
    const row = rows.get(p.key) ?? null;
    const carrier = first && p.to < first.from ? first : p;
    const revenue = await householdGroupRevenue(
      fyo,
      year,
      p.from,
      p.to < today ? p.to : today
    );
    const entered = new Map(
      (row?.lines ?? []).map((l) => [l.sectorGroup, l.revenue])
    );
    periods.push({
      ...p,
      words: vatCutPeriodWords(p.key),
      /** The return that carries its VAT, and that one's due date. */
      returnWords: vatCutPeriodWords(carrier.key),
      due: carrier.due,
      /** That date has passed (Decree 174 Art. 1(5)). */
      late: !!first && carrier.due < today,
      /**
       * Not subject to VAT (or no status yet) when it began: whether those
       * sales can have the cut is the accountant's question.
       */
      beforeVat: [null, 'notSubject'].includes(statusOn(p.from)),
      seen: row?.name ?? null,
      enteredBy: row?.lines.length ? row.approverId : null,
      groups: HOUSEHOLD_SECTOR_GROUPS.filter(
        (g) =>
          VAT_CUT_GROUPS.includes(g) &&
          (revenue.get(g)?.isPositive() || entered.has(g))
      ).map((g) => ({
        group: g,
        words: sectorGroupRow(g).words,
        vatPercent: sectorGroupRow(g).vatPercent,
        vatPercentAfter: vatPercentAfterCut(sectorGroupRow(g).vatPercent),
        revenue: moneyToString(revenue.get(g) ?? fyo.pesa(0)),
        entered: entered.get(g) ?? null,
      })),
    });
  }
  return {
    kind,
    periods,
    /** Entered for the kind of period this household doesn't file. */
    otherKind: [...rows.values()]
      .filter((r) => r.lines.length && vatCutPeriod(r.period)?.kind !== kind)
      .map((r) => ({ period: r.period, lines: r.lines })),
  };
}

/** The day the year passed 1 billion, as of today; null while under. */
async function crossedOnIn(fyo: Fyo, day: string, today: string) {
  const year = day.slice(0, 4);
  const end = today < `${year}-12-31` ? today : `${year}-12-31`;
  return (await householdTax(fyo, `${year}-01-01`, end, 'fromDate', today))
    .yearToDate.crossedOn;
}

/** The settings' answer for a household (nothing for any other company). */
export async function householdTaxSetupSettings(fyo: Fyo, today: string) {
  const view = await householdTaxSetupView(fyo, today);
  if (!view) return {};
  return {
    householdTaxSetup: {
      ...view,
      history: view.inTable
        ? await householdTaxSetupHistory(fyo, view.year)
        : [],
    },
  };
}

/** The quarter after a quarter's key ("2026-Q4" → "2027-Q1"). */
const nextQuarter = (key: string) => {
  const y = Number(key.slice(0, 4));
  const q = Number(key.slice(6));
  return q === 4 ? `${y + 1}-Q1` : `${y}-Q${q + 1}`;
};

/**
 * The Household page's tax card (Product/UX hh2 S2-1): its own quarter,
 * not the period picker's. The options run from the table's first quarter
 * to today's (never a future one); with none asked, the quarter whose
 * return comes due next (the earliest due today or later). A quarter in
 * progress is worked out to today. A quarter outside the table is said,
 * not refused, as the threshold is on the page.
 */
export async function householdTaxCard(
  fyo: Fyo,
  today: string,
  asked?: string
) {
  const todayQ = quarterOf(today);
  const firstQ = quarterOf(HOUSEHOLD_TAX_CHECKED.from);
  let key = firstQ.quarter <= todayQ.quarter ? firstQ.quarter : todayQ.quarter;
  const quarters: ReturnType<typeof quarterOf>[] = [];
  for (; key <= todayQ.quarter; key = nextQuarter(key))
    quarters.push(parseQuarter(key)!);
  const options = quarters.map((q) => ({
    ...q,
    inTable: inTaxTable(q.from, q.to),
  }));
  const nextDue = quarters.find((q) => q.due >= today) ?? todayQ;
  // Product/UX hh2 ask 2 S3-4: a quarter in the address that isn't one, or
  // hasn't started, doesn't fail the page: the card opens on the next due
  // (`askedIgnored` says which was asked). A past quarter outside the
  // table (2025) is shown, refused.
  let chosen = nextDue;
  let askedIgnored: string | null = null;
  if (asked) {
    const q = parseQuarter(asked);
    if (!q || q.from > today) askedIgnored = asked;
    else chosen = q;
  }
  if (!options.some((o) => o.quarter === chosen.quarter))
    options.unshift({ ...chosen, inTable: inTaxTable(chosen.from, chosen.to) });
  const inProgress = chosen.to > today;
  const asOf = inProgress ? today : chosen.to;
  const quarter = {
    key: chosen.quarter,
    from: chosen.from,
    to: chosen.to,
    inProgress,
    asOf,
    dueDate: chosen.due,
    dueWords: fill(HOUSEHOLD_TAX_WORDS.due, { date: ddmmyyyy(chosen.due) }),
  };
  const setupDay =
    asOf < `${chosen.from.slice(0, 4)}-12-31`
      ? asOf
      : `${chosen.from.slice(0, 4)}-12-31`;
  if (!inTaxTable(chosen.from, chosen.to)) {
    const year = chosen.from.slice(0, 4);
    return {
      quarter,
      quarters: options,
      tax: null,
      refused: {
        reason: 'YEAR_NOT_IN_TABLE',
        year: Number(year),
        words: fill(HOUSEHOLD_TAX_WORDS.yearNotInTable, { year }),
      },
      askedIgnored,
      vatCut: null,
      // No form for a year the table lacks: nothing to set for it.
      setup: null,
    };
  }
  const tax = await householdTax(fyo, chosen.from, asOf, 'quarter', today);
  return {
    quarter,
    quarters: options,
    tax,
    refused: null,
    askedIgnored,
    /** Task vn12 (#188): what the owner can enter for this quarter. */
    vatCut: tax.vatCut
      ? await householdVatCutEntry(
          fyo,
          { from: tax.vatSpan.from, to: chosen.to },
          tax.vatCut.kind,
          today,
          await crossedOnIn(fyo, chosen.from, today)
        )
      : null,
    setup: await householdTaxSetupView(fyo, setupDay),
  };
}
