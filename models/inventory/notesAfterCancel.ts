/**
 * Issue 488, afterwards: a debit note was cancelled while a later one for goods
 * of the same receipt stood that had been worked out with it. Read again in
 * their order, the notes that stand now would put another number of units on
 * the cost of goods sold. It reads what is posted, and changes nothing.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { byLine, indexed, isSame, notesOf } from './notesSince';
import {
  EVERY_DAY,
  keyOf,
  noteBackParts,
  postedAt,
  postedTimes,
  PostedNotes,
  receiptBilling,
  returnedOf,
} from './receiptBilling';
import type { NoteRead } from './receiptBilling';
import { receiptOf } from './receiptDiscount';
import { receiptRatesOf } from './valuation';

const INVOICE = ModelNameEnum.PurchaseInvoice as string;

export interface NotesOff {
  receipt: string;
  /** Cancelled while the others stood. */
  cancelled: string[];
  /** The later notes that were worked out with them. */
  later: { name: string; date: string }[];
  /**
   * What the receipt's notes up to that day leave on 3389, before any journal
   * entry; null: Pacioli can't say how much.
   */
  off: Money | null;
}

type Shift = Map<string, { atNet: number; noted: number }>;

const add = (to: Shift, key: string, atNet: number, noted: number) => {
  const was = to.get(key) ?? { atNet: 0, noted: 0 };
  to.set(key, { atNet: was.atNet + atNet, noted: was.noted + noted });
};

/** The receipts of bills with a cancelled debit note. */
async function receiptsToRead(fyo: Fyo): Promise<string[]> {
  const gone = (await fyo.db.getAllRaw(INVOICE, {
    fields: ['returnAgainst'],
    filters: { submitted: true, cancelled: true },
  })) as { returnAgainst?: string | null }[];
  const out = new Set<string>();
  for (const bill of new Set(gone.map((r) => r.returnAgainst))) {
    if (!bill) continue;
    const doc = (await fyo.doc.getDoc(INVOICE, bill)) as Invoice;
    const receipt = doc.cancelled ? null : await receiptOf(doc);
    if (receipt) out.add(receipt);
  }
  return [...out];
}

/**
 * As of `toDate`: receipts whose debit notes up to that day are off in total,
 * with a note dated from `fromDate` on that is. A note entered again with a
 * later date changes nothing before that date.
 */
export async function notesAfterCancel(
  fyo: Fyo,
  { fromDate, toDate }: { fromDate: string; toDate: string }
): Promise<NotesOff[]> {
  if (!isVietnamCompany(fyo)) return [];
  const out: NotesOff[] = [];
  for (const receipt of await receiptsToRead(fyo)) {
    const one = await offOf(fyo, receipt, fromDate, toDate);
    if (one) out.push(one);
  }
  return out;
}

/** The goods returns of `receipt` that stand, by when they were posted. */
async function returnsOf(fyo: Fyo, receipt: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
    fields: ['name', 'date'],
    filters: { returnAgainst: receipt, submitted: true, cancelled: false },
  })) as { name: string; date: unknown }[];
  const times = await postedAt(
    fyo,
    rows.map((r) => r.name)
  );
  return rows
    .map((r) => ({
      name: r.name,
      at: times.get(r.name) ?? '',
      date: String(calendarDateString(r.date)),
    }))
    .sort((a, b) => (a.at === b.at ? 0 : a.at < b.at ? -1 : 1));
}

async function offOf(
  fyo: Fyo,
  receipt: string,
  fromDate: string,
  toDate: string
): Promise<NotesOff | null> {
  const live = await notesOf(fyo, receipt);
  const gone = await notesOf(fyo, receipt, true);
  const times = await postedTimes(
    fyo,
    gone.map((n) => n.name)
  );
  type Note = typeof live[number];
  /** Those that were cancelled later, and stood when `k` posted. */
  const stoodAt = (k: Note) =>
    gone.filter(
      (g) =>
        g.row < k.row &&
        g.at < k.at &&
        k.at < String(times.get(g.name)?.cancelled ?? '')
    );
  if (!live.some((k) => stoodAt(k).length)) return null;

  const read = new PostedNotes(fyo);
  const seen = { notes: new Map<string, number[]>(), invoices: new Map() };
  const splits = new Map<string, NoteRead>();
  const every = [EVERY_DAY, undefined, seen, undefined, splits, read] as const;
  await receiptBilling(fyo, receipt, ...every);

  const rates = await receiptRatesOf(fyo, receipt);
  const perUnit = new Map<string, Set<number>>();
  const goneParts = new Map<string, Shift>();
  const shift: Shift = new Map();
  const rated = new Map<string, number>();
  const offs = new Map<string, Money>();
  /** Each note's own change of `rated`; NaN: of units at several rates. */
  const changes = new Map<string, number[]>();
  const found = {
    later: [] as NotesOff['later'],
    cancelled: new Set<string>(),
  };
  let isRecent = false;
  /** Goods of which some went back after a note that is off. */
  const wentBack = new Set<string>();
  /** Of these, those where it isn't known which units that put right. */
  const notTold = new Set<string>();
  /** What one more unit in `rated` changes in `offs`; used at one rate only. */
  const ofUnit = new Map<string, Money>();
  const returns = await returnsOf(fyo, receipt);
  /**
   * Goods that go back take the units first that a note left here. Of those
   * that a note should have left, but didn't, as many are right then.
   */
  const goBack = async (until?: string) => {
    while (returns.length && (!until || returns[0].at < until)) {
      const { name, at, date } = returns.shift()!;
      if (
        ![...shift.values()].some(
          (x) => !isSame(x.noted, 0) || !isSame(x.atNet, 0)
        )
      )
        continue;
      const before = await receiptBilling(
        ...([fyo, receipt, EVERY_DAY, undefined, undefined, at] as const),
        ...([splits, read] as const)
      );
      for (const [key, q, , marked] of await returnedOf(fyo, name)) {
        const { noted: off, atNet } = shift.get(key) ?? { noted: 0, atNet: 0 };
        // Units that had gone back before: which of them these are isn't known.
        if (!isSame(atNet, 0) && date <= toDate) {
          wentBack.add(key);
          notTold.add(key);
        }
        if (isSame(off, 0)) continue;
        const left = before.get(key)?.noted ?? 0;
        const stays = Math.max(0, left + off - q) - Math.max(0, left - q);
        // An older file may not say that they were those.
        if (marked < Math.min(q, left) && !isSame(marked, Math.min(q, left)))
          notTold.add(key);
        add(shift, key, 0, stays - off);
        if (date > toDate) continue;
        wentBack.add(key);
        // Whole units: a note can be off by others too, that it had found
        // back already, and by some of a later month.
        const right = off - stays;
        rated.set(key, (rated.get(key) ?? 0) + right);
        offs.set(
          key,
          (offs.get(key) ?? fyo.pesa(0)).add(
            (ofUnit.get(key) ?? fyo.pesa(0)).mul(right)
          )
        );
      }
    }
  };
  for (const n of [...live, ...gone].sort((a, b) => a.row - b.row)) {
    await goBack(n.at);
    const doc = (await fyo.doc.getDoc(INVOICE, n.name, {
      skipDocumentCache: true,
    })) as Invoice;
    const stood = stoodAt(n);
    const had: Shift = new Map();
    for (const g of stood)
      for (const [key, x] of goneParts.get(g.name) ?? [])
        add(had, key, x.atNet, x.noted);
    const ask = (more: Shift) =>
      noteBackParts(doc, read, { before: n.at, splits, more });
    if (gone.includes(n)) {
      const parts = await ask(had);
      const own: Shift = new Map();
      const first = new Set<number>();
      for (const p of parts) {
        const atNet = first.has(p.index) ? 0 : p.atNet;
        first.add(p.index);
        add(own, keyOf(p.item, p.batch), atNet, p.noted ?? 0);
      }
      goneParts.set(n.name, own);
      continue;
    }
    const lines = indexed(doc, await read.lines(n.name));
    const posted = splits.get(n.name);
    const asPosted = byLine(fyo, lines, await ask(had));
    // Only where the cancelled ones explain what was posted.
    const isKnown = lines.every(
      (l, i) =>
        (!l.perUnit && !l.even) ||
        (isSame(asPosted[i].rated, posted?.rated[i] ?? 0) &&
          isSame(asPosted[i].noted, posted?.noted[i] ?? 0))
    );
    if (!isKnown) return null;
    const now = byLine(fyo, lines, await ask(shift));
    const date = String(calendarDateString(doc.date));
    const isBy = date <= toDate;
    let isOther = false;
    for (const [i, l] of lines.entries()) {
      const [is, was] = [now[i], asPosted[i]];
      add(shift, l.key, is.atNet - was.atNet, is.noted - was.noted);
      const more = is.rated - was.rated;
      if (!isSame(more, 0))
        ofUnit.set(l.key, is.extra.sub(was.extra).div(more));
      if (!isBy) continue;
      rated.set(l.key, (rated.get(l.key) ?? 0) + is.rated - was.rated);
      perUnit.set(l.key, (perUnit.get(l.key) ?? new Set()).add(l.perUnit));
      offs.set(
        l.key,
        (offs.get(l.key) ?? fyo.pesa(0)).add(is.extra).sub(was.extra)
      );
      isOther ||= !isSame(is.rated, was.rated);
    }
    for (const key of isBy ? new Set(lines.map((l) => l.key)) : []) {
      const at = lines.flatMap((l, i) => (l.key === key ? [i] : []));
      const change = (of: 'rated' | 'atNet') =>
        at.reduce((a, i) => a + now[i][of] - asPosted[i][of], 0);
      const isPlain =
        isSame(change('atNet'), 0) &&
        new Set(at.map((i) => lines[i].perUnit)).size <= 1;
      const by = change('rated');
      if (isPlain && isSame(by, 0)) continue;
      changes.set(key, [...(changes.get(key) ?? []), isPlain ? by : NaN]);
    }
    if (!isBy || !isOther || !stood.length) continue;
    found.later.push({ name: n.name, date });
    for (const g of stood) found.cancelled.add(g.name);
    isRecent ||= date >= fromDate;
  }
  await goBack();
  // A note entered again takes the units that became free: then it is right.
  const keys = [...rated].flatMap(([key, n]) => (isSame(n, 0) ? [] : [key]));
  if (!keys.length || !isRecent) return null;
  const isSure = keys.every((key) => {
    const by = changes.get(key) ?? [];
    const isOneRate =
      (perUnit.get(key)?.size ?? 0) <= 1 &&
      new Set((rates.get(key)?.each ?? []).map((r) => r.value.float / r.units))
        .size <= 1;
    // Which of the units went back isn't known then.
    if (wentBack.has(key)) return isOneRate && !notTold.has(key);
    // As at the approval: units of one rate, or each note's at its own.
    return isOneRate || by.every((n) => n > 0) || by.every((n) => n < 0);
  });
  // Two goods that are off in opposite ways: their sum would hide them.
  const each = keys.map((key) => offs.get(key) ?? fyo.pesa(0));
  const isOneWay =
    each.every((m) => m.isPositive() && !m.isZero()) ||
    each.every((m) => m.isNegative());
  return {
    ...{ receipt, cancelled: [...found.cancelled], later: found.later },
    off:
      isSure && isOneWay ? each.reduce((a, m) => a.add(m), fyo.pesa(0)) : null,
  };
}
