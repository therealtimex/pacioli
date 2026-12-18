import { h } from 'vue';
import OwnDraftActions from '../../src/components/OwnDraftActions.vue';
import type { ApprovalSettings } from '../../src/lib/api';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { approval } from '../sample/approvals';
import { PDF_FILE, SHEET_FILE } from '../sample/sources';
import { defineEntry } from '../types';

const settings = (requireSecondApprover: boolean) => ({
  settings: { requireSecondApprover } as ApprovalSettings,
});
const REQUESTED = approval({
  id: 'APR-1071',
  schemaName: 'JournalEntry',
  name: 'JV-0318',
  status: 'pending',
});
const ONE = {
  approvalSettings: settings(false),
  requestApproval: {
    kind: 'approval' as const,
    created: true,
    approval: REQUESTED,
  },
};
/** Issue 231 part 3: a request that signs two files. */
const WITH_FILES = {
  approvalSettings: settings(false),
  requestApproval: {
    kind: 'approval' as const,
    created: true,
    approval: {
      ...REQUESTED,
      snapshot: {
        ...(REQUESTED.snapshot as Record<string, unknown>),
        sourceFiles: [PDF_FILE, SHEET_FILE],
      },
    },
  },
};
const props = {
  schemaName: 'JournalEntry' as const,
  name: 'JV-0318',
  summary: 'Accrued electricity, November (sample)',
};
const own = (answers: Answers, lang?: 'vi') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    answered(answers, () => h(OwnDraftActions, props))
  );
const after = (answers: Answers, selectors: string[]) => () =>
  as(SIGNED_IN.vnOwner, () =>
    answered(answers, () => steps(selectors, () => h(OwnDraftActions, props)))
  );

export default defineEntry({
  id: 'own-draft-actions',
  title: 'Your own draft: approve and post, or ask',
  group: 'Document',
  source: 'OwnDraftActions.vue',
  about:
    'On a draft the owner typed in the app: approve and post it in one step, with a reason (when the company doesn’t require a second approver), or ask someone else to approve it. Pacioli’s own approval rules decide; a refusal says why in words. Here the server is answered from sample data: nothing is stored.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One approver: approve and post, or ask',
      render: own(ONE),
    },
    {
      id: 'second',
      kind: 'other',
      label: 'A second approver required: ask only',
      render: own({ approvalSettings: settings(true) }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Approve and post',
      focus: '[data-test=own-approve-post]',
      render: own(ONE),
    },
    {
      id: 'asked',
      kind: 'other',
      label: 'Asked: it waits in Approvals',
      render: after(ONE, ['[data-test=own-ask]']),
    },
    {
      id: 'confirm',
      kind: 'other',
      label: 'Approve and post: the reason, before anything posts',
      alone: true,
      render: after(ONE, ['[data-test=own-approve-post]']),
    },
    {
      id: 'confirm-files',
      kind: 'other',
      label: 'Approve and post: the files it signs, listed (issue 231)',
      alone: true,
      render: after(WITH_FILES, ['[data-test=own-approve-post]']),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Asking: the request is being made',
      render: after(
        { approvalSettings: settings(false), requestApproval: WAITING },
        ['[data-test=own-ask]']
      ),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The books are closed for its date: it says so',
      render: after(
        {
          approvalSettings: settings(false),
          requestApproval: refused(409, 'PERIOD_LOCKED', 'period locked', {
            lockDate: '2026-10-31',
            date: '2026-10-28',
          }),
        },
        ['[data-test=own-ask]']
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: own(ONE, 'vi'),
    },
  ],
  notApplicable: {
    disabled:
      'Its buttons are busy while a request is made (loading); a second approver hides Approve and post rather than disabling it.',
  },
});
