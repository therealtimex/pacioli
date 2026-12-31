/**
 * Issue 467: posted bills with a discount, or VAT that can't be deducted, for
 * goods that were away as the bill posted: their goods return was cancelled
 * afterwards. A bill of v0.4.44 or earlier has no mark of either, so Month
 * end's list finds it by these documents, and then works out whether the
 * amounts are right. Read-only.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { inParts } from './offAfterCancel';
import { postedTimes } from './receiptBilling';
import {
  receiptLineDiscounts,
  receivedNotBilledAccount,
} from './receiptDiscount';

const { PurchaseInvoice, PurchaseReceipt } = ModelNameEnum;
type Paper = Record<string, string | null>;

const keyOf = (item: unknown, batch: unknown) =>
  `${String(item ?? '')}\u0000${String(batch ?? '')}`;
const dayOf = (d: string | null) => storedCalendarDate(d ?? undefined) ?? '';

/** The goods, by item and batch, of each goods return. */
async function goodsOf(fyo: Fyo, names: string[]) {
  const out = new Map<string, Set<string>>();
  const rows = await inParts(
    names,
    async (some) =>
      (await fyo.db.getAllRaw(`${PurchaseReceipt}Item`, {
        fields: ['parent', 'item', 'batch'],
        filters: { parent: ['in', some] },
      })) as Record<string, unknown>[]
  );
  for (const r of rows) {
    const its = out.get(String(r.parent)) ?? new Set<string>();
    out.set(String(r.parent), its.add(keyOf(r.item, r.batch)));
  }
  return out;
}

/** Their names, of those dated up to `toDate`. */
export async function billsWithGoodsAway(
  fyo: Fyo,
  toDate: string
): Promise<Set<string>> {
  const out = new Set<string>();
  if (!receivedNotBilledAccount(fyo)) return out;
  const near = (
    (await fyo.db.getAllRaw(PurchaseReceipt, {
      fields: ['name', 'returnAgainst', 'backReference'],
      filters: { submitted: true, cancelled: true },
    })) as Paper[]
  ).filter((r) => r.returnAgainst && !r.backReference);
  const of = new Set(near.map((r) => r.returnAgainst!));
  if (!of.size) return out;
  const bills = (
    (await fyo.db.getAllRaw(PurchaseInvoice, {
      fields: ['name', 'date', 'backReference', 'returnAgainst'],
      filters: { submitted: true, cancelled: false },
    })) as Paper[]
  ).filter(
    (b) =>
      !b.returnAgainst &&
      of.has(b.backReference ?? '') &&
      dayOf(b.date) <= toDate
  );
  if (!bills.length) return out;
  const names = (list: Paper[]) => list.map((x) => x.name!);
  const times = new Map(
    await inParts([...names(near), ...names(bills)], async (some) => [
      ...(await postedTimes(fyo, some)),
    ])
  );
  const back = await goodsOf(fyo, names(near));
  for (const b of bills) {
    const at = times.get(b.name!)?.at;
    if (!at) continue;
    // Goods away as the bill posted, and in stock again since.
    const since = near.filter((r) => {
      const time = times.get(r.name!);
      if (r.returnAgainst !== b.backReference) return false;
      return time && time.at < at && (!time.cancelled || time.cancelled > at);
    });
    if (!since.length) continue;
    const doc = (await fyo.doc.getDoc(PurchaseInvoice, b.name!)) as Invoice;
    const isIts = (await receiptLineDiscounts(doc)).some((l) => {
      const key = keyOf(l.item, (doc.items ?? [])[l.index]?.batch);
      return since.some((r) => back.get(r.name!)?.has(key));
    });
    if (isIts) out.add(b.name!);
  }
  return out;
}
