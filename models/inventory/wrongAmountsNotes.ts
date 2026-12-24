/**
 * Issue 348: goods with more than one debit note, or with a note beside units
 * that were never billed. Which units a note is for is read from what it
 * posted, as the next posting reads it (noteUnits.ts), not worked out by a
 * rule of the list's own. When no unit is left that no bill was for, each unit
 * kept has the same part of the bills, but for those a note took off the cost.
 * Read-only.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { BillParts, SOLD } from './billParts';
import type { UnitEvent } from './billParts';
import { PostedNotes, receiptBilling } from './receiptBilling';
import type { ReceiptBilling } from './receiptBilling';
import { receiptEvents } from './receiptEvents';
import { valuationMethodOf } from './valuation';
import type { ValuedEntry } from './valuation';
import { add, eachOf, goodsKey, near, unitsOf } from './wrongAmountsParts';
import type { CantTell, Goods, NotesRead, Receipt } from './wrongAmountsParts';
import type { Walked } from './wrongAmountsWalk';

/** Fills in `notesRead` of the goods it is for, or why they can't be told. */
export async function readNotes(
  fyo: Fyo,
  receipts: Map<string, Receipt>,
  entries: ValuedEntry[],
  toDate: string,
  yearOf: (day: string) => Promise<string>
): Promise<void> {
  const cost = String(fyo.singles.InventorySettings?.costOfGoodsSold ?? '');
  const average = valuationMethodOf(fyo) === 'MovingAverage';
  const accountOf = (place: string) =>
    place === SOLD
      ? cost
      : place.startsWith('["issued"')
      ? (JSON.parse(place) as string[])[1]
      : null;
  const notes = new PostedNotes(fyo);
  for (const r of receipts.values()) {
    const mine = [...r.goods].filter(([, g]) => needsNotes(g));
    if (!mine.length) continue;
    const billing = await receiptBilling(
      fyo,
      r.name,
      toDate,
      undefined,
      undefined,
      undefined,
      undefined,
      notes
    );
    const items = [...new Set(mine.map(([, g]) => g.item))];
    const story = { toDate, notes: true, read: notes };
    const events = await receiptEvents(fyo, r.name, items, story);
    for (const [key, g] of mine) {
      const now = billing.get(key);
      const own = events.get(key);
      const read = now && own ? await readOne(r.name, key, g, now, own) : null;
      if (!read || typeof read === 'string') r.cant ??= read ?? 'returned';
      g.notesRead = !read || typeof read === 'string' ? NOTHING : read;
    }
  }

  async function readOne(
    receipt: string,
    key: string,
    g: Goods,
    now: ReceiptBilling,
    events: UnitEvent[]
  ): Promise<NotesRead | CantTell> {
    if (neverBilled(events) > 0) return 'partlyBilled';
    const first = events.findIndex((e) => e.kind === 'note');
    const since = events.slice(first);
    // Which of the units off the cost a customer brought back isn't followed.
    if (since.some((e) => e.kind === 'back' && e.units > 0)) return 'returned';
    // Two bills with another VAT or discount: whose units they are isn't told.
    const each = eachOf(g);
    const puts = [...g.lines.flatMap((l) => l.puts), ...g.again];
    if (puts.some((p) => Math.abs(p.up - each * p.units) > 2 + p.units))
      return 'returned';
    if (average && !isAlone(receipt, key)) return 'returned';
    const { parts } = BillParts.of(valuationMethodOf(fyo), events);
    if (parts.unsure) return 'returned';
    const off = since.some((e) => e.kind === 'bill')
      ? await afterBills(events, since, parts)
      : await afterNotes(since);
    return typeof off === 'string' ? off : { here: now.noted, off };
  }

  /** What the notes posted. */
  async function afterNotes(
    since: UnitEvent[]
  ): Promise<NotesRead['off'] | CantTell> {
    const off: NotesRead['off'] = [];
    for (const e of since) {
      if (e.kind !== 'note') continue;
      if (e.posted?.made) return 'made';
      const year = await yearOf(e.day!);
      const issued = [...(e.posted?.issued ?? [])];
      const sold = issued.reduce((n, [, k]) => near(n - k), e.units);
      for (const [place, units] of [...issued, [SOLD, sold] as const])
        off.push({ account: accountOf(place)!, year, units });
    }
    return off;
  }

  /** And a new bill put it back on some of them. */
  async function afterBills(
    events: UnitEvent[],
    since: UnitEvent[],
    parts: BillParts
  ): Promise<NotesRead['off'] | CantTell> {
    if (events.some((e, i) => i && e.day! < events[i - 1].day!)) return 'late';
    const years = new Set<string>();
    for (const e of since)
      if (e.kind === 'note' || e.kind === 'bill')
        years.add(await yearOf(e.day!));
    const [year, other] = years;
    if (other) return 'returned';
    const off: NotesRead['off'] = [];
    for (const p of parts.places()) {
      const units = near(p.units - p.billed);
      if (p.inStock || !(units > 0)) continue;
      const account = accountOf(p.place);
      if (!account) return 'made';
      off.push({ account, year, units });
    }
    return off;
  }

  /** Whether no goods of another origin were ever in their average. */
  function isAlone(receipt: string, key: string): boolean {
    const its = entries.filter((e) => goodsKey(e.item, e.batch) === key);
    return its.every(
      (e) =>
        !(e.quantity > 0) ||
        e.referenceType === ModelNameEnum.Shipment ||
        e.referenceName === receipt ||
        its.some((x) => x.quantity < 0 && x.referenceName === e.referenceName)
    );
  }
}

/** Units kept that no bill was ever for. */
function neverBilled(events: UnitEvent[]): number {
  let units = 0;
  for (const e of events)
    if (e.kind === 'in') units += e.units;
    else if (e.kind === 'bill') units -= e.units - (e.again ?? 0);
    else if (e.kind === 'returned') units -= e.units;
    else if (e.kind === 'billedBack' && !e.noted) units -= e.units;
  return near(units);
}

const NOTHING: NotesRead = { here: 0, off: [] };

/** One note after all were billed is followed by day, as before (issue 343). */
function needsNotes(g: Goods): boolean {
  if (!g.notes.length) return false;
  const [first, ...more] = [...new Set(g.notes.map((n) => n.created))].sort();
  const billed = near(g.lines.reduce((a, l) => a + l.billed, 0));
  return (
    more.length > 0 ||
    billed < unitsOf(g) ||
    g.lines.some((l) => l.puts.some((p) => p.created > first))
  );
}

/**
 * At average cost, instead of what the walk followed by day for them; first
 * in, first out it did the units (`rightOf`), and only the notes are missing.
 */
export function putNotesRight(
  r: Receipt,
  walked: Walked,
  average: boolean
): void {
  for (const [key, g] of r.goods) {
    if (!g.notesRead) continue;
    const each = eachOf(g);
    const { here, off } = g.notesRead;
    r.rightOpen -= here * each;
    for (const to of [r.right, r.whole]) {
      if (average) {
        const kind = to === r.right ? 'right' : 'whole';
        for (const x of walked.costs)
          if (x.kind === kind && x.goods === key)
            add(to.cost, `${x.account}\u0000${x.year}`, -x.amount);
        const year = g.lines.reduce((y, l) => (l.year > y ? l.year : y), '');
        for (const x of walked.gone)
          if (x.receipt === r.name && x.goods === key && x.account !== null)
            add(
              to.cost,
              `${x.account}\u0000${year > x.year ? year : x.year}`,
              x.units * each
            );
        for (const [place, s] of to.stock) {
          const [item, , batch] = place.split('\u0000');
          if (goodsKey(item, batch) === key)
            to.stock.set(place, { ...s, amount: s.units * each });
        }
      }
      for (const x of off)
        add(to.cost, `${x.account}\u0000${x.year}`, -x.units * each);
    }
  }
}
