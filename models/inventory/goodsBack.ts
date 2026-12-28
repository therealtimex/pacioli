/**
 * Issue 364: what came in on a goods receipt (or left on a shipment), what of
 * it went back, what is billed and credited, and so what can still go back
 * without a debit or credit note. One count for the return that is drafted
 * from it, the bill made from it, and the pages that show it.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { lineOf } from './linePrices';

export type Raw = Record<string, unknown>;
export type TransferType = 'Shipment' | 'PurchaseReceipt';

/** Rounds away float noise from summed quantities. */
export const q = (n: number) => Math.round(n * 1e9) / 1e9;
export const str = (v: unknown) =>
  v === null || v === undefined ? '' : String(v);
export const rateOf = (r: { rate?: unknown }) =>
  Number(str((r.rate as Money | null | undefined)?.store ?? r.rate) || 0);
export const goodsKey = (r: { item?: unknown; batch?: unknown }) =>
  `${str(r.item)}\u0000${str(r.batch)}`;
const placeKey = (item: string, batch: string, location: string) =>
  `${item}\u0000${batch}\u0000${location}`;
const standing = { submitted: true, cancelled: false };

export interface SourceLine {
  /** The line's own name, as an agent names it. */
  row: string;
  item: string;
  batch: string;
  location: string;
  rate: unknown;
  orderItem: string;
  description: unknown;
  /** #42: the source line's cost centre and project, carried back. */
  costCenter: string;
  project: string;
  /** Delivered. */
  units: number;
  /** Left to return: delivered less returns not cancelled. */
  left: number;
}

export interface SourceHead {
  name: string;
  date: string;
  created: string;
  order: string;
}

export interface Source extends SourceHead {
  lines: SourceLine[];
  /** Made from the invoice that the goods go back for. */
  isOfBill?: boolean;
}

/** Whether a return is one of `except`. */
const leftOut = (except: string | string[] | undefined) => {
  const names = new Set([except ?? []].flat());
  return (name: string) => names.has(name);
};

/** Shipments or receipts, each line with what is left to return. */
export async function sourceLines(
  fyo: Fyo,
  transferType: string,
  heads: SourceHead[],
  how: {
    /** Issue 358: a return's units come off the lines at its price first. */
    isByPrice: boolean;
    /** Which of a source's lines count; all by default. */
    isMine?: (name: string, row: Raw) => boolean;
    /** Only posted returns, and `also`; drafts count too by default. */
    isPosted?: boolean;
    also?: string;
    /** Returns to leave out. */
    except?: string | string[];
  }
): Promise<Source[]> {
  const names = heads.map((h) => h.name);
  const isLeftOut = leftOut(how.except);
  const delivered = (await fyo.db.getAllRaw(`${transferType}Item`, {
    fields: [
      'name',
      'parent',
      'idx',
      'item',
      'batch',
      'location',
      'quantity',
      'rate',
      'orderItem',
      'description',
      'costCenter',
      'project',
    ],
    filters: { parent: ['in', names] },
    orderBy: 'idx',
    order: 'asc',
  })) as Raw[];
  // Their returns not cancelled, drafts included.
  const returns = (
    (await fyo.db.getAllRaw(transferType, {
      fields: ['name', 'returnAgainst', 'submitted'],
      filters: { returnAgainst: ['in', names], cancelled: false },
    })) as Raw[]
  ).filter(
    (r) =>
      !how.isPosted || Boolean(Number(r.submitted)) || str(r.name) === how.also
  );
  const returnedFrom = new Map(
    returns
      .filter((r) => !isLeftOut(str(r.name)))
      .map((r) => [str(r.name), str(r.returnAgainst)])
  );
  // What they took back, by source, place, cost centre and project.
  const returned = new Map<string, number>();
  /** Issue 358: of that, at each price: what goes back to a supplier. */
  const atPrice = new Map<string, number>();
  const dimsKey = (r: { costCenter?: unknown; project?: unknown }) =>
    `${str(r.costCenter)}\u0000${str(r.project)}`;
  if (returns.length) {
    for (const r of (await fyo.db.getAllRaw(`${transferType}Item`, {
      fields: [
        'parent',
        'item',
        'batch',
        'location',
        'quantity',
        'rate',
        'costCenter',
        'project',
      ],
      filters: { parent: ['in', [...returnedFrom.keys()]] },
    })) as Raw[]) {
      const k = `${returnedFrom.get(str(r.parent))!}\u0000${placeKey(
        str(r.item),
        str(r.batch),
        str(r.location)
      )}\u0000${dimsKey(r)}`;
      returned.set(k, q((returned.get(k) ?? 0) - Number(r.quantity ?? 0)));
      const at = `${k}\u0000${rateOf(r)}`;
      atPrice.set(at, q((atPrice.get(at) ?? 0) - Number(r.quantity ?? 0)));
    }
  }

  const sources: Source[] = heads.map((h) => ({ ...h, lines: [] }));
  const sourceOf = new Map(sources.map((s) => [s.name, s]));
  for (const r of delivered) {
    const name = str(r.parent);
    if (how.isMine && !how.isMine(name, r)) continue;
    const quantity = Number(r.quantity ?? 0);
    if (!(quantity > 0)) {
      continue;
    }
    sourceOf.get(name)!.lines.push({
      row: str(r.name),
      item: str(r.item),
      batch: str(r.batch),
      location: str(r.location),
      rate: r.rate,
      orderItem: str(r.orderItem),
      description: r.description,
      costCenter: str(r.costCenter),
      project: str(r.project),
      units: quantity,
      left: quantity,
    });
  }
  // A return's lines come off its source's lines of the same item, batch
  // and location, the last first: those with the return line's own cost
  // centre and project first (#42, lead core-task r70 §2e), then any. Of a
  // receipt's, those at the return line's price before the others.
  for (const s of how.isByPrice ? sources : []) {
    for (const l of [...s.lines].reverse()) {
      const k = `${s.name}\u0000${placeKey(
        l.item,
        l.batch,
        l.location
      )}\u0000${dimsKey(l)}`;
      const at = `${k}\u0000${rateOf(l)}`;
      const off = Math.min(atPrice.get(at) ?? 0, l.left);
      if (!(off > 0)) continue;
      l.left = q(l.left - off);
      atPrice.set(at, q(atPrice.get(at)! - off));
      returned.set(k, q(returned.get(k)! - off));
    }
  }
  for (const s of sources) {
    for (const l of [...s.lines].reverse()) {
      const k = `${s.name}\u0000${placeKey(
        l.item,
        l.batch,
        l.location
      )}\u0000${dimsKey(l)}`;
      const back = returned.get(k) ?? 0;
      const off = Math.min(back, l.left);
      l.left = q(l.left - off);
      returned.set(k, q(back - off));
    }
  }
  for (const s of sources) {
    for (const l of [...s.lines].reverse()) {
      const place = `${s.name}\u0000${placeKey(l.item, l.batch, l.location)}`;
      for (const [k, back] of returned) {
        if (!(l.left > 0)) {
          break;
        }
        if (!k.startsWith(`${place}\u0000`) || !(back > 0)) {
          continue;
        }
        const off = Math.min(back, l.left);
        l.left = q(l.left - off);
        returned.set(k, q(back - off));
      }
    }
  }
  return sources;
}

/** Units of some goods (an item, or one of its batches), in the stock unit. */
export interface GoodsCount {
  item: string;
  batch: string;
  came: number;
  /** Posted returns. */
  back: number;
  /** Returns that are drafts. */
  backDrafts: number;
  /** On posted bills, less what posted notes took off. */
  billed: number;
  /** On posted bills made from it, and what their notes took off. */
  onBills: number;
  noted: number;
  /** Credited and still here: their return is the note's. */
  forNotes: number;
  /** What can go back now without a note. */
  most: number;
}

export interface GoodsReturn {
  name: string;
  date: string;
  isPosted: boolean;
  /** The debit or credit note it was made for. */
  note: string;
  lines: { item: string; batch: string; rate: unknown; units: number }[];
}

export interface GoodsBack {
  /** The transfer's lines; `left` counts drafts of returns too, unless asked. */
  lines: SourceLine[];
  goods: Map<string, GoodsCount>;
  returns: GoodsReturn[];
  /** The posted bills these goods are on, and drafts of such bills. */
  bills: { name: string; date: string }[];
  draftBills: string[];
  notes: string[];
  /** What the posted bills made from it have, and their posted notes. */
  billLines: Lines;
  noteLines: Lines;
}

interface LinkedDoc {
  name: string;
  date: string;
  isPosted: boolean;
  returnAgainst: string;
  backReference: string;
}

const dayOf = (v: unknown) => storedCalendarDate(v as Date | string) ?? '';

async function documents(
  fyo: Fyo,
  schemaName: string,
  filters: Raw
): Promise<LinkedDoc[]> {
  const rows = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', 'date', 'submitted', 'returnAgainst', 'backReference'],
    filters: { ...filters, cancelled: false } as never,
    orderBy: 'name',
    order: 'asc',
  })) as Raw[];
  return rows.map((r) => ({
    name: str(r.name),
    date: dayOf(r.date),
    isPosted: Boolean(Number(r.submitted)),
    returnAgainst: str(r.returnAgainst),
    backReference: str(r.backReference),
  }));
}

export type Lines = Map<string, (GoodsReturn['lines'][number] & Raw)[]>;

/** The goods lines of documents, by document; quantities above zero. */
async function linesIn(
  fyo: Fyo,
  schemaName: string,
  names: string[]
): Promise<Lines> {
  const out: Lines = new Map(names.map((n) => [n, []]));
  if (!names.length) return out;
  for (const r of (await fyo.db.getAllRaw(`${schemaName}Item`, {
    fields: ['parent', 'item', 'batch', 'quantity', 'rate', 'orderItem'],
    filters: { parent: ['in', names] },
    orderBy: 'idx',
    order: 'asc',
  })) as Raw[])
    out.get(str(r.parent))!.push({
      item: str(r.item),
      batch: str(r.batch),
      rate: r.rate,
      orderItem: str(r.orderItem),
      units: Math.abs(Number(r.quantity ?? 0)),
    });
  return out;
}

const INVOICE: Record<TransferType, string> = {
  Shipment: ModelNameEnum.SalesInvoice,
  PurchaseReceipt: ModelNameEnum.PurchaseInvoice,
};

/**
 * What still goes back for notes: what they took off, less what went back for
 * them, less what had gone without a note and was billed all the same: a
 * supplier may bill all that came in, and credit then what it has back.
 */
export function openForNotes(n: {
  came: number;
  onBills: number;
  noted: number;
  /** Went back for notes, and without one. */
  forNotes: number;
  others: number;
}): number {
  const gone = Math.min(n.others, Math.max(0, n.onBills - (n.came - n.others)));
  return Math.max(0, q(n.noted - n.forNotes - gone));
}

/**
 * The count for a posted receipt or shipment that wasn't made from an invoice
 * (one that was is billed by it). Goods of an order may be billed from the
 * order: then no more can go back than the order's lines have unbilled.
 */
export async function goodsBackOf(
  fyo: Fyo,
  transferType: TransferType,
  head: { name: string; date: string; created?: string; order?: string },
  how: {
    /**
     * Returns to leave out: the one that asks; for a posted return's page,
     * those posted after it too (finding AR, v0.4.59).
     */
    except?: string | string[];
    /** `left` counts only posted returns, and the draft `also`. */
    isPosted?: boolean;
    also?: string;
  } = {}
): Promise<GoodsBack> {
  const isLeftOut = leftOut(how.except);
  const invoiceType = INVOICE[transferType];
  const [source] = await sourceLines(
    fyo,
    transferType,
    [{ created: '', order: '', ...head }],
    { isByPrice: true, ...how }
  );
  const all = await documents(fyo, invoiceType, { backReference: head.name });
  const own = all.filter((d) => !d.returnAgainst);
  const orderItems = [
    ...new Set(source.lines.map((l) => l.orderItem).filter(Boolean)),
  ];
  const onOrder = await ofOrder(fyo, invoiceType, orderItems);
  const loose = onOrder.filter((d) => !d.returnAgainst && !d.backReference);
  const invoices = [...own, ...loose];
  const bills = invoices.filter((d) => d.isPosted);
  const notes = bills.length
    ? (
        await documents(fyo, invoiceType, {
          returnAgainst: ['in', bills.map((b) => b.name)],
        })
      ).filter((n) => n.isPosted)
    : [];
  const isNote = new Set(notes.map((n) => n.name));
  const back = (
    await documents(fyo, transferType, { returnAgainst: head.name })
  ).filter((d) => !isLeftOut(d.name));
  const backLines = await linesIn(
    fyo,
    transferType,
    back.map((d) => d.name)
  );
  const returns = back.map((d) => ({
    name: d.name,
    date: d.date,
    isPosted: d.isPosted,
    note: isNote.has(d.backReference) ? d.backReference : '',
    lines: backLines.get(d.name)!,
  }));
  const ownBills = new Set(own.filter((d) => d.isPosted).map((d) => d.name));
  const billLines = await linesIn(fyo, invoiceType, [...ownBills]);
  const noteLines = await linesIn(
    fyo,
    invoiceType,
    notes.filter((n) => ownBills.has(n.returnAgainst)).map((n) => n.name)
  );
  const sum = (its: Raw[], key: string) =>
    q(
      its
        .filter((l) => goodsKey(l) === key)
        .reduce((a, l) => a + Number(l.units), 0)
    );
  const goods = new Map<string, GoodsCount>();
  for (const key of new Set(source.lines.map(goodsKey))) {
    const [item, batch] = key.split('\u0000');
    const of = (keep: (r: GoodsReturn) => boolean) =>
      sum(
        returns.filter(keep).flatMap((r) => r.lines as unknown as Raw[]),
        key
      );
    const came = sum(source.lines as unknown as Raw[], key);
    const billed = sum([...billLines.values()].flat(), key);
    const noted = sum([...noteLines.values()].flat(), key);
    const forNotes = openForNotes({
      came,
      onBills: billed,
      noted,
      forNotes: of((r) => Boolean(r.note)),
      others: of((r) => !r.note),
    });
    const isBilled = Math.max(0, q(billed - noted));
    goods.set(key, {
      item,
      batch,
      came,
      back: of((r) => r.isPosted),
      backDrafts: of((r) => !r.isPosted),
      billed: isBilled,
      onBills: billed,
      noted,
      forNotes,
      most: Math.max(0, q(came - of(() => true) - isBilled - forNotes)),
    });
  }
  if (loose.some((d) => d.isPosted))
    await capByOrder(fyo, transferType, source.lines, goods);
  return {
    lines: source.lines,
    goods,
    returns,
    bills: bills.map(({ name, date }) => ({ name, date })),
    draftBills: invoices.filter((d) => !d.isPosted).map((d) => d.name),
    notes: notes.map((n) => n.name),
    billLines,
    noteLines,
  };
}

/** The documents with a line made from one of these order lines. */
async function ofOrder(
  fyo: Fyo,
  schemaName: string,
  orderItems: string[]
): Promise<LinkedDoc[]> {
  if (!orderItems.length) return [];
  const names = (
    (await fyo.db.getAllRaw(`${schemaName}Item`, {
      fields: ['parent'],
      filters: { orderItem: ['in', orderItems] },
    })) as { parent: string }[]
  ).map((r) => r.parent);
  if (!names.length) return [];
  return documents(fyo, schemaName, { name: ['in', [...new Set(names)]] });
}

/** Goods billed from their order: which delivery they came with isn't told. */
async function capByOrder(
  fyo: Fyo,
  transferType: TransferType,
  lines: SourceLine[],
  goods: Map<string, GoodsCount>
): Promise<void> {
  const orderItems = [...new Set(lines.map((l) => l.orderItem))].filter(
    Boolean
  );
  const invoiceType = INVOICE[transferType];
  const moves = await ofOrder(fyo, transferType, orderItems);
  const invoices = (await ofOrder(fyo, invoiceType, orderItems)).filter(
    (d) => d.isPosted
  );
  const notes = new Set(
    invoices.filter((d) => d.returnAgainst).map((d) => d.name)
  );
  const names = (docs: LinkedDoc[]) => docs.map((d) => d.name);
  const moved = await linesIn(fyo, transferType, names(moves));
  const billed = await linesIn(fyo, invoiceType, names(invoices));
  const count = (docs: LinkedDoc[], its: Lines, key: string) =>
    docs
      .flatMap((d) => its.get(d.name)!)
      .filter(
        (l) => goodsKey(l) === key && orderItems.includes(str(l.orderItem))
      )
      .reduce((a, l) => a + l.units, 0);
  for (const [key, g] of goods) {
    const came = moves.filter((d) => d.isPosted && !d.returnAgainst);
    const back = moves.filter((d) => d.returnAgainst);
    const off = invoices.filter((d) => d.returnAgainst);
    const noted = count(off, billed, key);
    const kept = count(came, moved, key) - count(back, moved, key);
    const net =
      count(
        invoices.filter((d) => !d.returnAgainst),
        billed,
        key
      ) - noted;
    const forNotes = count(
      back.filter((d) => notes.has(d.backReference)),
      moved,
      key
    );
    const waiting = Math.max(0, q(noted - forNotes));
    const most = Math.max(0, q(kept - net - waiting));
    if (most >= g.most) continue;
    g.billed = q(g.billed + g.most - most);
    g.most = most;
  }
}

/** Prices the goods have on the transfer's lines, each once. */
export const pricesOf = (lines: SourceLine[], key: string) => [
  ...new Set(lines.filter((l) => goodsKey(l) === key).map(rateOf)),
];

/**
 * Whether a return's line of these goods is at none of their prices, or
 * between two of them (entered by hand, or before issue 358): then what is
 * left isn't told by line.
 */
export function isUntold(fyo: Fyo, now: GoodsBack, key: string): boolean {
  const its = now.lines.filter((l) => goodsKey(l) === key);
  if (pricesOf(now.lines, key).length < 2) return false;
  const prices = { each: its.map(rateOf), units: its.map((l) => l.units) };
  return now.returns.some((r) =>
    r.lines.some(
      (l) => goodsKey(l) === key && lineOf(fyo, prices, rateOf(l)) === undefined
    )
  );
}
