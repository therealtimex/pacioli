/**
 * Issue 416: the words for an invoice from Frappe Books that showed another
 * amount open than was owed (agent-tools/openAmountsList.ts has the rules, and
 * the same words in English for the agent).
 */
import type { OpenAmountOnList } from '../../../agent-tools/viewTypes';
import { amtNamed, day } from './format';
import { t } from './session';

export type { OpenAmountOnList };

/** What the owner can say of one, as the server takes it. */
export const OPEN_AMOUNT_ANSWERS: Record<
  OpenAmountOnList['state'],
  readonly string[]
> = {
  putRight: ['seen'],
  paidTooLittle: ['cameIn', 'stillOwed', 'letGo'],
  paidTooMuch: ['cameIn', 'lessCameIn'],
  unclear: ['seen'],
};

function valuesOf(its: OpenAmountOnList) {
  const say = (amount: string | null | undefined) =>
    amtNamed(amount ?? '0', its.currency);
  const last = its.settledBy[its.settledBy.length - 1];
  return {
    name: its.name,
    party: its.party,
    shown: say(its.shown),
    open: say(its.open),
    over: say(its.over),
    owed: say(its.owed),
    recorded: say(its.asks?.recorded ?? last?.amount),
    other: say(its.asks?.other),
    payment: its.asks?.payment ?? last?.name ?? '',
  };
}

/** The same word means another thing where too much or too little was paid. */
const keyOf = (its: OpenAmountOnList, answer: string) =>
  answer === 'cameIn'
    ? its.state === 'paidTooMuch'
      ? 'allCameIn'
      : 'restCameIn'
    : answer;

/** The answer as a button says it. */
export const answerWords = (its: OpenAmountOnList, answer: string) =>
  t(
    answer === 'seen'
      ? 'openAmounts.answer.seen'
      : `openAmounts.answer.${keyOf(its, answer)}.${its.schemaName}`,
    valuesOf(its)
  );

/** What the answer does, before it is saved, and what is left to do after. */
export function meansWords(its: OpenAmountOnList, answer: string): string {
  if (answer === 'seen' || answer === 'open')
    return t(`openAmounts.means.${answer}`);
  const key = keyOf(its, answer);
  const values = valuesOf(its);
  // The rest may be in the books already: then nobody enters it again.
  const there = its.onAccount?.entry ?? its.withoutParty[0];
  if (key === 'restCameIn' && there)
    return t(
      `openAmounts.means.${
        its.onAccount?.entry ? 'restOnAccount' : 'restNameless'
      }.${its.schemaName}`,
      { ...values, entry: there.name, date: day(there.date) }
    );
  return t(`openAmounts.means.${key}.${its.schemaName}`, values);
}

/** Under the buttons, where none fits. */
export const onlyPartWords = (its: OpenAmountOnList) =>
  t(`openAmounts.onlyPart.${its.schemaName}`);

/** The drafts that the words name: links. */
export const draftsNamed = (its: OpenAmountOnList) => [
  ...(its.settling ?? []),
  ...(its.otherDrafts ?? []),
];

/** Where the entry on account isn't for it: opens the question of its payment. */
export const notForItWords = (its: OpenAmountOnList) =>
  t(`openAmounts.notForIt.${its.schemaName}`);

/** Paid here by the amount shown: with its rest on account, nothing to compare. */
export const asksOfPayment = (its: OpenAmountOnList) =>
  !(its.state === 'paidTooLittle' && its.postedHere && its.onAccount?.entry);

/** What came in or went out with the payment it was paid with. */
export const questionOfPayment = (its: OpenAmountOnList) =>
  t(
    `openAmounts.asks.${its.state}${
      its.state === 'paidTooLittle' && its.postedHere ? 'Here' : ''
    }.${its.schemaName}`,
    valuesOf(its)
  );

export function openAmountWords(its: OpenAmountOnList): string[] {
  const side = its.schemaName;
  const values = valuesOf(its);
  const say = (amount: string) => amtNamed(amount, its.currency);
  const here = its.postedHere && its.state.startsWith('paid') ? 'Here' : '';
  const out = [
    t(
      `openAmounts.${
        its.atNextStart ? 'atNextStart' : its.state
      }${here}.${side}`,
      values
    ),
  ];
  if (its.settling || (its.asks && !asksOfPayment(its))) {
    // A draft settles it, or the entry below is the question.
  } else if (its.asks) out.push(questionOfPayment(its));
  else if (its.state === 'paidTooMuch') out.push(t('openAmounts.asks.none'));
  if (
    its.state === 'unclear' &&
    its.settledBy.some(({ schemaName }) => schemaName !== 'Payment')
  )
    out.push(t('openAmounts.onlyToClear'));
  if (its.onAccount?.entry)
    out.push(
      t(`openAmounts.onAccount.entry.${side}`, {
        ...values,
        date: day(its.onAccount.entry.date),
        entry: its.onAccount.entry.name,
      })
    );
  else if (its.onAccount)
    out.push(
      t('openAmounts.onAccount.some', {
        ...values,
        amount: say(its.onAccount.amount),
      })
    );
  for (const { name, date, account } of its.withoutParty)
    out.push(
      t(`openAmounts.withoutParty.${side}`, {
        ...values,
        entry: name,
        date: day(date),
        account,
      })
    );
  for (const { name, amount } of its.settling ?? [])
    out.push(
      t(`openAmounts.settling.${side}`, {
        ...values,
        draft: name,
        amount: say(amount),
      })
    );
  for (const { name, amount, why } of its.otherDrafts ?? [])
    out.push(
      t(`openAmounts.draft.${why}`, { draft: name, amount: say(amount) })
    );
  for (const { name, amount } of its.waiting)
    out.push(
      t(`openAmounts.waiting.${side}`, {
        ...values,
        draft: name,
        amount: say(amount),
      })
    );
  return out;
}
