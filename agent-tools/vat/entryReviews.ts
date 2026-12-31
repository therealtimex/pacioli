/**
 * Issue 470: the owner's answer to the question about a journal entry whose VND
 * rate changed after its return was recorded, or that was cancelled after a
 * later return had something for it: nothing more is needed. It is a part of
 * its own, `reviewed`, in the act `answer_vat_filed`, and changes no figure.
 *
 * An answer holds until something changes for the entry, and then never again,
 * also when that is undone: so what was recorded since is gone through in the
 * order of the acts, by their numbers. In doubt it doesn't hold, and the
 * question is asked.
 */
import { ASKED_LINES, FiledAnswers, RATE_OF } from './filedAnswers';
import type { FiledReturn, FiledRow } from './filedReturns';

/**
 * - `never`: its VAT was on no return for its period, and nothing is left to do;
 * - `checked`: nothing is left to do;
 * - `open`: an answer is taken back.
 */
export const REVIEW_SAYS = ['never', 'checked', 'open'] as const;
export type ReviewSay = typeof REVIEW_SAYS[number];
export const ENTRY_OF = 'JournalEntry/';

/** What is stored; all of it but `say` is the server's own. */
export interface ReviewPart {
  of: string;
  /** The period of the return that the entry is in. */
  period: string;
  say: ReviewSay;
  /** The number of the entry's last VND rate; 0: none is recorded. */
  rate: number;
  cancelled: boolean;
}

/** The last answer on an entry, whether it still holds or not. */
export interface Review {
  actionId: string;
  /** Null: it can't be read here. */
  part: ReviewPart | null;
  by: string;
  reason: string;
  /** When it was saved; null: not known. */
  at: string | null;
  /** Something changed since. */
  ended: boolean;
}

/** An act with an answer, as far as this version can read it. */
export interface AnswerAct {
  act: number;
  /** It can't be verified or read: nobody knows what it changed. */
  isUnread: boolean;
  review?: {
    key: string;
    is: Omit<Review, 'ended'>;
  };
}

/** A recorded return, in the order of the acts. */
interface RowAct {
  act: number;
  period: string;
  row: FiledRow | null;
  isUnread: boolean;
}

type Raw = Record<string, unknown>;
export const reviewKey = (period: string, of: string) =>
  JSON.stringify([period, of]);

/**
 * What an act's detail says of an entry. undefined: nothing; null: something,
 * and not even of which entry; `part` null: that can be told, but no more.
 */
export function reviewIn(
  detail: unknown
): { key: string; part: ReviewPart | null } | null | undefined {
  const x = (detail as { answered?: Raw } | null)?.answered;
  if (x?.reviewed === undefined) return undefined;
  const r = (x.reviewed ?? {}) as Raw;
  const { of, period, say, rate, cancelled } = r;
  if (typeof of !== 'string' || typeof period !== 'string') return null;
  const isGood =
    of.startsWith(ENTRY_OF) &&
    period === x.period &&
    (REVIEW_SAYS as readonly unknown[]).includes(say) &&
    Number.isSafeInteger(rate) &&
    typeof cancelled === 'boolean' &&
    // An act of its own.
    x.answers === undefined &&
    x.places === undefined;
  return {
    key: reviewKey(period, of),
    part: isGood
      ? {
          ...{ of, period, say: say as ReviewSay },
          ...{ rate: rate as number, cancelled },
        }
      : null,
  };
}

/** Every part of [37] and [38] that names the entry, as one text. */
const partsOf = (answers: FiledAnswers | undefined, of?: string) =>
  ASKED_LINES.flatMap((line) =>
    (answers?.[line] ?? [])
      .filter((x) => !of || x.of === of || x.of === `${RATE_OF}${of}`)
      .map((x) => [line, x.of, x.period, x.way, x.vat].join(' '))
  ).sort();

/** What the returns say of an entry, by return, box and amount. */
const saidOf = (all: FiledReturn[], of: string) =>
  JSON.stringify(
    all
      .map((x) => [x.period, ...partsOf(x.last.answers, of)])
      .filter((x) => x.length > 1)
  );

/** Whether any record that stands has something for the entry. */
export const isNamed = (all: FiledReturn[], of: string) =>
  all.some((x) => x.standing.some((r) => partsOf(r.answers, of).length));

/** The records of one period, as filed: without the day and their numbers. */
export const asFiled = (one: FiledReturn | undefined) =>
  JSON.stringify(
    (one?.standing ?? []).map((r) => [
      r.root,
      Object.entries(r.figures).sort(([a], [b]) => a.localeCompare(b)),
      partsOf(r.answers),
      (r.slips ?? []).map((x) => `${x.slip} ${x.vat}`).sort(),
    ])
  );

/** By reviewKey, the last answer on each entry. */
export function reviewsOf(
  rows: RowAct[],
  acts: AnswerAct[],
  /** The returns as they were after the act with that number. */
  after: (act: number) => FiledReturn[]
): Map<string, Review> {
  const last = new Map<string, { act: number; is: Omit<Review, 'ended'> }>();
  for (const { act, review } of acts)
    if (review) last.set(review.key, { act, is: review.is });
  if (!last.size) return new Map();
  const known = new Map<number, FiledReturn[]>();
  const at = (act: number) => {
    const its = known.get(act) ?? after(act);
    known.set(act, its);
    return its;
  };
  const isEnded = (act: number, { of, period }: ReviewPart) => {
    // One without a number can be from before or after it.
    const since = rows.filter((x) => !x.act || x.act > act);
    const later = acts.filter((x) => x.act > act);
    if ([...since, ...later].some((x) => x.isUnread)) return true;
    const oneOf = (n: number) => at(n).find((x) => x.period === period);
    const was = saidOf(at(act), of);
    let before = act;
    for (const n of [...since, ...later]
      .map((x) => x.act)
      .sort((a, b) => a - b)) {
      if (saidOf(at(n), of) !== was) return true;
      // Its own record: only a correction of the day alone leaves it as filed.
      const isOwn = since.some((x) => x.act === n && x.period === period);
      if (isOwn && asFiled(oneOf(n)) !== asFiled(oneOf(before))) return true;
      before = n;
    }
    return false;
  };
  return new Map(
    [...last].map(([key, { act, is }]) => [
      key,
      { ...is, ended: !is.part || isEnded(act, is.part) },
    ])
  );
}
