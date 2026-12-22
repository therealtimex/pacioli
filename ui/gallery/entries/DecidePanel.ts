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
