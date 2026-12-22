/**
 * Issue 263 (task wo1): posts payments as Pacioli did before it, for specs
 * that need a payment already in the books: the whole amount through the
 * cash account and the write-off back out of it.
 */
import { Payment } from 'models/baseModels/Payment/Payment';
import { writeOffCashSide } from 'models/baseModels/Payment/writeOff';
import type { Money } from 'pesa';

export async function postingWriteOffsTheOldWay<T>(
  run: () => Promise<T>
): Promise<T> {
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const build = Payment.prototype.buildPosting;
  Payment.prototype.buildPosting = async function (this: Payment) {
    const posting = await build.call(this);
    const off = this.writeoff as Money;
    if (off.isZero()) return posting;
    const side = await writeOffCashSide(this.fyo, this);
    const cash = this[side] as string;
    // Both sides of the cash account up by the write-off: the old rows.
    await posting.debit(cash, off);
    await posting.credit(cash, off);
    return posting;
  };
  try {
    return await run();
  } finally {
    Payment.prototype.buildPosting = build;
  }
}
