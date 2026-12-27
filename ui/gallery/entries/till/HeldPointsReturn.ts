import { h } from 'vue';
import HeldPointsReturn from '../../../src/components/till/HeldPointsReturn.vue';
import type { HeldPointsReturn as Held } from '../../../src/lib/till';
import { as, SIGNED_IN } from '../../as';
import { defineEntry } from '../../types';

const HELD: Held = {
  invoice: 'SINV-1005',
  returnAgainst: 'SINV-1002',
  paidBack: '218.18',
  tooMuch: '8.18',
  canDiscard: true,
  step: 'discard',
};
/** Issue 192: discarding it doesn't open the session's other one. */
const LEAVES_LOCKED: Partial<Held> = {
  endsApproval: true,
  keyReplaced: true,
  leavesLocked: 'SINV-1009',
};
/** Issue 408: the owner revokes that sign-in first. */
const SIGN_IN: Partial<Held> = {
  canDiscard: false,
  step: 'signIn',
  signIn: 'Bea (sample approver)',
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
      h(HeldPointsReturn, {
        held: { ...HELD, ...o.held },
        batch: 'APB-0003',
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
    'On a till session’s page: a return of a sale paid with loyalty points, or one that gave back more than was paid, recorded before the till refused them. It can’t post, so the notice says what was paid back, what to do next, and offers to discard it once that is allowed.',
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
      render: notice('closingRequested', {
        held: { canDiscard: false, step: 'reject' },
      }),
    },
    {
      id: 'approved',
      kind: 'other',
      label: 'Approved, not posted yet: post it first',
      render: notice('approved', {
        held: { canDiscard: false, step: 'post' },
      }),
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
      label: 'Approved with a key that wasn’t recorded: no way out yet',
      render: notice('approved', {
        held: { canDiscard: false, step: 'keyReplaced' },
      }),
    },
    {
      id: 'key-replaced-discard',
      kind: 'other',
      label: 'Approved with a key replaced since: discarding it ends that',
      render: notice('approved', {
        held: { endsApproval: true, keyReplaced: true },
      }),
    },
    {
      id: 'leaves-locked',
      kind: 'other',
      label: 'The same, beside a draft that stays locked: the session waits',
      render: notice('approved', { held: LEAVES_LOCKED }),
    },
    {
      id: 'leaves-locked-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      alone: true,
      render: notice('approved', { held: LEAVES_LOCKED, lang: 'vi' }),
    },
    {
      id: 'sign-in',
      kind: 'other',
      label: 'Approved with a sign-in the owner’s key hasn’t signed',
      render: notice('approved', { held: SIGN_IN }),
    },
    {
      id: 'sign-in-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      alone: true,
      render: notice('approved', { held: SIGN_IN, lang: 'vi' }),
    },
    {
      id: 'cashier',
      kind: 'other',
      label: 'For a cashier: ask the owner',
      render: notice('approved', { cashier: true }),
    },
    {
      id: 'over-sale',
      kind: 'other',
      label: 'It gave back more than was paid for the goods',
      render: notice('approved', {
        held: { overSale: true, endsApproval: true },
      }),
    },
    {
      id: 'over-sale-key',
      kind: 'other',
      label: 'The same, approved with a key replaced since: no way out',
      render: notice('approved', {
        held: { overSale: true, canDiscard: false, step: 'keyReplaced' },
      }),
    },
    {
      id: 'positive',
      kind: 'other',
      label: 'It was saved with a positive quantity: its figures are wrong',
      render: notice('approved', {
        held: { overSale: true, positive: true, endsApproval: true },
      }),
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
