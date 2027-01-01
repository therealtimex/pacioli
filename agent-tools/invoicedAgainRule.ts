/**
 * Pacioli (issue 466): when a draft invoice that names no order and no
 * delivery may be for goods that are invoiced already. The rule alone, on
 * documents that invoicedAgain.ts reads; "delivery" is a shipment or a goods
 * receipt.
 *
 * A second sale of the same goods is everyday, so it asks only where a missing
 * delivery says something: where this customer's or supplier's goods come
 * first, and the draft's aren't there.
 *
 * - Goods first goes by which document was made from which. An invoice made
 *   from a delivery has its goods, one that the delivery was made from hasn't,
 *   whatever the day: a shipment made from an invoice takes its date. Both of
 *   one order, or typed by themselves: the earlier day, and on one day the one
 *   entered first.
 * - A delivery covers its units once. An invoice typed by itself takes those
 *   that no linked invoice has: the first ones, or for what is still open, the
 *   latest before it. So it needs every document of this
 *   party, of any day: one left out would make its delivery look open.
 */
const EPS = 1e-6;
/** How far the other invoice's day may be from the draft's, either way. */
export const NEAR_DAYS = 31;
/**
 * The days before the draft in which the goods always came first. Counted on
 * made-up right books: with 90, 1 right invoice in 40 is asked about where
 * some of the goods come later; with a year, 1 in 64.
 */
export const HABIT_DAYS = 365;
/**
 * So long a typed invoice waits for its goods. One whose delivery was never
 * entered would else take today's, and the right invoice of that is asked about.
 * Keep it well below HABIT_DAYS: by the time that such an invoice no longer
 * counts for the habit, it must take no delivery of these months either.
 */
const WAIT_DAYS = 183;

export interface PaperLine {
  item: string;
  /** The order's line, '' without one. */
  order: string;
  /** In the stock unit. */
  units: number;
  /** Without a charge: they use up their delivery, and nobody is asked. */
  isFree?: boolean;
}
/** A posted invoice or delivery, not a return. */
export interface Paper {
  name: string;
  day: string;
  /** When it was entered: for two of one day. */
  entered: string;
  /** What it was made from, '' if nothing. */
  from: string;
  lines: PaperLine[];
  /** Units credited, or sent back, by item. */
  off: Record<string, number>;
  /** The numbers printed on the other side's paper, as compared. */
  numbers: string[];
  /** Still a draft, of the same batch: it takes goods, and is no habit. */
  isDraft?: boolean;
}
export interface Papers {
  invoices: Paper[];
  deliveries: Paper[];
}
export interface InvoicedAgain {
  name: string;
  date: string;
  goods: { item: string; units: number }[];
}

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const before = (a: Paper, b: Paper) =>
  a.day < b.day || (a.day === b.day && a.entered < b.entered);
const inOrder = (a: Paper, b: Paper) =>
  before(a, b) ? -1 : before(b, a) ? 1 : 0;

interface Pool {
  of: Paper;
  item: string;
  left: number;
  /** Used up by lines without a charge. */
  freeTaken: number;
}
/** A paper's lines, less what was credited or went back if `net`. */
function linesOf(paper: Paper, net: boolean): PaperLine[] {
  const off = net ? { ...paper.off } : {};
  return paper.lines.map((l) => {
    const less = Math.min(l.units, off[l.item] ?? 0);
    off[l.item] = (off[l.item] ?? 0) - less;
    return { ...l, units: l.units - less };
  });
}
/** Something on it is charged, and wasn't credited in full. */
const isCharged = (paper: Paper) =>
  linesOf(paper, true).some((l) => !l.isFree && l.units > EPS);

/** Lists by a key, each in the order that things were added. */
class Lists<T> {
  private of = new Map<string, T[]>();
  add(key: string, x: T) {
    const its = this.of.get(key);
    if (its) its.push(x);
    else this.of.set(key, [x]);
  }
  get(key: string): T[] {
    return this.of.get(key) ?? [];
  }
}

/** Which deliveries the invoices use up, and for which the goods came first. */
function useUp(invoices: Paper[], deliveries: Paper[], net: boolean) {
  const pools: Pool[] = [];
  const ofPaper = new Lists<Pool>();
  const madeFrom = new Lists<Pool>();
  const ofOrder = new Lists<Pool>();
  const ofItem = new Lists<Pool>();
  for (const of of [...deliveries].sort(inOrder))
    for (const { item, order, units } of linesOf(of, net)) {
      const pool = { of, item, left: units, freeTaken: 0 };
      pools.push(pool);
      ofPaper.add(`${of.name}\n${item}`, pool);
      if (of.from) madeFrom.add(`${of.from}\n${item}`, pool);
      if (order) ofOrder.add(`${order}\n${item}`, pool);
      ofItem.add(item, pool);
    }
  const needs = [...invoices].sort(inOrder).flatMap((invoice) =>
    linesOf(invoice, net).map((l) => ({
      ...{ invoice, item: l.item, order: l.order, isFree: !!l.isFree },
      ...{ units: l.units, need: l.units, came: 0 },
    }))
  );
  type Need = typeof needs[number];
  const take = (
    n: Need,
    its: Pool[],
    isFirst: (p: Pool) => boolean = (p) => before(p.of, n.invoice)
  ) => {
    for (const p of its) {
      if (n.need <= EPS) return;
      const units = Math.min(n.need, p.left);
      if (units <= EPS) continue;
      n.need -= units;
      p.left -= units;
      if (n.isFree) p.freeTaken += units;
      if (isFirst(p)) n.came += units;
    }
  };
  for (const n of needs) {
    const { name, from } = n.invoice;
    take(n, ofPaper.get(`${from}\n${n.item}`), () => true);
    take(n, madeFrom.get(`${name}\n${n.item}`), () => false);
  }
  for (const n of needs)
    if (n.order) take(n, ofOrder.get(`${n.order}\n${n.item}`));
  const names = new Set(deliveries.map((d) => d.name));
  const isMade = new Set(deliveries.map((d) => d.from).filter(Boolean));
  const typed = needs.filter(
    ({ order, invoice }) =>
      !order && !names.has(invoice.from) && !isMade.has(invoice.name)
  );
  // What is open: the latest delivery before it first. With the oldest first, a
  // forgotten one would be handed on from invoice to invoice, and never grow old.
  const came = new Map<string, { k: number; last: Pool[] }>();
  for (const n of net ? typed : []) {
    const its = ofItem.get(n.item);
    const so = came.get(n.item) ?? { k: 0, last: [] };
    came.set(n.item, so);
    while (so.k < its.length && before(its[so.k].of, n.invoice))
      so.last.push(its[so.k++]);
    while (so.last.length && n.need > EPS) {
      const pool = so.last[so.last.length - 1];
      take(n, [pool]);
      if (pool.left <= EPS) so.last.pop();
    }
  }
  // What is used up stays used up, so each list is gone through once.
  const next = new Map<string, number>();
  for (const n of typed) {
    const its = ofItem.get(n.item);
    let k = next.get(n.item) ?? 0;
    while (
      k < its.length &&
      n.need > EPS &&
      daysBetween(n.invoice.day, its[k].of.day) <= WAIT_DAYS
    ) {
      take(n, [its[k]]);
      if (its[k].left > EPS) break;
      k++;
    }
    next.set(n.item, k);
  }
  const late = new Set(
    needs
      .filter((n) => !n.isFree && n.came < n.units - EPS)
      .map((n) => n.invoice.name)
  );
  return { late, pools };
}

/**
 * What is open of the last year: not a delivery forgotten long ago. Free goods
 * beside charged ones aren't open once some of them are invoiced: an invoice
 * typed by itself often leaves them out. Those that an invoice
 * names are used up already.
 */
function openOf({ invoices, deliveries }: Papers, day: string) {
  const { pools } = useUp(invoices, deliveries, true);
  const of = new Map<Paper, Pool[]>();
  for (const p of pools) of.set(p.of, [...(of.get(p.of) ?? []), p]);
  const open: { of: Paper; item: string; left: number }[] = [];
  for (const [paper, its] of of) {
    if (daysBetween(paper.day, day) > HABIT_DAYS) continue;
    const lines = linesOf(paper, true);
    for (const item of new Set(its.map((p) => p.item))) {
      const sum = (xs: number[]) => xs.reduce((n, x) => n + x, 0);
      const mine = lines.filter((l) => l.item === item);
      const free = mine.filter((l) => l.isFree);
      const ofIt = its.filter((p) => p.item === item);
      const left = sum(ofIt.map((p) => p.left));
      const isUsed = left < sum(mine.map((l) => l.units)) - EPS;
      const unnamed =
        sum(free.map((l) => l.units)) - sum(ofIt.map((p) => p.freeTaken));
      const beside =
        isUsed && free.length < mine.length ? Math.max(0, unnamed) : 0;
      if (left - beside > EPS)
        open.push({ of: paper, item, left: left - beside });
    }
  }
  return open;
}

/** The deliveries that no invoice has used up, with goods of this draft. */
export function notInvoiced(
  draft: { day: string; lines: PaperLine[] },
  papers: Papers
): InvoicedAgain[] {
  const items = new Set(draft.lines.map((l) => l.item));
  const out = new Map<string, InvoicedAgain>();
  for (const { of, item, left } of openOf(papers, draft.day)) {
    if (!items.has(item)) continue;
    const one = out.get(of.name) ?? { name: of.name, date: of.day, goods: [] };
    const its = one.goods.find((g) => g.item === item);
    if (its) its.units += left;
    else one.goods.push({ item, units: left });
    out.set(of.name, one);
  }
  return [...out.values()];
}

/** One number can be the other's end: "C26TAA-123" and "123". */
const maybeSame = (a: string, b: string) =>
  a === b || a.endsWith(`-${b}`) || b.endsWith(`-${a}`);
const isOtherPaper = (a: string[], b: string[]) =>
  a.length > 0 &&
  b.length > 0 &&
  !a.some((x) => b.some((y) => maybeSame(x, y)));

export function invoicedAgain(
  draft: { day: string; lines: PaperLine[]; numbers: string[] },
  papers: Papers
): InvoicedAgain[] {
  const since = (p: Paper) => daysBetween(p.day, draft.day);
  // Credited in full: a wrong one that was put right is no habit, and has no
  // goods that another one could need.
  const charged = papers.invoices.filter(isCharged);
  const { late } = useUp(charged, papers.deliveries, false);
  const isHabit = charged
    .filter((p) => since(p) <= HABIT_DAYS && since(p) >= -NEAR_DAYS)
    .every((p) => p.isDraft || !late.has(p.name));
  if (!isHabit) return [];
  const delivered = new Set(papers.deliveries.map((d) => d.name));
  const near = papers.invoices.filter(
    (p) =>
      Math.abs(since(p)) <= NEAR_DAYS &&
      // An order's invoice in the same batch asks about this one itself
      // (looseInvoices.ts).
      (p.lines.some((l) => l.order) ? !p.isDraft : delivered.has(p.from)) &&
      !isOtherPaper(p.numbers, draft.numbers)
  );
  const open = new Map<string, number>();
  for (const p of openOf(papers, draft.day))
    open.set(p.item, (open.get(p.item) ?? 0) + p.left);
  const own = new Map<string, number>();
  for (const l of draft.lines.filter((x) => !x.isFree))
    own.set(l.item, (own.get(l.item) ?? 0) + l.units);
  const found = new Map<string, InvoicedAgain>();
  for (const [item, units] of own) {
    if (units <= (open.get(item) ?? 0) + EPS) continue;
    const its = near
      .map((p) => ({
        p,
        units: linesOf(p, true)
          .filter((l) => l.item === item && !l.isFree)
          .reduce((n, l) => n + l.units, 0),
      }))
      .filter((x) => x.units > EPS);
    if (its.reduce((n, x) => n + x.units, 0) < units - EPS) continue;
    for (const { p, units: n } of its) {
      const one = found.get(p.name) ?? { name: p.name, date: p.day, goods: [] };
      one.goods.push({ item, units: n });
      found.set(p.name, one);
    }
  }
  const away = (x: InvoicedAgain) => Math.abs(daysBetween(x.date, draft.day));
  return [...found.values()].sort(
    (a, b) =>
      away(a) - away(b) || a.name.localeCompare(b.name, 'en', { numeric: true })
  );
}
