/**
 * Issue 310: the people the agent may ask, in words. Pure: no Vue, no DOM.
 */
import type {
  AskAccount,
  AskChannel,
  AskLanguage,
  AskLimitValues,
  AskPerson,
} from '../../../agent-tools/asking/viewTypes';

export type {
  AnswerAct,
  AskingView,
  AskLimitValues,
  EnteredPerson,
} from '../../../agent-tools/asking/viewTypes';

type Tr = (key: string, params?: Record<string, string | number>) => string;

export const CHANNELS: AskChannel[] = [
  'zalo',
  'email',
  'whatsapp',
  'telegram',
  'sms',
];
export const LANGUAGES: AskLanguage[] = ['vi', 'en', 'pl'];
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

/** What the form sends to be entered; one of `party` and `accounts`. */
export interface PersonToEnter {
  person: string;
  party?: string;
  accounts?: AskAccount[];
  channel: AskChannel;
  address: string;
  language: AskLanguage;
  replaces?: string;
}

/** `<code> <reason>`, or the code alone, to the key under `asking.refused.`. */
export const ASKING_REFUSALS: Record<string, string> = {
  STANDS_FOR_MANY: 'standsForMany',
  COPY_ASKS_NOBODY: 'copy',
  RESTORED_ASKS_NOBODY: 'restored',
  OUTCOME_REPORTED: 'reported',
  'CONFLICT ACCOUNT': 'account',
  'CONFLICT ANSWER_CHANGED': 'notAsShown',
  'CONFLICT TIED': 'notAsShown',
  'CONFLICT TEXT_REMOVED': 'notAsShown',
  'CONFLICT NOT_ASIDE': 'notAsShown',
  'CONFLICT NOT_TIED': 'notAsShown',
  'CONFLICT FILE_IN_APPROVAL': 'fileInApproval',
  'CONFLICT ALREADY_APPROVED': 'already',
  'CONFLICT MADE_UP_NUMBER': 'madeUpNumber',
  'CONFLICT NOBODY': 'nobody',
  'CONFLICT NOT_AS_SHOWN': 'notAsShown',
  'CONFLICT NOT_ENTERED': 'notEntered',
  'CONFLICT PARTY': 'party',
  'CONFLICT PERSON_GONE': 'gone',
  'CONFLICT TOO_MANY_ENTERED': 'tooMany',
};

/** The key of a refusal's words, or null when it isn't about asking. */
export function askingRefusal(err: unknown): string | null {
  const { code, details } = (err ?? {}) as { code?: string; details?: unknown };
  const { reason } = (details ?? {}) as { reason?: unknown };
  const is =
    ASKING_REFUSALS[`${String(code)} ${String(reason)}`] ??
    ASKING_REFUSALS[String(code)];
  return is ? `asking.refused.${is}` : null;
}

/** "1131 – Bank (·· 1234)". */
export const accountWords = (a: AskAccount) =>
  a.end ? `${a.account} (·· ${a.end})` : a.account;

/** Whose transactions a person may be asked about. */
export const aboutWords = (
  p: Pick<AskPerson, 'party' | 'accounts'>,
  t: Tr
): string =>
  p.party ??
  t('asking.ofCompany', { accounts: p.accounts.map(accountWords).join(', ') });

/** 1 Monday to 7 Sunday, in the page's language. */
export const weekdayName = (day: number, lang: string): string =>
  new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' }).format(
    // 1 January 2024 was a Monday.
    new Date(Date.UTC(2024, 0, day))
  );

/** "Mon–Fri", or each of them. */
export function weekdaysWords(days: number[], lang: string): string {
  const [first, last] = [days[0], days[days.length - 1]];
  const name = (d: number) => weekdayName(d, lang);
  return days.length > 2 && last - first === days.length - 1
    ? `${name(first)}–${name(last)}`
    : days.map(name).join(', ');
}

export const limitsWords = (
  l: AskLimitValues,
  timeZone: string,
  t: Tr,
  lang: string
): string =>
  t('asking.limits.now', {
    day: l.perDay,
    person: l.perPerson,
    weekdays: weekdaysWords(l.weekdays, lang),
    from: l.from,
    to: l.to,
    zone: timeZone,
  });
