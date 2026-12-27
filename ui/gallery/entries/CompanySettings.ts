import { h } from 'vue';
import CompanySettings from '../../src/components/CompanySettings.vue';
import type { ApprovalSettings } from '../../src/lib/api';
import type { BooksCheckView } from '../../src/lib/booksCheck';
import { as, SIGNED_IN } from '../as';
import { answered, refused, views, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { SETTINGS_VIEW } from '../sample/settingsView';
import { defineEntry } from '../types';

/**
 * Issue 247 (task st247): Settings' Active company tab, the owner's: the
 * company's settings, as pages/Settings.vue was (its groups each have their
 * own entries). Here on a sample with the plainest settings.
 */
const SETTINGS = {
  settings: {
    requireSecondApprover: false,
    purchaseOrderApprovalAbove: null,
    timeZone: 'America/New_York',
    timeZoneSource: 'set',
    ownerApproverName: null,
    agentDraftsFor: null,
  } as ApprovalSettings,
};
/** Issue 361: its line then asks for a copy of the data folder first. */
const NEVER_ON: BooksCheckView = {
  state: 'never',
  since: null,
  documentsSince: null,
  acts: [],
  running: false,
  checkedAt: null,
  failedAt: null,
  lastClean: null,
  foundAt: null,
  count: 0,
  basics: 0,
  unnamed: false,
  documents: [],
  months: [],
  undated: false,
  other: [],
  end: { since: null, findings: [] },
  interrupted: false,
  seen: '',
};
const READY: Answers = {
  approvalSettings: SETTINGS,
  approverActions: { count: 0, actions: [] },
  booksChanged: { booksCheck: NEVER_ON },
  credentials: { credentials: [] },
  view: views({ settings: { settingsView: SETTINGS_VIEW } }),
};
const company = (answers: Answers) => () =>
  as(SIGNED_IN.owner, () => answered(answers, () => h(CompanySettings)));

export default defineEntry({
  id: 'company-settings',
  title: 'Settings: Active company',
  group: 'Setup',
  source: 'CompanySettings.vue',
  about:
    'Settings’ Active company tab (issue 247), the owner’s: the company’s groups (each with its own entry: Company, Tax, Lenders, …) and the approver actions’ log, every change with its reason. Only the owner’s sign-in mounts it.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Read: the groups and an empty log',
      render: company(READY),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Reading the settings',
      render: company({ ...READY, approvalSettings: WAITING }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The read failed: Try again, inside the tab',
      render: company({
        ...READY,
        approvalSettings: refused(503, 'UNAVAILABLE', 'Sample: unreachable'),
      }),
    },
  ],
  notApplicable: {
    focus: 'Each group’s and row’s own entry shows its focus.',
    disabled: 'Each row’s entry shows its read-only and disabled states.',
    long: 'Each group’s entry shows Polish and long names.',
  },
});
