import type { Doc } from 'fyo/model/doc';
import type { Money } from 'pesa';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { NoteBackPart } from 'models/inventory/receiptBilling';
import { receiptLineDiscounts } from 'models/inventory/receiptDiscount';
import { decimalsOf } from 'models/inventory/valuation';
import { roundHalfAwayFromZero } from 'utils/currency';

/**
 * `note` then posts as v0.4.46 did: before issue 323 a debit note took the
 * discount or VAT of units still in stock off the goods at once, and left no
 * mark. For the specs of how documents posted so are read.
 */
export function asBefore323<T extends Doc>(note: T): T {
  const doc = note as unknown as Invoice & { _noteParts: NoteBackPart[] };
  const before = doc.beforeSubmit.bind(doc);
  doc.beforeSubmit = async () => {
    await before();
    const { fyo } = doc;
    const zero = fyo.pesa(0);
    const round = (m: Money) => roundHalfAwayFromZero(m, decimalsOf(fyo));
    const discounts = await receiptLineDiscounts(doc);
    for (const index of new Set(doc._noteParts.map((p) => p.index))) {
      const mine = doc._noteParts.filter((p) => p.index === index);
      const stays = mine.filter((p) => p.noted);
      if (!stays.length) continue;
      const { units, atNet } = mine[0];
      const all = discounts.find((d) => d.index === index)!.discount.neg();
      const part = (n: number) => round(all.mul(String(n)).div(String(units)));
      const extra = atNet ? part(units - atNet) : all;
      let rest = mine.reduce((a, p) => a.sub(p.toStock).sub(p.toSales), extra);
      for (const [i, p] of stays.entries()) {
        p.stockUnits = p.noted!;
        p.toStock = i === stays.length - 1 ? rest : part(p.noted!);
        rest = rest.sub(p.toStock);
        if (all.isZero()) p.even = true;
        delete p.noted;
      }
      for (const p of mine) {
        p.rated = units - atNet;
        p.extra = extra.add(zero);
      }
    }
  };
  return note;
}
