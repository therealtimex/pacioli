/**
 * Issue 361: whether documents, ledger or stock rows were changed outside
 * Pacioli, in the pages' words (agent-tools/booksCheck.ts has the rules).
 */
import type {
  BooksCheckPage,
  BooksCheckView,
  ChangedAtClosing,
  ChangedOutside,
  EndFinding,
} from '../../../agent-tools/viewTypes';

import { basicName, basicTable } from './basicWords';
import { day, num, when } from './format';
import { t, tn } from './session';

export type {
  BooksCheckPage,
  BooksCheckView,
  ChangedAtClosing,
  ChangedOutside,
  EndFinding,
};
export type RecordAct = 'on' | 'documents' | 'off' | 'again' | 'accept';

/** Open, and of a day by `upTo` or before; all that is open without it. */
export function openUpTo(
  v: BooksCheckView | null,
  upTo?: string | null
): {
  months: string[];
  /** 0: how many of them concern these days isn't known. */
  count: number;
  /** How many of them are no documents, but accounts, settings and the like. */
  basics: number;
  unnamed: boolean;
  documents: ChangedOutside[];
} | null {
  if (!v || (!v.count && !v.other.length)) return null;
  const { unnamed, months, documents, basics } = v;
  if (!upTo) return { months, count: v.count, basics, unnamed, documents };
  const of = {
    months: months.filter((m) => m <= upTo.slice(0, 7)),
    documents: documents.filter((d) => d.first <= upTo),
  };
  // Every one is listed: then it is known which concern these days.
  if (v.count <= documents.length)
    return of.documents.length || v.other.length
      ? {
          ...of,
          count: of.documents.length,
          basics: of.documents.filter((d) => d.basic).length,
          unnamed: of.documents.some((d) => !d.name),
        }
      : null;
  if (!of.months.length && !v.undated && !v.other.length) return null;
  const all = of.months.length === months.length;
  return { ...of, count: all ? v.count : 0, basics, unnamed };
}

type Counted = Pick<BooksCheckView, 'count' | 'basics' | 'unnamed'>;
/** "3 documents …"; findings when one of them is or names no document. */
export function foundWords({ count, basics, unnamed }: Counted): string {
  if (!count) return t('booksCheck.foundElse');
  const key =
    basics >= count
      ? 'booksCheck.basic.found'
      : basics || unnamed
      ? 'booksCheck.foundAny'
      : 'booksCheck.found';
  return tn(key, count, { count: num(count) });
}
/** What stands for it in a list: a setting has no name that a person knows. */
export const nameWords = (d: ChangedOutside): string =>
  d.basic
    ? d.basic === 'setting' || !d.name
      ? basicName(d)
      : `${basicTable(d)} ${d.name}`
    : d.name ?? t('booksCheck.unnamed');
/** What was found beside the note of where the record ended (`v.end`). */
export const elseOf = (v: Pick<BooksCheckView, 'other' | 'end'>) =>
  v.other.filter((o) => !v.end.findings.some((e) => e.kind === o));
/** Nothing but that: the file may not be the one that Pacioli wrote last. */
export const isOnlyEnd = (
  v: Pick<BooksCheckView, 'count' | 'other' | 'end'>
): boolean => !v.count && !elseOf(v).length && v.end.findings.length > 0;
/**
 * Its heading. With the newer file there again, it is what was entered in the
 * older one that may be missing.
 */
export const onlyEndWords = (v: Pick<BooksCheckView, 'end'>): string =>
  t(
    v.end.findings.every((e) => e.back)
      ? 'booksCheck.foundEndBack'
      : 'booksCheck.foundEnd'
  );
/**
 * One in words, with both ends of the time that is concerned; `all` that was
 * found, as one may add to another.
 */
export const endWords = (e: EndFinding, all: EndFinding[]): string =>
  e.back
    ? t('booksCheck.end.back', { seen: when(e.seen), at: when(e.back) })
    : e.kind === 'noteUnreadable' && all.some((x) => x.back)
    ? t('booksCheck.end.noteUnreadableToo')
    : t(`booksCheck.end.${e.kind}`, {
        from: e.from ? when(e.from) : '?',
        until: e.until ? when(e.until) : '?',
      });
export const whatWords = (d: ChangedOutside): string => {
  const what = d.what
    .map((w) => t(`booksCheck.what.${w}`))
    .map((w, i) => (i ? w.toLocaleLowerCase() : w))
    .join(', ');
  if (d.basic) return what;
  const rows = d.rows.map((r) =>
    t(
      `booksCheck.rows.${
        r === 'lines' && d.schemaName === 'Payment' ? 'pays' : r
      }`
    )
  );
  return `${what} (${rows.join(', ')})`;
};
/** One of the two was changed, the document or its ledger rows, not both. */
export const mayDiffer = (d: ChangedOutside): boolean => {
  const { rows, schemaName, what } = d;
  if (d.basic || !schemaName || what.every((w) => w === 'backAgain'))
    return false;
  const has = (...parts: ChangedOutside['rows']) =>
    parts.some((p) => rows.includes(p));
  const inLedger =
    has('ledger') || (schemaName === 'StockMovement' && has('stock'));
  return has('document', 'lines', 'tax') !== inLedger;
};
/** The day that Pacioli wrote, and the one that stands there now. */
export function dateWords(d: ChangedOutside): string {
  const words = (date: string) =>
    date ? day(date) : t('booksCheck.withoutDate');
  return d.now === undefined
    ? words(d.date)
    : t('booksCheck.dateNow', { was: words(d.date), now: words(d.now) });
}

/** For the page's first words: how sure "nothing was found" is. */
export function resultOf(
  v: BooksCheckView
): 'off' | 'never' | 'open' | 'failed' | 'notYet' | 'clean' {
  if (v.count || v.other.length) return 'open';
  if (v.state !== 'on') return v.state;
  if (v.failedAt) return 'failed';
  return v.checkedAt ? 'clean' : 'notYet';
}

/** Why an act was refused (`details.reason`): the page's words for it. */
export const RECORD_REFUSALS: Record<string, string> = {
  FOUND_MORE: 'booksCheck.refused.more',
  CLEAN: 'booksCheck.refused.changed',
  ALREADY_ON: 'booksCheck.refused.changed',
  ALREADY_OFF: 'booksCheck.refused.changed',
};
export function reasonOf(err: unknown): string {
  const reason = (err as { details?: { reason?: unknown } } | null)?.details
    ?.reason;
  return typeof reason === 'string' ? reason : '';
}
