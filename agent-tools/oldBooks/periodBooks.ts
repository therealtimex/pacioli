/**
 * Issue 309, second step: Pacioli's side of a period, read from the live
 * ledger: the opening of its first day, and all that is posted from then to
 * its last. The opening is the one that `openingBooks` reads, so an entry
 * from before the books' first day doesn't turn the opening entry into a
 * movement.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { OPENING_ENTRY_TYPE } from 'reports/statements/ledger';
import { Units, ZERO, abs, parseUnits } from '../decimal';
import { POSTABLE_SCHEMAS } from '../approvals';
import { JOURNAL_ENTRY } from '../helpers';
import { AGENT_TOOL_CALL, rowToRecord } from '../store';
import {
  OpeningBooks,
  accountsOf,
  dayOf,
  movesOf,
  openingBooks,
  treeOf,
} from './books';
import type { Rounded, Turnover } from './comparePeriod';

export interface PeriodBooks
  extends Pick<OpeningBooks, 'entries' | 'before' | 'moves' | 'movesLost'> {
  accounts: Turnover[];
  rounding: Map<string, Rounded>;
  /** The books open on its first day, with nothing before it. */
  isStart: boolean;
  /** Documents of these days that aren't posted; the first names. */
  drafts: { count: number; names: string[] };
}

interface Entry {
  name: string;
  date: string;
  isOpening: boolean;
}

export async function periodBooks(
  fyo: Fyo,
  from: string,
  to: string
): Promise<PeriodBooks> {
  const start = await openingBooks(fyo, from);
  const opens = new Set(start.entries.map((e) => e.name));
  const debit = new Map<string, Units>();
  const credit = new Map<string, Units>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'account',
      'date',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
    ],
    filters: { reverted: false },
  })) as Record<string, string>[]) {
    const date = dayOf(r.date);
    if (date < from || date > to) continue;
    if (
      date === from &&
      r.referenceType === ModelNameEnum.JournalEntry &&
      opens.has(r.referenceName)
    )
      continue;
    debit.set(r.account, (debit.get(r.account) ?? ZERO) + units(r.debit));
    credit.set(r.account, (credit.get(r.account) ?? ZERO) + units(r.credit));
  }

  const chart = await accountsOf(fyo);
  const [debits, credits] = [debit, credit].map(
    (of) => new Map(treeOf(chart, of).balances.map((b) => [b.code, b]))
  );
  const opening = new Map(start.balances.map((b) => [b.code, b]));
  // One without a number is an account only where it has an amount.
  const codes = new Map(
    [...opening, ...debits, ...credits].map(([code, b]) => [code, b])
  );
  const entries = await postedEntries(fyo, to);
  return {
    entries: start.entries,
    before: start.before,
    // What an import changed at the start holds for every later period.
    ...(await movesOf(
      fyo,
      new Set(
        entries.filter((e) => e.isOpening && e.date <= from).map((e) => e.name)
      )
    )),
    accounts: [...codes.values()].map(({ code, name, parent }) => ({
      code,
      name,
      parent,
      opening: opening.get(code)?.net ?? ZERO,
      debit: debits.get(code)?.net ?? ZERO,
      credit: credits.get(code)?.net ?? ZERO,
    })),
    rounding: await writtenRounding(fyo, entries, from),
    isStart: start.entries.some((e) => e.isPosted) && !start.before,
    drafts: await draftsOf(fyo, from, to),
  };
}

/** Of the drafts: the rest is only counted. */
const NAMED = 20;
const units = (n: unknown) => parseUnits(String(n ?? '0')) ?? ZERO;

async function draftsOf(fyo: Fyo, from: string, to: string) {
  const names: string[] = [];
  for (const schema of [
    JOURNAL_ENTRY,
    ...POSTABLE_SCHEMAS.filter((s) => s !== JOURNAL_ENTRY),
  ])
    names.push(
      ...(
        (await fyo.db.getAllRaw(schema, {
          fields: ['name', 'date', 'cancelled'],
          filters: { submitted: false },
        })) as Record<string, unknown>[]
      )
        .filter(
          (r) => !r.cancelled && dayOf(r.date) >= from && dayOf(r.date) <= to
        )
        .map((r) => String(r.name))
        .sort()
    );
  return { count: names.length, names: names.slice(0, NAMED) };
}

async function postedEntries(fyo: Fyo, to: string): Promise<Entry[]> {
  const rows = (await fyo.db.getAllRaw(JOURNAL_ENTRY, {
    fields: ['name', 'date', 'entryType', 'cancelled'],
    filters: { submitted: true },
  })) as Record<string, unknown>[];
  return rows
    .map((r) => ({
      name: String(r.name),
      date: dayOf(r.date),
      isOpening: r.entryType === OPENING_ENTRY_TYPE,
      isCancelled: Boolean(r.cancelled),
    }))
    .filter((e) => !e.isCancelled && e.date <= to);
}

interface Change {
  before: string;
  after: string;
  account?: string;
  code?: string;
}
interface ImportAnswer {
  rounding?: Change[] | { document: string | null; changes: Change[] }[];
}
const isJournal = (
  r: NonNullable<ImportAnswer['rounding']>
): r is { document: string | null; changes: Change[] }[] =>
  r.length > 0 && 'changes' in r[0];

/**
 * The lines that imports rounded, from what they answered at the time: only
 * of entries that are posted, and only where the entry still has that line.
 * A draft can be changed before it is approved.
 */
async function writtenRounding(fyo: Fyo, entries: Entry[], from: string) {
  const byEntry = new Map<string, Change[]>();
  const calls = (
    (await fyo.db.getAllRaw(AGENT_TOOL_CALL, {
      fields: ['name', 'tool', 'status', 'response', 'referenceName'],
      filters: {
        status: 'completed',
        tool: ['in', ['import_journal', 'import_opening_balances']],
      },
    })) as Record<string, unknown>[]
  ).map(rowToRecord);
  // Set, not added: the same file imported twice says it twice of one entry.
  for (const call of calls) {
    const all = (call.response as ImportAnswer | null)?.rounding ?? [];
    if (isJournal(all)) {
      for (const r of all) if (r.document) byEntry.set(r.document, r.changes);
    } else if (call.referenceName) byEntry.set(call.referenceName, all);
  }

  const out = new Map<string, Rounded>();
  const rounded = entries.filter((e) => byEntry.has(e.name));
  if (!rounded.length) return out;
  const lines = new Map<string, string[]>();
  const chart = treeOf(await accountsOf(fyo), new Map());
  for (const l of (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['parent', 'account', 'debit', 'credit'],
    filters: { parent: ['in', rounded.map((e) => e.name)] },
  })) as Record<string, string>[]) {
    const code = chart.label(l.account) ?? '';
    const key = `${code}\u0000${units(l.debit) - units(l.credit)}`;
    lines.set(l.parent, [...(lines.get(l.parent) ?? []), key]);
  }
  for (const e of rounded)
    for (const c of byEntry.get(e.name)!) {
      const code = c.account ?? c.code ?? '';
      const [was, now] = [units(c.before), units(c.after)];
      const left = lines.get(e.name) ?? [];
      // A line rounded to nothing isn't in the entry at all.
      const at = left.indexOf(`${code}\u0000${now}`);
      if (now !== ZERO && at < 0) continue;
      if (now !== ZERO) left.splice(at, 1);
      const r = out.get(code) ?? { opening: ZERO, debit: ZERO, credit: ZERO };
      if (e.date < from || (e.isOpening && e.date === from))
        r.opening += now - was;
      else if (was > ZERO) r.debit += now - was;
      else r.credit += abs(now) - abs(was);
      out.set(code, r);
    }
  return out;
}
