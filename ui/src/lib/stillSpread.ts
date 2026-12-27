/**
 * Issue 319 (Product/UX): directly above the decision, what to do before a
 * return is approved whose income or cost a linked entry's schedule goes on
 * spreading: by document, whom to ask. PaidInAdvanceNotice.vue says why.
 */
import type { ReturnedMonths } from './view';

type T = (key: string, values?: Record<string, string>) => string;
/** A batch can have hundreds; the notice has them all. */
const NAMED = 3;

/** Empty when there is nothing to do first. */
export function stillSpreadAbove(
  /** A batch's have their document's name; one approval's don't. */
  returned: (ReturnedMonths & { name?: string })[] | undefined,
  /** The approval's own document. */
  document: string,
  t: T
): string {
  const some = (names: string[]) => {
    const all = [...new Set(names)];
    const shown = all.slice(0, NAMED).join(', ');
    return all.length > NAMED
      ? t('paidInAdvance.first.andMore', {
          names: shown,
          count: String(all.length - NAMED),
        })
      : shown;
  };
  return (['agent', 'accountant'] as const)
    .flatMap((by) => {
      const mine = (returned ?? []).filter((x) => x.first?.by === by);
      if (!mine.length) return [];
      return t(`paidInAdvance.first.${by}`, {
        documents: some(mine.map((x) => x.name ?? document)),
        ...(by === 'agent'
          ? { entries: some(mine.map((x) => x.entry ?? '')) }
          : {}),
      });
    })
    .join(' ');
}
