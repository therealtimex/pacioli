/**
 * An entry in another currency that is dated before entries posted on the same
 * account: what has to be cancelled first, the newest first, so that it can be
 * posted and those entered again after it. The whole way is looked at before a
 * step is named: whoever is stopped at the third step has books that are worse
 * than before. Reads only.
 */
import type { Fyo } from 'fyo';
import { BaseError } from 'fyo/utils/errors';
import { assertNotClearedByBankLine } from 'models/bank/errors';
import { getPeriodLock } from 'models/closing/periodLock';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import {
  assertPaymentsBeforeRates,
  ForeignCurrencyError,
  laterForeignEntries,
  laterThanRates,
} from './foreignCurrency';
import type { ForeignCurrencyEntry, LaterForeign } from './foreignCurrency';
import type { JournalEntry } from './JournalEntry';

/** With more, whether it is worth it comes first: none is named then. */
export const MOST_LATER_ENTRIES = 10;

export interface LaterEntry {
  name: string;
  date: string;
}

export type LaterEntriesWay =
  /** In this order: the newest first. */
  | { entries: LaterEntry[] }
  /** More than are named. */
  | { moreThan: number }
  /** Cancelling isn't the way, for this one; `bank`: only with more work. */
  | { stop: LaterEntry & { by: 'closed' | 'bank' | 'other' | 'note' } };

type Raw = Record<string, unknown>;
const dayOf = (v: unknown) => storedCalendarDate(v as string) ?? '';

/**
 * `entry` can't be posted on its date. An entry between two banks is on two
 * accounts: once cancelled, it can't come back on its date either while the
 * other account has later ones. So those are cancelled, too. Nor can exchange
 * rates of a period's end while a payment of an invoice they restate, from any
 * account, is dated after them. A credit or debit note after them isn't an
 * entry, and more hangs on it: then there is no list.
 */
export async function laterEntriesWay(
  entry: ForeignCurrencyEntry
): Promise<LaterEntriesWay> {
  const fyo = entry.fyo;
  // Those that came later can be closed only if its own day is.
  const { lockDate } = await getPeriodLock(fyo);
  const until = [String(lockDate ?? ''), await lastClosing(fyo)].sort().pop()!;
  const date = dayOf(entry.date);
  if (date <= until) {
    const name = entry.notInserted ? undefined : entry.name;
    return { stop: { name: name ?? 'this entry', date, by: 'closed' } };
  }
  const found = new Map<string, JournalEntry>();
  const notes = new Set<string>();
  const open: ForeignCurrencyEntry[] = [entry];
  for (let next = open.pop(); next; next = open.pop()) {
    const later = await laterForeignEntries(next);
    const names = later.flatMap((l) => l.entries);
    // It grows: what stands after rates is asked as soon as those are found.
    for (const name of names) {
      if (found.has(name) || notes.has(name) || name === entry.name) continue;
      const type = ModelNameEnum.JournalEntry;
      if (!(await fyo.db.exists(type, name))) {
        notes.add(name);
        continue;
      }
      const doc = (await fyo.doc.getDoc(type, name, {
        skipDocumentCache: true,
      })) as JournalEntry;
      found.set(name, doc);
      open.push(doc);
      names.push(...(await laterThanRates(doc)));
    }
    if (found.size > MOST_LATER_ENTRIES) break;
  }
  const all = await inOrder(fyo, [...found.keys()]);
  const [name] = [...notes].sort();
  const note: LaterEntriesWay | null = name
    ? { stop: { name, date: await noteDay(fyo, name), by: 'note' } }
    : null;
  if (all.length > MOST_LATER_ENTRIES)
    return note ?? { moreThan: MOST_LATER_ENTRIES };
  // What can't be done at all goes before what is only more work.
  for (const e of all)
    if (await isHeld(found.get(e.name)!))
      return { stop: { ...e, by: 'other' } };
  if (note) return note;
  for (const e of all)
    if (await isMatched(found.get(e.name)!))
      return { stop: { ...e, by: 'bank' } };
  return { entries: all };
}

/** The day of a credit or debit note. */
async function noteDay(fyo: Fyo, name: string): Promise<string> {
  for (const type of [
    ModelNameEnum.SalesInvoice,
    ModelNameEnum.PurchaseInvoice,
  ])
    if (await fyo.db.exists(type, name))
      return dayOf(await fyo.getValue(type, name, 'date'));
  return '';
}

/** The newest first; of one day, the one that was posted last. */
async function inOrder(fyo: Fyo, names: string[]): Promise<LaterEntry[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'date', 'created'],
    filters: {
      referenceType: ModelNameEnum.JournalEntry,
      referenceName: ['in', names],
      reverted: false,
    },
  })) as Raw[];
  const at = new Map<string, { date: string; key: string }>();
  for (const r of rows) {
    const date = dayOf(r.date);
    const key = `${date} ${new Date(String(r.created)).toISOString()}`;
    const name = String(r.referenceName);
    if (key > (at.get(name)?.key ?? '')) at.set(name, { date, key });
  }
  return [...at]
    .sort(([a, x], [b, y]) => (x.key + a < y.key + b ? 1 : -1))
    .map(([name, { date }]) => ({ name, date }));
}

/** The day of the last closing entry in the books, or ''. */
async function lastClosing(fyo: Fyo): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['date'],
    filters: { entryType: 'Closing Entry', submitted: true, cancelled: false },
  })) as Raw[];
  const days = rows.map((r) => dayOf(r.date)).sort();
  return days.pop() ?? '';
}

const refuses = async (check: () => Promise<void>): Promise<boolean> => {
  try {
    await check();
    return false;
  } catch (err) {
    if (!(err instanceof BaseError)) throw err;
    return true;
  }
};
/** It can't be cancelled, or not be entered on its date again. */
const isHeld = (entry: JournalEntry) =>
  refuses(async () => {
    await entry.assertNothingStands();
    await assertPaymentsBeforeRates(entry);
  });
/** With a line of the bank's statement. */
const isMatched = (entry: JournalEntry) =>
  refuses(() => assertNotClearedByBankLine(entry));

export async function laterEntriesRefusal(
  entry: ForeignCurrencyEntry,
  later: LaterForeign[]
): Promise<ForeignCurrencyError> {
  const [{ account, currency, date, latest }] = later;
  const way = await laterEntriesWay(entry);
  const accounts = later.map((l) => l.account).join(' and ');
  const isSaved = entry.name && !entry.notInserted;
  const named = (e: LaterEntry) => `${e.name} (${e.date})`;
  const start =
    `${
      isSaved ? `${entry.name!} (${date})` : `This entry (${date})`
    } can't be ` +
    `posted yet: ${accounts} ${later.length > 1 ? 'have' : 'has'} later ` +
    `entries, up to ${later
      .map((l) => l.latest)
      .sort()
      .pop()!}. The rates ` +
    `in the books were worked out without it. Nothing was posted. `;
  const ask = 'Cancel nothing, and ask the accountant.';
  const words = (): string => {
    if ('stop' in way) {
      const { by } = way.stop;
      const which = named(way.stop);
      if (by === 'bank')
        return (
          `${which} is matched with a line of a bank statement. Cancel ` +
          `nothing yet, and ask the accountant whether it is worth it: the ` +
          `match would have to be taken back first, and made again after all ` +
          `are entered again.`
        );
      if (by === 'note')
        return (
          `Exchange rates of a period's end would have to be cancelled, and ` +
          `couldn't be entered again while ${which}, a credit or debit note ` +
          `dated after them, stands. ${ask}`
        );
      const why =
        by === 'closed'
          ? 'is in a closed period or year'
          : "can't be cancelled and entered again on its date";
      return `This can't be put right by cancelling: ${which} ${why}. ${ask}`;
    }
    if ('moreThan' in way)
      return (
        `More than ${way.moreThan} entries would have to be cancelled ` +
        `and entered again. Cancel nothing, and ask the accountant whether ` +
        `that is worth it.`
      );
    const { entries } = way;
    const one = entries.length === 1;
    const own = new Set(later.flatMap((l) => l.entries));
    const isOther = entries.some((e) => !own.has(e.name));
    return (
      `First cancel ${one ? '' : 'these, in this order: '}` +
      `${entries.map(named).join(', ')}. ` +
      (isOther
        ? `Those that aren't on ${accounts} are there because another on ` +
          `the list couldn't be entered again while they stand. `
        : '') +
      `Then post this one, and enter ` +
      (one
        ? 'that one again with its old date. '
        : 'those again with their old dates, the earliest first. ') +
      `Exchange rates of a period's end, and the exchange gain or loss on a ` +
      `payment: have them worked out again, don't copy them.`
    );
  };
  return new ForeignCurrencyError('FOREIGN_LINE_BACKDATED', start + words(), {
    ...{ why: 'laterEntries', account, currency, date, latest },
    ...way,
  });
}
