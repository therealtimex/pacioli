import { h } from 'vue';
import VatCutInvoices from '../../src/components/VatCutInvoices.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

/** Issue 258: agent-tools/vatCut.ts vatCutListed. Made-up documents. */
const invoice = (
  schemaName: string,
  name: string,
  party: string,
  invoiceDate: string,
  ended: boolean
) => ({ schemaName, name, party, invoiceDate, ended });
const ENDED = [
  invoice('PurchaseInvoice', 'PINV-1031', 'Gỗ Tân Mai', '2027-01-05', true),
  invoice('PurchaseInvoice', 'PINV-1034', 'In ấn Hoa Sen', '2027-01-12', true),
];
const KEPT = [
  invoice('SalesInvoice', 'SINV-2008', 'Nội thất An Bình', '2027-01-04', false),
];
const cut = (invoices: typeof ENDED) => h(VatCutInvoices, { invoices });

export default defineEntry({
  id: 'vat-cut-invoices',
  title: '8 % invoices after the rate ended',
  group: 'Statements',
  source: 'VatCutInvoices.vue',
  about:
    'Vietnam’s 8 % invoices dated after the rate’s last day (issue 258), by name: those to check, then the sales kept at 8 % for their delivery day. On the VAT return, and above the VAT invoice lists (issue 397).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two to check and one kept',
      render: () => cut([...ENDED, ...KEPT]),
    },
    {
      id: 'default-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          cut([...ENDED, ...KEPT])
        ),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'None: nothing is drawn',
      render: () => cut([]),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken supplier name (it wraps)',
      render: () => cut([{ ...ENDED[0], party: LONG_WORD }]),
    },
  ],
  notApplicable: {
    focus: 'Nothing to act on.',
    disabled: 'Nothing to act on.',
    loading: 'Shown once the page has read its figures.',
    error: 'The page says its own errors.',
  },
});
