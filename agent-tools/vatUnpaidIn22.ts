/**
 * Issues 390 and 402: VAT of an earlier period that is still unpaid lowers [22]
 * from the books, and shouldn't: a credit that a later period ended in is
 * carried forward whole. The tax calendar makes the returns one after another
 * and so knows it; the return reads it from the ledger here.
 */
import { Units, ZERO } from './decimal';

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
