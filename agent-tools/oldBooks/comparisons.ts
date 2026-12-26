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
import { fieldError } from '../errors';
import {
  SOURCE_TABLE,
  checkFileName,
  readBytes,
  isStored,
  storeBytes,
} from '../sources/store';
import { Moved, Stamp, movedSince, stampOf } from './books';
import type { Outcome } from './compareOpening';
import {
  Given,
  OpeningResult,
  PeriodResult,
  openingResult,
  periodResult,
  refuse,
} from './results';
import { notProvenOf } from './words';

export const OLD_BOOKS_COMPARISON = 'OldBooksComparison';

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
  const { outcome, result } =
    all.from === undefined
      ? await openingResult(fyo, day, content, all)
      : await periodResult(fyo, all.from, day, content, all);
  const stamp = await stampOf(fyo, day);
  const bytes = Buffer.from(content, 'utf8');
  const sha256 = storeBytes(fyo, bytes);
  await withDbTransaction(fyo, async () => {
    const doc = fyo.doc.getNewDoc(
      OLD_BOOKS_COMPARISON,
      {
        name: id,
        kind: all.from === undefined ? 'opening' : 'period',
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
  'given',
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
    fields: [...FIELDS, 'result'],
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
    kind: row.kind as 'opening' | 'period',
    /** A period's first day; null for the balances on `day`. */
    fromDate: (JSON.parse(row.given) as Given).from ?? null,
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
  const given = JSON.parse(row.given) as Given;
  const { kind, ...of } = headOf(row, await stampOf(fyo, row.day.slice(0, 10)));
  const head = {
    ...of,
    file: {
      name: row.fileName,
      sha256: row.fingerprint,
      givenBy: given.by,
      headingConfirmed: given.headingConfirmed,
      isKept: isStored(fyo, row.fingerprint),
    },
    notProven: notProvenOf(kind),
  };
  return kind === 'opening'
    ? { kind, ...head, ...(JSON.parse(row.result) as OpeningResult) }
    : { kind, ...head, ...(JSON.parse(row.result) as PeriodResult) };
}
export type Comparison = Awaited<ReturnType<typeof getComparison>>;
