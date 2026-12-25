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
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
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

export type Units = {
  item: string;
  batch: string;
  rate: unknown;
  units: number;
};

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

/** The same; null when some are at none of its prices, or it has only one. */
export function atPricesOf(
  fyo: Fyo,
  now: GoodsBack,
  key: string,
  its: Units[]
): Map<number, number> | null {
  if (pricesOf(now.lines, key).length < 2) return null;
  const at = byPrice(fyo, now, key, its);
  const all = sum(its.filter((l) => goodsKey(l) === key));
  return q([...at.values()].reduce((a, n) => a + n, 0)) === all ? at : null;
}

/** The lines of these invoices, their rates in the company's currency. */
export async function linesOf(
  fyo: Fyo,
  invoices: Map<string, Units[]>,
  schemaName: string = ModelNameEnum.PurchaseInvoice
): Promise<Units[]> {
  if (!invoices.size) return [];
  const heads = (await fyo.db.getAllRaw(schemaName, {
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
 * Of some goods, by the price they came in at: what debit notes took off their
 * bill and that hasn't gone back, and what can go back without one.
 */
export async function waitForNotes(
  fyo: Fyo,
  now: GoodsBack,
  key: string,
  isIn: (r: GoodsBack['returns'][number]) => boolean = () => true
): Promise<{ price: number; waits: number; left: number }[]> {
  const at = (its: Units[]) => byPrice(fyo, now, key, its);
  const back = (isFor: boolean) =>
    at(
      now.returns
        .filter((r) => isIn(r) && !!r.note === isFor)
        .flatMap((r) => r.lines)
    );
  const came = at(now.lines);
  const onBills = at(await linesOf(fyo, now.billLines));
  const noted = at(await linesOf(fyo, now.noteLines));
  const [forNotes, others] = [back(true), back(false)];
  return [...came].map(([price, units]) => {
    const n = {
      came: units,
      onBills: onBills.get(price) ?? 0,
      noted: noted.get(price) ?? 0,
      forNotes: forNotes.get(price) ?? 0,
      others: others.get(price) ?? 0,
    };
    const waits = openForNotes(n);
    const billed = Math.max(0, n.onBills - n.noted);
    const back = n.forNotes + n.others;
    return {
      price,
      waits,
      left: Math.max(0, q(units - back - billed - waits)),
    };
  });
}

const accountsOf = (fyo: Fyo) => ({
  open: receivedNotBilledAccount(fyo) ?? 'goods received, not billed',
  cost: isVietnamCompany(fyo) ? '632' : 'cost of goods sold',
});

/** How an accountant takes goods out that no goods return can. */
export function outByHand(fyo: Fyo, receipt: string): string {
  const { open, cost } = accountsOf(fyo);
  return `the accountant takes them out with a stock issue against ${cost}, and an entry debits ${open} and credits ${cost} with their price on ${receipt}. The bill made from ${receipt} still offers them: correct its quantity to the goods kept`;
}

/**
 * Why `lines` can't go back yet without a debit note: one took others, at
 * another price, off their bill, and those haven't gone back. `isIn`: a return
 * that is posted, or will be before this one.
 */
export async function noteFirst(
  fyo: Fyo,
  receipt: string,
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
    // Those of `lines` at the note's own price count as its goods.
    const isOther = [...byPrice(fyo, now, key, noted)].some(
      ([price, n]) =>
        q(n - (gone.get(price) ?? 0) - (own.get(price) ?? 0)) > 0 &&
        [...own.keys()].some((p) => p !== price)
    );
    if (!isOther) continue;
    const names = [...now.noteLines]
      .filter(([, x]) => its(x).length)
      .map(([name]) => name);
    const [item] = key.split('\u0000');
    const { open: account, cost } = accountsOf(fyo);
    return `${names.join(
      ', '
    )} took ${item} at another price off its bill, and that hasn't gone back yet. Post the goods return of the debit note first (draft_stock_return_for_note), then this one. If they are the same goods, this return isn't needed: discard it if it is drafted. If the goods of the debit note can't go back any more, because they were sold or used, ask the accountant about both. For the goods of this return: ${outByHand(
      fyo,
      receipt
    )}. For the goods of the debit note: another entry debits ${account} and credits ${cost} with what the note took off the bill for them, with their VAT when it is in the cost`;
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
