/**
 * Issue 419: an existing account gets the number of an account for VAT, 33311
 * or 1331, by the owner on the VAT return's page (agent-tools/vat/vatNumbers.ts
 * gives all of this, and takes the yes for exactly what was shown).
 */
import { dongOf } from './vatFiled';
import type { VatFiledBody } from './vatFiled';
import { lastPeriod } from './vatReturn';
import type { Declares } from './vatReturn';

export type VatNumber = '33311' | '1331';

/** What stands on one account. */
export interface VatAccountLook {
  account: string;
  rootType: string;
  sales: number;
  purchases: number;
  months: { month: string; sales: string; purchases: string }[];
  others: { year: string; entries: number; amount: string }[];
  balance: string;
  notDeducted: { bill: string; date: string; vat: string }[];
}

export interface VatNumbersPage {
  cannot: { reason: string; message: string } | null;
  numbers: {
    number: VatNumber;
    holder: string | null;
    holderFree: boolean | null;
    proposed: string | null;
  }[];
  accounts: VatAccountLook[];
  /** Given here, and still there: they can be taken back. */
  given: { number: VatNumber; account: string }[];
  /** On the direct method: no return, only the lists. */
  direct: boolean;
}

export interface VatNumbersBody {
  numbers: { number: VatNumber; account: string }[];
  takeBack?: boolean;
  lastReturn?: VatFiledBody;
  firstReturn?: string;
  state?: string;
}

export interface VatNumbersPreview {
  accounts: (VatAccountLook & { number: VatNumber; replaces: string | null })[];
  /** Pacioli's own [40] and [43], when others were shown beside the filed. */
  own: { '40': string; '43': string } | null;
  /** It can't deduct VAT: new bills have it in the cost with the number. */
  intoCost: boolean;
  /** The oldest Pacioli that opens the company after the yes. */
  needs: string;
  /** VAT in the books before what the owner calls the first return. */
  beforeFirst: { from: string; sales: string; purchases: string } | null;
  /** Approved bills that aren't posted yet: they need another approval. */
  askAgain: string[];
  /** Others with the code only in the name: what the code means changes. */
  sameCodeInName: { number: VatNumber; accounts: string[] }[];
  /** Tax of posted sales and bills there isn't counted as VAT: no number. */
  notCounted: string[];
  state: string;
}

/** The numbers that no account in use has. */
export const missingNumbers = (p: VatNumbersPage) =>
  p.numbers.filter((n) => !n.holder || n.holderFree);

/** The accounts with VAT of this number's side, and of no other. */
export const accountsFor = (p: VatNumbersPage, number: VatNumber) =>
  p.accounts.filter((a) =>
    number === '33311' ? a.sales && !a.purchases : a.purchases && !a.sales
  );

/** The accounts with VAT of both sides, which can't get a number. */
export const bothSides = (p: VatNumbersPage) =>
  p.accounts.filter((a) => a.sales && a.purchases);

/** VAT by month, of all chosen accounts together, in whole đồng. */
export function monthsOf(accounts: Pick<VatAccountLook, 'months'>[]) {
  const out = new Map<string, { sales: bigint; purchases: bigint }>();
  for (const m of accounts.flatMap((a) => a.months)) {
    const at = out.get(m.month) ?? { sales: 0n, purchases: 0n };
    out.set(m.month, {
      sales: at.sales + dongOf(m.sales),
      purchases: at.purchases + dongOf(m.purchases),
    });
  }
  return [...out]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({ month, ...v }));
}

/** The last periods that are over, the newest first. */
export function periodsBefore(
  today: string,
  declares: Declares,
  count: number
): string[] {
  const out: string[] = [];
  let day = today;
  while (out.length < count) {
    const p = lastPeriod(day, declares);
    out.push(p);
    // A day in it: the one before it is then the last again.
    const q = /-Q(\d)$/.exec(p);
    day = q
      ? `${p.slice(0, 4)}-${String(Number(q[1]) * 3).padStart(2, '0')}-01`
      : `${p}-01`;
  }
  return out;
}

/** The refusals with words of their own; another one is said as it comes. */
/** Somebody was here meanwhile, for example in another window. */
export const DONE_MEANWHILE = ['HAS_NUMBER', 'NOT_GIVEN_HERE'];
export const NUMBERS_REFUSED = [
  'REQUEST_WAITS',
  'NUMBER_IN_USE',
  'WAITS_FOR_PAYMENT',
  'NOT_A_PERIOD',
  'FILED_BEFORE',
  'STATE_CHANGED',
  ...DONE_MEANWHILE,
];
