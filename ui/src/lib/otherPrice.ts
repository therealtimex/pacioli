import { SHOWN } from './beforeItsBill';

type T = (key: string, params?: Record<string, string | number>) => string;

/**
 * Issue 460 (Product/UX): the sentence above the decision, which bills have
 * another price than their goods receipts. Of a long list, the first few.
 */
export function pricesAbove(names: string[], t: T): string {
  const first = names.slice(0, SHOWN).join(', ');
  const more = names.length - SHOWN;
  return t('otherPrice.above', {
    bills:
      more > 0 ? `${first} ${t('beforeItsBill.more', { count: more })}` : first,
  });
}

/**
 * A batch's bills, each its paragraphs: what they all say after the first one
 * is told once, below them.
 */
export function sharedLines(all: string[][]): {
  own: string[][];
  shared: string[];
} {
  if (all.length < 2) return { own: all, shared: [] };
  const shared = all[0]
    .slice(1)
    .filter((line) => all.every((lines) => lines.slice(1).includes(line)));
  return {
    own: all.map(([first, ...rest]) => [
      first,
      ...rest.filter((line) => !shared.includes(line)),
    ]),
    shared,
  };
}
