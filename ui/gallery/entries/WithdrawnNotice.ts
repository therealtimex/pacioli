import { h } from 'vue';
import type { WithdrawnView as One } from '../../../agent-tools/viewTypes';
import WithdrawnNotice from '../../src/components/WithdrawnNotice.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

type Props = InstanceType<typeof WithdrawnNotice>['$props'];
const one = (o: Partial<One> = {}): One => ({
  number: 'APA-0031',
  by: 'Lan',
  at: '2026-06-04T09:52:00.000Z',
  reason: 'The bank account of the supplier is wrong.',
  scope: 'own',
  documents: [
    { schemaName: 'Payment', name: 'PAY-1412', money: 'notSent', then: 'wait' },
  ],
  newRequest: { id: 'APR-1069', isBatch: false },
  mayDecide: 'Lan',
  ...o,
});
const shown =
  (o: Partial<One> = {}, more: Partial<Props> = {}) =>
  () =>
    h(WithdrawnNotice, { withdrawn: [one(o)], action: 'submit', ...more });
const of = (money: 'unknown' | 'sentOther', then: 'wait' | 'change') => [
  { schemaName: 'Payment', name: 'PAY-1412', money, then },
];

export default defineEntry({
  id: 'withdrawn-notice',
  title: 'Approvals: withdrawn',
  group: 'Document',
  source: 'WithdrawnNotice.vue',
  about:
    'On the request whose approval was withdrawn: by whom, when and why, what doesn’t happen any more, what is left to check about the money, and the new request, if one was made.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Withdrawn, and asked for again',
      render: shown(),
    },
    {
      id: 'owner',
      kind: 'other',
      label: 'Stopped by the owner; it has to change',
      render: shown({
        ...{
          scope: 'owner',
          by: 'Mai Tran',
          mayDecide: null,
          newRequest: null,
        },
        documents: of('sentOther', 'change'),
      }),
    },
    {
      id: 'unknown',
      kind: 'other',
      label: 'Not known whether the money was sent',
      render: shown({ documents: of('unknown', 'wait') }),
    },
    {
      id: 'not-asked',
      kind: 'other',
      label: 'No new request could be made',
      render: shown({ newRequest: null }),
    },
    {
      id: 'opens-from',
      kind: 'other',
      label: 'The company’s first: which version its file needs since',
      render: shown({ opensFrom: '0.4.100' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Many of a batch, a long reason',
      render: shown(
        {
          reason: LONG_WORD,
          documents: Array.from({ length: 14 }, (_, i) => ({
            ...{ schemaName: 'PurchaseInvoice', name: `PINV-${1080 + i}` },
            then: 'wait' as const,
          })),
        },
        { batch: true }
      ),
    },
  ],
  notApplicable: {
    focus: 'The page moves focus to it after withdrawing.',
    disabled: 'Nothing to disable.',
    loading: 'It comes with the page.',
    error: 'It comes with the page.',
  },
});
