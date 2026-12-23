import { h } from 'vue';
import PurchaseVatTable from '../../src/components/PurchaseVatTable.vue';
import type { PurchaseVatRow } from '../../src/lib/views';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

/** Issue 287. Made-up documents and suppliers. */
const ROW: PurchaseVatRow = {
  schemaName: 'PurchaseInvoice',
  name: 'PINV-1001',
  date: '2026-08-05',
  party: 'Nhà cung cấp Mẫu',
  kinds: ['cost'],
  amount: '100000.00',
  notes: [],
  closed: false,
};
const ROWS: PurchaseVatRow[] = [
  { ...ROW, closed: true },
  {
    ...ROW,
    name: 'PINV-1004',
    date: '2026-09-10',
    kinds: ['goods', 'prepaid'],
    amount: '300000.00',
    notes: ['PINV-1007'],
  },
  {
    ...ROW,
    schemaName: 'JournalEntry',
    name: 'JV-1003',
    date: '2026-10-02',
    party: null,
    kinds: ['entry'],
    amount: '50000.00',
  },
];
const show =
  (rows: PurchaseVatRow[], total: string, lang?: 'vi' | 'pl') => () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(PurchaseVatTable, { rows, total, test: 'purchase-vat-cost-rows' })
    );

export default defineEntry({
  id: 'purchase-vat-table',
  title: 'VAT to check: purchases',
  group: 'Statements',
  source: 'PurchaseVatTable.vue',
  about:
    'Issue 287, for a Vietnamese company’s accountant: posted purchases whose VAT isn’t where the VAT method puts it, with what each was and what is left to move. A debit note counts with its bill, and a closed month is said at the date. Cards on a narrow screen.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A bill in a closed month, one with a debit note, an entry',
      render: show(ROWS, '450000.00'),
    },
    {
      id: 'too-much',
      kind: 'other',
      label: 'An entry that moved too much by now',
      render: show(
        [{ ...ROWS[2], amount: '20000.00', tooMuch: true }],
        '20000.00'
      ),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'Vietnamese',
      render: show(ROWS, '450000.00', 'vi'),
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
