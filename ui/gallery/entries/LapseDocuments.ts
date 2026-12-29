import { h } from 'vue';
import LapseDocuments from '../../src/components/LapseDocuments.vue';
import type { ApprovalDocuments } from '../../src/lib/users';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const documents: ApprovalDocuments = {
  'APR-0003': { schemaName: 'JournalEntry', name: 'JV-1003' },
  'APR-0004': { schemaName: 'SalesInvoice', name: 'SINV-1004' },
  'APB-0001': { schemaName: 'JournalEntry', name: 'JV-1005', items: 3 },
  'APR-0006': { schemaName: 'PurchaseInvoice', name: 'PINV-1006' },
  'APR-0007': { schemaName: 'Payment', name: 'PAY-1007' },
};
const few = ['APR-0003', 'APB-0001'];
const many = Object.keys(documents);
export default defineEntry({
  id: 'lapse-documents',
  title: 'LapseDocuments',
  group: 'Setup',
  source: 'LapseDocuments.vue',
  about:
    'What a button makes lapse for good: each document with its request, linked; folded after three.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two, each linked',
      render: () => h(LapseDocuments, { ids: few, documents }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on a link',
      focus: 'a',
      render: () => h(LapseDocuments, { ids: few, documents }),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'Five: folded, “Show all 5”',
      render: () => h(LapseDocuments, { ids: many, documents }),
    },
    {
      id: 'unknown',
      kind: 'other',
      label: 'A request whose document isn’t known: its id alone',
      render: () => h(LapseDocuments, { ids: ['APR-0099'] }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long document name (wraps at 390)',
      render: () =>
        h(LapseDocuments, {
          ids: ['APR-0003'],
          documents: {
            'APR-0003': { schemaName: 'JournalEntry', name: LONG_WORD },
          },
        }),
    },
  ],
  notApplicable: {
    disabled: 'Links only: the dialog around it is what is disabled.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
