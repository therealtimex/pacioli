import { h } from 'vue';
import RelatedYearDocs from '../../src/components/RelatedYearDocs.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

// Synthetic documents (sample data, shared rule 9).
const DOCS = [
  {
    schemaName: 'SalesInvoice',
    name: 'SINV-1001',
    date: '2026-03-10',
    words: 'sold 120,000,000',
  },
  {
    schemaName: 'PurchaseInvoice',
    name: 'PINV-1001',
    date: '2026-04-02',
    words: 'bought 300,000,000',
  },
];
const docs =
  (documents = DOCS, open = false) =>
  () =>
    h(RelatedYearDocs, { documents, open });

export default defineEntry({
  id: 'related-year-docs',
  title: 'The documents behind a related-party figure',
  group: 'Statements',
  source: 'RelatedYearDocs.vue',
  about:
    'On the year’s related-party page (issue 111), under each figure: how many documents, closed at first, each linked with its date and amount. Open when the page is printed.',
  notApplicable: {
    disabled: 'A list to open and read: never off.',
    loading: 'The page has its data before it draws a figure.',
    error: 'The page’s StateBlock shows it.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Closed at first',
      render: docs(),
    },
    {
      id: 'open',
      kind: 'other',
      label: 'Open, as on paper',
      render: docs(DOCS, true),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the count',
      focus: 'summary',
      render: docs(),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long document name',
      render: docs([{ ...DOCS[0], name: LONG_WORD }, DOCS[1]], true),
    },
  ],
});
