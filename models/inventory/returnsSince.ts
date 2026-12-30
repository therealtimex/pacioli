/**
 * Issue 380: a goods return entered after a debit note went by it: which goods
 * went back, and at which price, was told with the note there. So the return is
 * cancelled first, also one entered against the receipt. It can always go
 * before the note, and one that came before the note doesn't stop its cancel.
 * Only while the receipt has goods that no bill is for, and for goods at the
 * note's price on which the bill put VAT or a discount: without the note the
 * return would be for goods without a bill, at another amount, and the next
 * bill wouldn't fit. Else it is right as it is, and entering it again after a
 * sale would only leave an amount on goods received, not yet invoiced.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { rateOf } from './goodsBack';
import { postedOn, swappers } from './noteSwaps';
import { SHORT } from './quantities';
import { receiptBilling } from './receiptBilling';
import { receivedNotBilledAccount } from './receiptDiscount';
import { refsOf, StandsFirstError } from './standsFirst';
import { putOnGoods } from './stockReturn';
import { sourceOf } from './valuation';

const RECEIPT = ModelNameEnum.PurchaseReceipt;

/**
 * Reads which of the receipt's prices for its goods a line has, the nearest.
 * Those are in the company's currency; `times`: a bill's rate into it.
 */
async function priceReader(fyo: Fyo, receipt: string) {
  const came = (await fyo.db.getAllRaw('PurchaseReceiptItem', {
    fields: ['item', 'rate'],
    filters: { parent: receipt },
  })) as { item: string; rate: string }[];
  return (l: { item?: unknown; rate?: unknown }, times?: unknown): string => {
    const at = rateOf(l) * Number(times ?? 1);
    const its = came.filter((x) => x.item === l.item).map(rateOf);
    const far = (n: number) => Math.abs(n - at);
    const price = its.sort((a, b) => far(a) - far(b))[0];
    return `${String(l.item)}\u0000${price}`;
  };
}

async function assertNoReturnSince(
  doc: Doc,
  /** `sourceOf`: as if these were cancelled already. */
  without?: Set<string>
): Promise<void> {
  const { fyo } = doc;
  const bill = doc.get('returnAgainst') as string | undefined;
  if (doc.schemaName !== ModelNameEnum.PurchaseInvoice || !bill) return;
  if (!receivedNotBilledAccount(fyo)) return;
  const receipt = (await fyo.getValue(
    ModelNameEnum.PurchaseInvoice,
    bill,
    'backReference'
  )) as string | undefined;
  if (!receipt) return;
  const { returns } = await swappers(fyo, [receipt]);
  if (!returns.length) return;
  const lines = (doc.items as Doc[]) ?? [];
  const items = new Set(lines.map((l) => String(l.item)));
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['referenceName', 'created'],
    filters: { referenceType: RECEIPT, referenceName: ['in', returns] },
  })) as { referenceName: string; created: string }[];
  const at = rows.length ? await postedOn(doc) : '';
  const since = new Map<string, string>();
  for (const r of rows)
    if (
      String(r.created) > at &&
      !without?.has(sourceOf(RECEIPT, r.referenceName))
    )
      since.set(r.referenceName, String(r.created));
  if (!since.size) return;
  const billing = await receiptBilling(fyo, receipt, '9999-12-31');
  const isOpen = [...billing].some(
    ([key, s]) => items.has(key.split('\u0000')[0]) && s.unbilled > SHORT
  );
  if (!isOpen || !(await putOnGoods(fyo, [bill], [...items]))) return;
  const atPrice = await priceReader(fyo, receipt);
  const noted = new Set(
    lines.map((l) => atPrice({ item: l.item, rate: l.rate }, doc.exchangeRate))
  );
  const back = (await fyo.db.getAllRaw('PurchaseReceiptItem', {
    fields: ['parent', 'item', 'rate'],
    filters: { parent: ['in', [...since.keys()]] },
  })) as { parent: string; item: string; rate: string }[];
  for (const name of [...since.keys()])
    if (!back.some((l) => l.parent === name && noted.has(atPrice(l))))
      since.delete(name);
  if (!since.size) return;
  // The latest first: an earlier one may stay for it.
  const names = [...since].sort((a, b) => (a[1] < b[1] ? 1 : -1));
  const one = names.length === 1;
  throw new StandsFirstError(
    `First cancel ${names
      .map(([name]) => `goods return ${name}`)
      .join(', ')}, then ${String(doc.name)}: ${
      one ? 'it was' : 'they were'
    } entered after this debit note, and the books counted on the note. If ${
      one ? "it can't" : "one of them can't"
    } be cancelled, cancel none and ask your accountant.`,
    refsOf(
      RECEIPT,
      names.map(([name]) => name)
    )
  );
}

/** Called through this, so that a spec can cancel as before issue 380. */
export const ReturnsSince = { assertNone: assertNoReturnSince };
