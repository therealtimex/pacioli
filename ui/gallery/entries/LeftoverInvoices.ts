import { h } from 'vue';
import LeftoverInvoices from '../../src/components/LeftoverInvoices.vue';
import { t } from '../../src/lib/session';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import { LEFTOVER_SALES } from '../sample/householdTax';

const notice = (invoices: string[]) =>
  h(LeftoverInvoices, {
    words: LEFTOVER_SALES.words.en,
    schemaName: 'SalesInvoice',
    invoices,
  });

/** Issue 133: on the sales list and the purchase list. */
const noVat = (lang: 'en' | 'vi' | 'pl') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h('div', { class: 'space-y-4' }, [
      h(LeftoverInvoices, {
        words: t('vat.noVat.sales'),
        schemaName: 'SalesInvoice',
        invoices: ['SINV-1004', 'SINV-1011'],
      }),
      h(LeftoverInvoices, {
        words: t('vat.noVat.purchase'),
        schemaName: 'PurchaseInvoice',
        invoices: ['PINV-1007'],
      }),
    ])
  );

export default defineEntry({
  id: 'leftover-invoices',
  title: 'Invoices with a discount that was never charged',
  group: 'Document',
  source: 'LeftoverInvoices.vue',
  about:
    'On the VAT invoice lists, and on a household’s tax and return, before the figures (issue 388): invoices from Frappe Books whose total is right, but not their sums at each VAT rate or line of business. No figure is changed; each invoice opens. The VAT invoice lists also name with it, in words of their own, the invoices with a VAT rate and no VAT in the books (issue 133).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A few invoices',
      render: () => notice(LEFTOVER_SALES.invoices),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'Many: the links wrap',
      render: () =>
        notice(Array.from({ length: 24 }, (_, i) => `SINV-${1004 + i * 7}`)),
    },
    {
      id: 'no-vat',
      kind: 'other',
      label: 'A VAT rate and no VAT in the books: sales, then bills',
      render: () => noVat('en'),
    },
    {
      id: 'no-vat-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () => noVat('vi'),
    },
    {
      id: 'no-vat-pl',
      kind: 'other',
      label: 'The same, in Polish',
      render: () => noVat('pl'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken name (it wraps)',
      render: () => notice([LONG_WORD]),
    },
  ],
  notApplicable: {
    focus: 'Only links, which the browser marks.',
    disabled: 'Nothing to act on.',
    loading: 'Shown once the page has read its figures.',
    error: 'The page says its own errors.',
  },
});
