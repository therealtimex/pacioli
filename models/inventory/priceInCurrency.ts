/**
 * A receipt's or a shipment's price per unit, for an invoice in the party's
 * currency. The goods' lines are always in the company's currency.
 *
 * - **Goods from an order in that currency** have their price there: that one
 *   is on the supplier's invoice too, whatever the day's rate was when they
 *   came in. Not when the line was changed since: its price is then more than
 *   5 percent from the order's at the invoice's rate.
 * - **Else it is worked out** with as few decimals as give the line's own
 *   price back: 222,739 đồng at 25,340 are 8.79 dollars, as the supplier
 *   prints it, not 8.790016. Whoever reads the draft compares it with the
 *   invoice.
 */
import type { Fyo } from 'fyo';
import {
  fromBooks,
  inBooks,
  toBooks,
} from 'models/baseModels/Invoice/bookRate';
import { currencyDecimals } from 'models/baseModels/JournalEntry/foreignCurrency';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import type { StockTransferItem } from './StockTransferItem';

/** What the tools take in a price. */
const MOST_DECIMALS = 6;
/** How far a line's price may be from its order's, in percent. */
const APART = 5;

const decimalsIn = (m: Money) =>
  (m.abs().round(11).replace(/0+$/, '').split('.')[1] ?? '').length;

export async function priceInCurrency(
  fyo: Fyo,
  line: StockTransferItem,
  currency: string,
  exchangeRate: number
): Promise<Money> {
  const rate = line.rate as Money;
  if (rate.isZero()) return rate;
  const ordered = await orderedAt(fyo, line, currency);
  if (ordered) {
    const off = inBooks(ordered, exchangeRate).sub(rate).abs();
    if (off.mul(100).lte(rate.abs().mul(APART))) return ordered;
  }
  const exact = fromBooks(rate, exchangeRate);
  const company = fyo.singles.SystemSettings?.currency as string;
  const own = Math.max(currencyDecimals(company), decimalsIn(rate));
  for (let n = currencyDecimals(currency); n < MOST_DECIMALS; n++) {
    const price = roundHalfAwayFromZero(exact, n);
    if (toBooks(price, exchangeRate, own).eq(rate)) return price;
  }
  return roundHalfAwayFromZero(exact, MOST_DECIMALS);
}

/** The price on the line's order, if that is in `currency`. */
async function orderedAt(
  fyo: Fyo,
  line: StockTransferItem,
  currency: string
): Promise<Money | null> {
  const { orderItem } = line;
  if (!orderItem) return null;
  for (const schemaName of [
    ModelNameEnum.PurchaseOrder,
    ModelNameEnum.SalesOrder,
  ]) {
    const [row] = (await fyo.db.getAllRaw(`${schemaName}Item`, {
      fields: ['parent', 'rate'],
      filters: { name: orderItem },
    })) as { parent: string; rate: string }[];
    if (!row) continue;
    const at = await fyo.getValue(schemaName, row.parent, 'currency');
    return at === currency ? fyo.pesa(String(row.rate)) : null;
  }
  return null;
}
