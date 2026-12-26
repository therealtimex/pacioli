/**
 * Issue 381: the VAT on a passenger car over 1.6 billion đồng that can't be
 * deducted (Law 48/2024 Art. 14, Decree 181/2025 Art. 24(4)), once the owner
 * has answered the VAT return's question about a bill. Figures only: nothing
 * here reads the books.
 */
import { parseUnits, Units, WHOLE, ZERO } from './decimal';

/** The price before VAT up to which a car's VAT can be deducted, in đồng. */
export const CAR_LIMIT = parseUnits('1600000000')!;

/** Why a car's VAT is deducted in full, in the Decree's words; or not. */
export const CAR_ANSWERS = [
  'limited',
  'notSuchCar',
  'transportTourismHotel',
  'dealerDisplay',
] as const;
export type CarAnswer = typeof CAR_ANSWERS[number];

export interface Car {
  answer: CarAnswer;
  /** Before VAT and after every discount, in đồng. */
  price: Units;
  /** What the return deducts for it. */
  vat: Units;
  /** The tax rate of its line, in percent. */
  rate: number;
}

const least = (a: Units, b: Units) => (a < b ? a : b);
const toDong = (x: Units) => ((x + WHOLE / 2n) / WHOLE) * WHOLE;

/**
 * The car's VAT over the limit: all of it but the VAT on the first 1.6
 * billion, which is a fixed figure also when the invoice's VAT is rounded.
 */
export function overLimitOf(car: Car): Units {
  if (car.answer !== 'limited' || car.price <= CAR_LIMIT) return ZERO;
  const within = (CAR_LIMIT * parseUnits(String(car.rate))!) / WHOLE / 100n;
  return car.vat > within ? toDong(car.vat - within) : ZERO;
}

/** Each car rounded, then added. */
export const overLimit = (cars: Car[]): Units =>
  cars.reduce((n, car) => n + overLimitOf(car), ZERO);

/**
 * Where the amount counts (Decree 181/2025 Art. 23(6)): `bill`, the return of
 * the bill's own period, by a supplementary one if it is filed; `found`, the
 * return of the period in which it was found, normally in [37]; `split`, some
 * of each, which only the accountant can say.
 */
export type CountsIn = 'bill' | 'found' | 'split';

export function countsIn(
  amount: Units,
  /** The bill's return as it was filed, with all of the VAT; null: it isn't. */
  filed: { /** [41] */ credit: Units; /** [42] */ refund: Units } | null
): CountsIn {
  if (!filed || filed.credit <= ZERO) return 'bill';
  // A smaller refund is put right where it was asked for.
  if (filed.refund > ZERO && filed.credit - filed.refund < amount)
    return 'bill';
  return filed.credit >= amount ? 'found' : 'split';
}

/**
 * What to take off [22] from the books, all as of the day before the period.
 * The books hold the amount until an entry has moved it to the car's cost, and
 * what is still unpaid of the bill's own period was never carried on. Below
 * zero, it is added: the entry is still there after the car went back.
 */
export function offCarriedIn(at: {
  /** Over the limit, with the debit notes up to then. */
  over: Units;
  /** What the entries for it had taken off the input VAT. */
  moved: Units;
  /** Of the tax of the bill's own period. */
  unpaid: Units;
}): Units {
  const { over, moved, unpaid } = at;
  return over - moved - least(over, unpaid > ZERO ? unpaid : ZERO);
}

/**
 * How much less VAT can be deducted because of a debit note, given what was
 * over the limit before it and after it. The note's own VAT is above zero.
 */
export const noteLowersBy = (
  noteVat: Units,
  overBefore: Units,
  overAfter: Units
): Units => noteVat - (overBefore - overAfter);
