import { h } from 'vue';
import ReturnForm from '../../../src/components/till/ReturnForm.vue';
import type { ReturnSource, TillMethod } from '../../../src/lib/till';
import { as, SIGNED_IN, steps } from '../../as';
import { answered, refused, WAITING } from '../../sampleApi';
import type { Answers } from '../../sampleApi';
import { defineEntry } from '../../types';

const METHODS: TillMethod[] = [
  { name: 'Cash', type: 'Cash', account: '1000 · Cash (sample)' },
  { name: 'Card', type: 'Bank', account: '1010 · Card clearing (sample)' },
];
const SOURCE: ReturnSource = {
  invoice: 'SINV-0884',
  customer: 'Walk-in customer',
  sameSession: false,
  posted: true,
  lines: [
    {
      item: 'BEANS-HOUSE',
      itemName: 'House blend beans, 1 lb (sample)',
      unit: 'bag',
      sold: 2,
      returnable: 2,
      rate: '16.50',
    },
    {
      item: 'MUG-12',
      itemName: 'Stoneware mug, 12 oz (sample)',
      unit: 'each',
      sold: 1,
      returnable: 1,
      rate: '14.00',
    },
  ],
};
const found = (o: Partial<ReturnSource> = {}): Answers => ({
  view: { source: { ...SOURCE, ...o } },
});
const FIND: [string, string] = ['[data-test=till-return-invoice]', 'SINV-0884'];
const SUBMIT = '[data-test=till-return] form button[type=submit]';
const form =
  (a: Answers, look = true, o: { sending?: boolean; lang?: 'vi' } = {}) =>
  () =>
    as({ ...SIGNED_IN.cashier, lang: o.lang }, () =>
      answered(a, () =>
        steps(look ? [FIND, SUBMIT] : [], () =>
          h(ReturnForm, {
            session: 'POS-2026-0412',
            currency: 'USD',
            methods: METHODS,
            sending: o.sending ?? false,
          })
        )
      )
    );

export default defineEntry({
  id: 'till-return-form',
  title: 'Till: a return',
  group: 'Till',
  source: 'till/ReturnForm.vue',
  about:
    'A return at the till: the cashier finds the sale by its invoice number, then picks how many of each item come back and how the money goes back. Pacioli works the refund out from the original sale; a sale of this session is discarded instead, and one not posted yet, or paid with loyalty points, can’t be returned. Here the lookup is answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Found: the items, how many, and how the money goes back',
      render: form(found()),
    },
    {
      id: 'start',
      kind: 'other',
      label: 'Before a lookup: the invoice number',
      render: form(found(), false),
    },
    {
      id: 'same',
      kind: 'other',
      label: 'A sale of this session: discard it instead',
      render: form(found({ sameSession: true })),
    },
    {
      id: 'points',
      kind: 'other',
      label: 'A sale paid with loyalty points: it can’t be returned yet',
      render: form(found({ redeemedPoints: true })),
    },
    {
      id: 'points-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      alone: true,
      render: form(found({ redeemedPoints: true }), true, { lang: 'vi' }),
    },
    {
      id: 'unposted',
      kind: 'other',
      label: 'A sale not posted yet: it can’t be returned yet',
      render: form(found({ posted: false })),
    },
    {
      id: 'not-found',
      kind: 'other',
      label: 'No such invoice',
      render: form({
        view: refused(404, 'NOT_FOUND', 'no such invoice', {
          field: 'invoice',
        }),
      }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the invoice number',
      focus: '[data-test=till-return-invoice]',
      render: form(found(), false),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Looking it up',
      render: form({ view: WAITING }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'The return being sent: Return waits',
      render: form(found(), true, { sending: true }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: form({ view: refused(0, 'NETWORK', 'offline') }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: form(found(), true, { lang: 'vi' }),
    },
  ],
});
