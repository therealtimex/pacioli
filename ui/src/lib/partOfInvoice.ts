/**
 * Issue 340: the sentence above the decision on a bill that is one part of a
 * supplier's VAT invoice (agent-tools/partOfInvoice.ts). Issue 465: one of the
 * parts can have no goods receipt, the rest of the invoice.
 */
import { amt } from './format';
import type { PartOfInvoice } from './view';

type T = (key: string, params?: Record<string, string | number>) => string;

export const partsTitle = (p: PartOfInvoice): string =>
  p.rest ? 'partOfInvoice.titleRest' : 'partOfInvoice.title';

export function partsAbove(p: PartOfInvoice, t: T): string {
  const { series, number, rest } = p;
  const parts = p.parts.join(', ');
  return [
    rest
      ? t('partOfInvoice.isRest', { series, number, parts, rest })
      : t('partOfInvoice.is', { series, number, parts }),
    ...(p.together
      ? [t('partOfInvoice.together', { amount: amt(p.together, p.currency) })]
      : []),
    rest
      ? t('partOfInvoice.compareRest', {
          rounding: t(
            p.currency === 'VND'
              ? 'partOfInvoice.roundingDong'
              : 'partOfInvoice.roundingCents'
          ),
        })
      : t('partOfInvoice.compare'),
  ].join(' ');
}

/** Issue 465: goods on the rest of the invoice that aren't in yet. */
export const toComeAbove = (p: PartOfInvoice, t: T): string =>
  t('partOfInvoice.toCome', {
    goods: (p.toCome ?? []).map((x) => `${x.item} (${x.units})`).join(', '),
    account: p.waitsOn ?? '',
  });
