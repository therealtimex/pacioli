/**
 * Issue 413: the words for a note from Frappe Books whose total it worked out
 * (agent-tools/noteTotals.ts has the rules, and the same words in English for
 * the agent).
 */
import type { NoteOnList } from '../../../agent-tools/viewTypes';
import { amtNamed } from './format';
import { t } from './session';

export type { NoteOnList };

/** What the owner can say of one, as the server takes it (NOTE_ANSWERS there). */
export const NOTE_ANSWERS: Record<NoteOnList['state'], readonly string[]> = {
  mended: ['seen'],
  toCorrect: ['corrected'],
  gaveTooMuch: ['kept', 'corrected'],
  unproven: ['right', 'corrected'],
  discountsCancel: ['seen'],
};

/** The answer as a button says it, which the note's side decides. */
export const answerWords = (its: NoteOnList, answer: string) =>
  t(`noteTotals.answer.${answer}.${its.schemaName}`);

function valuesOf(its: NoteOnList, companyCurrency: string) {
  const say = (amount: string | null) => amtNamed(amount ?? '0', its.currency);
  return {
    note: its.note,
    invoice: its.invoice,
    party: its.party,
    paper: say(its.paper),
    right: say(its.right),
    diff: say(its.difference),
    less: say(its.invoiceShort),
    // The one figure that is in the books' currency.
    off: amtNamed(its.balanceOff ?? '0', companyCurrency),
    where: its.account
      ? t('noteTotals.onAccount', { account: its.account })
      : t('noteTotals.onOther'),
  };
}

/** What the owner's answer does, for the dialog. */
export function meansWords(
  its: NoteOnList,
  answer: string,
  companyCurrency: string
): string {
  // Only this kind of note stands in a balance until it is seen.
  const both = answer === 'seen' && its.state === 'discountsCancel';
  return t(
    both ? 'noteTotals.means.seenBoth' : `noteTotals.means.${answer}`,
    valuesOf(its, companyCurrency)
  );
}

export function noteWords(its: NoteOnList, companyCurrency: string): string[] {
  const say = (amount: string | null) => amtNamed(amount ?? '0', its.currency);
  const side = its.schemaName;
  const words = valuesOf(its, companyCurrency);
  const out = [t(`noteTotals.${its.state}.${side}`, words)];
  if (its.change === 'same') out.push(t('noteTotals.mended.same'));
  else if (its.change)
    out.push(t(`noteTotals.mended.${side}.${its.change}`, words));
  if (its.left)
    out.push(
      t(`noteTotals.left.${side}`, {
        party: its.party,
        given: say(its.left.given),
        right: say(its.left.right),
        rest: say(its.left.left),
      })
    );
  return out;
}
