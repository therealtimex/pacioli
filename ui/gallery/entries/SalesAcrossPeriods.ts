import { h } from 'vue';
import SalesAcrossPeriods from '../../src/components/SalesAcrossPeriods.vue';
import type { SalesAcrossPeriods as Across } from '../../src/lib/vatReturn';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

/** Issue 258: agent-tools/salesAcrossPeriods.ts. Made-up documents. */
const sales = (count: number, party = 'Nội thất An Bình', first = 2008) => ({
  count,
  vat: `${count * 120000}.00`,
  net: `${count * 1200000}.00`,
  currency: 'VND',
  sales: Array.from({ length: Math.min(count, 50) }, (_, i) => ({
    name: `SINV-${first + i}`,
    party,
    invoiceDate: '2027-01-05',
    delivered: '2026-12-29',
    vat: '120000.00',
    net: '1200000.00',
  })),
});
const goods = (count: number) => ({
  count,
  shipments: Array.from({ length: count }, (_, i) => ({
    name: `SHPM-${1031 + i}`,
    party: 'Nội thất An Bình',
    date: '2026-12-30',
  })),
});
const show = (across: Omit<Across, 'message'>) =>
  h(SalesAcrossPeriods, { across: { ...across, message: '' } });
const all = (count: number) => ({
  invoicedLater: sales(count),
  deliveredEarlier: sales(count),
  notInvoiced: goods(count),
});
const PARTLY = {
  notInvoiced: {
    count: 1,
    shipments: [
      {
        ...goods(1).shipments[0],
        partly: {
          invoices: ['SINV-2001'],
          goods: [{ item: 'Ghế gỗ', rest: 3, shipped: 7 }],
        },
      },
    ],
    words: {
      en: 'Some shipments are invoiced only in part; the list says how much isn’t. Does the customer still have to pay for it? Then ask your accountant about the invoice’s date and the return its VAT belongs on, and have your agent invoice it from the shipment after that. Did you give it away, or agree on one price for all? Then don’t invoice it as a sale, and ask your accountant what the invoice needs. In Vietnam, goods given away and samples need an invoice too. Is this return filed already? Then don’t change it yourself: ask your accountant whether it has to be corrected.',
      vi: '',
      pl: '',
    },
  },
};

export default defineEntry({
  id: 'sales-across-periods',
  title: 'Sales of two VAT periods',
  group: 'Statements',
  source: 'SalesAcrossPeriods.vue',
  about:
    'Above the figures of Vietnam’s VAT return (issue 258): sales delivered in one period and invoiced in another, and goods without an invoice. Up to three documents stand in the sentence; more are folded, and printed.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two in each',
      render: () => show(all(2)),
    },
    {
      id: 'default-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () => show(all(2))),
    },
    {
      id: 'partly',
      kind: 'other',
      label: 'A shipment invoiced in part',
      render: () => show(PARTLY),
    },
    {
      id: 'method',
      kind: 'other',
      label: 'The company changed its VAT method (issue 336)',
      render: () =>
        show({
          beforeDirect: sales(1),
          maybeBeforeDirect: {
            ...sales(2, undefined, 2015),
            since: '2027-01-01',
          },
          saidAfterDirect: {
            ...sales(1, undefined, 2027),
            since: '2027-01-01',
          },
          beforeDeduction: sales(1, undefined, 2031),
        }),
    },
    {
      id: 'method-many',
      kind: 'other',
      label: 'The same, with many, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () =>
          show({
            beforeDirect: sales(24),
            beforeDeduction: sales(5, undefined, 2061),
          })
        ),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'Many in each: folded',
      render: () => show({ ...all(24), invoicedLater: sales(64) }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Show documents has the focus',
      render: () => show({ invoicedLater: sales(24) }),
      focus: '[data-test="vat-return-invoicedLater-toggle"]',
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Many for a customer with a long, unbroken name',
      render: () => show({ invoicedLater: sales(4, LONG_WORD) }),
    },
  ],
  notApplicable: {
    disabled: 'Nothing here is disabled.',
    loading: 'Shown once the page has read its figures.',
    error: 'The page says its own errors.',
  },
});
