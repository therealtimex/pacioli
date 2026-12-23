import type { BeforeItsBill } from './view';

type T = (key: string, params?: Record<string, string | number>) => string;

/** Issue 326: of a long list, the first few by name. */
export const SHOWN = 5;

/** Issue 333: a draft dated after its bill has a title of its own. */
export const titleKey = (bills: BeforeItsBill[]): string =>
  bills.length && bills.every((b) => b.passed)
    ? 'beforeItsBill.titlePassed'
    : 'beforeItsBill.title';

/** The sentence above the decision: which bills the notice is about. */
export function billsAbove(bills: BeforeItsBill[], t: T): string {
  const names = [...new Set(bills.map((b) => b.bill))];
  const first = names.slice(0, SHOWN).join(', ');
  const more = names.length - SHOWN;
  return t('beforeItsBill.above', {
    bills:
      more > 0 ? `${first} ${t('beforeItsBill.more', { count: more })}` : first,
  });
}
