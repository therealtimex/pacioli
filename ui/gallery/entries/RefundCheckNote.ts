import { h } from 'vue';
import RefundCheckNote from '../../src/components/RefundCheckNote.vue';
import type { RefundCheck } from '../../src/lib/refunds';
import { LONG_WORD } from '../demo';
import { check, other, tieCheck } from '../refundChecks';
import { defineEntry } from '../types';

const shown =
  (...checks: RefundCheck[]) =>
  () =>
    h(RefundCheckNote, { checks, currency: 'USD' });

export default defineEntry({
  id: 'refund-check-note',
  title: 'Refund check',
  group: 'Document',
  source: 'RefundCheckNote.vue',
  about:
    'What to check about a refund before it is approved (issue 317): other refunds that could be this one, each linked. A fact is a line, not a box.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The customer may have been refunded already',
      render: shown(check()),
    },
    {
      id: 'also',
      kind: 'other',
      label: 'Another refund on account, one tied in part, one not posted',
      render: shown(
        check({
          strong: false,
          others: [
            other(),
            other({ name: 'PAY-1008', amount: '500.00', left: '300.00' }),
            other({ name: 'PAY-1009', state: 'waiting' }),
          ],
        })
      ),
    },
    {
      id: 'same-amount',
      kind: 'other',
      label: 'The note already refunded once with the same amount',
      render: shown(
        check({ strong: false, others: [other({ note: 'SINV-1010' })] })
      ),
    },
    {
      id: 'on-account',
      kind: 'other',
      label: 'A payment that names no credit note',
      render: shown(
        check({
          kind: 'onAccount',
          note: null,
          others: [],
          notes: [
            { name: 'SINV-1010', amount: '200.00' },
            { name: 'SINV-1012', amount: '45.00' },
          ],
        })
      ),
    },
    {
      id: 'tie',
      kind: 'other',
      label: 'An entry that ties a refund: a fact, nothing to check',
      render: shown(tieCheck()),
    },
    {
      id: 'tie-deposit',
      kind: 'other',
      label: 'A tie of what may have been a deposit, and held tax',
      render: shown(
        tieCheck({
          toCheck: true,
          tie: {
            schemaName: 'Payment',
            name: 'PAY-1007',
            date: '2026-06-12',
            unexplained: '200.00',
            heldTax: {
              amount: '20.00',
              date: '2026-07-02',
              insteadOf: '2026-06-12',
            },
          },
        })
      ),
    },
    {
      id: 'supplier',
      kind: 'other',
      label: 'A supplier’s refund; what is left may be withheld tax',
      render: shown(
        check({
          sales: false,
          party: 'Harbor Consulting',
          account: 'Creditors',
          noteType: 'PurchaseInvoice',
          note: 'PINV-1004',
          restMayBeTax: '10.00',
        })
      ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on a refund’s link',
      render: shown(check()),
      focus: '[data-test="refund-check-line"] a',
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long party name, large figures',
      render: shown(
        check({
          party: LONG_WORD,
          owed: '123456789.00',
          notesOwe: '1234567890.00',
          others: [other({ amount: '1234567890.00' })],
        })
      ),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on but links.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'The page shows its own errors.',
  },
});
