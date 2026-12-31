/**
 * Issue 476: goods sent back to a supplier after their bill was entered, on a
 * day before the bill's, and the same goods received again since. If the
 * supplier replaced them on the same bill, the books can be right though the
 * walk of wrongAmounts.ts finds the bill's part of them missing. If they are a
 * new purchase or the rest of an order, the books are wrong. The documents look
 * the same, so this only finds where to ask. Read-only.
 *
 * Not asked where a document answers it: a debit note for all goods sent back,
 * or a bill for the new ones, whatever day it has.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { postedAt } from './receiptBilling';
import { add, dayOf, near } from './wrongAmountsParts';

/** What went back of `receipt`, and the receipts that can be for it. */
export interface MaybeReplaced {
  receipt: string;
  returns: string[];
  came: string[];
}

type Head = {
  name: string;
  date: string;
  party: string;
  backReference: string | null;
  returnAgainst: string | null;
};
type Line = { parent: string; item: string; quantity: number };

/** For those of `receipts` with goods sent back up to `toDate`. */
export async function maybeReplaced(
  fyo: Fyo,
  receipts: string[],
  toDate: string
): Promise<MaybeReplaced[]> {
  const { PurchaseReceipt, PurchaseInvoice } = ModelNameEnum;
  const { PurchaseReceiptItem, PurchaseInvoiceItem } = ModelNameEnum;
  const posted = async (table: string, filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw(table, {
        fields: ['name', 'date', 'party', 'backReference', 'returnAgainst'],
        filters: { submitted: true, cancelled: false, ...filters } as Record<
          string,
          boolean
        >,
      })) as unknown as Head[]
    ).map((h) => ({ ...h, date: dayOf(h.date) }));
  /** Units by item, whatever sign the document has. */
  const unitsOn = async (table: string, heads: Head[]) => {
    const units = new Map<string, number>();
    if (!heads.length) return units;
    for (const l of (await fyo.db.getAllRaw(table, {
      fields: ['parent', 'item', 'quantity'],
      filters: { parent: ['in', heads.map((h) => h.name)] },
    })) as unknown as Line[])
      add(units, l.item, Math.abs(Number(l.quantity)));
    return units;
  };
  const billsOf = async (receipt: string) =>
    (await posted(PurchaseInvoice, { backReference: receipt })).filter(
      (b) => !b.returnAgainst
    );

  const out: MaybeReplaced[] = [];
  for (const receipt of new Set(receipts)) {
    const back = await posted(PurchaseReceipt, { returnAgainst: receipt });
    const bills = back.length ? await billsOf(receipt) : [];
    if (!bills.length) continue;
    const times = await postedAt(
      fyo,
      [...bills, ...back].map((d) => d.name)
    );
    const isAfter = (b: Head, i: Head) =>
      (times.get(i.name) ?? '~') < (times.get(b.name) ?? '');
    const late = back.filter(
      (b) =>
        b.date <= toDate && bills.some((i) => i.date > b.date && isAfter(b, i))
    );
    if (!late.length) continue;
    const sent = await unitsOn(PurchaseReceiptItem, late);
    // A debit note can be for any goods that went back after a bill was entered:
    // it answers for these only once no units are left without one.
    const owed = await unitsOn(
      PurchaseReceiptItem,
      back.filter((b) => bills.some((i) => isAfter(b, i)))
    );
    const noted = await unitsOn(
      PurchaseInvoiceItem,
      await posted(PurchaseInvoice, {
        returnAgainst: ['in', bills.map((b) => b.name)],
      })
    );
    const items = [...sent].filter(
      ([item]) => near((owed.get(item) ?? 0) - (noted.get(item) ?? 0)) > 0
    );
    if (!items.length) continue;

    const first = late.reduce((a, b) => (b.date < a ? b.date : a), '9999');
    const since = (
      await posted(PurchaseReceipt, { party: late[0].party })
    ).filter((r) => !r.returnAgainst && r.name !== receipt && r.date >= first);
    const came: string[] = [];
    for (const r of since) {
      const units = await unitsOn(PurchaseReceiptItem, [r]);
      if (!items.some(([item]) => units.has(item))) continue;
      const gone = await unitsOn(
        PurchaseReceiptItem,
        await posted(PurchaseReceipt, { returnAgainst: r.name })
      );
      const billed = await unitsOn(PurchaseInvoiceItem, await billsOf(r.name));
      const isOpen = ([item]: [string, number]) =>
        near(
          (units.get(item) ?? 0) -
            (gone.get(item) ?? 0) -
            (billed.get(item) ?? 0)
        ) > 0;
      if (items.some(isOpen)) came.push(r.name);
    }
    if (came.length)
      out.push({
        receipt,
        returns: late.map((b) => b.name).sort(),
        came: came.sort(),
      });
  }
  return out;
}
