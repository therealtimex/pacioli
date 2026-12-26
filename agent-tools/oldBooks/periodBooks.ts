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
import { PostedEntry, addTo } from './causes';
import type { Rounded, Turnover } from './comparePeriod';

export interface PeriodBooks
  extends Pick<OpeningBooks, 'entries' | 'before' | 'moves' | 'movesLost'> {
  accounts: Turnover[];
  rounding: Map<string, Rounded>;
  /** The books open on its first day, with nothing before it. */
  isStart: boolean;
  /** The day of the last posted opening entry up to then. */
  opensOn: string | null;
  /** Documents of these days that aren't posted; the first names. */
  drafts: { count: number; names: string[] };
  /** What is posted in these days, but the opening, by document. */
  posted: PostedEntry[];
  /** Each number and amount on a document of these days, in any state. */
  among: { numbers: Set<string>; amounts: Set<Units> };
}

interface Entry {
  name: string;
  date: string;
  isOpening: boolean;
  number: string;
  text: string;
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
  const byDocument = new Map<string, Record<string, string>[]>();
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
    const key = `${r.referenceType} ${r.referenceName}`;
    addTo(byDocument, key, r);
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
  const rounding = await writtenRounding(fyo, entries, from);
  const tree = treeOf(chart, new Map([...debit, ...credit]));
  const heads = new Map(entries.map((e) => [e.name, e]));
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
    rounding: sumOf(rounding),
    isStart: start.entries.some((e) => e.isPosted) && !start.before,
    opensOn: entries.reduce<string | null>(
      (last, { isOpening, date }) =>
        isOpening && date <= from && date > (last ?? '') ? date : last,
      null
    ),
    ...(await documentsOf(fyo, from, to)),
    posted: [...byDocument.values()].map(([first, ...more]): PostedEntry => {
      const lines: PostedEntry['lines'] = new Map();
      for (const r of [first, ...more]) {
        const code = tree.label(r.account) ?? '';
        const was = lines.get(code) ?? { debit: ZERO, credit: ZERO };
        lines.set(code, {
          debit: was.debit + units(r.debit),
          credit: was.credit + units(r.credit),
        });
      }
      const head =
        first.referenceType === JOURNAL_ENTRY
          ? heads.get(first.referenceName)
          : undefined;
      return {
        ...(head ? { number: head.number, text: head.text } : {}),
        document: first.referenceName,
        schema: first.referenceType,
        date: dayOf(first.date),
        lines,
        rounding:
          first.referenceType === JOURNAL_ENTRY
            ? rounding.get(first.referenceName) ?? new Map<string, Rounded>()
            : new Map<string, Rounded>(),
      };
    }),
  };
}

/** Of the drafts: the rest is only counted. */
const NAMED = 20;
const units = (n: unknown) => parseUnits(String(n ?? '0')) ?? ZERO;

/** The documents of these days: which are drafts, and what stands on them. */
async function documentsOf(
  fyo: Fyo,
  from: string,
  to: string
): Promise<Pick<PeriodBooks, 'drafts' | 'among'>> {
  const drafts: string[] = [];
  const numbers = new Set<string>();
  const amounts = new Set<Units>();
  for (const schema of [
    JOURNAL_ENTRY,
    ...POSTABLE_SCHEMAS.filter((s) => s !== JOURNAL_ENTRY),
  ]) {
    const fields = (fyo.schemaMap[schema]?.fields ?? []).filter(
      (f) => !f.computed
    );
    const of = (type: string) =>
      fields.filter((f) => f.fieldtype === type).map((f) => f.fieldname);
    const [texts, sums] = [of('Data'), of('Currency')];
    const rows = (
      (await fyo.db.getAllRaw(schema, {
        fields: [
          ...new Set([
            'name',
            'date',
            'submitted',
            'cancelled',
            ...texts,
            ...sums,
          ]),
        ],
      })) as Record<string, unknown>[]
    ).filter((r) => dayOf(r.date) >= from && dayOf(r.date) <= to);
    for (const r of rows) {
      for (const f of ['name', ...texts]) numbers.add(String(r[f] ?? ''));
      for (const f of sums) amounts.add(abs(units(r[f])));
    }
    drafts.push(
      ...rows
        .filter((r) => !r.submitted && !r.cancelled)
        .map((r) => String(r.name))
        .sort()
    );
    // An entry's amounts are on its lines, and what it comes to is on none.
    if (schema !== JOURNAL_ENTRY || !rows.length) continue;
    const its = new Map(rows.map((r) => [String(r.name), ZERO]));
    for (const l of (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['parent', 'debit', 'credit'],
    })) as Record<string, unknown>[]) {
      const was = its.get(String(l.parent));
      if (was === undefined) continue;
      const [debit, credit] = [units(l.debit), units(l.credit)];
      amounts.add(debit).add(credit);
      its.set(String(l.parent), was + debit);
    }
    for (const sum of its.values()) amounts.add(sum);
  }
  return {
    drafts: { count: drafts.length, names: drafts.slice(0, NAMED) },
    among: { numbers, amounts },
  };
}

async function postedEntries(fyo: Fyo, to: string): Promise<Entry[]> {
  const rows = (await fyo.db.getAllRaw(JOURNAL_ENTRY, {
    fields: [
      'name',
      'date',
      'entryType',
      'cancelled',
      'referenceNumber',
      'userRemark',
    ],
    filters: { submitted: true },
  })) as Record<string, unknown>[];
  return rows
    .map((r) => ({
      name: String(r.name),
      date: dayOf(r.date),
      isOpening: r.entryType === OPENING_ENTRY_TYPE,
      number: String(r.referenceNumber ?? ''),
      text: String(r.userRemark ?? ''),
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
 * The lines that imports rounded, by entry, from what they answered then: only
 * of entries that are posted, and only where the entry still has that line.
 * A draft can be changed before it is approved.
 */
async function writtenRounding(
  fyo: Fyo,
  entries: Entry[],
  from: string
): Promise<Map<string, Map<string, Rounded>>> {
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

  const all = new Map<string, Map<string, Rounded>>();
  const rounded = entries.filter((e) => byEntry.has(e.name));
  if (!rounded.length) return all;
  const lines = new Map<string, string[]>();
  const chart = treeOf(await accountsOf(fyo), new Map());
  for (const l of (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['parent', 'account', 'debit', 'credit'],
    filters: { parent: ['in', rounded.map((e) => e.name)] },
  })) as Record<string, string>[]) {
    const code = chart.label(l.account) ?? '';
    const key = `${code}\u0000${units(l.debit) - units(l.credit)}`;
    addTo(lines, l.parent, key);
  }
  for (const e of rounded) {
    const out = new Map<string, Rounded>();
    all.set(e.name, out);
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
  }
  return all;
}

function sumOf(by: Map<string, Map<string, Rounded>>) {
  const out = new Map<string, Rounded>();
  for (const its of by.values())
    for (const [code, r] of its) {
      const was = out.get(code) ?? { opening: ZERO, debit: ZERO, credit: ZERO };
      out.set(code, {
        opening: was.opening + r.opening,
        debit: was.debit + r.debit,
        credit: was.credit + r.credit,
      });
    }
  return out;
}
