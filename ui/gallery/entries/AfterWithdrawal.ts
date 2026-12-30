import { h } from 'vue';
import type { AfterWithdrawalView as One } from '../../../agent-tools/viewTypes';
import AfterWithdrawal from '../../src/components/AfterWithdrawal.vue';
import { LONG_WORD } from '../demo';
import { VN_PARTIES } from '../sample/company';
import { defineEntry } from '../types';

type Props = InstanceType<typeof AfterWithdrawal>['$props'];
const one = (o: Partial<One> = {}): One => ({
  approval: 'APR-1068',
  askedAt: '2026-06-01T02:10:00.000Z',
  by: 'Lan',
  at: '2026-06-04T09:52:00.000Z',
  reason: 'The bank account of the supplier is wrong.',
  scope: 'own',
  mayDecide: 'Lan',
  ...o,
});
const shown = (o: Partial<Props>) => () =>
  h(AfterWithdrawal, { requestedAt: '2026-06-04T09:52:00.000Z', ...o });

export default defineEntry({
  id: 'after-withdrawal',
  title: 'Approvals: asked again after a withdrawal',
  group: 'Document',
  source: 'AfterWithdrawal.vue',
  about:
    'On a request that waits: the approval of the same document, or of one like it, was withdrawn, by whom and why, and who alone can approve it now. Others withdrawn lately for the same customer or supplier are listed beside it, as a payment that is made again gets another name.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The same document',
      render: shown({ after: [one()] }),
    },
    {
      id: 'money',
      kind: 'other',
      label: 'Its money may have left already',
      render: shown({
        after: [one({ money: [{ name: 'PAY-1412', said: 'unknown' }] })],
      }),
    },
    {
      id: 'sent',
      kind: 'other',
      label: 'Somebody said since that it was sent already',
      render: shown({
        after: [
          one({
            money: [
              { name: 'PAY-1412', said: 'sent', on: '2026-06-03' },
              {
                ...{ name: 'PAY-1412', said: 'sent', on: '2026-06-02' },
                ...{ dated: '2026-06-01', earlier: 'APR-1061' },
              },
            ],
          }),
        ],
      }),
    },
    {
      id: 'in-books',
      kind: 'other',
      label: 'The books have it already',
      render: shown({
        after: [
          one({
            as: 'PAY-1412',
            money: [
              {
                ...{ name: 'PAY-1412', said: 'sent', on: '2026-06-03' },
                inBooks: ['PAY-1415'],
              },
            ],
          }),
        ],
      }),
    },
    {
      id: 'maybe-in-books',
      kind: 'other',
      label: 'The books may have it already',
      render: shown({
        after: [
          one({
            money: [
              {
                ...{ name: 'PAY-1412', said: 'sent', on: '2026-06-03' },
                otherDay: [
                  {
                    ...{ schemaName: 'Payment', name: 'PAY-1415' },
                    date: '2026-06-03',
                  },
                ],
              },
              {
                ...{ name: 'PAY-1412', said: 'sent', on: '2026-06-02' },
                ...{ dated: '2026-06-03', earlier: 'APR-1061' },
                otherDay: [
                  {
                    ...{ schemaName: 'Payment', name: 'PAY-1415' },
                    date: '2026-06-03',
                  },
                ],
              },
            ],
          }),
        ],
      }),
    },
    {
      id: 'not-sent',
      kind: 'other',
      label: 'Somebody said since that it was not sent',
      render: shown({
        after: [
          one({
            notSent: [
              { name: 'PAY-1412', by: 'Lan', at: '2026-03-04T03:10:00.000Z' },
            ],
          }),
        ],
      }),
    },
    {
      id: 'alike',
      kind: 'other',
      label: 'Another draft like it',
      render: shown({
        after: [
          one({
            ...{ as: 'PAY-1412', mayDecide: null },
            money: [{ name: 'PAY-1412', said: 'sentOther' }],
          }),
        ],
      }),
    },
    {
      id: 'nearby',
      kind: 'other',
      label: 'Another amount for the same payee',
      render: shown({
        nearby: [
          {
            ...{ approval: 'APR-1068', schemaName: 'Payment' },
            ...{ name: 'PAY-1412', party: VN_PARTIES.supplier, by: 'Lan' },
            ...{ at: one().at, reason: 'Sent 9, not 90.' },
            money: 'sentOther',
          },
        ],
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long reason',
      render: shown({ after: [one({ reason: LONG_WORD })] }),
    },
  ],
  notApplicable: {
    focus: 'One link, as in any text.',
    disabled: 'Nothing to disable.',
    loading: 'It comes with the page.',
    error: 'It comes with the page.',
  },
});
