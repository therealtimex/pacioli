/**
 * Issue 328: a cancel asked for again after it was rejected
 * (agent-tools/rejectedCancels.ts): the sentences above the decision, and why
 * one can't be approved, or cancels nothing.
 */
import { zonedDay } from './format';
import type { ApprovalView, RejectedBeforeView } from './view';

type Params = Record<string, string | number>;
export interface Words {
  t: (key: string, params?: Params) => string;
  tn: (key: string, count: number, params?: Params) => string;
}

/**
 * A reason in the sentence, which ends it with its own full stop; the whole
 * of it is in the list.
 */
const QUOTED = 160;
export function quoted(text: string): string {
  const one = text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/([^.])\.$/, '$1');
  const letters = Array.from(one);
  return letters.length > QUOTED
    ? `${letters.slice(0, QUOTED).join('').trimEnd()}…`
    : one;
}

/** "2 times, last on 23 December by Mai: “…”. The agent now writes: “…”." */
export function rejectedBeforeAbove(
  r: RejectedBeforeView,
  requestReason: string,
  { t, tn }: Words
): string {
  const last = r.last[0];
  const who = !last.by
    ? t('rejectedBefore.someone')
    : last.byKind === 'delegate'
    ? t('rejectedBefore.delegate', { id: last.by })
    : last.by;
  return [
    tn('rejectedBefore.above', r.count, {
      date: last.at ? zonedDay(last.at) : t('rejectedBefore.noDate'),
      who,
      reason: quoted(last.reason ?? ''),
    }),
    t('rejectedBefore.now', { reason: quoted(requestReason) }),
  ].join(' ');
}

/**
 * Approved, but it cancels nothing: a rejection counts instead. How to go on
 * is left out once it was asked for again: the page links that request,
 * `newer`. Not when that is only the one whose rejection counts.
 */
export function overruledWords(
  o: NonNullable<ApprovalView['overruled']>,
  t: Words['t'],
  newer: string | null
): string {
  const person = o.why === 'NEEDS_PERSON';
  const says = t(
    person ? 'rejectedBefore.overruledPerson' : 'rejectedBefore.overruledLater',
    { id: o.by }
  );
  if (newer && newer !== o.by) return says;
  return `${says} ${t(
    person ? 'rejectedBefore.askAgainPerson' : 'rejectedBefore.askAgain'
  )}`;
}

/** Why approving it was refused, or null for any other refusal. */
export function cancelNotApprovable(
  details: unknown,
  t: Words['t']
): string | null {
  const d = (details ?? {}) as { reason?: unknown; rejected?: unknown };
  if (d.reason === 'CANCEL_NEEDS_PERSON') return t('rejectedBefore.personOnly');
  if (d.reason === 'REJECTED_LATER')
    return t('rejectedBefore.clock', { id: String(d.rejected ?? '') });
  return null;
}
