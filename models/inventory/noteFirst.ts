/**
 * Issue 379: goods that a receipt has at several prices. Some that no bill was
 * for go back, and a debit note is for others, at another price. Pacioli takes
 * the ones for the others then, and the difference between the prices can stay
 * on goods received, not yet billed. Until that is repaired:
 * - goods without a bill don't go back while those of a debit note are here;
 * - a debit note that comes after them says so when it is drafted.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { GoodsBack, Raw } from './goodsBack';
import {
  goodsBackOf,
  goodsKey,
  openForNotes,
  pricesOf,
  q,
  rateOf,
  str,
} from './goodsBack';
import { lineOf } from './linePrices';
import { noteSwaps } from './noteSwaps';
import { receivedNotBilledAccount } from './receiptDiscount';

type Units = { item: string; batch: string; rate: unknown; units: number };

const sum = (its: Units[]) => q(its.reduce((a, l) => a + l.units, 0));

/** Units by the price they came in at; those at none of its prices left out. */
function byPrice(fyo: Fyo, now: GoodsBack, key: string, its: Units[]) {
  const mine = now.lines.filter((l) => goodsKey(l) === key);
  const prices = { each: mine.map(rateOf), units: mine.map((l) => l.units) };
  const out = new Map<number, number>();
  for (const l of its.filter((x) => goodsKey(x) === key)) {
    const line = lineOf(fyo, prices, rateOf(l));
    if (line === undefined) continue;
    const price = prices.each[line];
    out.set(price, q((out.get(price) ?? 0) + l.units));
  }
  return out;
}

/** The lines of these invoices, their rates in the company's currency. */
async function linesOf(
  fyo: Fyo,
  invoices: Map<string, Units[]>
): Promise<Units[]> {
  if (!invoices.size) return [];
  const heads = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'exchangeRate'],
    filters: { name: ['in', [...invoices.keys()]] },
  })) as Raw[];
  return heads.flatMap((h) =>
    invoices.get(str(h.name))!.map((l) => ({
      ...l,
      rate: rateOf(l) * (Number(h.exchangeRate) || 1),
    }))
  );
}

/**
 * Why `lines` can't go back yet without a debit note: one took others, at
 * another price, off their bill, and those are still here. `isIn`: a return
 * that is posted, or will be before this one.
 */
export async function noteFirst(
  fyo: Fyo,
  now: GoodsBack,
  lines: Units[],
  isIn: (r: GoodsBack['returns'][number]) => boolean
): Promise<string | null> {
  for (const key of new Set(lines.map(goodsKey))) {
    if (pricesOf(now.lines, key).length < 2) continue;
    const its = (of: Units[]) => of.filter((l) => goodsKey(l) === key);
    const noted = its(await linesOf(fyo, now.noteLines));
    if (!noted.length) continue;
    const back = now.returns.filter(isIn);
    const forNotes = its(back.filter((r) => r.note).flatMap((r) => r.lines));
    const open = openForNotes({
      came: sum(its(now.lines)),
      onBills: sum(its([...now.billLines.values()].flat())),
      noted: sum(noted),
      forNotes: sum(forNotes),
      others: sum(its(back.filter((r) => !r.note).flatMap((r) => r.lines))),
    });
    if (!(open > 0)) continue;
    const own = byPrice(fyo, now, key, lines);
    const gone = byPrice(fyo, now, key, forNotes);
    const others = [...byPrice(fyo, now, key, noted)].filter(
      ([price, n]) => !own.has(price) && q(n - (gone.get(price) ?? 0)) > 0
    );
    if (!others.length) continue;
    const names = [...now.noteLines]
      .filter(([, x]) => its(x).length)
      .map(([name]) => name);
    const [item] = key.split('\u0000');
    return `${names.join(
      ', '
    )} took ${item} at another price off its bill, and that hasn't gone back yet. Post the goods return of the debit note first (draft_stock_return_for_note), then this one. If they are the same goods, only the debit note's goods return is needed`;
  }
  return null;
}

export interface OthersBack {
  item: string;
  /** What went back at another price, without a bill or a note. */
  units: number;
  returns: string[];
}

/**
 * Of a debit note that isn't posted: goods at other prices than its own that
 * went back though no bill was for them, where it would count them as its own.
 */
export async function othersBack(note: Doc): Promise<OthersBack[]> {
  const { fyo } = note;
  const account = receivedNotBilledAccount(fyo);
  if (note.schemaName !== ModelNameEnum.PurchaseInvoice || !account) return [];
  if (!note.returnAgainst || note.submitted || note.cancelled) return [];
  const receipt = await fyo.getValue(
    ModelNameEnum.PurchaseInvoice,
    str(note.returnAgainst),
    'backReference'
  );
  if (!receipt) return [];
  const [head] = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
    fields: ['name', 'order', 'backReference'],
    filters: { name: str(receipt), submitted: true, cancelled: false },
  })) as Raw[];
  if (!head || head.backReference) return [];
  const now = await goodsBackOf(fyo, ModelNameEnum.PurchaseReceipt, {
    name: str(receipt),
    date: '',
    order: str(head.order),
  });
  const without = now.returns.filter((r) => r.isPosted && !r.note);
  if (!without.length) return [];
  const mine = ((note.items ?? []) as Doc[]).map((l) => ({
    item: str(l.item),
    batch: str(l.batch),
    rate: rateOf({ rate: l.rate }) * (Number(note.exchangeRate) || 1),
    units: Math.abs(Number(l.quantity ?? 0)),
  }));
  const billed = await linesOf(fyo, now.billLines);
  const out: OthersBack[] = [];
  for (const key of new Set(mine.map(goodsKey))) {
    if (pricesOf(now.lines, key).length < 2) continue;
    const of = (its: Units[]) => byPrice(fyo, now, key, its);
    const own = of(mine);
    const came = of(now.lines);
    const onBills = of(billed);
    const units = [...of(without.flatMap((r) => r.lines))]
      .filter(([price]) => !own.has(price))
      .reduce((a, [price, n]) => {
        const open = q((came.get(price) ?? 0) - (onBills.get(price) ?? 0));
        return q(a + Math.min(n, Math.max(0, open)));
      }, 0);
    if (!(units > 0)) continue;
    out.push({
      item: key.split('\u0000')[0],
      units,
      returns: without
        .filter((r) => r.lines.some((l) => goodsKey(l) === key))
        .map((r) => r.name),
    });
  }
  if (!out.length) return [];
  // Where a bill said which went back, the note changes nothing on the others.
  const moved = new Set(
    (await noteSwaps(note as Invoice)).map((s) =>
      str((note.items as Doc[])[s.index]?.item)
    )
  );
  return out.filter((x) => moved.has(x.item));
}
