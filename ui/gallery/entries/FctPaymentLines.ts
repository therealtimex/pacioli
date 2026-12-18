import { h } from 'vue';
import FctPaymentLines from '../../src/components/FctPaymentLines.vue';
import { LONG_WORD } from '../demo';
import { harbor, LOST, MOVED_IN, orion } from '../fctReturnSample';
import { defineEntry } from '../types';

const [past, ahead] = orion.payments;
const PAID = [{ ...past, figures: false }, ahead];
const show =
  (o: { payments?: typeof PAID; byMonth?: boolean; plain?: boolean } = {}) =>
  () =>
    h(FctPaymentLines, {
      payments: PAID,
      period: '2026-08',
      currency: 'VND',
      today: '2026-09-01',
      byMonth: false,
      ...o,
    });

export default defineEntry({
  id: 'fct-payment-lines',
  title: 'Contractor tax return: the payments, and when each is due',
  group: 'Statements',
  source: 'FctPaymentLines.vue',
  about:
    'Under “Paid on” in a month of the contractor tax return (issue 109): each payment’s day, entry and amount, then when its own return is due and the link to it. A date that has passed is in ordinary text: Pacioli doesn’t know whether it was filed.',
  states: [
    {
      id: 'linked',
      kind: 'other',
      label: 'Its tax in an entry posted the next month, as the owner said',
      render: () =>
        h(FctPaymentLines, {
          payments: MOVED_IN.contractors[0].payments,
          period: '2026-09',
          currency: 'VND',
          today: '2026-12-18',
          byMonth: false,
          withholdings: MOVED_IN.contractors[0].withholdings,
        }),
    },
    {
      id: 'lost',
      kind: 'other',
      label: 'A link that no longer holds, said before the click',
      render: () =>
        h(FctPaymentLines, {
          payments: harbor.payments,
          period: '2026-08',
          currency: 'VND',
          today: '2026-09-01',
          byMonth: false,
          stale: LOST.taxLinks!.stale,
        }),
    },
    {
      id: 'default',
      kind: 'default',
      label: 'One due date past and without figures yet, one ahead',
      render: show(),
    },
    {
      id: 'by-month',
      kind: 'other',
      label: 'Declared by month: no dates of their own',
      render: show({ byMonth: true }),
    },
    {
      id: 'plain',
      kind: 'other',
      label: 'A contractor left out: no links',
      render: show({ plain: true }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on a payment’s return',
      focus: '[data-test=fct-return-payment-due] a',
      render: show(),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long entry name',
      render: show({
        payments: [{ ...harbor.payments[0], name: LONG_WORD, figures: true }],
      }),
    },
  ],
  notApplicable: {
    disabled: 'Links only.',
    loading: 'It comes with the return.',
    error: 'It comes with the return.',
  },
});
