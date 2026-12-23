/**
 * Issue 345: the sentences above the decision on the cancel of a journal entry
 * that can't be entered again on its date (agent-tools/dateGoes.ts).
 */
import { day } from './format';
import type { DateGoes } from './view';

type T = (key: string, params?: Record<string, string | number>) => string;

export function dateGoesAbove(d: DateGoes, t: T): string {
  return [
    ...d.accounts.map((a) =>
      t('dateGoes.upTo', { account: a.account, date: day(a.latest) })
    ),
    t('dateGoes.filed'),
    d.replacement
      ? t('dateGoes.replaced', { replacement: d.replacement })
      : t('dateGoes.above', { keep: t('decide.keepDocument') }),
  ].join(' ');
}
