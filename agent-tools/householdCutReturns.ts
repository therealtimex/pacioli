/**
 * Pacioli (#188, 27 Dec 2026): a household's goods that come back after the
 * return period they were sold in, when that sale had the temporary VAT cut
 * or paid no VAT. finance-architect's reading; no accountant has confirmed it.
 *
 * - Sold in 2026, in a period and group with an amount entered that fits the
 *   books' revenue there: only the reduced VAT comes off, so the VAT is higher by the revenue back ×
 *   the rate × 20 % (`added`). At most for what was entered there, less what
 *   came back of it in later periods before.
 * - In 2026, with an amount entered for the group in the return's own period:
 *   that amount may be less this return already. The figure stays; `mayBeLow`
 *   is what it can be too low by. The same for one that names no sale.
 * - A return that names no sale (`noSale`), or one of July to December 2025
 *   (`sold2025`): only said.
 *   Also when these books show 2026 at 1 billion or less: they may have
 *   begun late in it, and the amount entered is the only sign of VAT paid.
 * - Sold in an earlier year (`earlier`), with that year at 1 billion or less
 *   in these books (`notOver`): what the return lowers is named.
 *
 * What came back in the period of its sale is less revenue of that period,
 * as the amount the owner enters for it. This file reads and works out; which
 * of it counts for a period's VAT is householdTax's.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import {
  HOUSEHOLD_VAT_CUT,
  HouseholdSectorGroup,
} from 'regional/vnHouseholdTax';
import {
  businessLineShares,
  RevenueVoucher,
  revenueVouchers,
} from './books/revenue';
import {
  VAT_CUT_GROUPS,
  VatCutKind,
  VatCutLine,
  vatCutOf,
  vatCutPeriodOn,
  VatCutRow,
} from './householdVatCut';
import { dateToISO } from './money';

/** The first day of the cut before Pacioli's table (Resolution 204/2025). */
const CUT_FROM_2025 = '2025-07-01';

type Groups = Map<string, HouseholdSectorGroup>;

export interface CutReturn {
  date: string;
  /** The credit note, or another entry that takes revenue back. */
  name: string;
  group: HouseholdSectorGroup;
  /** VAT, in the company's currency. */
  amount: Money;
}

export interface CutReturns {
  added: CutReturn[];
  mayBeLow: CutReturn[];
  noSale: { date: string; name: string }[];
  sold2025: { date: string; name: string }[];
  /** By `returnKey`: the earlier year its sale was in. */
  earlier: Map<string, number>;
  /** The years of the table among those, at 1 billion or less. */
  notOver: Set<number>;
}

export interface SaleYear {
  /** Above 1 billion in these books. */
  over: boolean;
  kind: VatCutKind;
  /** The amounts entered that fit the books' revenue. */
  lines: VatCutLine[];
  groupOf: Groups;
}

export const returnKey = (v: { date: string; referenceName: string }) =>
  `${v.date}\u0000${v.referenceName}`;

/** The sale each of these credit notes is for, with its day. */
async function salesOf(fyo: Fyo, vouchers: RevenueVoucher[]) {
  const rows = async (fields: string[], names: string[]) =>
    names.length
      ? ((await fyo.db.getAllRaw('SalesInvoice', {
          fields,
          filters: { name: ['in', names] },
        })) as Record<string, unknown>[])
      : [];
  const against = new Map(
    (
      await rows(
        ['name', 'returnAgainst'],
        vouchers
          .filter((v) => v.referenceType === 'SalesInvoice')
          .map((v) => v.referenceName)
      )
    )
      .filter((r) => r.returnAgainst)
      .map((r) => [String(r.name), String(r.returnAgainst)])
  );
  const days = new Map(
    (await rows(['name', 'date'], [...new Set(against.values())])).map((r) => [
      String(r.name),
      dateToISO(r.date),
    ])
  );
  return (v: RevenueVoucher): string | null =>
    v.referenceType === 'SalesInvoice'
      ? days.get(against.get(v.referenceName) ?? '') ?? null
      : null;
}

export async function cutReturns(
  fyo: Fyo,
  a: {
    year: number;
    /** The year's revenue so far, its shares, and the year's groups. */
    vouchers: RevenueVoucher[];
    shares: Map<RevenueVoucher, { line: string; net: Money }[]>;
    groupOf: Groups;
    /** This year's rows (none after 2026). */
    rows: Map<string, VatCutRow>;
    decimals: number;
    percentOf: (g: HouseholdSectorGroup) => string;
    /** This year so far, or one before it; null: not in the table. */
    soldIn: (year: number) => Promise<SaleYear | null>;
  }
): Promise<CutReturns> {
  const out: CutReturns = {
    added: [],
    mayBeLow: [],
    noSale: [],
    sold2025: [],
    earlier: new Map(),
    notOver: new Set(),
  };
  const back = a.vouchers.filter((v) =>
    (a.shares.get(v) ?? []).some((s) => s.net.isNegative())
  );
  if (!back.length) return out;
  const soldOn = await salesOf(fyo, back);
  const yearOf = (day: string) => Number(day.slice(0, 4));
  const cutYear = yearOf(HOUSEHOLD_VAT_CUT.through);

  const years = new Map<number, SaleYear | null>();
  const sold = async (y: number) => {
    if (!years.has(y)) years.set(y, await a.soldIn(y));
    return years.get(y) ?? null;
  };

  // What came back of a period and group in later periods, in order: also in
  // the years between the sale and this one.
  const first = Math.min(
    a.year,
    ...back.flatMap((v) => {
      const day = soldOn(v);
      return day && yearOf(day) >= cutYear ? [yearOf(day)] : [];
    })
  );
  const earlier =
    first <= cutYear && first < a.year
      ? await revenueVouchers(fyo, `${first}-01-01`, `${a.year - 1}-12-31`)
      : [];
  const earlierShares = await businessLineShares(fyo, earlier);
  const earlierSoldOn = await salesOf(fyo, earlier);
  const left = new Map<string, Money>();

  for (const v of [...earlier, ...back]) {
    const now = !earlierShares.has(v) && a.shares.has(v);
    const day = (now ? soldOn : earlierSoldOn)(v);
    const doc = { date: v.date, name: v.referenceName };
    const its = (now ? a.shares : earlierShares).get(v) ?? [];
    const gone = its.filter((s) => s.net.isNegative());
    if (!gone.length) continue;
    const from = day ? yearOf(day) : null;
    if (now && from !== null && from < a.year) {
      out.earlier.set(returnKey(v), from);
      if ((await sold(from))?.over === false) out.notOver.add(from);
    }
    if (from !== null && from < cutYear) {
      if (now && day! >= CUT_FROM_2025) out.sold2025.push(doc);
      continue;
    }
    // Only where an amount was entered was the reduced VAT paid.
    const saleYear = from ?? cutYear;
    if (saleYear !== cutYear || a.year < cutYear) continue;
    const s = await sold(cutYear);
    if (!s?.lines.length) continue;
    const own = v.date.startsWith(`${cutYear}-`)
      ? vatCutPeriodOn(v.date, s.kind)
      : null;
    if (day && own === vatCutPeriodOn(day, s.kind)) continue;
    let unsaid = false;
    for (const share of gone) {
      const group = a.groupOf.get(share.line);
      const at = s.groupOf.get(share.line);
      if (!at || (now && !group)) continue;
      let amount = share.net.neg();
      if (day) {
        const key = `${vatCutPeriodOn(day, s.kind)} ${at}`;
        const entered = s.lines.find((l) => `${l.period} ${l.group}` === key);
        if (!entered) continue;
        const has = left.get(key) ?? fyo.pesa(entered.entered);
        if (amount.gt(has)) amount = has;
        left.set(key, has.sub(amount));
      }
      if (!now || !VAT_CUT_GROUPS.includes(group!)) continue;
      const less = vatCutOf(amount, a.percentOf(group!), a.decimals);
      if (less.isZero()) continue;
      const row = { ...doc, group: group!, amount: less };
      if (own && a.rows.get(own)?.lines.some((l) => l.sectorGroup === group))
        out.mayBeLow.push(row);
      else if (day) out.added.push(row);
      else unsaid = true;
    }
    // A sale of the cut comes back soon after it, or not at all.
    if (unsaid && yearOf(v.date) <= cutYear + 1) out.noSale.push(doc);
  }
  return out;
}
