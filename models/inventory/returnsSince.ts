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
 *
 * Issue 485: first in, first out, that isn't so where the debit note would
 * now post another difference between prices than it did: the goods that went
 * back since were told with it there, and nothing they stored says so.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { rateOf } from './goodsBack';
import { takenSince } from './madeStays';
import { postedOn, priceSwaps, storedSwaps, swappers } from './noteSwaps';
import type { NoteSwap } from './noteSwaps';
import { SHORT } from './quantities';
import { receiptBilling } from './receiptBilling';
import { receivedNotBilledAccount } from './receiptDiscount';
import { creditFirst } from './creditFirst';
import { refsOf, StandsFirstError, SwapsSinceError } from './standsFirst';
import type { DocumentRef } from './standsFirst';
import { putOnGoods } from './stockReturn';
import { isSeenIn } from './swapStays';
import { sourceOf, valuationMethodOf } from './valuation';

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

/** The goods returns against its receipt that posted after debit note `doc`. */
async function returnsAfter(doc: Doc, without?: Set<string>) {
  const { fyo } = doc;
  const bill = doc.get('returnAgainst') as string | undefined;
  if (doc.schemaName !== ModelNameEnum.PurchaseInvoice || !bill) return null;
  if (!receivedNotBilledAccount(fyo)) return null;
  const receipt = (await fyo.getValue(
    ModelNameEnum.PurchaseInvoice,
    bill,
    'backReference'
  )) as string | undefined;
  if (!receipt) return null;
  const { notes, returns } = await swappers(fyo, [receipt]);
  if (!returns.length) return null;
  const lines = (doc.items as Doc[]) ?? [];
  const items = new Set(lines.map((l) => String(l.item)));
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['referenceName', 'item', 'created'],
    filters: { referenceType: RECEIPT, referenceName: ['in', returns] },
  })) as { referenceName: string; item: string; created: string }[];
  const at = rows.length ? await postedOn(doc) : '';
  const all = rows.filter(
    (r) =>
      String(r.created) > at &&
      !without?.has(sourceOf(RECEIPT, r.referenceName))
  );
  const byName = (some: typeof all) =>
    new Map(some.map((r) => [r.referenceName, String(r.created)]));
  return {
    ...{ bill, receipt, lines, items, notes, returns, at },
    since: byName(all),
    ofItems: byName(all.filter((r) => items.has(r.item))),
  };
}

async function assertNoReturnSince(
  doc: Doc,
  /** `sourceOf`: as if these were cancelled already. */
  without?: Set<string>
): Promise<void> {
  const { fyo } = doc;
  const after = await returnsAfter(doc, without);
  if (!after?.since.size) return;
  const { bill, receipt, lines, items, since } = after;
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

/** Line → what the goods left are worth more, or less, by `swaps`. */
function amountsOf(fyo: Fyo, swaps: NoteSwap[]) {
  const out = new Map<number, NoteSwap['amount']>();
  for (const { index, amount } of swaps)
    out.set(index, (out.get(index) ?? fyo.pesa(0)).add(amount));
  return out;
}

/** Those of `names` with a line of one of `items`. */
async function withItems(
  fyo: Fyo,
  schemaName: string,
  names: string[],
  items: Set<string>
): Promise<string[]> {
  if (!names.length) return [];
  const lines = (await fyo.db.getAllRaw(`${schemaName}Item`, {
    fields: ['parent', 'item'],
    filters: { parent: ['in', names] },
  })) as { parent: string; item: string }[];
  const its = new Set(
    lines.filter((l) => items.has(l.item)).map((l) => l.parent)
  );
  return names.filter((name) => its.has(name));
}

/**
 * Whether what `priceSwaps` tells of `note` now may not be what its cancel
 * leaves, for goods that came at more than one price: another debit note, also
 * an earlier one that waits for its goods, or another goods return takes over
 * one of the goods returns since; or one of those goes before (`without`). Only
 * those with an item of the note count.
 */
async function isHidden(
  note: Doc,
  after: NonNullable<Awaited<ReturnType<typeof returnsAfter>>>,
  without?: Set<string>
): Promise<boolean> {
  const { fyo } = note;
  const { PurchaseInvoice } = ModelNameEnum;
  const others = await withItems(
    fyo,
    PurchaseInvoice,
    after.notes.filter((n) => n !== note.name),
    after.items
  );
  const isOther =
    after.ofItems.size > 1 ||
    others.length > 0 ||
    (
      await withItems(
        fyo,
        RECEIPT,
        after.returns.filter((n) => without?.has(sourceOf(RECEIPT, n))),
        after.items
      )
    ).length > 0;
  if (!isOther) return false;
  const { items } = await fyo.doc.getDoc(RECEIPT, after.receipt);
  const prices = new Map<string, Set<number>>();
  for (const l of (items ?? []) as Doc[]) {
    const item = String(l.item);
    if (!after.items.has(item)) continue;
    const its = prices.get(item) ?? new Set<number>();
    prices.set(item, its.add((l.rate as NoteSwap['amount']).float));
  }
  return [...prices.values()].some((its) => its.size > 1);
}

/** Issue 485: `assertNoReturnSince` is for goods without a bill. */
async function assertSameSwaps(
  doc: Doc,
  /** `sourceOf`: as if these were cancelled already. */
  without?: Set<string>
): Promise<void> {
  const { fyo } = doc;
  if (valuationMethodOf(fyo) !== 'FIFO') return;
  const after = await returnsAfter(doc, without);
  // `priceSwaps` doesn't know `without`: with none left it isn't asked.
  if (!after?.ofItems.size) return;
  const note = await fyo.doc.getDoc(doc.schemaName, String(doc.name), {
    skipDocumentCache: true,
  });
  const was = amountsOf(fyo, await storedSwaps(note));
  const now = amountsOf(
    fyo,
    await priceSwaps(note as Parameters<typeof priceSwaps>[0])
  );
  const isSeen = isSeenIn(fyo);
  const zero = fyo.pesa(0);
  const isOff =
    [...new Set([...was.keys(), ...now.keys()])].some((i) =>
      isSeen((now.get(i) ?? zero).sub(was.get(i) ?? zero))
    ) || (await isHidden(note, after, without));
  if (!isOff) return;
  // The latest first: an earlier one may stay for it.
  const names = [...after.ofItems]
    .sort((a, b) => (a[1] < b[1] ? 1 : -1))
    .map(([name]) => name);
  const name = String(doc.name);
  const taken = await takenSince(
    fyo,
    [...after.items],
    names.map((n) => ({ name: n })),
    new Set([
      ...(without ?? []),
      ...names.map((n) => sourceOf(RECEIPT, n)),
      sourceOf(doc.schemaName, name),
    ]),
    [name]
  );
  const all = names.join(', ');
  const one = names.length === 1;
  const why = `Pacioli can't cancel debit note ${name}. It used that note to work out which units went back on goods ${
    one ? 'return' : 'returns'
  } ${all}.`;
  if (taken.length)
    throw new SwapsSinceError(
      name,
      why,
      `${why} More of the same item went out (${taken.join(
        ', '
      )}). Cancel nothing. Ask your accountant to check these documents first.`,
      []
    );
  const first = refsOf(RECEIPT, names);
  const words = await undoWords(fyo, why, name, first);
  throw new SwapsSinceError(name, why, words, first);
}

/** What to do about debit note `name`: `first` go before it, in that order. */
export async function undoWords(
  fyo: Fyo,
  why: string,
  name: string,
  first: DocumentRef[]
): Promise<string> {
  const credit = await creditFirst(fyo, first);
  const all = first.map((d) => d.name).join(', ');
  return `${why} ${
    credit
      ? `${credit.words} Only if those checks pass and you need`
      : 'If you need'
  } to undo ${name}, cancel ${all} first${
    first.length === 1 ? '' : ', in the order shown'
  }, then ${name}.`;
}

/** Called through this, so that a spec can cancel as before issue 485. */
export const SwapsSince = { assertSame: assertSameSwaps };
