/**
 * Issue 404: at average cost a goods return can take goods of another receipt,
 * and one with a stock entry of its own settles what was short there. What is
 * entered after it counts on that: the next goods return, and the bill of the
 * receipt whose goods it took. Without it, that bill's part would be nowhere,
 * and the receipt's last bill couldn't tell which goods it is for. So they are
 * cancelled first, the latest one first.
 */
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { postedOn, swappers } from './noteSwaps';
import { LaterAverageError } from './standsFirst';
import { isAverageRest } from './stockOrder';
import { ValuationMethod } from './types';
import { sourceOf, valuationMethodOf, valuedEntries } from './valuation';

interface Row {
  referenceName: string;
  item: string;
  location: string;
  batch: string | null;
  quantity: number;
  lots: string | null;
  created: string;
}

interface Later {
  name: string;
  what: 'goods return' | 'bill';
  at: string;
}

const RECEIPT = ModelNameEnum.PurchaseReceipt;
const goodsAt = (r: Pick<Row, 'item' | 'location' | 'batch'>) =>
  [r.item, r.location, r.batch ?? ''].join('\u0000');

export async function assertNoLaterAverage(
  doc: Doc,
  /** `sourceOf`: as if these were cancelled already. */
  without?: Set<string>
): Promise<void> {
  const { fyo } = doc;
  if (doc.schemaName !== RECEIPT || !doc.get('returnAgainst')) return;
  if (valuationMethodOf(fyo) !== ValuationMethod.MovingAverage) return;
  const items = [
    ...new Set(((doc.items as Doc[]) ?? []).map((l) => String(l.item))),
  ];
  // A cancelled document has none.
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: [
      'referenceName',
      'item',
      'location',
      'batch',
      'quantity',
      'lots',
      'created',
    ],
    filters: { referenceType: RECEIPT, item: ['in', items] },
  })) as unknown as Row[];
  const own = rows.filter((r) => r.referenceName === doc.name);
  const rests = rows.filter((r) => isAverageRest(r.lots));
  /** When it posted, by goods and place, where a return has such an entry. */
  const last = new Map<string, string>();
  /** Those where it is itself read by it: as receiptEvents.ts has it. */
  const since = new Set<string>();
  for (const r of own) {
    const key = goodsAt(r);
    const its = rests.filter((x) => goodsAt(x) === key);
    if (!its.length) continue;
    last.set(key, [last.get(key) ?? '', r.created].sort().pop()!);
    if (its.some((x) => x.referenceName === doc.name || x.created < r.created))
      since.add(key);
  }
  if (!last.size) return;

  const later = new Map<string, Later>();
  for (const r of rows) {
    const at = last.get(goodsAt(r));
    if (r.quantity < 0 && at !== undefined && r.created > at)
      later.set(r.referenceName, {
        name: r.referenceName,
        what: 'goods return',
        at: r.created,
      });
  }
  for (const b of await billsOfOthers(doc, items, since)) later.set(b.name, b);
  for (const [name, l] of later) {
    const type = l.what === 'bill' ? ModelNameEnum.PurchaseInvoice : RECEIPT;
    if (without?.has(sourceOf(type, name))) later.delete(name);
  }
  if (!later.size) return;
  const first = [...later.values()].sort((a, b) => (a.at < b.at ? 1 : -1));
  throw new LaterAverageError(
    `First cancel ${first
      .map((l) => `${l.what} ${l.name}`)
      .join(', ')}, then ${String(doc.name)}: ${
      first.length === 1 ? 'it was' : 'they were'
    } entered after it, and the books counted on its goods having gone back. If one of them can't be cancelled, cancel none and ask your accountant.`,
    first.map((l) => ({
      schemaName: l.what === 'bill' ? ModelNameEnum.PurchaseInvoice : RECEIPT,
      name: l.name,
    }))
  );
}

/** Bills after `doc` of the other receipts whose goods it took. */
async function billsOfOthers(
  doc: Doc,
  items: string[],
  since: Set<string>
): Promise<Later[]> {
  const { fyo } = doc;
  const others = new Set(
    (await valuedEntries(fyo, '9999-12-31', items))
      .filter(
        (e) =>
          e.referenceType === RECEIPT &&
          e.referenceName === doc.name &&
          since.has(goodsAt(e))
      )
      .flatMap((e) =>
        (e.others ?? []).map((o) =>
          o.source.slice(sourceOf(RECEIPT, '').length)
        )
      )
  );
  if (!others.size) return [];
  const type = ModelNameEnum.PurchaseInvoice;
  const { bills } = await swappers(fyo, [...others]);
  const from = await postedOn(doc);
  const out: Later[] = [];
  for (const name of bills) {
    const bill = await fyo.doc.getDoc(type, name);
    if (!(bill.items as Doc[]).some((l) => items.includes(String(l.item))))
      continue;
    const at = await postedOn(bill);
    if (at > from) out.push({ name, what: 'bill', at });
  }
  return out;
}
