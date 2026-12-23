/**
 * Issue 340: the sentence above the decision on a bill that is one part of a
 * supplier's VAT invoice (agent-tools/partOfInvoice.ts).
 */
import { amt } from './format';
import type { PartOfInvoice } from './view';

type T = (key: string, params?: Record<string, string | number>) => string;

export function partsAbove(p: PartOfInvoice, t: T): string {
  const { series, number } = p;
  return [
    t('partOfInvoice.is', { series, number, parts: p.parts.join(', ') }),
    ...(p.together
      ? [t('partOfInvoice.together', { amount: amt(p.together, p.currency) })]
      : []),
    t('partOfInvoice.compare'),
  ].join(' ');
}
