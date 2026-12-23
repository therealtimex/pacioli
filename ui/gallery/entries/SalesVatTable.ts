import { h } from 'vue';
import SalesVatTable from '../../src/components/SalesVatTable.vue';
import type { SalesVatRow } from '../../src/lib/views';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

/** Issue 321. Made-up documents and customers. */
const ROW: SalesVatRow = {
  schemaName: 'SalesInvoice',
  name: 'SINV-1001',
  date: '2026-08-05',
  party: 'Khách hàng Mẫu',
  amount: '100000.00',
  notes: [],
  closed: false,
  earlierYear: false,
  issued: null,
  ask: null,
  since: null,
};
const ROWS: SalesVatRow[] = [
  { ...ROW, closed: true, earlierYear: true, notes: ['SINV-1004'] },
  {
    ...ROW,
    schemaName: 'TillSession',
    name: 'TILL-1001',
    party: null,
    amount: '300000.00',
    sales: { count: 3, link: 'SINV-1010' },
  },
  { ...ROW, name: 'SINV-1012', issued: '00000123' },
];
const show = (rows: SalesVatRow[], total: string, lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(SalesVatTable, { id: 'sales-vat', rows, total })
  );

export default defineEntry({
  id: 'sales-vat-table',
  title: 'VAT to check: the rows of the sales',
  group: 'Statements',
  source: 'SalesVatTable.vue',
  about:
    'Issue 321: the rows of SalesVatSection.vue: posted sales with VAT added, and what is left. A credit note counts with its sale, a till session is one row with the sale an entry can link, and a customer’s VAT invoice is said by its number. Cards on a narrow screen.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'An earlier year, a till session, a customer with an invoice',
      render: show(ROWS, '500000.00'),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'Vietnamese',
      render: show(ROWS, '500000.00', 'vi'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name and a large amount, Polish',
      render: show(
        [{ ...ROW, party: LONG_WORD, amount: '987654321000.00' }],
        '987654321000.00',
        'pl'
      ),
    },
  ],
  notApplicable: {
    focus: 'Its controls are links, drawn as every link.',
    disabled: 'Rows to read: nothing to switch off.',
    loading: 'The page’s StateBlock holds its place.',
    error: 'The page’s StateBlock says it.',
  },
});
