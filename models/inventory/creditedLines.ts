/**
 * Pacioli (issue 472): which lines of a draft shipment or goods receipt the
 * units are of that a credit or debit note took off. Only asked where the draft
 * has an item in lines that differ: by price, batch, cost centre or project.
 *
 * Counted as the item is (creditedUnits.ts), for each kind of line of its
 * invoices. Where a line fits none of the kinds, or several, `isKnown` is
 * false: then the Human says which line it is.
 *
 * A shipment goes out at what its goods cost, whatever the invoice's price. So
 * where the prices don't tell its lines apart, it is enough without them.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { askedOf } from './creditedUnits';
import type { CountedLine, CreditedUnits } from './creditedUnits';
import { q, rateOf, str } from './goodsBack';
import type { Raw } from './goodsBack';
import { notedPrices } from './notePrices';
import { receiptLineAmounts } from './receiptDiscount';

export interface CreditedLine {
  /** Its place on the draft, from 1. */
  line: number;
  units: number;
  /** Of those, what the notes took off; only where that is known. */
  credited?: number;
  rate: number;
  batch: string;
  costCenter: string;
  project: string;
}
export interface CreditedLines {
  lines: CreditedLine[];
  isKnown: boolean;
  /** Of a shipment: the same without the prices, each as 0. */
  loose?: CreditedLines;
}

type Of = Pick<CreditedLine, 'batch' | 'costCenter' | 'project'>;
/** A line at what the bill put on a unit, and at its price. */
type Piece = Of & { units: number; rates: number[] };

const ofRow = (r: {
  batch?: unknown;
  costCenter?: unknown;
  project?: unknown;
}) => ({
  batch: str(r.batch),
  costCenter: str(r.costCenter),
  project: str(r.project),
});
const isSame = (a: number, b: number) =>
  Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
const isSameOf = (a: Of, b: Of) =>
  a.batch === b.batch &&
  a.costCenter === b.costCenter &&
  a.project === b.project;
const isAlike = (a: CreditedLine, b: CreditedLine) =>
  isSame(a.rate, b.rate) && isSameOf(a, b);

/** The kind that it is of; none where no kind fits, or several do. */
function kindOf(kinds: Piece[], p: Piece): number | undefined {
  const fits = [
    (k: Piece) => isSameOf(k, p),
    (k: Piece) => k.batch === p.batch,
    () => true,
  ];
  for (const fit of fits)
    for (const rate of p.rates)
      for (const by of [0, 1]) {
        const its = kinds.flatMap((k, i) =>
          fit(k) && isSame(k.rates[by], rate) ? [i] : []
        );
        if (its.length) return its.length === 1 ? its[0] : undefined;
      }
  return undefined;
}

/** The counted lines of invoices (above 0) and of their notes (below 0). */
async function billed(
  fyo: Fyo,
  invoiceType: string,
  lines: CountedLine[]
): Promise<Piece[]> {
  const out: Piece[] = [];
  for (const name of new Set(lines.map((l) => l.parent))) {
    const doc = (await fyo.doc.getDoc(invoiceType, name)) as Invoice;
    const isBill = invoiceType === ModelNameEnum.PurchaseInvoice;
    const pricesOf =
      isBill && doc.returnAgainst ? await notedPrices(fyo, doc) : null;
    const posted = new Map(
      isBill && !doc.returnAgainst
        ? (await receiptLineAmounts(doc)).map((l) => [l.row, l.posted.float])
        : []
    );
    for (const r of doc.items ?? []) {
      const l = lines.find((x) => x.name === r.name);
      if (!l) continue;
      const price = (r.rate?.float ?? 0) * (doc.exchangeRate || 1);
      const all = posted.get(String(r.name));
      const cost =
        pricesOf?.(r)?.cost ??
        (all !== undefined && l.units ? Math.abs(all / l.units) : price);
      out.push({ ...ofRow(r), units: l.units, rates: [cost, price] });
    }
  }
  return out;
}

type Counted = Pick<CreditedUnits, 'item' | 'counted' | 'asked'>;

/** For an item of `creditedUnits`. */
export async function creditedLines(
  doc: Doc,
  its: Counted
): Promise<CreditedLines> {
  const by = await linesBy(doc, its, true);
  return doc.schemaName === ModelNameEnum.Shipment
    ? { ...by, loose: await linesBy(doc, its, false) }
    : by;
}

async function linesBy(
  doc: Doc,
  { item, counted, asked }: Counted,
  isPriced: boolean
): Promise<CreditedLines> {
  const { fyo, schemaName } = doc;
  const at = (rate: number) => (isPriced ? rate : 0);
  const rowsOf = (doc.items ?? []) as Doc[];
  const lines: CreditedLine[] = rowsOf.flatMap((r, i) =>
    r.item === item
      ? [
          {
            ...{ line: i + 1, units: Number(r.quantity ?? 0) },
            rate: at(rateOf({ rate: r.rate })),
            batch: str(r.batch),
            costCenter: str(r.costCenter),
            project: str(r.project),
          },
        ]
      : []
  );
  if (lines.every((l) => isAlike(l, lines[0]))) return { lines, isKnown: true };

  const pieces = (
    await billed(
      fyo,
      schemaName === ModelNameEnum.Shipment
        ? ModelNameEnum.SalesInvoice
        : ModelNameEnum.PurchaseInvoice,
      counted.bills
    )
  ).map((p) => ({ ...p, rates: p.rates.map(at) }));
  const kinds: Piece[] = [];
  for (const p of pieces.filter((x) => x.units >= 0))
    if (
      !kinds.some(
        (k) => isSameOf(k, p) && k.rates.every((r, i) => isSame(r, p.rates[i]))
      )
    )
      kinds.push(p);
  let isKnown = true;
  /** Units by kind. */
  const sums = (its: Piece[]) => {
    const out = kinds.map(() => 0);
    for (const p of its) {
      const at = kindOf(kinds, p);
      if (at === undefined) isKnown = false;
      else out[at] = q(out[at] + p.units);
    }
    return out;
  };
  const rows = counted.moves.length
    ? ((await fyo.db.getAllRaw(`${schemaName}Item`, {
        fields: ['quantity', 'rate', 'batch', 'costCenter', 'project'],
        filters: { name: ['in', counted.moves.map((l) => l.name)] },
      })) as Raw[])
    : [];
  const invoiced = sums(pieces.filter((p) => p.units >= 0));
  const credited = sums(
    pieces.filter((p) => p.units < 0).map((p) => ({ ...p, units: -p.units }))
  );
  const out = sums(
    rows.map((r) => ({
      ...{ ...ofRow(r), units: Number(r.quantity), rates: [at(rateOf(r))] },
    }))
  );
  const onDraft = lines.map((l) => ({ ...l, rates: [l.rate] }));
  const draft = sums(onDraft);
  if (!isKnown) return { lines, isKnown };

  const rest = kinds.map((_, i) =>
    askedOf({
      ...{ invoiced: invoiced[i], credited: credited[i] },
      ...{ out: out[i], draft: draft[i] },
    })
  );
  // The order's units without an invoice aren't of any kind: only the item's
  // number has them.
  if (counted.isPartly && q(rest.reduce((a, n) => a + n, 0)) > asked) {
    if (rest.filter((n) => n > 0).length > 1) return { lines, isKnown: false };
    for (const [i, n] of rest.entries()) rest[i] = Math.min(n, asked);
  }
  // Of lines of one kind the last ones, as before.
  for (let i = lines.length - 1; i >= 0; i--) {
    const at = kindOf(kinds, onDraft[i])!;
    lines[i].credited = q(Math.min(rest[at], lines[i].units));
    rest[at] = q(rest[at] - lines[i].credited!);
  }
  return { lines, isKnown };
}

/**
 * `units` by line of the draft, or null where it can't be told of which lines
 * they are.
 */
export function unitsByLine(
  { lines, isKnown, loose }: CreditedLines,
  units: number
): Map<number, number> | null {
  const asLoose = () => (loose ? unitsByLine(loose, units) : null);
  const last = [...lines].reverse();
  const from = (its: { line: number; most: number }[]) => {
    const out = new Map<number, number>();
    let rest = units;
    for (const { line, most } of its) {
      const n = q(Math.min(rest, most));
      if (n > 0) out.set(line, n);
      rest = q(rest - n);
    }
    return out;
  };
  const sum = (ns: number[]) => q(ns.reduce((a, n) => a + n, 0));
  if (
    lines.every((l) => isAlike(l, lines[0])) ||
    units === sum(lines.map((l) => l.units))
  )
    return from(last.map((l) => ({ line: l.line, most: l.units })));
  const its = last.filter((l) => l.credited);
  const all = sum(its.map((l) => l.credited!));
  const isOne = its.every((l) => isAlike(l, its[0]));
  if (!isKnown || !(units === all || (isOne && units < all))) return asLoose();
  return from(its.map((l) => ({ line: l.line, most: l.credited! })));
}
