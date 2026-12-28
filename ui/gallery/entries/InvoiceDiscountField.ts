import { h } from 'vue';
import InvoiceDiscountField from '../../src/components/InvoiceDiscountField.vue';
import type { DiscountForm } from '../../src/lib/invoiceDiscount';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const LONG =
  'Pacioli has no account for discounts in this company, so nothing was saved. Ask your accountant which account discounts go to, have your agent set it, and press Save again. What you typed stays here until then (sample).';
const at =
  (modelValue: DiscountForm | null, more: Record<string, unknown> = {}) =>
  () =>
    as(SIGNED_IN.owner, () =>
      h(InvoiceDiscountField, {
        modelValue,
        side: 'sales',
        party: 'Acme (sample)',
        lines: '1000000',
        currency: 'VND',
        hasRates: false,
        issue: '',
        ...more,
      })
    );

export default defineEntry({
  id: 'invoice-discount-field',
  title: 'New invoice: a discount on the whole invoice',
  group: 'Document',
  source: 'InvoiceDiscountField.vue',
  about:
    'Issue 253: a button, as most invoices have no discount; pressed, one field with what it is given as, and what it takes off before tax.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A percentage, with what it takes off',
      render: at({ value: '10', as: 'percent' }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus in the field',
      focus: '[data-test=inv-discount-value]',
      render: at({ value: '10', as: 'percent' }),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'No discount: the button alone',
      render: at(null),
    },
    {
      id: 'amount',
      kind: 'other',
      label: 'An amount on a supplier’s bill with more than one tax',
      render: at(
        { value: '50000', as: 'amount' },
        { side: 'purchase', party: 'Supplier (sample)', hasRates: true }
      ),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'More than the lines come to',
      render: at(
        { value: '120', as: 'percent' },
        { issue: 'The discount can’t be more than the lines (sample).' }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A refusal of the server at the field',
      render: at({ value: '10', as: 'percent' }, { issue: LONG }),
    },
  ],
  notApplicable: {
    disabled: 'Nothing here is switched off: what can’t be done is said.',
    loading: 'Only its button waits, with the button’s own look.',
  },
});
