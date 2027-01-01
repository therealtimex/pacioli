/**
 * Issue 488: of two debit notes for goods of one receipt, the second counts on
 * the first: it finds fewer units still in stock, or that went back before.
 * With the first cancelled alone, what the second put on the cost of goods
 * sold stays, and 3389 is off by it. Here each later note is read again as it
 * was entered, by the rule of its draft (`noteBackParts`), with the first one
 * and without it.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { getPeriodLock } from 'models/closing/periodLock';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import {
  EVERY_DAY,
  keyOf,
  noteBackParts,
  postedAt,
  PostedNotes,
  receiptBilling,
} from './receiptBilling';
import type { NoteBackPart, NoteLine, NoteRead } from './receiptBilling';
import { creditFirst } from './creditFirst';
import { receiptOf, receivedNotBilledAccount } from './receiptDiscount';
import { refsOf, SwapsSinceError } from './standsFirst';
import type { DocumentRef } from './standsFirst';
import { ValuationMethod } from './types';
import { receiptRatesOf, sourceOf, valuationMethodOf } from './valuation';

const INVOICE = ModelNameEnum.PurchaseInvoice as string;
const RECEIPT = ModelNameEnum.PurchaseReceipt as string;
export const LEAST = 1e-6;

/** A later debit note that counts on the one that is cancelled. */
export interface CountsOnIt {
  name: string;
  /** What 3389 is then off by (signed); null: Pacioli can't say how much. */
  off: Money | null;
}

/** One line of a note: how its units were shared out. */
interface LineRead {
  key: string;
  units: number;
  atNet: number;
  noted: number;
  rated: number;
  extra: Money;
}

/** By line of `lines`; one without a part is all of goods that went back. */
export function byLine(
  fyo: Fyo,
  lines: (NoteLine & { index: number })[],
  parts: NoteBackPart[]
): LineRead[] {
  return lines.map((l) => {
    const own = parts.filter((p) => p.index === l.index);
    const [first] = own;
    return {
      key: l.key,
      units: l.units,
      atNet: first ? first.atNet : l.units,
      noted: own.reduce((a, p) => a + (p.noted ?? 0), 0),
      rated: first ? first.rated : 0,
      extra: first ? first.extra : fyo.pesa(0),
    };
  });
}

export const isSame = (a: number, b: number) => Math.abs(a - b) < LEAST;

/**
 * The posted debit notes for goods of `receipt`, in the order they posted; or
 * those of its bills that were cancelled.
 */
export async function notesOf(fyo: Fyo, receipt: string, cancelled = false) {
  const names = async (filters: Record<string, unknown>) =>
    (await fyo.db.getAllRaw(INVOICE, {
      fields: ['name', 'returnAgainst'],
      filters: { submitted: true, ...filters } as never,
    })) as { name: string; returnAgainst?: string }[];
  const bills = (
    await names({ backReference: receipt, cancelled: false })
  ).filter((r) => !r.returnAgainst);
  if (!bills.length) return [];
  const notes = (
    await names({
      ...{ returnAgainst: ['in', bills.map((b) => b.name)], cancelled },
    })
  ).map((r) => r.name);
  const times = await postedAt(fyo, notes);
  // The clock of a computer can go back; the ledger's own numbers don't.
  const rows = new Map<string, number>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name', 'referenceName'],
    filters: { referenceName: ['in', notes] },
  })) as { name: unknown; referenceName: unknown }[]) {
    const name = String(r.referenceName);
    rows.set(name, Math.min(rows.get(name) ?? Infinity, Number(r.name)));
  }
  return notes
    .map((name) => ({
      ...{ name, at: times.get(name) ?? '', row: rows.get(name) ?? 0 },
    }))
    .sort((a, b) => a.row - b.row);
}

/**
 * The later debit notes that count on `note`, the first one first. `without`
 * (`sourceOf`): as if these were cancelled already.
 */
export async function notesCountingOn(
  note: Invoice,
  without: Set<string> = new Set()
): Promise<CountsOnIt[]> {
  const { fyo } = note;
  if (note.schemaName !== INVOICE || !note.isReturn) return [];
  if (!note.returnAgainst) return [];
  const bill = (await fyo.doc.getDoc(INVOICE, note.returnAgainst)) as Invoice;
  const receipt = await receiptOf(bill);
  if (!receipt) return [];
  const all = await notesOf(fyo, receipt);
  const at = all.findIndex((n) => n.name === note.name);
  const later = all
    .slice(at + 1)
    .filter((n) => !without.has(sourceOf(INVOICE, n.name)));
  if (at < 0 || !later.length) return [];

  const read = new PostedNotes(fyo);
  const seen = { notes: new Map<string, number[]>(), invoices: new Map() };
  const splits = new Map<string, NoteRead>();
  const every = [EVERY_DAY, undefined, seen, undefined, splits, read] as const;
  await receiptBilling(fyo, receipt, ...every);
  const ownLines = await read.lines(String(note.name));
  const keys = new Set(ownLines.map((l) => l.key));

  const rates = await receiptRatesOf(fyo, receipt);
  const itself = sourceOf(INVOICE, String(note.name));
  const more = new Map<string, { atNet: number; noted: number }>();
  const out: CountsOnIt[] = [];
  for (const { name, at: before } of later) {
    const it = (await fyo.doc.getDoc(INVOICE, name, {
      skipDocumentCache: true,
    })) as Invoice;
    const lines = indexed(it, await read.lines(name));
    if (!lines.some((l) => keys.has(l.key))) continue;
    // Posted after it, with an earlier time: the times can't say what was there.
    if (before < all[at].at) {
      out.push({ name, off: null });
      continue;
    }
    const ask = async (gone: Set<string>, shifted?: typeof more) =>
      byLine(
        fyo,
        lines,
        await noteBackParts(it, read, {
          ...{ before, splits, without: gone },
          ...(shifted ? { more: shifted } : {}),
        })
      );
    const posted = splits.get(name);
    const asPosted = await ask(new Set());
    // Only a reading that gives what it posted can say what it would have.
    const isKnown = lines.every(
      (l, i) =>
        (!l.perUnit && !l.even) ||
        (isSame(asPosted[i].rated, posted?.rated[i] ?? 0) &&
          isSame(asPosted[i].noted, posted?.noted[i] ?? 0))
    );
    if (!isKnown) {
      out.push({ name, off: null });
      continue;
    }
    const now = without.size ? await ask(without) : asPosted;
    const then = await ask(new Set([...without, itself]), more);
    let off = fyo.pesa(0);
    let counts = false;
    let isSure = true;
    for (const key of new Set(lines.map((l) => l.key))) {
      const its = lines.flatMap((l, i) =>
        l.key === key ? [{ l, now: now[i], then: then[i] }] : []
      );
      const sum = (of: (r: LineRead) => number) =>
        its.reduce((a, x) => a + of(x.then) - of(x.now), 0);
      const [atNet, noted] = [sum((r) => r.atNet), sum((r) => r.noted)];
      const was = more.get(key) ?? { atNet: 0, noted: 0 };
      more.set(key, { atNet: was.atNet + atNet, noted: was.noted + noted });
      const isMoved = its.some((x) => !isSame(x.now.rated, x.then.rated));
      const isBack = !isSame(atNet, 0);
      const isOneRate =
        new Set(
          (rates.get(key)?.each ?? []).map((r) => r.value.float / r.units)
        ).size <= 1 &&
        new Set(
          [
            ...ownLines.filter((l) => l.key === key),
            ...its.map((x) => x.l),
          ].map((l) => l.perUnit)
        ).size <= 1;
      if (!isMoved && (!isBack || isOneRate)) continue;
      counts = true;
      const isOneLine = new Set(its.map((x) => x.l.perUnit)).size <= 1;
      isSure &&= isOneRate || (isOneLine && !isBack);
      for (const x of its) off = off.add(x.then.extra).sub(x.now.extra);
    }
    if (counts) out.push({ name, off: isSure ? off : null });
  }
  return out;
}

/** `noteLines` with the place of each in the note. */
export function indexed(note: Invoice, lines: NoteLine[]) {
  const account = receivedNotBilledAccount(note.fyo);
  const at = ((note.items ?? []) as { account?: string }[]).flatMap((x, i) =>
    x.account === account ? [i] : []
  );
  return lines.map((l, i) => ({ ...l, index: at[i] }));
}

/**
 * What can go before `note` is cancelled, in its order; null where the later
 * notes can't: one is in a closed month, or paid, or its goods went on.
 */
async function orderBefore(
  note: Invoice,
  later: DocumentRef[]
): Promise<DocumentRef[] | null> {
  const { cancelOrder } = await import('./cancelOrder');
  const order = await cancelOrder(note);
  if ('stop' in order) return null;
  // A draft in the way is asked for once the first of them is.
  if ('draft' in order) return later;
  return order.steps.map(({ schemaName, name }) => ({ schemaName, name }));
}

/**
 * At average cost, with several prices of an item of `note` on the receipt:
 * whether a goods return posted after it, and before one of the notes in
 * `steps`, stays. It counted on `note`, and a later note that is entered again
 * counts the same units once more.
 */
export async function returnStaysBetween(
  note: Invoice,
  steps: DocumentRef[],
  without: Set<string> = new Set()
): Promise<boolean> {
  const { fyo } = note;
  if (note.schemaName !== INVOICE || !note.isReturn) return false;
  if (valuationMethodOf(fyo) === ValuationMethod.FIFO) return false;
  const notes = steps.filter((s) => s.schemaName === INVOICE);
  if (!notes.length || !note.returnAgainst) return false;
  const bill = (await fyo.doc.getDoc(INVOICE, note.returnAgainst)) as Invoice;
  const receipt = await receiptOf(bill);
  if (!receipt) return false;
  const rates = await receiptRatesOf(fyo, receipt);
  const several = new Set(
    (note.items ?? [])
      .map((i) => keyOf(String(i.item), i.batch))
      .filter((key) => (rates.get(key)?.prices ?? 0) > 1)
  );
  if (!several.size) return false;
  const gone = new Set([
    ...without,
    ...steps.map((s) => sourceOf(s.schemaName, s.name)),
  ]);
  const names = (
    (await fyo.db.getAllRaw(RECEIPT, {
      fields: ['name'],
      filters: { returnAgainst: receipt, submitted: true, cancelled: false },
    })) as { name: string }[]
  )
    .map((r) => r.name)
    .filter((name) => !gone.has(sourceOf(RECEIPT, name)));
  if (!names.length) return false;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['referenceName', 'item', 'batch'],
    filters: { referenceType: RECEIPT, referenceName: ['in', names] },
  })) as { referenceName: string; item: string; batch: string | null }[];
  const returns = [
    ...new Set(
      rows
        .filter((r) => several.has(keyOf(r.item, r.batch)))
        .map((r) => r.referenceName)
    ),
  ];
  if (!returns.length) return false;
  const own = String(note.name);
  const at = await postedAt(fyo, [
    ...[own, ...returns],
    ...notes.map((n) => n.name),
  ]);
  const since = at.get(own) ?? '';
  const last = notes
    .map((n) => at.get(n.name) ?? '')
    .sort()
    .pop()!;
  return returns.some((name) => {
    const time = at.get(name) ?? '';
    return time > since && time < last;
  });
}

const latestFirst = (counting: CountsOnIt[]) =>
  refsOf(INVOICE, counting.map((c) => c.name).reverse());

/** Its own month is closed: the lock refuses it, and names no steps. */
async function isClosed(note: Invoice): Promise<boolean> {
  const { lockDate } = await getPeriodLock(note.fyo);
  const date = calendarDateString(note.date);
  return !!lockDate && !!date && date <= lockDate;
}

/**
 * A debit note isn't cancelled alone while a later one counts on it: that one
 * goes first, and is entered again after it. Where that can't be done, it is
 * not refused, and `notesLeftOff` says what stays. `without`: asked for a list
 * of steps, which finds itself what can go.
 */
async function assertNoneCounts(
  note: Invoice,
  without?: Set<string>
): Promise<void> {
  const counting = await notesCountingOn(note, without);
  if (!counting.length) return;
  const later = latestFirst(counting);
  if (without && (await returnStaysBetween(note, later, without))) return;
  const first = without ? later : await orderBefore(note, later);
  if (!first) return;
  if (!without && (await returnStaysBetween(note, [...later, ...first])))
    return;
  const name = String(note.name);
  // All of them are entered again, also one that only counts on a later note.
  const { askedOfBills, keepLinks, toEnterAgain } = await import(
    './costsTaken'
  );
  const all = await toEnterAgain(note.fyo, first);
  const namesOf = (docs: DocumentRef[]) => docs.map((d) => d.name).join(', ');
  const { asked, bills, lost } = await askedOfBills(note.fyo, first, true);
  // A later bill of the same receipt can be among them: it is no note.
  const its = all.filter(
    (d) => d.schemaName === INVOICE && !bills.includes(d.name)
  );
  const isOne = its.length === 1;
  const notes = namesOf(its);
  const why =
    `Pacioli can't cancel debit note ${name} on its own. Cancelling it could ` +
    `change how Pacioli calculates the amounts for ${notes}.`;
  // A goods return among the steps has a check of its own.
  const credit = await creditFirst(note.fyo, first);
  const words = [
    why,
    `Check ${
      isOne ? 'both' : 'all the'
    } notes against the supplier's documents.`,
    `If ${name} is correct, leave it in place.`,
    ...asked,
    ...(credit ? [credit.words] : []),
    `If only ${name} is wrong and ${
      lost.length
        ? 'the later documents can be entered again as described below'
        : `you can enter ${namesOf(all)} again exactly as before`
    }, cancel ${namesOf(first)} first${
      first.length === 1 ? '' : ', in the order shown'
    }, then ${name}.`,
    its.length === all.length
      ? `Re-enter only ${notes} in Pacioli${
          isOne ? '' : ', in that order,'
        } against the same bill, with ${
          isOne ? 'its original date' : 'their original dates'
        }, lines, quantities, prices, discounts and VAT.`
      : lost.length
      ? `Then re-enter only ${namesOf(all)}, in that order. ${keepLinks(
          all,
          lost
        )}`
      : `Then re-enter only ${namesOf(
          all
        )}, in that order, each with its original date, details and links.`,
    'Use the existing supplier credit.',
    'If unsure, cancel nothing and ask your accountant.',
  ].join(' ');
  throw new SwapsSinceError(name, why, words, first);
}

/** The later notes that `note`'s cancel leaves off, as none of them can go. */
export async function notesLeftOff(note: Invoice): Promise<CountsOnIt[]> {
  const counting = await notesCountingOn(note);
  if (!counting.length || (await isClosed(note))) return [];
  return (await orderBefore(note, latestFirst(counting))) ? [] : counting;
}

/** Called through this, so that a spec can cancel as before issue 488. */
export const NotesSince = { assertNone: assertNoneCounts };
