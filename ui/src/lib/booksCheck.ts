/**
 * Issue 361: whether ledger or stock rows were changed outside Pacioli, in
 * the pages' words (agent-tools/booksCheck.ts has the rules).
 */
import type {
  BooksCheckPage,
  BooksCheckView,
  ChangedAtClosing,
  ChangedOutside,
} from '../../../agent-tools/viewTypes';

import { day, num } from './format';
import { t, tn } from './session';

export type {
  BooksCheckPage,
  BooksCheckView,
  ChangedAtClosing,
  ChangedOutside,
};
export type RecordAct = 'on' | 'off' | 'again';

/** Open, and of a day by `upTo` or before; all that is open without it. */
export function openUpTo(
  v: BooksCheckView | null,
  upTo?: string | null
): {
  months: string[];
  /** 0: how many of them concern these days isn't known. */
  count: number;
  unnamed: boolean;
  documents: ChangedOutside[];
} | null {
  if (!v || (!v.count && !v.other.length)) return null;
  const { unnamed, months, documents } = v;
  if (!upTo) return { months, count: v.count, unnamed, documents };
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
          unnamed: of.documents.some((d) => !d.name),
        }
      : null;
  if (!of.months.length && !v.undated && !v.other.length) return null;
  const all = of.months.length === months.length;
  return { ...of, count: all ? v.count : 0, unnamed };
}

/** "3 documents …"; findings when one of them names no document. */
export function foundWords(count: number, unnamed: boolean): string {
  if (!count) return t('booksCheck.foundElse');
  return tn(unnamed ? 'booksCheck.foundAny' : 'booksCheck.found', count, {
    count: num(count),
  });
}
export const whatWords = (d: ChangedOutside): string =>
  `${d.what.map((w) => t(`booksCheck.what.${w}`)).join(', ')} (${d.rows
    .map((r) => t(`booksCheck.rows.${r}`))
    .join(', ')})`;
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
