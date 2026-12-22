import { h } from 'vue';
import DistributionEntryNamed from '../../src/components/DistributionEntryNamed.vue';
import type { IncomeDistributionPageView } from '../../src/lib/incomeDistribution';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { SAMPLE_NAMES } from '../sample/settings';
import { defineEntry } from '../types';

type Page = Pick<
  IncomeDistributionPageView,
  'fiscalYear' | 'entries' | 'candidates' | 'currency'
>;
const PAGE: Page = {
  fiscalYear: '2026',
  currency: 'VND',
  entries: [],
  candidates: [
    {
      entry: 'JV-0042',
      date: '2027-02-01',
      amount: '70000000.00',
      to: ['3388', '4181'],
      late: false,
    },
    {
      entry: 'JV-0045',
      date: '2028-02-12',
      amount: '12500000.00',
      to: ['353'],
      late: true,
    },
  ],
};
const named = (reason: string): Page => ({
  ...PAGE,
  candidates: [],
  entries: [
    {
      name: 'JV-0042',
      date: '2027-02-01',
      status: 'posted',
      approval: null,
      stale: null,
      named: { change: 'APA-0190', by: 'Chủ nhiệm HTX Mẫu', reason },
    },
  ],
});
const REASON = 'Nghị quyết Đại hội thành viên ngày 2027-01-25 (sample)';
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0190',
};
const NAME = '#dist-named-name';
const SAVE = '[data-test=dist-named-save]';
const FILL: (string | [string, string])[] = [
  NAME,
  ['#dist-named-entry', 'JV-0042'],
  ['#dist-named-reason', REASON],
  SAVE,
];

const view =
  (
    a: Answers,
    o: {
      page?: Page;
      owner?: boolean;
      act?: (string | [string, string])[];
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, companyName: SAMPLE_NAMES['vn-coop'] }, () =>
      answered(a, () =>
        steps(o.act ?? [], () =>
          h(DistributionEntryNamed, {
            page: o.page ?? PAGE,
            owner: o.owner ?? true,
          })
        )
      )
    );

export default defineEntry({
  id: 'distribution-entry-named',
  title: 'A cooperative’s year: which entry was its distribution',
  group: 'Document',
  source: 'DistributionEntryNamed.vue',
  about:
    'Issue 265: an accountant’s amounts for a cooperative’s distribution, posted as an ordinary journal entry. The owner names that entry, with a reason, so that no other distribution is drafted or posted for the year, and can take it back. Nothing is posted. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Not named yet: two entries it could be',
      render: view({ setApprovalSettings: SAVED }),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'No posted entry it could be',
      render: view({}, { page: { ...PAGE, candidates: [] } }),
    },
    {
      id: 'form',
      kind: 'other',
      label: 'Naming the entry',
      render: view({ setApprovalSettings: SAVED }, { act: [NAME] }),
    },
    {
      id: 'missing',
      kind: 'error',
      label: 'Saved with nothing filled in',
      render: view({ setApprovalSettings: SAVED }, { act: [NAME, SAVE] }),
    },
    {
      id: 'refused',
      kind: 'error',
      label: 'Refused: the year’s distribution is posted already',
      render: view(
        {
          setApprovalSettings: refused(
            422,
            'BUSINESS_RULE_VIOLATION',
            '2026’s distribution is already posted (JV-0040). Nothing was saved.',
            { reason: 'DISTRIBUTION_POSTED', posted: ['JV-0040'] }
          ),
        },
        { act: FILL }
      ),
    },
    {
      id: 'saving',
      kind: 'loading',
      label: 'Saving',
      render: view({ setApprovalSettings: WAITING }, { act: FILL }),
    },
    {
      id: 'named',
      kind: 'other',
      label: 'Named: who said so and why, and the way back',
      render: view({ setApprovalSettings: SAVED }, { page: named(REASON) }),
    },
    {
      id: 'read',
      kind: 'other',
      label: 'Named, for someone who only reads',
      render: view({}, { page: named(REASON), owner: false }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on naming the entry',
      focus: NAME,
      render: view({ setApprovalSettings: SAVED }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long reason',
      render: view({}, { page: named(`${REASON} ${LONG_WORD}`) }),
    },
  ],
  notApplicable: {
    disabled: 'Its buttons aren’t switched off; one that saves shows it.',
  },
});
