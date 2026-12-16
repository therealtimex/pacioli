import { h } from 'vue';
import HeldPointsReturn from '../../../src/components/till/HeldPointsReturn.vue';
import { as, SIGNED_IN } from '../../as';
import { defineEntry } from '../../types';

const HELD = {
  invoice: 'SINV-1005',
  returnAgainst: 'SINV-1002',
  paidBack: '218.18',
  tooMuch: '8.18',
  canDiscard: true,
};
const notice =
  (
    status: string,
    o: {
      canDiscard?: boolean;
      cashier?: boolean;
      sending?: boolean;
      error?: string;
      lang?: 'vi';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang: o.lang }, () =>
      h(HeldPointsReturn, {
        held: { ...HELD, canDiscard: o.canDiscard ?? true },
        status,
        currency: 'USD',
        cashier: o.cashier ?? false,
        sending: o.sending ?? false,
        error: o.error ?? '',
      })
    );

export default defineEntry({
  id: 'till-held-points-return',
  title: 'Till: a return that can’t post',
  group: 'Till',
  source: 'till/HeldPointsReturn.vue',
  about:
    'On a till session’s page: a return of a sale paid with loyalty points, recorded before the till refused them. It can’t post, so the notice says what was paid back, what to do next, and offers to discard it once that is allowed.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Rejected, or refused at posting: it can be discarded',
      render: notice('rejected'),
    },
    {
      id: 'counted',
      kind: 'other',
      label: 'Waiting for approval: reject it first',
      render: notice('closingRequested', { canDiscard: false }),
    },
    {
      id: 'approved',
      kind: 'other',
      label: 'Approved, not posted yet: post it first',
      render: notice('approved', { canDiscard: false }),
    },
    {
      id: 'cashier',
      kind: 'other',
      label: 'For a cashier: ask the owner',
      render: notice('approved', { cashier: true }),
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
