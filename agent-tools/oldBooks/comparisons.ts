/**
 * Issue 309: compares an old trial balance with the books and keeps what it
 * found, with the file. It corrects nothing, and posts and drafts nothing.
 *
 * A comparison is evidence of its day: comparing again adds another one. What
 * has changed since is worked out when it is read, from the stamp it keeps.
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { createHash } from 'crypto';
import { withDbTransaction } from 'models/dbTransaction';
import { isFiscalYearStartOn } from 'models/fiscalYear';
import { Units, ZERO, formatUnits, parseUnits } from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import {
  SOURCE_TABLE,
  checkFileName,
  readBytes,
  isStored,
  storeBytes,
} from '../sources/store';
import { companyDecimals } from '../tools/imports';
import {
  Moved,
  OpeningBooks,
  Stamp,
  chartOf,
  movedSince,
  openingBooks,
  stampOf,
} from './books';
import { Line, Outcome, compareOpening } from './compareOpening';
import { FileProblem, OldFile, readOldFile } from './file';
import { NOT_PROVEN } from './words';

export const OLD_BOOKS_COMPARISON = 'OldBooksComparison';

export interface ForeignGiven {
  code: string;
  currency: string;
  foreign: string;
}
/** What was given with the file, enough to compare it again. */
export interface Given {
  delimiter: string;
  foreignBalances: ForeignGiven[];
  /** Another period or unit in the heading, and the Human said it is right. */
  headingConfirmed: boolean;
  /** Who gave the file, and the comparison with which it came. */
  by: string;
  first: string;
}

const dayBefore = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
const refuse = (
  reason: string,
  message: string,
  details: Record<string, unknown> = {}
) =>
  new AgentToolError('CONFLICT', `${message} Nothing was kept.`, {
    reason,
    ...details,
  });
const money = (u: Units) => formatUnits(u);

function checkFile(file: OldFile, day: string, given: Given) {
  if (!file.rows.length)
    throw fieldError(
      'trialBalance',
      'no rows with an account code were found in the file'
    );
  if (file.isOtherLayout)
    throw refuse(
      'OTHER_LAYOUT',
      'This file has another layout: on most rows, opening + debit - credit isn’t the closing balance. Expected columns: account code, name, opening debit, opening credit, period debit, period credit, closing debit, closing credit. Ask the Human for a file in this layout, or which column is which; don’t reorder them by guessing.'
    );
  if (given.headingConfirmed) return;
  const end = dayBefore(day);
  const asks = [
    file.heading.length && !file.dates.length
      ? 'its heading has no date that can be read'
      : file.heading.length && !file.dates.includes(end)
      ? `its heading has the dates ${file.dates.join(', ')}, not ${end}`
      : '',
    file.unit ? `its heading says "${file.unit}"` : '',
  ].filter(Boolean);
  if (asks.length)
    throw refuse(
      'ASK_FIRST',
      `Ask the Human before comparing: ${asks.join(
        ', and '
      )}. Is this the closing trial balance at ${end}, in whole amounts? If so, compare again with headingConfirmed true.`,
      { heading: file.heading, dates: file.dates, unit: file.unit }
    );
}

function checkBooks(books: OpeningBooks, day: string) {
  const posted = books.entries.filter((e) => e.isPosted);
  if (!posted.length && books.entries.length)
    throw refuse(
      'OPENING_NOT_POSTED',
      `The opening entry of ${day} (${books.entries
        .map((e) => e.name)
        .join(
          ', '
        )}) is still a draft, so every account would differ. Compare once it is approved and posted.`,
      { drafts: books.entries.map((e) => e.name) }
    );
  if (!posted.length && !books.before)
    throw refuse(
      'NO_OPENING',
      `There is no opening entry on ${day} and nothing is posted before that day. Check the date: it is the first day of the books in Pacioli.`
    );
  if (books.movesLost)
    throw refuse(
      'CODES_CHANGED',
      'The opening came from Circular 200, which put balances under other codes, and what went where isn’t kept any more. Compared account by account, the result would be wrong.'
    );
}

const lineOut = (l: Line) => ({
  code: l.code,
  name: l.name,
  old: l.old === null ? null : money(l.old),
  pacioli: l.pacioli === null ? null : money(l.pacioli),
  difference: money(l.by),
  ofItRounding: money(l.rounding),
  unexplained: money(l.rest),
  /** The nearest account above it that agrees as a whole. */
  agreesWithin: l.within,
});
const problemOut = (p: FileProblem) =>
  'by' in p ? { ...p, by: money(p.by) } : p;

function foreignOf(books: OpeningBooks, given: ForeignGiven[]) {
  const wanted = new Map<string, ForeignGiven & { amount: Units }>();
  given.forEach((g, i) => {
    const code = g.code.trim();
    const amount = parseUnits(g.foreign);
    const currency = g.currency.trim().toUpperCase();
    const at = `foreignBalances[${i}]`;
    if (amount === null) throw fieldError(`${at}.foreign`, 'not a number');
    if (wanted.has(code))
      throw fieldError(`${at}.code`, `${code} is given twice`);
    wanted.set(code, { code, currency, foreign: g.foreign, amount });
  });
  const compared: {
    code: string;
    currency: string;
    old: string;
    pacioli: string;
    difference: string;
  }[] = [];
  const notCompared: { code: string; currency: string; pacioli: string }[] = [];
  for (const b of books.foreign) {
    const g = wanted.get(b.code);
    wanted.delete(b.code);
    if (!g) {
      const { code, currency } = b;
      notCompared.push({ code, currency, pacioli: money(b.foreign) });
      continue;
    }
    if (g.currency !== b.currency)
      throw fieldError(
        'foreignBalances',
        `account ${b.code} is in ${b.currency} in Pacioli, not ${g.currency}`
      );
    compared.push({
      code: b.code,
      currency: b.currency,
      old: money(g.amount),
      pacioli: money(b.foreign),
      difference: money(b.foreign - g.amount),
    });
  }
  // One that Pacioli has nothing on: a difference against zero.
  for (const g of wanted.values())
    if (g.amount !== ZERO)
      compared.push({
        code: g.code,
        currency: g.currency,
        old: money(g.amount),
        pacioli: money(ZERO),
        difference: money(-g.amount),
      });
  return { compared, notCompared };
}

async function openingResult(
  fyo: Fyo,
  day: string,
  content: string,
  given: Given
) {
  const file = readOldFile(content, await chartOf(fyo), given.delimiter);
  checkFile(file, day, given);
  const books = await openingBooks(fyo, day);
  checkBooks(books, day);
  const isYearStart = await isFiscalYearStartOn(fyo, day);
  const c = compareOpening({
    file,
    pacioli: books.balances,
    moves: books.moves,
    decimals: companyDecimals(fyo),
    isYearStart,
  });
  const foreign = foreignOf(books, given.foreignBalances);
  const isForeignOff = foreign.compared.some(
    (f) => parseUnits(f.difference) !== ZERO
  );
  const { totals } = file;
  return {
    outcome: isForeignOff ? ('DOES_NOT_MATCH' as const) : c.outcome,
    result: {
      heading: file.heading,
      dates: file.dates,
      unit: file.unit,
      /** Over the top accounts: to check against the old paper. */
      fileTotals: {
        openingDebit: money(totals.openDr),
        openingCredit: money(totals.openCr),
        periodDebit: money(totals.periodDr),
        periodCredit: money(totals.periodCr),
        closingDebit: money(totals.closeDr),
        closingCredit: money(totals.closeCr),
      },
      accountsInFile: file.rows.length,
      fileProblems: file.problems.map(problemOut),
      fileRounding: file.rounding.map(problemOut),
      differences: c.differences.map(lineOut),
      rounded: c.rounded.map(lineOut),
      columnsReversed: c.isReversed,
      lastYearsResultMoved: c.yearResult === null ? null : money(c.yearResult),
      bothSides: c.bothSides.map((b) => ({
        code: b.code,
        debit: money(b.debit),
        credit: money(b.credit),
      })),
      notClosed: c.notClosed,
      isYearStart,
      otherCodes: c.moves
        .filter((m) => m.from !== m.to)
        .map((m) => ({
          from: m.from,
          to: m.to,
          amount: m.amount === null ? null : money(m.amount),
        })),
      openingEntries: books.entries
        .filter((e) => e.isPosted)
        .map((e) => e.name),
      openingDrafts: books.entries
        .filter((e) => !e.isPosted)
        .map((e) => e.name),
      postedBefore: books.before,
      foreign,
    },
  };
}
export type OpeningResult = Awaited<ReturnType<typeof openingResult>>['result'];

/** Compares, and keeps it. The caller holds the company's queue. */
export async function keepComparison(
  fyo: Fyo,
  {
    day,
    fileName,
    content,
    given,
    by,
    callKey,
  }: {
    day: string;
    fileName: string;
    content: string;
    given: Omit<Given, 'by' | 'first'> & Partial<Given>;
    by: string;
    callKey: string;
  }
): Promise<string> {
  const id = `OBC-${createHash('sha256')
    .update(callKey)
    .digest('hex')
    .slice(0, 20)}`;
  // A call that was cut short after this was kept.
  if (await fyo.db.exists(OLD_BOOKS_COMPARISON, id)) return id;
  const name = checkFileName(fileName);
  const all: Given = { by, first: id, ...given };
  const { outcome, result } = await openingResult(fyo, day, content, all);
  const stamp = await stampOf(fyo, day);
  const bytes = Buffer.from(content, 'utf8');
  const sha256 = storeBytes(fyo, bytes);
  await withDbTransaction(fyo, async () => {
    const doc = fyo.doc.getNewDoc(
      OLD_BOOKS_COMPARISON,
      {
        name: id,
        kind: 'opening',
        day,
        fileName: name,
        fingerprint: sha256,
        outcome,
        given: JSON.stringify(all),
        result: JSON.stringify(result),
        stamp: JSON.stringify(stamp),
        comparedBy: by,
        callKey,
      } as DocValueMap,
      false
    );
    await doc.append(SOURCE_TABLE, {
      fileName: name,
      mediaType: 'text/csv',
      bytes: bytes.length,
      sha256,
    });
    await doc.sync();
  });
  return id;
}

type Row = Record<string, string>;
const FIELDS = [
  'name',
  'kind',
  'day',
  'fileName',
  'fingerprint',
  'outcome',
  'stamp',
  'comparedBy',
  'created',
];

/** The kept file, compared again as it was given. */
export async function compareAgain(
  fyo: Fyo,
  {
    comparison,
    by,
    callKey,
  }: { comparison: string; by: string; callKey: string }
): Promise<string> {
  const row = await rowOf(fyo, comparison);
  const bytes = readBytes(fyo, row.fingerprint);
  if (!bytes)
    throw refuse(
      'FILE_MISSING',
      `The file ${row.fileName} isn’t in the company’s folder any more, or was changed there. Give it again.`
    );
  return await keepComparison(fyo, {
    day: row.day.slice(0, 10),
    fileName: row.fileName,
    content: bytes.toString('utf8'),
    given: JSON.parse(row.given) as Given,
    by,
    callKey,
  });
}

async function rowOf(fyo: Fyo, name: string): Promise<Row> {
  const [row] = (await fyo.db.getAllRaw(OLD_BOOKS_COMPARISON, {
    fields: [...FIELDS, 'given', 'result'],
    filters: { name },
  })) as Row[];
  if (!row)
    throw fieldError(
      'comparison',
      `there is no comparison "${name}"`,
      'NOT_FOUND'
    );
  return row;
}

const headOf = (row: Row, now: Stamp) => {
  const changed: Moved[] = movedSince(JSON.parse(row.stamp) as Stamp, now);
  return {
    comparison: row.name,
    kind: row.kind as 'opening',
    day: row.day.slice(0, 10),
    comparedAt: row.created,
    comparedBy: row.comparedBy,
    fileName: row.fileName,
    outcome: row.outcome as Outcome,
    /** Empty: nothing it read has changed, the result still holds. */
    changedSince: changed,
  };
};

/** The newest first. */
export async function listComparisons(fyo: Fyo, limit = 50) {
  const rows = (await fyo.db.getAllRaw(OLD_BOOKS_COMPARISON, {
    fields: FIELDS,
    orderBy: 'created',
    order: 'desc',
    limit,
  })) as Row[];
  const stamps = new Map<string, Stamp>();
  const out: ReturnType<typeof headOf>[] = [];
  for (const row of rows) {
    const day = row.day.slice(0, 10);
    if (!stamps.has(day)) stamps.set(day, await stampOf(fyo, day));
    out.push(headOf(row, stamps.get(day)!));
  }
  return out;
}

export async function getComparison(fyo: Fyo, name: string) {
  const row = await rowOf(fyo, name);
  const { given, result } = {
    given: JSON.parse(row.given) as Given,
    result: JSON.parse(row.result) as OpeningResult,
  };
  return {
    ...headOf(row, await stampOf(fyo, row.day.slice(0, 10))),
    file: {
      name: row.fileName,
      sha256: row.fingerprint,
      givenBy: given.by,
      headingConfirmed: given.headingConfirmed,
      isKept: isStored(fyo, row.fingerprint),
    },
    ...result,
    notProven: NOT_PROVEN,
  };
}
export type Comparison = Awaited<ReturnType<typeof getComparison>>;
