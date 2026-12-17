/**
 * Task vn12 (issue 116, piece 4): a micro-enterprise's VAT and corporate
 * income tax as a % of revenue (tax groups 1, 2 and 3), a preview. One
 * function for Circular 58's revenue books and the Tax page, so they can't
 * disagree. Nothing is posted.
 *
 * - **The kind of business** is the owner's choice for each business line
 *   of the items (Item.businessLine), once a calendar year, in the table a
 *   Vietnamese household uses (HouseholdTaxSetup): the seven kinds are the
 *   same, and no posted document changes. The lead's answer, LEAD-ANSWER-4-5.
 * - **A credit note** takes its part off the kind its sale had: the kind of
 *   the line in the sale's year, not the credit note's.
 * - **The rates** are regional/vnMicro.ts's, each with its article. A row
 *   marked unconfirmed gives no figure, nor does VAT for agents (VN-Q4b).
 * - Revenue with no line, or a line with no kind, is `toSort`; while there
 *   is any, or a rate gives no figure, the total is not `complete`.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { decimalsOf } from 'models/inventory/valuation';
import { organizationTypeOn } from 'models/organizationType';
import type { Money } from 'pesa';
import {
  MICRO_CIT_REVENUE_RATES,
  MICRO_VAT_REVENUE_RATES,
} from 'regional/vnMicro';
import type {
  MicroRateRow,
  MicroRateTable,
  MicroWords,
} from 'regional/vnMicro';
import { HOUSEHOLD_SECTOR_GROUPS } from 'regional/vnHouseholdTax';
import type { HouseholdSectorGroup } from 'regional/vnHouseholdTax';
import {
  businessLineShares,
  NO_BUSINESS_LINE,
  revenueVouchers,
} from './books/revenue';
import type { RevenueVoucher } from './books/revenue';
import { fieldError } from './errors';
import {
  HOUSEHOLD_TAX_SETUP,
  householdTaxSetupFor,
  sectorGroupRow,
} from './householdTax';
import { requireMicroOn } from './micro';
import { moneyToString } from './money';
import { recordApproverAction } from './selfApproval';

export type MicroRevenueTaxKind = 'vat' | 'cit';

/** The rate one kind of business takes, and why there is no figure if so. */
export interface MicroKindRate {
  percent: string;
  article: string;
  noFigure: MicroWords | null;
}

const rowOf = (
  table: MicroRateTable,
  kind: HouseholdSectorGroup
): MicroRateRow => table.rows.find((r) => r.kinds.includes(kind))!;

export function microKindRate(
  tax: MicroRevenueTaxKind,
  kind: HouseholdSectorGroup
): MicroKindRate {
  const row = rowOf(
    tax === 'vat' ? MICRO_VAT_REVENUE_RATES : MICRO_CIT_REVENUE_RATES,
    kind
  );
  return {
    percent: row.percent,
    article: row.article,
    noFigure:
      row.unconfirmed ??
      (tax === 'vat' ? sectorGroupRow(kind).vatUnconfirmed ?? null : null),
  };
}

export interface MicroKindTax {
  kind: HouseholdSectorGroup;
  words: MicroWords;
  short: MicroWords;
  /** The items' business lines in it, with revenue in the dates. */
  businessLines: string[];
  revenue: string;
  vat: MicroKindRate & { amount: string | null };
  cit: MicroKindRate & { amount: string | null };
}

export interface MicroRevenueTax {
  fromDate: string;
  toDate: string;
  kinds: MicroKindTax[];
  /** Revenue with no kind yet, by line; `line` null: no line on the item. */
  toSort: { line: string | null; revenue: string }[];
  totals: {
    revenue: string;
    vat: string;
    cit: string;
    vatComplete: boolean;
    citComplete: boolean;
  };
}

/** A share of a voucher's revenue and the kind it falls in. */
export interface MicroShare {
  line: string;
  kind: HouseholdSectorGroup | null;
  net: Money;
}

/** Each sale's year for a return that names it (invoice name → year). */
async function saleYears(
  fyo: Fyo,
  vouchers: RevenueVoucher[]
): Promise<Map<string, number>> {
  const names = vouchers
    .filter((v) => v.referenceType === 'SalesInvoice')
    .map((v) => v.referenceName);
  if (!names.length) return new Map();
  const against = new Map(
    (
      (await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['name', 'returnAgainst'],
        filters: { name: ['in', names] },
      })) as Record<string, unknown>[]
    )
      .filter((r) => r.returnAgainst)
      .map((r) => [String(r.name), String(r.returnAgainst)])
  );
  if (!against.size) return new Map();
  const dates = new Map(
    (
      (await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['name', 'date'],
        filters: { name: ['in', [...new Set(against.values())]] },
      })) as Record<string, unknown>[]
    ).map((r) => [
      String(r.name),
      Number(
        (r.date instanceof Date
          ? r.date.toISOString()
          : String(r.date ?? '')
        ).slice(0, 4)
      ),
    ])
  );
  const out = new Map<string, number>();
  for (const [name, sale] of against) {
    const year = dates.get(sale);
    if (year) out.set(name, year);
  }
  return out;
}

/** Every voucher's shares with their kinds, for the books and the totals. */
export async function microShares(
  fyo: Fyo,
  vouchers: RevenueVoucher[]
): Promise<Map<RevenueVoucher, MicroShare[]>> {
  const shares = await businessLineShares(fyo, vouchers);
  const soldIn = await saleYears(fyo, vouchers);
  const kinds = new Map<number, Map<string, HouseholdSectorGroup>>();
  const kindsOf = async (year: number) => {
    let m = kinds.get(year);
    if (!m) {
      const setup = await householdTaxSetupFor(fyo, year);
      m = new Map(
        (setup?.lines ?? []).map((l) => [l.businessLine, l.sectorGroup])
      );
      kinds.set(year, m);
    }
    return m;
  };
  const out = new Map<RevenueVoucher, MicroShare[]>();
  for (const v of vouchers) {
    const year = soldIn.get(v.referenceName) ?? Number(v.date.slice(0, 4));
    const of = await kindsOf(year);
    out.set(
      v,
      (shares.get(v) ?? []).map((s) => ({
        line: s.line,
        kind: of.get(s.line) ?? null,
        net: s.net,
      }))
    );
  }
  return out;
}

/** The tax on the dates' revenue (511), by kind of business. */
export async function microRevenueTax(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<MicroRevenueTax> {
  const decimals = decimalsOf(fyo);
  const zero = () => fyo.pesa(0);
  const vouchers = await revenueVouchers(fyo, fromDate, toDate);
  const shares = await microShares(fyo, vouchers);
  const revenue = new Map<HouseholdSectorGroup, Money>();
  const lines = new Map<HouseholdSectorGroup, Set<string>>();
  const unsorted = new Map<string, Money>();
  let total = zero();
  for (const v of vouchers)
    for (const s of shares.get(v) ?? []) {
      total = total.add(s.net);
      if (!s.kind) {
        unsorted.set(s.line, (unsorted.get(s.line) ?? zero()).add(s.net));
        continue;
      }
      revenue.set(s.kind, (revenue.get(s.kind) ?? zero()).add(s.net));
      lines.set(s.kind, (lines.get(s.kind) ?? new Set()).add(s.line));
    }
  const sums = { vat: zero(), cit: zero() };
  const complete = { vat: true, cit: true };
  const at = (tax: MicroRevenueTaxKind, kind: HouseholdSectorGroup) => {
    const rate = microKindRate(tax, kind);
    const net = revenue.get(kind)!;
    if (rate.noFigure) {
      if (!net.isZero()) complete[tax] = false;
      return { ...rate, amount: null };
    }
    const amount = net.mul(Number(rate.percent)).div(100).clip(decimals);
    sums[tax] = sums[tax].add(amount);
    return { ...rate, amount: moneyToString(amount) };
  };
  const kinds = HOUSEHOLD_SECTOR_GROUPS.filter((k) => revenue.has(k)).map(
    (kind): MicroKindTax => {
      const row = sectorGroupRow(kind);
      return {
        kind,
        words: row.words,
        short: row.short,
        businessLines: [...lines.get(kind)!].sort((a, b) =>
          a.localeCompare(b, 'vi')
        ),
        revenue: moneyToString(revenue.get(kind)!),
        vat: at('vat', kind),
        cit: at('cit', kind),
      };
    }
  );
  const toSort = [...unsorted]
    .filter(([, m]) => !m.isZero())
    .sort(([a], [b]) =>
      a === NO_BUSINESS_LINE
        ? 1
        : b === NO_BUSINESS_LINE
        ? -1
        : a.localeCompare(b, 'vi')
    )
    .map(([line, m]) => ({
      line: line === NO_BUSINESS_LINE ? null : line,
      revenue: moneyToString(m),
    }));
  return {
    fromDate,
    toDate,
    kinds,
    toSort,
    totals: {
      revenue: moneyToString(total),
      vat: moneyToString(sums.vat),
      cit: moneyToString(sums.cit),
      vatComplete: complete.vat && !toSort.length,
      citComplete: complete.cit && !toSort.length,
    },
  };
}

/* ------------------------------------------------------------------ */
/* The owner's choice of kinds                                         */
/* ------------------------------------------------------------------ */

const NOTHING = 'Nothing was changed.';
const FIELD = 'microBusinessKinds';
/** Circular 58/2026 Art. 12: fiscal years starting on or after it. */
const MICRO_REGIME_FIRST_DAY = '2026-07-01';
const isKind = (k: string): k is HouseholdSectorGroup =>
  (HOUSEHOLD_SECTOR_GROUPS as readonly string[]).includes(k);

/** The owner's kinds for a year's business lines; each save adds a row. */
export async function setMicroBusinessKinds(
  fyo: Fyo,
  input: {
    year: number;
    lines: { businessLine: string; kind: string }[];
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{ year: number; changed: boolean; actionId: string | null }> {
  const { year } = input;
  // The year's last day: a company that became micro within it counts.
  await requireMicroOn(fyo, `${year}-12-31`, NOTHING);
  const first = Number(MICRO_REGIME_FIRST_DAY.slice(0, 4));
  if (year < first)
    throw fieldError(
      `${FIELD}.year`,
      `Circular 58/2026 applies to fiscal years that start on or after ${MICRO_REGIME_FIRST_DAY}, so kinds of business are kept from ${first}. ${NOTHING}`
    );
  const seen = new Set<string>();
  const lines = input.lines.map((l, i) => {
    const at = `${FIELD}.lines[${i}]`;
    const businessLine = String(l.businessLine ?? '').trim();
    if (!businessLine || businessLine === NO_BUSINESS_LINE)
      throw fieldError(
        `${at}.businessLine`,
        `A business line needs its name, as on the items (Item.businessLine). ${NOTHING}`
      );
    if (seen.has(businessLine))
      throw fieldError(
        `${at}.businessLine`,
        `"${businessLine}" is named twice: a business line is one kind of business for the year. ${NOTHING}`
      );
    seen.add(businessLine);
    if (!isKind(l.kind))
      throw fieldError(
        `${at}.kind`,
        `"${l.kind}" is not a kind of business (${HOUSEHOLD_SECTOR_GROUPS.join(
          ', '
        )}). ${NOTHING}`
      );
    return { businessLine, kind: l.kind };
  });
  const before = await householdTaxSetupFor(fyo, year);
  const key = (rows: { businessLine: string; kind: string }[]) =>
    JSON.stringify(
      rows
        .map((r) => [r.businessLine, r.kind])
        .sort((a, b) => a[0].localeCompare(b[0]))
    );
  const was = (before?.lines ?? []).map((l) => ({
    businessLine: l.businessLine,
    kind: l.sectorGroup,
  }));
  if (before && key(was) === key(lines))
    return { year, changed: false, actionId: null };
  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: 'set_micro_business_kinds',
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
      detail: { year, lines, before: before ? { lines: was } : null },
    });
    const doc = fyo.doc.getNewDoc(HOUSEHOLD_TAX_SETUP, {
      year,
      // A household's only; a micro-enterprise has no allowance to spread.
      allowanceMode: 'lowestTax',
      approverId: input.approverId,
      reason: input.reason,
      actionId: id,
    });
    for (const l of lines)
      await doc.append('lines', {
        businessLine: l.businessLine,
        sectorGroup: l.kind,
      });
    await doc.sync();
    return id;
  });
  return { year, changed: true, actionId };
}

/**
 * The settings' answer for a micro-enterprise (nothing for any other
 * company): each business line in use with its revenue for the year to
 * `day` and its kind, last year's kind where this year has none saved, and
 * the kinds with their rates.
 */
export async function microBusinessKindsSettings(fyo: Fyo, day: string) {
  if ((await organizationTypeOn(fyo, day)) !== 'micro') return {};
  const year = Number(day.slice(0, 4));
  const setup = await householdTaxSetupFor(fyo, year);
  const last = setup ? null : await householdTaxSetupFor(fyo, year - 1);
  const kindIn = (s: typeof setup) =>
    new Map((s?.lines ?? []).map((l) => [l.businessLine, l.sectorGroup]));
  const now = kindIn(setup);
  const then = kindIn(last);
  const revenue = new Map<string, Money>();
  const vouchers = await revenueVouchers(fyo, `${year}-01-01`, day);
  const shares = await businessLineShares(fyo, vouchers);
  for (const v of vouchers)
    for (const s of shares.get(v) ?? [])
      revenue.set(s.line, (revenue.get(s.line) ?? fyo.pesa(0)).add(s.net));
  const onItems = (
    (await fyo.db.getAllRaw('Item', { fields: ['businessLine'] })) as {
      businessLine?: string | null;
    }[]
  )
    .map((r) => String(r.businessLine ?? '').trim())
    .filter(Boolean);
  const names = [...new Set([...onItems, ...revenue.keys(), ...now.keys()])]
    .filter((l) => l !== NO_BUSINESS_LINE)
    .sort((a, b) => a.localeCompare(b, 'vi'));
  const noLine = revenue.get(NO_BUSINESS_LINE);
  return {
    microBusinessKinds: {
      year,
      asOf: day,
      lines: names.map((businessLine) => ({
        businessLine,
        revenueYearToDate: moneyToString(
          revenue.get(businessLine) ?? fyo.pesa(0)
        ),
        kind: now.get(businessLine) ?? null,
        lastYearKind: then.get(businessLine) ?? null,
      })),
      lastYear: last?.lines.length ? year - 1 : null,
      /** Revenue with no business line on its item: the items', not the owner's. */
      noLineRevenue: noLine && !noLine.isZero() ? moneyToString(noLine) : null,
      kinds: HOUSEHOLD_SECTOR_GROUPS.map((kind) => ({
        kind,
        words: sectorGroupRow(kind).words,
        short: sectorGroupRow(kind).short,
        examples: sectorGroupRow(kind).examples,
        vat: microKindRate('vat', kind),
        cit: microKindRate('cit', kind),
      })),
      setBy: setup
        ? {
            approverId: setup.approverId,
            reason: setup.reason,
            actionId: setup.actionId,
          }
        : null,
    },
  };
}
