import { h } from 'vue';
import type { VNodeChild } from 'vue';
import PaymentMoney from '../../src/components/PaymentMoney.vue';
import type { PaymentMoney as Money } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

// Synthetic values only (rule 9).
const RECEIVED: Money = {
  paymentType: 'Receive',
  moved: '100000000',
  writtenOff: '10000000',
  settled: '110000000',
};
const PAID: Money = {
  paymentType: 'Pay',
  moved: '54945000',
  writtenOff: '55000',
  settled: '55000000',
};
const show =
  (
    payment: Money,
    o: { currency?: string | null; width?: string; lang?: 'vi' | 'pl' } = {}
  ) =>
  (): VNodeChild =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      h('div', { class: `num font-medium ${o.width ?? ''}` }, [
        h(PaymentMoney, {
          payment,
          currency: o.currency === undefined ? 'VND' : o.currency,
        }),
      ])
    );

export default defineEntry({
  id: 'payment-money',
  title: 'A payment with a write-off, by its figures',
  group: 'Document',
  source: 'PaymentMoney.vue',
  about:
    'Where a payment is named by its amount and part of it was written off: the money that moved first, in the amount’s own weight, then what was written off and the debt settled, quieter. It breaks between the figures, never inside one. A payment with no write-off shows its amount as before and doesn’t use this.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Money received',
      render: show(RECEIVED),
    },
    { id: 'paid', kind: 'other', label: 'Money paid', render: show(PAID) },
    {
      id: 'no-currency',
      kind: 'other',
      label: 'In a list of one currency: none is named',
      render: show(RECEIVED, { currency: null }),
    },
    {
      id: 'narrow',
      kind: 'long',
      label: 'Billions in a narrow place: breaks between the figures',
      render: show(
        {
          paymentType: 'Receive',
          moved: '98765432100',
          writtenOff: '1234567890',
          settled: '99999999990',
        },
        { width: 'w-64' }
      ),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: show(RECEIVED, { lang: 'vi' }),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      alone: true,
      render: show(PAID, { lang: 'pl' }),
    },
  ],
  notApplicable: {
    focus: 'Words only: nothing to act on.',
    disabled: 'Words only: nothing to act on.',
    loading: 'Shown with its document, never on its own.',
    error: 'A figure that can’t be read: the document shows its amount.',
  },
});
