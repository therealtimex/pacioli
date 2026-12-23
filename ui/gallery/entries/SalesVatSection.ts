import { h } from 'vue';
import SalesVatSection from '../../src/components/SalesVatSection.vue';
import type { SalesVatRow, SalesVatView } from '../../src/lib/views';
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
  { ...ROW, closed: true, notes: ['SINV-1004'] },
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
const ITEMS = [
  { item: 'Cốc', tax: 'VAT-10-OUT', group: null, fullRate: '1100000.00' },
];
const show = (sales: SalesVatView, lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(SalesVatSection, { sales }));
const all = { rows: ROWS, total: '500000.00', items: ITEMS };

export default defineEntry({
  id: 'sales-vat-section',
  title: 'VAT to check: sales',
  group: 'Statements',
  source: 'SalesVatSection.vue',
  about:
    'Issue 321, for the accountant of a Vietnamese company that pays VAT as a percentage of revenue: posted sales with VAT added, the questions first, then only the steps a row here needs. A till session is one row, and one entry counts for it.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A closed month, a till session, a customer with an invoice',
      render: show(all),
    },
    {
      id: 'one',
      kind: 'other',
      label: 'One sale that can be entered again',
      render: show({ rows: [ROW], total: '100000.00', items: [] }),
    },
    {
      id: 'since',
      kind: 'other',
      label: 'In the year after the change, the day of delivery not known',
      render: show({
        rows: [
          { ...ROW, since: { day: '2026-08-01', taxpayer: false } },
          { ...ROW, name: 'SINV-1002' },
        ],
        total: '200000.00',
        items: [],
      }),
    },
    {
      id: 'ask',
      kind: 'other',
      label: 'Only the accountant can say which VAT it has',
      render: show({
        rows: [{ ...ROW, date: '2026-07-30', ask: 'askMethod' }],
        total: '100000.00',
        items: [],
      }),
    },
    {
      id: 'mixed',
      kind: 'other',
      label: 'Some for the accountant, the others with their steps',
      render: show({
        rows: [ROW, { ...ROW, name: 'SINV-1002', ask: 'askMethod' }],
        total: '200000.00',
        items: [],
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'Vietnamese',
      render: show(all, 'vi'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Thirty sales, a long name, Polish',
      render: show(
        {
          rows: Array.from({ length: 30 }, (_, i) => ({
            ...ROW,
            name: `SINV-${1001 + i}`,
            party: LONG_WORD,
            amount: '987654321000.00',
          })),
          total: '29629629630000.00',
          items: ITEMS,
        },
        'pl'
      ),
    },
  ],
  notApplicable: {
    focus: 'Its links and its button have the app’s own focus ring.',
    disabled: 'Rows to read: nothing to switch off.',
    loading: 'The page’s StateBlock holds its place.',
    error: 'The page’s StateBlock says it.',
  },
});
