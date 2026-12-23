import { h } from 'vue';
import PayBar from '../../../src/components/till/PayBar.vue';
import { t } from '../../../src/lib/session';
import { amt } from '../../../src/lib/format';
import { as, SIGNED_IN } from '../../as';
import { GRAND_TOTAL } from '../../sample/till';
import { defineEntry } from '../../types';

type Bar = Partial<{
  hasCart: boolean;
  total: string | null;
  updating: boolean;
  why: string;
  status: string | null;
  saleError: string;
  newTotal: boolean;
  done: string | null;
  canSell: boolean;
  sending: boolean;
}>;

/** The bar as the page draws it under a one-column till (phone width). */
const bar = (o: Bar) =>
  // A one-column till: the page's content container, phone-wide, so the
  // bar's own rule (hidden from 60rem of content) leaves it shown at
  // every frame width.
  h(
    'div',
    {
      style:
        'max-width: 24rem; container-type: inline-size; container-name: content',
    },
    [
      h(PayBar, {
        hasCart: true,
        total: GRAND_TOTAL,
        currency: 'USD',
        updating: false,
        why: '',
        status: t('till.pay.due', { amount: amt(GRAND_TOTAL, 'USD') }),
        saleError: '',
        done: null,
        canSell: false,
        sending: false,
        ...o,
      }),
    ]
  );

/** A refusal as the server words it (sample). */
const SALE_REFUSED =
  'Sample Customer is over their credit limit by 12.40; take the payment now or ask the owner.';

const done = () =>
  t('till.done', { invoice: 'SINV-0077', change: amt('4.34', 'USD') });

export default defineEntry({
  id: 'till-pay-bar',
  title: 'The pay bar',
  group: 'Till',
  source: 'till/PayBar.vue',
  about:
    'Where the till is one column (a phone, a narrow window), the total and Sale stay at the bottom while the cart scrolls (#97): what is still due or the change under the total, why there is no total yet, and after a sale its done line (or the error) until the next scan. From two columns on, the page’s own payment shows instead.',
  states: [
    {
      id: 'due',
      kind: 'default',
      label: 'Priced, nothing paid: Sale waits',
      render: () => bar({}),
    },
    {
      id: 'change',
      kind: 'other',
      label: '20.00 in cash: the change, Sale ready',
      render: () =>
        bar({
          status: t('till.pay.change', { amount: amt('4.34', 'USD') }),
          canSell: true,
        }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Sale',
      focus: '[data-test="till-paybar-sell"]',
      render: () =>
        bar({
          status: t('till.pay.change', { amount: amt('4.34', 'USD') }),
          canSell: true,
        }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'The total being updated',
      render: () =>
        bar({
          total: null,
          status: null,
          updating: true,
          why: t('till.updating'),
        }),
    },
    {
      id: 'why',
      kind: 'other',
      label: 'No total yet: why',
      render: () =>
        bar({
          total: null,
          status: null,
          why: t('till.total.needCustomer'),
        }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'While the sale is sent',
      render: () =>
        bar({
          status: t('till.pay.change', { amount: amt('4.34', 'USD') }),
          canSell: true,
          sending: true,
        }),
    },
    {
      id: 'done',
      kind: 'other',
      label: 'After a sale: its done line, until the next scan',
      render: () => bar({ hasCart: false, done: done() }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'A sale refused: the reason, until the next scan',
      render: () =>
        bar({
          hasCart: false,
          saleError: SALE_REFUSED,
        }),
    },
    {
      id: 'new-total',
      kind: 'other',
      label: 'The total changed as Sale was pressed: nothing recorded',
      render: () =>
        bar({ newTotal: true, saleError: t('till.refusal.PRICE_CHANGED') }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish, with change',
      alone: true,
      render: () =>
        as({ ...SIGNED_IN.cashier, lang: 'pl' }, () =>
          bar({
            status: t('till.pay.change', { amount: amt('4.34', 'USD') }),
            canSell: true,
          })
        ),
    },
  ],
});
