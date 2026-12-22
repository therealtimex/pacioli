import { h } from 'vue';
import DecidePanel from '../../src/components/DecidePanel.vue';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { approval } from '../sample/approvals';
import { VN_PARTIES } from '../sample/company';
import { defineEntry } from '../types';

type Props = InstanceType<typeof DecidePanel>['$props'];
const PAYMENT: Props = {
  id: 'APR-1068',
  status: 'pending',
  blockers: [],
  confirm: { kind: 'single', schemaName: 'Payment', name: 'PAY-1412' },
  quickReasons: ['decide.quick.checked', 'decide.quick.bank'],
};
const DECIDED = {
  decide: { replayed: false, approval: approval({ status: 'approved' }) },
};
const SETTINGS = {
  approvalSettings: { settings: { requireSecondApprover: true } },
};
const panel =
  (answers: Answers, o: Partial<Props> = {}, lang?: 'vi') =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      answered(answers, () => h(DecidePanel, { ...PAYMENT, ...o }))
    );
const after =
  (answers: Answers, selectors: string[], o: Partial<Props> = {}) =>
  () =>
    as(SIGNED_IN.vnOwner, () =>
      answered(answers, () =>
        steps(selectors, () => h(DecidePanel, { ...PAYMENT, ...o }))
      )
    );
const QUICK_APPROVE = ['[data-test=quick-reason]', '[data-test=approve]'];
const SEND = [...QUICK_APPROVE, '[data-test=confirm-send]'];
const BATCH: Partial<Props> = {
  id: 'APB-0042',
  confirm: {
    kind: 'batch',
    documents: 12,
    debit: '1941973000',
    credit: '1941973000',
  },
};
/** Issue 259: approving tries the posting. */
const WHY =
  'The payment takes 6.000.000, more than the 5.000.000 the bill still owes.';
const POSTING_REFUSED = refused(422, 'BUSINESS_RULE_VIOLATION', WHY, {
  reason: 'POSTING_WOULD_REFUSE',
  schemaName: 'Payment',
  name: 'PAY-1412',
  waitsFor: [{ schemaName: 'PurchaseInvoice', name: 'PINV-1088' }],
  postingRefused: { message: WHY },
});
const POSTING_REFUSED_IN_BATCH = refused(422, 'BUSINESS_RULE_VIOLATION', WHY, {
  reason: 'POSTING_WOULD_REFUSE',
  schemaName: 'Payment',
  name: 'PAY-1412',
  postingRefused: { message: WHY, place: { at: 3, of: 12 } },
});
/** The connection ended before the answer: status 0, as api.ts gives it. */
const NO_CONNECTION = refused(0, 'NETWORK', 'Failed to fetch');

export default defineEntry({
  id: 'decide-panel',
  title: 'Approvals: your decision',
  group: 'Document',
  source: 'DecidePanel.vue',
  about:
    'Approve or reject one request or batch, as the person signed in, with a reason (one tap for the usual ones). Confirm says what happens before it is sent. A request the document no longer matches can’t be approved; one already decided on another screen says who decided and when. Here the decision is answered from sample data: nothing is stored.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A payment waiting: one-tap reasons, deciding as you',
      render: panel(DECIDED),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the reason',
      focus: '[data-test=reason]',
      render: panel(DECIDED),
    },
    {
      id: 'reason-needed',
      kind: 'other',
      label: 'Approve with no reason: the reason is asked for',
      render: after(DECIDED, ['[data-test=approve]']),
    },
    {
      id: 'confirm',
      kind: 'other',
      label: 'Confirm: what approving does, before it is sent',
      alone: true,
      render: after(DECIDED, QUICK_APPROVE),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Sent: the decision is being recorded',
      alone: true,
      render: after({ decide: WAITING }, SEND),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Already decided on another screen: who, and when',
      alone: true,
      render: after(
        {
          decide: refused(409, 'CONFLICT', 'already decided', {
            reason: 'ALREADY_DECIDED',
            decision: 'approved',
            decidedBy: { name: 'Trần Thị Bích (sample approver)' },
            decidedOn: '2026-12-12T09:14',
          }),
        },
        SEND
      ),
    },
    {
      id: 'posting-refused',
      kind: 'error',
      label:
        'Approving tried the posting, and it was refused: which, why, and what it may wait for',
      alone: true,
      render: after({ decide: POSTING_REFUSED }, SEND),
    },
    {
      id: 'posting-refused-batch',
      kind: 'error',
      label: 'The same for a batch: which document, and its place',
      alone: true,
      render: after({ decide: POSTING_REFUSED_IN_BATCH }, SEND, BATCH),
    },
    {
      id: 'posting-refused-back',
      kind: 'other',
      label: 'After Go back: posting’s reason is filled in for a rejection',
      render: after({ decide: POSTING_REFUSED }, [
        ...SEND,
        '[data-test=confirm-cancel]',
      ]),
    },
    {
      id: 'no-answer-reading',
      kind: 'loading',
      label: 'The connection ended first: the page reads what was decided',
      alone: true,
      render: after({ decide: NO_CONNECTION, getApproval: WAITING }, SEND),
    },
    {
      id: 'no-answer',
      kind: 'error',
      label: 'No answer to that either: only checking again is offered',
      alone: true,
      render: after(
        { decide: NO_CONNECTION, getApproval: NO_CONNECTION },
        SEND
      ),
    },
    {
      id: 'no-answer-waiting',
      kind: 'error',
      label: 'Read: nothing was decided, so it can be sent again',
      alone: true,
      render: after(
        { decide: NO_CONNECTION, getApproval: { approval: approval({}) } },
        SEND
      ),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'The document changed since the request: Approve isn’t offered',
      render: panel(DECIDED, { blockers: ['block.stale'], quickReasons: [] }),
    },
    {
      id: 'stop-above',
      kind: 'other',
      label:
        'On an approval’s page with its stop: one muted line pointing to it (task os1)',
      render: panel(DECIDED, {
        blockers: ['block.postsToDisabled'],
        quickReasons: [],
        stopAbove: true,
      }),
    },
    {
      id: 'own-draft',
      kind: 'other',
      label: 'Your own draft, with a second approver required',
      render: panel(SETTINGS, { draftedBy: VN_PARTIES.owner }),
    },
    {
      id: 'cancel',
      kind: 'other',
      label: 'A cancellation: Approve the cancellation, or keep the document',
      render: panel(DECIDED, {
        cancel: true,
        confirm: {
          kind: 'single',
          schemaName: 'SalesInvoice',
          name: 'SINV-1351',
        },
        quickReasons: ['decide.quick.checked'],
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese, a batch',
      alone: true,
      render: panel(
        DECIDED,
        {
          id: 'APB-0042',
          confirm: {
            kind: 'batch',
            documents: 12,
            debit: '1941973000',
            credit: '1941973000',
          },
        },
        'vi'
      ),
    },
  ],
});
