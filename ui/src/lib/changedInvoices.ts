/** Issue 384: the words of the page Changed invoices (pages/ChangedInvoices). */
import type { ChangedInvoicesView } from '../../../agent-tools/viewTypes';
import { amt } from './format';

type Invoice = ChangedInvoicesView['invoices'][number];
export type ChangedLine = Invoice['lines'][number];
type T = (key: string, vars?: Record<string, string>) => string;

const AMOUNTS = ['rate', 'itemDiscountAmount'];

/** "Coffee: price 100,000 when approved, 55,000 now." */
export function changedLineWords(l: ChangedLine, t: T): string {
  const value = (v: string | null) =>
    AMOUNTS.includes(l.field)
      ? amt(v ?? '0')
      : l.field === 'itemDiscountPercent'
      ? `${Number(v ?? 0)}%`
      : v || t('changedInvoices.nothing');
  return t('changedInvoices.line', {
    item: l.item,
    what: t(`changedInvoices.field.${l.field}`),
    approved: value(l.approved),
    now: value(l.now),
  });
}

/** The months whose VAT list shows other figures afterwards: 12/2026. */
export const monthsOf = (invoices: Pick<Invoice, 'vatMonth'>[]): string[] =>
  [...new Set(invoices.flatMap((i) => (i.vatMonth ? [i.vatMonth] : [])))]
    .sort()
    .map((m) => `${m.slice(5)}/${m.slice(0, 4)}`);
