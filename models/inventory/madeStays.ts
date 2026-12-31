/**
 * Issue 480: goods were made from an item of which some went back to the
 * supplier later. The goods return, or a debit note, can put the difference
 * between their prices on the goods made. Once their production is cancelled,
 * it would stay on goods that are gone, or on others of the same item, and
 * the item itself would be off by as much. So those documents go first.
 * The same for a transfer of goods made: the difference names the transfer.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { LaterGoodsError } from './noteSwaps';
import { inParts } from './offAfterCancel';
import { postedTimes } from './receiptBilling';
import { isSeenIn, stillLeft } from './swapStays';
import { MovementTypeEnum } from './types';
import {
  parseLots,
  sourceOf,
  valuationMethodOf,
  valuedEntries,
} from './valuation';

const { PurchaseReceipt, PurchaseInvoice } = ModelNameEnum;
const { StockLedgerEntry, StockMovement } = ModelNameEnum;
const { Manufacture, MaterialTransfer } = MovementTypeEnum;

interface Row {
  referenceType: string;
  referenceName: string;
  item: string;
  location: string | null;
  batch: string | null;
  value: string;
  lots: string | null;
  created: string;
}

/** A document that has a value on goods made. */
export interface OnMade {
  schemaName: string;
  name: string;
}

const PREFIX = sourceOf(StockMovement, '');

/** The items that movement `name` made, or moved after another had made them. */
async function madeItems(
  fyo: Fyo,
  name: string,
  under: string[] = []
): Promise<Set<string>> {
  const type = await fyo.getValue(StockMovement, name, 'movementType');
  if (type !== Manufacture && type !== MaterialTransfer) return new Set();
  const rows = (await fyo.db.getAllRaw(StockLedgerEntry, {
    fields: ['item', 'quantity', 'lots'],
    filters: { referenceType: StockMovement, referenceName: name },
  })) as { item: string; quantity: number; lots: string | null }[];
  if (type === Manufacture)
    return new Set(
      rows.filter((r) => Number(r.quantity) > 0).map((r) => r.item)
    );
  const out = new Set<string>();
  for (const { item, quantity, lots } of rows) {
    if (Number(quantity) >= 0 || out.has(item)) continue;
    for (const { source } of parseLots(lots) ?? []) {
      const from = source.startsWith(PREFIX) && source.slice(PREFIX.length);
      if (!from || from === name || under.includes(from)) continue;
      if (!(await madeItems(fyo, from, [...under, name])).has(item)) continue;
      out.add(item);
      break;
    }
  }
  return out;
}

/**
 * The goods returns and debit notes, the newest first, whose value would stay
 * on what `doc` made. Added up for each item, place and batch: two that
 * cancel each other out leave nothing. Bills are asked by `vatReaders`.
 */
export async function onMadeGoods(
  doc: Doc,
  /** `sourceOf`: as if these were cancelled already. */
  without?: Set<string>
): Promise<OnMade[]> {
  const { fyo } = doc;
  if (doc.schemaName !== StockMovement || !doc.name) return [];
  const made = await madeItems(fyo, doc.name);
  if (!made.size) return [];
  const own = sourceOf(StockMovement, doc.name);
  const rows = (
    (await fyo.db.getAllRaw(StockLedgerEntry, {
      fields: [
        ...['referenceType', 'referenceName', 'item', 'location', 'batch'],
        ...['value', 'lots', 'created'],
      ],
      filters: {
        referenceType: ['in', [PurchaseReceipt, PurchaseInvoice]],
        item: ['in', [...made]],
        quantity: ['in', [0]],
      },
    })) as unknown as Row[]
  ).filter((r) => {
    const [lot] = parseLots(r.lots) ?? [];
    return (
      lot?.source === own &&
      !lot.swap?.cents &&
      !without?.has(sourceOf(r.referenceType, r.referenceName))
    );
  });
  if (!rows.length) return [];
  const bills = new Set(
    (
      (await fyo.db.getAllRaw(PurchaseInvoice, {
        fields: ['name', 'returnAgainst'],
        filters: { name: ['in', rows.map((r) => r.referenceName)] },
      })) as { name: string; returnAgainst: string | null }[]
    )
      .filter((b) => !b.returnAgainst)
      .map((b) => b.name)
  );
  const places = new Map<string, { all: Money; rows: Row[] }>();
  for (const r of rows) {
    if (r.referenceType === PurchaseInvoice && bills.has(r.referenceName))
      continue;
    const key = [r.item, r.location ?? '', r.batch ?? ''].join('\n');
    const at = places.get(key) ?? { all: fyo.pesa(0), rows: [] };
    at.all = at.all.add(r.value);
    at.rows.push(r);
    places.set(key, at);
  }
  const isSeen = isSeenIn(fyo);
  const stay = [...places.values()]
    // No more than what rounding leaves on each.
    .filter(({ all, rows: its }) => isSeen(all.div(its.length)))
    .flatMap((p) => p.rows)
    .sort((a, b) =>
      a.created === b.created
        ? b.referenceName.localeCompare(a.referenceName)
        : a.created < b.created
        ? 1
        : -1
    );
  return [
    ...new Map(
      stay.map((r) => [
        sourceOf(r.referenceType, r.referenceName),
        { schemaName: r.referenceType, name: r.referenceName },
      ])
    ).values(),
  ];
}

/**
 * When `name` was posted. One in a single account posts nothing there, and a
 * cancelled one has no goods entries left: then when it was drafted.
 */
async function heldSince(
  fyo: Fyo,
  name: string,
  entries: { referenceName: string; created: string }[]
): Promise<number> {
  const its = entries
    .filter((e) => e.referenceName === name)
    .map((e) => Date.parse(e.created));
  if (its.length) return Math.min(...its);
  const at =
    (await postedTimes(fyo, [name])).get(name)?.at ??
    (await fyo.getValue(StockMovement, name, 'created'));
  const time = at instanceof Date ? at.getTime() : Date.parse(String(at ?? ''));
  return time || 0;
}

/**
 * Who took any of `items` out after the first of `steps` was posted, but for
 * `gone` (`sourceOf`). Its cost counted what the steps change: with them
 * undone and entered again, it would keep the old one. `orCame`: also who
 * brought some in; the VAT of a bill entered again after it goes elsewhere.
 * First in, first out: from the first of `held` on. Goods that went out
 * between that and a goods return got their cost with it in place, and the
 * return entered again would take other goods than it did.
 */
export async function takenSince(
  fyo: Fyo,
  items: string[],
  steps: { name: string }[],
  gone: Set<string>,
  /** The production, or what else is cancelled with the steps. */
  held: string[],
  orCame = false
): Promise<string[]> {
  if (!steps.length || !items.length) return [];
  const entries = await valuedEntries(fyo, undefined, [...new Set(items)]);
  const times = await postedTimes(
    fyo,
    steps.map((s) => s.name)
  );
  const since = steps.map((s) => Date.parse(times.get(s.name)?.at ?? '') || 0);
  if (valuationMethodOf(fyo) === 'FIFO')
    for (const name of held) since.push(await heldSince(fyo, name, entries));
  const first = Math.min(...since);
  return [
    ...new Set(
      entries
        .filter(
          (e) =>
            (orCame ? e.quantity : e.quantity < 0) &&
            Date.parse(e.created) > first &&
            !gone.has(sourceOf(e.referenceType, e.referenceName))
        )
        .map((e) => e.referenceName)
    ),
  ];
}

/** Refuses the cancel of `doc` while such documents stand. */
export async function assertNoMadeStands(
  doc: Doc,
  without?: Set<string>
): Promise<void> {
  const first = await onMadeGoods(doc, without);
  if (!first.length) return;
  throw new LaterGoodsError(
    `First cancel ${first.map((d) => d.name).join(', ')}, then ${String(
      doc.name
    )}.`,
    first
  );
}

/** A value that a cancelled production left on the goods it had made. */
export interface MadeStays {
  item: string;
  /** What went back to the supplier: off by as much the other way. */
  from: string[];
  /** The cancelled production, or transfer of goods made. */
  movement: string;
  isTransfer: boolean;
  documents: { schemaName: string; name: string }[];
  /** Some of the goods made have been sold, used or moved since. */
  isGone: boolean;
  /** Below 0: the goods made are worth too little. */
  amount: Money;
  places: { location: string; batch: string; amount: Money }[];
}

/**
 * Those cancelled by a version that allowed it, up to `toDate`: until neither
 * the goods made nor what they were made from have goods or a value left.
 */
export async function madeThatStays(
  fyo: Fyo,
  toDate = '9999'
): Promise<MadeStays[]> {
  const rows = (
    (await fyo.db.getAllRaw(StockLedgerEntry, {
      fields: [
        ...['referenceType', 'referenceName', 'item', 'location', 'batch'],
        ...['value', 'lots', 'created', 'date'],
      ],
      filters: {
        referenceType: ['in', [PurchaseReceipt, PurchaseInvoice]],
        quantity: ['in', [0]],
      },
    })) as unknown as (Row & { date: string })[]
  ).flatMap((r) => {
    const [lot] = parseLots(r.lots) ?? [];
    return lot?.source.startsWith(PREFIX) &&
      !lot.swap?.cents &&
      (storedCalendarDate(r.date) ?? '') <= toDate
      ? [{ ...r, movement: lot.source.slice(PREFIX.length) }]
      : [];
  });
  if (!rows.length) return [];
  const names = [...new Set(rows.map((r) => r.movement))];
  const heads = new Map(
    (
      await inParts(
        names,
        async (some) =>
          (await fyo.db.getAllRaw(StockMovement, {
            fields: ['name', 'movementType', 'modified'],
            filters: { name: ['in', some], submitted: true, cancelled: true },
          })) as { name: string; movementType: string; modified: string }[]
      )
    ).map((h) => [h.name, h])
  );
  if (!heads.size) return [];
  // Which items each document sent back itself.
  const own = new Map<string, Set<string>>();
  for (const type of [PurchaseReceipt, PurchaseInvoice])
    for (const l of await inParts(
      [
        ...new Set(
          rows
            .filter((r) => r.referenceType === type)
            .map((r) => r.referenceName)
        ),
      ],
      async (some) =>
        (await fyo.db.getAllRaw(`${type}Item`, {
          fields: ['parent', 'item'],
          filters: { parent: ['in', some] },
        })) as { parent: string; item: string }[]
    )) {
      const key = sourceOf(type, l.parent);
      own.set(key, (own.get(key) ?? new Set()).add(l.item));
    }
  const found = new Map<string, typeof rows>();
  for (const r of rows) {
    const type = heads.get(r.movement)?.movementType;
    const isIts = own
      .get(sourceOf(r.referenceType, r.referenceName))
      ?.has(r.item);
    // Goods bought and moved: the value is at another place, none is wrong.
    if (type !== Manufacture && (type !== MaterialTransfer || isIts)) continue;
    const key = `${r.movement}\n${r.item}`;
    found.set(key, [...(found.get(key) ?? []), r]);
  }
  if (!found.size) return [];
  const isSeen = isSeenIn(fyo);
  const times = await postedTimes(fyo, [...heads.keys()]);
  const out: MadeStays[] = [];
  for (const its of found.values()) {
    const [{ item, movement }] = its;
    const places = new Map<string, MadeStays['places'][number]>();
    for (const r of its) {
      const [location, batch] = [r.location ?? '', r.batch ?? ''];
      const key = `${location}\n${batch}`;
      const at = places.get(key) ?? { location, batch, amount: fyo.pesa(0) };
      at.amount = at.amount.add(r.value);
      places.set(key, at);
    }
    const left = [...places.values()].filter((p) =>
      isSeen(p.amount.div(its.length))
    );
    if (!left.length) continue;
    const from = [
      ...new Set(
        its.flatMap((r) => [
          ...(own.get(sourceOf(r.referenceType, r.referenceName)) ?? []),
        ])
      ),
    ].filter((name) => name !== item);
    const back = Date.parse(
      times.get(movement)?.cancelled ?? String(heads.get(movement)!.modified)
    );
    const all = await valuedEntries(fyo, undefined, [item, ...from]);
    const entries = all.filter((e) => e.date <= toDate);
    const isLeft = [item, ...from].some((name) =>
      stillLeft(
        fyo,
        entries.filter((e) => e.item === name),
        true,
        isSeen
      )({ location: '', back })
    );
    if (!isLeft) continue;
    out.push({
      ...{ item, from, movement, places: left },
      isTransfer: heads.get(movement)!.movementType !== Manufacture,
      documents: [
        ...new Map(
          its.map((r) => [
            sourceOf(r.referenceType, r.referenceName),
            { schemaName: r.referenceType, name: r.referenceName },
          ])
        ).values(),
      ].sort((a, b) => a.name.localeCompare(b.name)),
      isGone: all.some((e) => e.item === item && e.quantity < 0),
      amount: left.reduce((n, p) => n.add(p.amount), fyo.pesa(0)),
    });
  }
  return out;
}
