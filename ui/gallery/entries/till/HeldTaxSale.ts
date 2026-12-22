import { h } from 'vue';
import HeldTaxSale from '../../../src/components/till/HeldTaxSale.vue';
import type { HeldTaxSale as Held } from '../../../src/lib/till';
import { as, SIGNED_IN } from '../../as';
import { defineEntry } from '../../types';

const HELD: Held = {
  invoice: 'SINV-1005',
  item: 'Iced Tea',
  tax: 'Own 10 on 1331',
  takes: 'VAT-10-OUT',
  paid: [{ method: 'Cash', amount: '55000', cash: true }],
  soldOn: '2026-12-31',
  clears: {
    debit: '3381 - Tài sản thừa chờ giải quyết',
    credit: '1381 - Tài sản thiếu chờ xử lý',
  },
  waiting: ['SINV-1004', 'SINV-1006'],
  canDiscard: true,
  step: 'discard',
};
const notice =
  (
    status: string,
    o: {
      held?: Partial<Held>;
      cashier?: boolean;
      sending?: boolean;
      error?: string;
      lang?: 'vi';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang: o.lang }, () =>
      h(HeldTaxSale, {
        held: { ...HELD, ...o.held },
        batch: 'APB-0003',
        status,
        currency: 'VND',
        cashier: o.cashier ?? false,
        sending: o.sending ?? false,
        error: o.error ?? '',
      })
    );

export default defineEntry({
  id: 'till-held-tax-sale',
  title: 'Till: a sale on a tax for purchases',
  group: 'Till',
  source: 'till/HeldTaxSale.vue',
  about:
    'On a till session’s page: a sale rung up before the till refused an item whose tax is for purchases. It can’t post, so the notice says which tax the item takes, what to do next, how to ring the sale up again and what the counts then show, and offers to discard it once that is allowed.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Rejected: it can be discarded',
      render: notice('rejected'),
    },
    {
      id: 'open',
      kind: 'other',
      label: 'The session is still open: discard it in the sales list',
      render: notice('open'),
    },
    {
      id: 'counted',
      kind: 'other',
      label: 'Waiting for approval: reject it first',
      render: notice('closingRequested', {
        held: { canDiscard: false, step: 'reject' },
      }),
    },
    {
      id: 'approved',
      kind: 'other',
      label: 'Approved, refused at posting: the discard ends the approval',
      render: notice('approved', { held: { endsApproval: true } }),
    },
    {
      id: 'after',
      kind: 'other',
      label: 'A second one in the same approved session: the first goes first',
      render: notice('approved', {
        held: { canDiscard: false, step: 'after', first: 'SINV-1004' },
      }),
    },
    {
      id: 'key-replaced',
      kind: 'other',
      label: 'Approved with a key replaced since: no way out yet',
      render: notice('approved', {
        held: { canDiscard: false, step: 'keyReplaced' },
      }),
    },
    {
      id: 'split',
      kind: 'other',
      label: 'Paid partly by card, and no single tax fits',
      render: notice('rejected', {
        held: {
          takes: null,
          paid: [
            { method: 'Cash', amount: '30000', cash: true },
            { method: 'Bank', amount: '25000', cash: false },
          ],
        },
      }),
    },
    {
      id: 'cashier',
      kind: 'other',
      label: 'For a cashier: ask the owner',
      render: notice('approved', { cashier: true }),
    },
    {
      id: 'discarded',
      kind: 'other',
      label: 'Discarded after the count: why it is over',
      render: () =>
        as(SIGNED_IN.owner, () =>
          h(HeldTaxSale, {
            counted: HELD,
            status: 'posted',
            currency: 'VND',
            cashier: false,
          })
        ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the discard',
      focus: '[data-test=till-held-discard]',
      render: notice('rejected'),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'Being discarded: the button waits',
      render: notice('rejected', { sending: true }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The discard was refused',
      render: notice('approved', {
        error: 'The session’s batch is waiting for approval.',
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: notice('rejected', { lang: 'vi' }),
    },
  ],
  notApplicable: { loading: 'shown with its session, which loads first' },
});
