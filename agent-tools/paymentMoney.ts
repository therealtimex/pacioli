/**
 * Task ac1 (#245), shared with rcp1 (#262): what a payment with a write-off
 * is named by. Its `amount` is the debt it settles; the money that moves is
 * `amount − writeoff` (the core's amountPaid). One function for the
 * approvals, the pages, the agent's answers and the papers, so none of them
 * says 110,000 was received when 100,000 was.
 *
 * Imports only ./decimal and a type: the print code must not reach the
 * approvals (an import cycle, core r137).
 */
import { formatUnits, parseUnits } from './decimal';
import type { PaymentMoney } from './viewTypes';

/**
 * The three figures, or null: no write-off, no direction, or a figure that
 * can't be read (then nothing is said, never a wrong zero). A payment
 * written off in full has `moved` "0.00".
 */
export function paymentMoneyOf(p: {
  paymentType: unknown;
  /** Decimal strings (moneyToString), never a Money: tsc refuses one. */
  amount: string | null | undefined;
  writeoff: string | null | undefined;
  /** Issue 420: what the bank moved more (below 0: less) by rounding only. */
  roundOff?: string | null;
}): PaymentMoney | null {
  const { paymentType } = p;
  if (paymentType !== 'Receive' && paymentType !== 'Pay') return null;
  const amount = parseUnits(p.amount);
  const roundOff = parseUnits(p.roundOff ?? '0');
  const writtenOff = parseUnits(p.writeoff);
  if (amount === null || roundOff === null || !writtenOff) return null;
  return {
    paymentType,
    moved: formatUnits(amount - writtenOff),
    writtenOff: formatUnits(writtenOff),
    settled: formatUnits(amount - roundOff),
  };
}
