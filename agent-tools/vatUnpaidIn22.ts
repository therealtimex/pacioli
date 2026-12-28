/**
 * Issue 402: VAT of an earlier period that is still unpaid takes from [22]
 * from the books, and shouldn't: a credit that a later period ended in is
 * carried forward whole. The tax calendar makes the returns one after another
 * and so knows it; the return reads it from the ledger here.
 */
import { Units, ZERO } from './decimal';
import type { FiledReturn } from './vat/filedReturns';
import { lineOr0 } from './vat/filedReturns';

/**
 * How much too low [22] can be. Without the payments, the balance of 1331 and
 * 33311 is lowest when the last period with VAT to pay ended, whatever it was
 * at the start; what it has grown since is the credit. What [22] has less than
 * that is VAT still unpaid.
 */
export function unpaidIn22(
  /** 1331 less the own part of 33311 as each filing period began, in order. */
  withoutPayments: Units[],
  /** What the books have for [22], also below zero. */
  inBooks: Units
): Units {
  if (!withoutPayments.length) return ZERO;
  const lowest = withoutPayments.reduce((n, b) => (b < n ? b : n));
  const credit = withoutPayments[withoutPayments.length - 1] - lowest;
  const tooLow = credit - (inBooks > ZERO ? inBooks : ZERO);
  return tooLow > ZERO ? tooLow : ZERO;
}

/** A period's own return, as an earlier version showed it. */
export interface OwnLines {
  /** What it adds to the credit, below zero to pay: [25] less [35]. */
  net: Units;
  /** By how much its [22] was too low then. */
  low: Units;
}

/** Issue 435: whether [22] is the books' figure and the unpaid VAT together. */
export type Unpaid22 =
  | 'proved'
  /** The books have something that the returns don't, or it can't be told. */
  | 'notProved'
  /** Shown too low by an earlier version, and not recorded as filed. */
  | { shownLow: string; by: Units };

/**
 * A period that ended with VAT to pay carries nothing on. So from the last one
 * the periods' own returns have to give, one by one, what the books do without
 * the payments; and each record of them the same.
 */
export async function unpaidProved(p: {
  /** The filing periods before this one, since the form's first day. */
  periods: { key: string; to: string }[];
  /** As in `unpaidIn22`: when each of them began, and when this one does. */
  withoutPayments: Units[];
  filed: FiledReturn[];
  /** The day of the update; null: no earlier version showed anything. */
  since: string | null;
  linesOf: (period: string) => Promise<OwnLines | null>;
}): Promise<Unpaid22> {
  const { periods, withoutPayments: at } = p;
  if (at.length !== periods.length + 1) return 'notProved';
  const lowest = at.reduce((n, b) => (b < n ? b : n));
  // Owed since before the form's first day: a credit of then isn't known.
  if (at[0] === lowest) return 'notProved';
  const from = at.lastIndexOf(lowest);
  let shownLow: Exclude<Unpaid22, string> | null = null;
  let credit = ZERO;
  for (let i = 0; i < periods.length; i++) {
    const { key, to } = periods[i];
    const net = at[i + 1] - at[i];
    const record = p.filed.find((x) => x.period === key);
    credit = credit + net > ZERO ? credit + net : ZERO;
    if (record) credit = lineOr0(record.first, '43');
    // From the last one with VAT to pay on: that one carried nothing on.
    if (i < from - 1) continue;
    if (credit !== at[i + 1] - lowest) return 'notProved';
    const own = await p.linesOf(key);
    if (!own || own.net !== net) return 'notProved';
    if (record) shownLow = null;
    else if (i >= from && own.low > ZERO && p.since && to < p.since)
      shownLow = { shownLow: key, by: own.low };
  }
  return shownLow ?? 'proved';
}
