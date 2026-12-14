import { h } from 'vue';
import DraftsForRow from '../../src/components/DraftsForRow.vue';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { SETTINGS_CREDENTIALS } from '../sample/settingsView';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/**
 * Task set3 (issue 142): whom the agent drafts for (#95 P2), moved from
 * Sign-ins to Settings' Approvals group: a change row, the same call.
 */
const SAVED = {
  settings: { requireSecondApprover: true, agentDraftsFor: 'APC-0002' },
  changed: true,
  actionId: 'APA-0095',
};
const SAVE: (string | [string, string])[] = [
  '#drafts-for-change',
  '[data-test=drafts-for-choice][value=APC-0002]',
  ['#drafts-for-reason', 'Minh asks the agent for the drafts (sample)'],
  '[data-row=drafts-for] [data-test=setting-save]',
];

const row =
  (
    o: {
      draftsFor?: string | null;
      second?: boolean;
      owner?: boolean;
      a?: Answers;
      act?: (string | [string, string])[];
      lang?: 'vi' | 'pl';
      credentials?: typeof SETTINGS_CREDENTIALS;
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang: o.lang }, () =>
      answered(o.a ?? { setApprovalSettings: SAVED }, () =>
        steps(o.act ?? [], () =>
          h(DraftsForRow, {
            draftsFor: o.draftsFor === undefined ? 'owner' : o.draftsFor,
            requireSecondApprover: o.second ?? true,
            credentials: o.credentials ?? SETTINGS_CREDENTIALS,
            owner: o.owner ?? true,
            reload: () => Promise.resolve(true),
          })
        )
      )
    );

export default defineEntry({
  id: 'drafts-for-row',
  title: 'Settings: whom the agent drafts for',
  group: 'Setup',
  source: 'DraftsForRow.vue',
  about:
    'Whom the agent drafts for (#95 P2), a row of Settings’ Approvals group since issue 142: the owner, a named approver, or not said. With a second approver required and nobody said, the row warns that a person could approve what they had the agent draft. Saved with a reason, as before on Sign-ins.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The owner',
      render: row(),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Change, focused',
      render: row(),
      focus: '#drafts-for-change',
    },
    {
      id: 'unsaid',
      kind: 'other',
      label: 'Not said, a second approver required: the warning',
      render: row({ draftsFor: null }),
    },
    {
      id: 'open',
      kind: 'other',
      label: 'Open: the owner, the named approvers, or not said',
      render: row({ act: ['#drafts-for-change'] }),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'A named approver chosen and saved',
      render: row({ act: SAVE }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: row({ a: { setApprovalSettings: WAITING }, act: SAVE }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: row({
        a: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        act: SAVE,
      }),
    },
    {
      id: 'reader',
      kind: 'other',
      label: 'Not the owner: read only',
      render: row({ owner: false }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish, a long name',
      alone: true,
      render: row({
        lang: 'pl',
        draftsFor: 'APC-0002',
        credentials: SETTINGS_CREDENTIALS.map((c) =>
          c.id === 'APC-0002'
            ? { ...c, fullName: `${LONG_WORD} ${LONG_WORD}` }
            : c
        ),
      }),
    },
  ],
  notApplicable: {
    disabled:
      'Only the owner gets Change; anyone else reads the row (the reader state). Nothing in it is turned off.',
  },
});
