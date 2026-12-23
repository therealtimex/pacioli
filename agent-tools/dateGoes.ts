/**
 * Issue 345: `dateGoes` beside the cancel of a journal entry with an amount in
 * another currency, when its account has entries of a later day. Once it is
 * cancelled, the entry can't be entered again on its date
 * (`assertForeignLinesInDateOrder`). On the request's answer, get_approval and
 * the approver's page while the cancel can still happen. Read live, for
 * display only: not in contentHash, the snapshot or the signature.
 */
import type { Fyo } from 'fyo';
import {
  ForeignCurrencyEntry,
  laterForeignEntries,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import type { DateGoesView } from './viewTypes';

export async function withDateGoes(
  fyo: Fyo,
  approval: {
    schemaName: string;
    name: string;
    action?: string;
    status?: string;
    replacement?: { schemaName: string; name: string } | null;
  }
): Promise<{ dateGoes?: DateGoesView }> {
  const { schemaName, name, action, status } = approval;
  if (
    action !== 'cancel' ||
    schemaName !== ModelNameEnum.JournalEntry ||
    status === 'rejected' ||
    status === 'superseded' ||
    !(await fyo.db.exists(schemaName, name))
  )
    return {};
  const entry = (await fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  })) as ForeignCurrencyEntry;
  if (!entry.submitted || entry.cancelled) return {};
  const accounts = (await laterForeignEntries(entry)).map(
    ({ account, latest }) => ({ account, latest })
  );
  if (!accounts.length) return {};
  const date = storedCalendarDate(entry.date as Date | string) ?? '';
  // Named by the agent on the request: the whole entry again. Not one that is
  // gone or cancelled.
  const named = approval.replacement?.name;
  const [live] = named
    ? await fyo.db.getAllRaw(schemaName, {
        fields: ['name'],
        filters: { name: named, cancelled: false },
      })
    : [];
  const replacement = live ? String(live.name) : null;
  const tooEarly = replacement
    ? await isTooEarly(fyo, replacement, name)
    : false;
  return {
    dateGoes: {
      entry: name,
      date,
      accounts,
      replacement,
      note: noteOf(name, date, accounts, replacement, tooEarly),
    },
  };
}

/**
 * A replacement still a draft that can't be posted on its own date either,
 * once the entry `cancelled` is gone.
 */
async function isTooEarly(
  fyo: Fyo,
  replacement: string,
  cancelled: string
): Promise<boolean> {
  const draft = (await fyo.doc.getDoc(ModelNameEnum.JournalEntry, replacement, {
    skipDocumentCache: true,
  })) as ForeignCurrencyEntry;
  return (
    !draft.submitted && (await laterForeignEntries(draft, cancelled)).length > 0
  );
}

/** What the agent is told (finance-architect's words, issue 345). */
function noteOf(
  name: string,
  date: string,
  accounts: DateGoesView['accounts'],
  replacement: string | null,
  tooEarly: boolean
): string {
  const latest = accounts
    .map((a) => a.latest)
    .sort()
    .pop()!;
  const upTo = accounts.map(
    (a) => `${a.account} has entries up to ${a.latest}`
  );
  return [
    `${name} is dated ${date}. ${upTo.join(', and ')}.`,
    `Once it is cancelled, it can't be entered again on its date, only on ${latest} or later.`,
    ...(replacement
      ? [
          `${replacement} is to replace it: only one of the two may stay in the books, or the amount counts twice.`,
          `If the Human keeps ${name}, don't post ${replacement}, or ask to cancel it if it is posted.`,
          ...(tooEarly
            ? [
                `${replacement} is a draft with a date before later entries too, so it can't be posted: discard it and draft it again.`,
              ]
            : []),
        ]
      : [
          "Most mistakes don't need a cancel: draft an entry that moves the amount to the right account, that corrects the cost and the exchange gain of money paid out at a wrong rate, or that enters the difference of an amount on or after " +
            `${latest}.`,
          'If they choose a new entry, the cancel must not be approved after it is posted.',
        ]),
    'Tell the Human this before they decide.',
    'If a return or report with these figures is filed, they ask their accountant first.',
  ].join(' ');
}
