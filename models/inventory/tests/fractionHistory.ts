/**
 * Issue 187: made-up stock histories in fractions, the same for the same
 * seed: receipts, shipments, issues, transfers and returns to and from, of
 * quantities with 1 to 6 decimals and ones converted from another unit,
 * some dated back. A document refused (too little stock) is left a draft.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { ValuationMethod } from '../types';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call */
type Any = any;

export const PLACES = ['Dock', 'Shop'];
export const PARTY = 'Corvale Grains';
export const onDay = (n: number) => new Date(2026, 0, n, 12);

export async function fractionSetup(fyo: Fyo) {
  for (const name of PLACES)
    await fyo.doc.getNewDoc(ModelNameEnum.Location, { name }).sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: PARTY, role: 'Both' })
    .sync();
}

/** Before the first posting: it locks then, so each method has its company. */
export async function setMethod(fyo: Fyo, method: ValuationMethod) {
  const settings = await fyo.doc.getDoc(ModelNameEnum.InventorySettings);
  await settings.setAndSync('valuationMethod', method);
}

export async function newItem(fyo: Fyo, name: string) {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, { name, rate: 10, trackItem: true })
    .sync();
  return name;
}

type Kind = 'receive' | 'ship' | 'issue' | 'move' | 'sentBack' | 'giveBack';
export interface Line {
  item: string;
  quantity: number;
  rate?: number;
  from?: string;
  to?: string;
  batch?: string;
}

/** One kind of stock document, not saved yet. */
export async function draft(
  fyo: Fyo,
  kind: Exclude<Kind, 'sentBack' | 'giveBack'>,
  on: number,
  lines: Line[]
): Promise<Doc> {
  const date = onDay(on);
  const moving = kind === 'issue' || kind === 'move';
  const doc = fyo.doc.getNewDoc(
    moving
      ? ModelNameEnum.StockMovement
      : kind === 'ship'
      ? ModelNameEnum.Shipment
      : ModelNameEnum.PurchaseReceipt,
    moving
      ? {
          date,
          movementType: kind === 'move' ? 'MaterialTransfer' : 'MaterialIssue',
        }
      : { date, party: PARTY }
  );
  for (const l of lines)
    await doc.append('items', {
      item: l.item,
      rate: l.rate ?? 10,
      quantity: l.quantity,
      ...(l.batch ? { batch: l.batch } : {}),
      ...(moving
        ? { fromLocation: l.from, toLocation: l.to }
        : { location: l.from ?? l.to ?? PLACES[0] }),
    } as Any);
  return doc;
}

export async function returnOf(
  fyo: Fyo,
  of: Doc,
  on: number,
  quantity: number
): Promise<Doc | null> {
  const fresh = (await fyo.doc.getDoc(of.schemaName, of.name)) as Any;
  const ret = await fresh.getReturnDoc();
  if (!ret?.items?.length) return null;
  await ret.set('date', onDay(on));
  const left = Math.abs(ret.items[0].quantity as number);
  await ret.items[0].set('quantity', -Math.min(quantity, left));
  return ret as Doc;
}

/** 'posted', or the refusal. Anything but a refusal throws. */
export async function submit(doc: Doc): Promise<string> {
  try {
    if (!doc.inserted) await doc.sync();
    await doc.submit();
    return 'posted';
  } catch (err) {
    if ((err as Error).name !== 'ValidationError') throw err;
    return (err as Error).message;
  }
}

export function random(seed: number) {
  let s = seed;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(of: readonly T[]) => of[Math.floor(next() * of.length)];
  /** A quantity up to about `most`. */
  const quantity = (most: number) => {
    const q = next() * most;
    const decimals = pick([1, 1, 2, 3, 6, 0]);
    if (decimals) return Math.max(0.1, Number(q.toFixed(decimals)));
    return Math.max(1, Math.round(q)) / pick([3, 12, 7]);
  };
  return { next, pick, quantity };
}

/**
 * Posts `steps` documents of one item. `before` sees each draft, `after` each
 * outcome.
 */
export async function history(
  fyo: Fyo,
  item: string,
  seed: number,
  steps: number,
  see: {
    before?: (doc: Doc) => Promise<void>;
    after?: (doc: Doc, outcome: string, what: string) => Promise<void>;
  } = {}
) {
  const r = random(seed);
  const received: Doc[] = [];
  const shipped: Doc[] = [];
  const held = async (place: string) =>
    (await fyo.db.getStockQuantity(item, place)) ?? 0;
  for (let i = 0; i < steps; i++) {
    const back = r.next() < 0.2 ? Math.floor(r.next() * 4) : 0;
    const on = Math.max(1, i + 5 - back);
    const place = r.pick(PLACES);
    const other = PLACES.find((p) => p !== place);
    const kind: Kind =
      i < 2
        ? 'receive'
        : r.pick([
            'receive',
            'receive',
            'ship',
            'ship',
            'issue',
            'move',
            'sentBack',
            'giveBack',
          ] as const);
    let quantity = r.quantity(12);
    if (kind === 'ship' || kind === 'issue' || kind === 'move') {
      const there = await held(place);
      if (there <= 0) continue;
      // Often all of it, as a person would type it.
      quantity =
        r.next() < 0.4
          ? Number(there.toFixed(6))
          : Math.min(quantity, Number((there * 0.7).toFixed(3)));
      if (quantity <= 0) continue;
    }
    const line = {
      item,
      quantity,
      rate: Number((1 + r.next() * 20).toFixed(2)),
      from: place,
    };
    let doc: Doc | null;
    if (kind === 'giveBack' || kind === 'sentBack') {
      const of = r.pick(kind === 'giveBack' ? received : shipped);
      if (!of) continue;
      doc = await returnOf(fyo, of, on, quantity);
      if (!doc) continue;
    } else {
      doc = await draft(fyo, kind, on, [
        kind === 'move' ? { ...line, to: other } : line,
      ]);
    }
    await see.before?.(doc);
    const outcome = await submit(doc);
    if (outcome === 'posted' && kind === 'receive') received.push(doc);
    if (outcome === 'posted' && kind === 'ship') shipped.push(doc);
    await see.after?.(
      doc,
      outcome,
      `seed ${seed}, step ${i}, ${kind} of ${quantity}`
    );
  }
}
