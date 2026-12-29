import { h } from 'vue';
import VatReturnChanges from '../../src/components/VatReturnChanges.vue';
import type { VatReturn } from '../../src/lib/vatReturn';
import { defineEntry } from '../types';
import { VAT_RETURN_CHANGED, VAT_RETURN_TOO_LITTLE } from '../sample/vatReturn';

const block = (
  ret: VatReturn,
  over: Partial<NonNullable<VatReturn['changes']>> = {}
) =>
  h(VatReturnChanges, {
    changes: { ...ret.changes!, ...over },
    currency: ret.currency,
  });

export default defineEntry({
  id: 'vat-return-changes',
  title: 'What changed in a VAT return',
  group: 'Statements',
  source: 'VatReturnChanges.vue',
  about:
    'Above Vietnam’s VAT return, only when a period differs from what earlier versions showed (issues 289 and 291): why, with the invoices, each line before and now, and what to do if the period was filed. Not printed or exported.',
  states: [
    {
      id: 'too-little',
      kind: 'default',
      label: 'A missed sale: nine lines, all shown',
      render: () => block(VAT_RETURN_TOO_LITTLE),
    },
    {
      id: 'recorded',
      kind: 'other',
      label: 'Recorded as filed, without the missed sale',
      render: () =>
        block(VAT_RETURN_TOO_LITTLE, {
          recorded: {
            as: 'before',
            filed: { 40: '2900000.00', 43: '0.00' },
            now: { 40: '3900000.00', 43: '0.00' },
          },
        }),
    },
    {
      id: 'too-much',
      kind: 'other',
      label: 'Missed purchase VAT: less to pay',
      render: () =>
        block(VAT_RETURN_TOO_LITTLE, {
          effect: 'tooMuch',
          causes: [
            { why: 'inputVat', documents: ['PINV-1010'], vat: '1000000.00' },
          ],
        }),
    },
    {
      id: 'too-much-sales',
      kind: 'other',
      label: 'A credit note alone: a return for its own month',
      render: () =>
        block(VAT_RETURN_TOO_LITTLE, {
          effect: 'tooMuchSales',
          causes: [
            {
              why: 'ownTemplate',
              documents: ['SINV-1021'],
              net: '-10000000.00',
              vat: '-1000000.00',
            },
          ],
        }),
    },
    {
      id: 'self-paid',
      kind: 'other',
      label: 'VAT the company owes itself, on fixed assets',
      render: () =>
        block(VAT_RETURN_TOO_LITTLE, {
          effect: 'selfPaid',
          causes: [
            { why: 'inputVat', documents: ['PINV-1010'], vat: '1000000.00' },
            { why: 'reverseCharge', documents: ['PINV-1010'] },
          ],
        }),
    },
    {
      id: 'self-paid-more',
      kind: 'other',
      label: 'VAT the company owes itself, beside another change',
      render: () =>
        block(VAT_RETURN_TOO_LITTLE, {
          effect: 'selfPaid',
          otherChanges: true,
          causes: [
            { why: 'inputVat', documents: ['PINV-1010'], vat: '1500000.00' },
            { why: 'reverseCharge', documents: ['PINV-1010'] },
          ],
        }),
    },
    {
      id: 'carried',
      kind: 'other',
      label: 'Only what is carried forward changes',
      render: () =>
        block(VAT_RETURN_TOO_LITTLE, {
          effect: 'carried',
          amount: undefined,
          carried: { before: '7500000.00', now: '11800000.00' },
          lines: [
            { id: '24', before: '9500000.00', now: '13800000.00' },
            { id: '43', before: '7500000.00', now: '11800000.00' },
          ],
          causes: [
            { why: 'inputVat', documents: ['PINV-1010'], vat: '4300000.00' },
          ],
        }),
    },
    {
      id: 'both-long',
      kind: 'long',
      label:
        'Both kinds, an earlier period too, and more than nine lines: the key ones first',
      render: () => block(VAT_RETURN_CHANGED),
    },
  ],
  notApplicable: {
    focus: 'Its links and its button are base components, shown there.',
    disabled: 'Nothing in it can be off.',
    loading: 'It comes with the return, never on its own.',
    error: 'It comes with the return, never on its own.',
  },
});
