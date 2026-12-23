import { h } from 'vue';
import VatOnDirectSaleAbove from '../../src/components/VatOnDirectSaleAbove.vue';
import type { VatOnDirectSale } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** Issue 321. Made-up amounts. */
const NOTE: VatOnDirectSale = {
  who: 'direct',
  amount: '100000.00',
  issued: null,
  date: '2026-08-05',
  ask: null,
  since: null,
  till: null,
  template: null,
  items: [],
};
const show =
  (count: number, amount = NOTE.amount, lang?: 'vi' | 'pl') =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(VatOnDirectSaleAbove, {
        notes: Array.from({ length: count }, () => ({ ...NOTE, amount })),
        currency: 'VND',
      })
    );

export default defineEntry({
  id: 'vat-on-direct-sale-above',
  title: 'Approval: VAT added to a sale, above the decision',
  group: 'Document',
  source: 'VatOnDirectSaleAbove.vue',
  about:
    'Directly above the decision on a sales invoice’s approval and on a batch (issue 321): how much VAT the sales add, and a jump to VatOnDirectSaleNotice.vue, which says what to do. The person can still approve.',
  states: [
    { id: 'default', kind: 'default', label: 'One sale', render: show(1) },
    { id: 'batch', kind: 'other', label: 'A batch of three', render: show(3) },
    {
      id: 'vi',
      kind: 'other',
      label: 'Vietnamese',
      render: show(3, NOTE.amount, 'vi'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Thirty large sales, Polish',
      render: show(30, '987654321000.00', 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its one button is drawn as every link, with the app’s focus ring.',
    disabled: 'Its jump always works.',
    loading: 'It comes with the approval, never on its own.',
    error: 'It comes with the approval, never on its own.',
  },
});
