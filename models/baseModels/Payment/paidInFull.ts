/**
 * Issue 420: an invoice of an old file can be open by an amount that no bank
 * moves (177.8725). The nearest whole amount pays it in full: 177.87, and at
 * exactly half both neighbours do. The invoice takes exactly what is open, the
 * bank what it moved, and the difference goes to the company's round-off
 * account on the same document. So nothing stays open, and a real cent that is
 * missing stays missing.
 *
 * Only where the open amount itself is finer than the currency; everywhere
 * else these say what is there.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { companyMinorUnit, wholeAmounts } from './moneyPrecision';

/** The whole amounts that pay `open` in full: one, or two at exactly half. */
export function wholeAmountsFor(fyo: Fyo, open: Money): Money[] {
  const unit = companyMinorUnit(fyo);
  return unit ? wholeAmounts(open, unit.decimals) : [open.abs()];
}

/** Whether `amount` pays all that is open, to the smallest unit. */
export function paysInFull(fyo: Fyo, amount: Money, open: Money): boolean {
  return (
    amount.abs().eq(open.abs()) ||
    wholeAmountsFor(fyo, open).some((whole) => whole.eq(amount.abs()))
  );
}

/**
 * What `amount` moves more (above zero) or less than the `rows` it settles,
 * where that is only their rounding; 0 where it isn't, as for money that stays
 * on account. Several rows are paid in full by the nearest whole amount of
 * their total, or by each one's own added up; by nothing between the two.
 */
export function roundingOf(fyo: Fyo, amount: Money, rows: Money[]): Money {
  const zero = fyo.pesa(0);
  const settled = rows.reduce((sum, row) => sum.add(row.abs()), zero);
  return paysTogether(fyo, amount, settled, rows) ? amount.sub(settled) : zero;
}

function paysTogether(
  fyo: Fyo,
  amount: Money,
  settled: Money,
  rows: Money[]
): boolean {
  if (paysInFull(fyo, amount, settled)) return true;
  let most = fyo.pesa(0);
  let least = most;
  for (const row of rows) {
    const whole = wholeAmountsFor(fyo, row);
    if (!whole.length) continue;
    most = most.add(whole[0]);
    least = least.add(whole[whole.length - 1]);
  }
  const isWhole = !!wholeAmountsFor(fyo, amount)[0]?.eq(amount);
  // Between them only what each one's own half allows.
  return isWhole && !amount.lt(least) && !amount.gt(most);
}

/** The most that pays invoices open by `open` in full. */
export function mostThatPays(fyo: Fyo, open: Money[]): Money {
  const zero = fyo.pesa(0);
  const total = open.reduce((sum, one) => sum.add(one.abs()), zero);
  const each = open.reduce(
    (sum, one) => sum.add(wholeAmountsFor(fyo, one)[0] ?? zero),
    zero
  );
  const together = wholeAmountsFor(fyo, total)[0] ?? zero;
  return [each, together].reduce((a, b) => (b.gt(a) ? b : a), total);
}
