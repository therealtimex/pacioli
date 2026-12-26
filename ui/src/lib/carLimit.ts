/**
 * Issue 381: the VAT return page's question about a passenger car over 1.6
 * billion đồng (agent-tools/carLimitPage.ts gives it, carLimitOwner.ts takes
 * the answer). The figures here are only shown before saving: the server
 * works them out again.
 */
import { monthOf } from './foundation';
import { toUnits, unitsToString } from './money';

export const CAR_ANSWERS = [
  'limited',
  'notSuchCar',
  'transportTourismHotel',
  'dealerDisplay',
] as const;
export type CarAnswer = typeof CAR_ANSWERS[number];

export interface CarLine {
  line: string;
  item: string;
  quantity: number;
  net: string;
  vat: string;
  rate: number;
}

export interface CarCounts {
  period: string;
  line: '25' | '37';
  amount: string;
  enteredIn: string | null;
  /** Off [25], but the return was filed without it. */
  late?: true;
}

/** agent-tools/carLimitReturn.ts CarLimitOnBill, what the page uses of it. */
export interface CarOnBill {
  amount: string;
  counts: CarCounts[];
  open: string | null;
  cars: {
    line: string;
    price: string;
    left: string | null;
    answer: CarAnswer;
  }[];
  askAgain: boolean;
  ended: 'billGone' | 'takenBack' | null;
  /** The bill's own return was filed when the owner answered. */
  filed: boolean;
  notes: {
    documents: { note: string; net: string; vat: string }[];
    left: string[] | null;
    back: string;
    most: string;
  } | null;
  answeredBy: string;
  answeredAt: string;
}

export interface CarLimitBill {
  bill: string;
  period: string;
  here: boolean;
  lines: CarLine[];
  severalLines: boolean;
  notes: string | null;
  ended: boolean;
  credit: string;
  owed: boolean;
  later: string[];
  /** For [37] of a return that can be filed; not said if one has it. */
  unsaid37: { period: string; amount: string } | null;
  car: CarOnBill | null;
}

export interface CarLimitPage {
  bills: CarLimitBill[];
}

/** The body of POST /api/approvals/settings `vatCarLimit`. */
export interface CarLimitBody {
  bill: string;
  period: string;
  cars?:
    | {
        line: string;
        price: string;
        left?: string | null;
        answer: CarAnswer;
      }[]
    | null;
  filed?: { credit: string; refund: string } | null;
  /** What the answer before took off [25] is off it in a filed return. */
  declared?: boolean;
  /** The filed return whose [37] has what it left for one; null: none. */
  in37?: string | null;
  split?: { here: string; later: string; laterPeriod?: string | null };
  afterNote?: { left: string[] };
  enteredIn?: string | null;
}

type Words = (key: string, vars?: Record<string, string>) => string;

/** "August 2026", or the quarter. */
export function periodName(period: string, lang: string, t: Words): string {
  const q = /^(\d{4})-Q([1-4])$/.exec(period);
  return q
    ? t('carLimit.quarter', { n: q[2], year: q[1] })
    : monthOf(period, lang);
}

const ONE = toUnits('1')!;
const LIMIT = toUnits('1600000000')!;
/** More cars than this on one line are answered as one amount. */
const MOST = 20;

/** The cars a line can have, one price for each. */
export const carsOn = (l: CarLine): number =>
  Number.isInteger(l.quantity) && l.quantity > 1 && l.quantity <= MOST
    ? l.quantity
    : 1;

/** The line's price, shared by its cars, in whole đồng. */
export const pricesOf = (l: CarLine): bigint[] => {
  const n = BigInt(carsOn(l));
  return Array.from({ length: Number(n) }, () => toUnits(l.net)! / n / ONE);
};

/** Of a car on this line, in đồng: its VAT that can't be deducted. */
export function overLimit(l: CarLine, price: bigint): bigint {
  const net = toUnits(l.net)!;
  const units = price * ONE;
  if (units <= LIMIT || net <= 0n) return 0n;
  const within = (LIMIT * toUnits(String(l.rate))!) / ONE / 100n;
  const over = (toUnits(l.vat)! * units) / net - within;
  return over > 0n ? (over + ONE / 2n) / ONE : 0n;
}

/** Whole đồng of an amount from the server. */
export const wholeDong = (v: string): bigint => (toUnits(v) ?? 0n) / ONE;
export const asAmount = (dong: bigint): string => unitsToString(dong * ONE);

/**
 * The bill's return: not filed, filed with all of its VAT in [25], or filed
 * with what the answer before took off it.
 */
export type CarFiled = 'no' | 'yes' | 'declared';
/** The filed return whose [37] has it; null: none; undefined: not said. */
export type CarIn37 = string | null | undefined;

/** What filed returns can have, or have, of the answer before, in đồng. */
export function inFiled(b: CarLimitBill): {
  off: bigint;
  late: boolean;
  entered: bigint;
  unsaid: bigint;
} {
  const counts = b.car && !b.car.ended ? b.car.counts : [];
  const sum = (cs: CarCounts[]) =>
    cs.reduce((n, c) => n + wholeDong(c.amount), 0n);
  const off = counts.filter((c) => c.line === '25');
  return {
    off: sum(off),
    late: off.some((c) => c.late),
    entered: sum(counts.filter((c) => c.enteredIn !== null)),
    unsaid: wholeDong(b.unsaid37?.amount ?? '0'),
  };
}

const lastMonth = (p: string) => {
  const q = /^(\d{4})-Q([1-4])$/.exec(p);
  return q ? `${q[1]}-${String(Number(q[2]) * 3).padStart(2, '0')}` : p;
};
/**
 * The returns with a part in their [37], the latest one first: that is the one
 * that "It isn't in that return" is about.
 */
export const markedIn = (b: CarLimitBill): string[] =>
  [
    ...new Set(
      (b.car && !b.car.ended ? b.car.counts : []).flatMap((c) =>
        c.enteredIn ? [c.enteredIn] : []
      )
    ),
  ].sort((x, y) => lastMonth(y).localeCompare(lastMonth(x)));

/** What the bill asks the owner for next; null: nothing. */
export type CarStep = 'answer' | 'again' | 'split' | 'entered' | 'note' | null;

export function stepOf(b: CarLimitBill, period: string): CarStep {
  const { car } = b;
  if (!car || car.ended) return b.here ? 'answer' : null;
  if (car.askAgain) return b.here ? 'again' : null;
  if (car.open !== null) return 'split';
  if (car.notes && car.notes.left === null) return 'note';
  // The return with [37] itself is still to be filed.
  if (
    car.counts.some(
      (c) => c.line === '37' && c.enteredIn === null && c.period !== period
    ) &&
    !b.here
  )
    return 'entered';
  return null;
}
