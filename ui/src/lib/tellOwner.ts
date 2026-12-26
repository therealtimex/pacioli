/** Issue 308: which new findings the owner's agent tells them each morning. */
import type { Lang } from './i18n';

export const TELL_CHOICES = ['off', 'paidTwice', 'all'] as const;
export type TellChoice = typeof TELL_CHOICES[number];
/** The languages of the message: Polish isn't one yet. */
export const TELL_LANGUAGES = ['en', 'vi'] as const;
export type TellLanguage = typeof TELL_LANGUAGES[number];

export interface TellOwner {
  what: TellChoice;
  language: TellLanguage | null;
  /** The company file says something that isn't a choice: it counts as off. */
  unreadable: boolean;
  /** The last report the agent took. */
  last: {
    report: string;
    day: string;
    things: number;
    confirmed: boolean;
  } | null;
  /** The day an agent last looked, since it was turned on; null: none has. */
  lookedDay: string | null;
  /** How many were set aside, until the first confirmed message. */
  setAside: number;
}

/** The language to start with: the saved one, else the page's. */
export const tellLanguage = (now: TellOwner, page: Lang): TellLanguage =>
  now.language ?? (page === 'vi' ? 'vi' : 'en');
