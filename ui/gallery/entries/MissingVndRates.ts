import { h } from 'vue';
import MissingVndRates from '../../src/components/MissingVndRates.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

type Reference = { referenceType: string; referenceName: string };
const FEW: Reference[] = [
  { referenceType: 'SalesInvoice', referenceName: 'SINV-SAMPLE-1001' },
  { referenceType: 'PurchaseInvoice', referenceName: 'PINV-SAMPLE-1001' },
];
const MANY: Reference[] = [
  ...Array.from({ length: 35 }, (_, i) => ({
    referenceType: 'SalesInvoice',
    referenceName: `SINV-SAMPLE-USD-${1001 + i}`,
  })),
  ...Array.from({ length: 17 }, (_, i) => ({
    referenceType: 'PurchaseInvoice',
    referenceName: `PINV-SAMPLE-USD-${1001 + i}`,
  })),
];
const show =
  (owner: boolean, documents = FEW) =>
  () =>
    h(MissingVndRates, {
      owner,
      documents,
      count: documents.length,
      kind: 'vat-return',
      period: '2026-Q3',
    });

export default defineEntry({
  id: 'missing-vnd-rates',
  title: 'Documents missing VND rates',
  group: 'Statements',
  source: 'MissingVndRates.vue',
  about:
    'The VAT preview needs these documents’ VND rates. Owners open the VND rates page with these documents; viewers see the facts and document links only. At most ten names are visible, with the remaining count.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Owner: one sale and one purchase, with the way out',
      render: show(true),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the first invoice link',
      focus: '[data-test=vat-return-missing-documents] a',
      render: show(true),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'Owner: 52 documents, ten names and 42 more',
      render: show(true, MANY),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'Viewer: the facts and links without an action',
      render: show(false, MANY),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long invoice name: one line, full name in the link and title',
      render: show(true, [
        {
          referenceType: 'SalesInvoice',
          referenceName: `SINV-${LONG_WORD.repeat(3)}`,
        },
      ]),
    },
  ],
  notApplicable: {
    disabled: 'The references are readable links for owners and viewers.',
    loading: 'Shown only after the return has identified missing rates.',
    error:
      'A missing rate is a reported fact; transport errors belong to the page.',
  },
});
