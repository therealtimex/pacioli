import { h } from 'vue';
import TaxGroup from '../../src/components/TaxGroup.vue';
import type {
  ApprovalSettings,
  MicroTaxGroupSettings,
} from '../../src/lib/api';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { MICRO_GROUPS } from '../sample/microGroups';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/**
 * Task set3 (issue 142): Settings' Tax group, Vietnam only: a
 * micro-enterprise's tax group and a household's tax status (change rows),
 * and the CIT return's saved choices (read only; never a household's,
 * Product/UX S2-2).
 */
const MICRO: MicroTaxGroupSettings = {
  asOf: '2026-06-01',
  stretchFrom: '2026-01-01',
  regime: { regime: 'TT58', fiscalYearStart: '2026-01-01' },
  group: 2,
  vat: 'revenuePercent',
  cit: 'taxableIncome',
  effectiveFrom: '2026-01-01',
  books: [],
  groups: MICRO_GROUPS,
};
const CIT: NonNullable<ApprovalSettings['citReturnChoices']> = {
  nonDeductibleAccounts: ['811 - Chi phí khác'],
  interestAccounts: ['635 - Chi phí tài chính'],
  interestIncomeAccounts: [],
  years: { '2025': { rate: '20', priorYearInQ1: null } },
};
const HOUSEHOLD: { status: string | null; effectiveFrom: string | null } = {
  status: 'revenuePercent',
  effectiveFrom: '2026-01-01',
};
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0142',
};
const REASON: [string, string] = [
  '#micro-tax-group-reason',
  'Revenue passed the threshold in 2026 (sample)',
];
const SAVE_MICRO: (string | [string, string])[] = [
  '#micro-tax-group-change',
  '[data-test=micro-tax-group-choice]:not(:checked)',
  REASON,
  '[data-row=tax-group] [data-test=setting-save]',
];

const group =
  (
    o: {
      micro?: MicroTaxGroupSettings | null;
      household?: typeof HOUSEHOLD | null;
      cit?: typeof CIT | null;
      owner?: boolean;
      a?: Answers;
      act?: (string | [string, string])[];
      lang?: 'vi' | 'pl';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered(o.a ?? { setApprovalSettings: SAVED }, () =>
        steps(o.act ?? [], () =>
          h(TaxGroup, {
            microGroup: o.micro === undefined ? MICRO : o.micro,
            thisYearStart: '2026-01-01',
            household: o.household ?? null,
            cit: o.cit === undefined ? CIT : o.cit,
            owner: o.owner ?? true,
            reload: () => Promise.resolve(true),
          })
        )
      )
    );

export default defineEntry({
  id: 'tax-group',
  title: 'Settings: Tax',
  group: 'Setup',
  source: 'TaxGroup.vue',
  about:
    'Settings’ Tax group, Vietnam only (issue 142): a micro-enterprise’s tax group and a household business’s tax status change with a reason and the day they take effect; a day the group can’t apply from is said at its field. The CIT return’s saved choices are read only and open the CIT return page; a household has no CIT row.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A micro-enterprise: its tax group and CIT choices',
      render: group(),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Change on the tax group, focused',
      render: group(),
      focus: '#micro-tax-group-change',
    },
    {
      id: 'open',
      kind: 'other',
      label: 'The tax group open: the four groups and the day',
      render: group({ act: ['#micro-tax-group-change'] }),
    },
    {
      id: 'household',
      kind: 'other',
      label: 'A household business: its tax status, no CIT row',
      render: group({ micro: null, cit: null, household: HOUSEHOLD }),
    },
    {
      id: 'household-unset',
      kind: 'other',
      label: 'A household with no tax status yet',
      render: group({
        micro: null,
        cit: null,
        household: { status: null, effectiveFrom: null },
      }),
    },
    {
      id: 'refused-field',
      kind: 'other',
      label: 'Refused at a field: the day can’t be the group’s first',
      render: group({
        a: {
          setApprovalSettings: refused(422, 'BUSINESS_RULE_VIOLATION', 'x', {
            reason: 'BEFORE_BOOKS_START',
            earliestFrom: '2026-07-01',
          }),
        },
        act: SAVE_MICRO,
      }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: group({ a: { setApprovalSettings: WAITING }, act: SAVE_MICRO }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: group({
        a: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        act: SAVE_MICRO,
      }),
    },
    {
      id: 'reader',
      kind: 'other',
      label: 'Not the owner: read only',
      render: group({ owner: false }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish, long account names',
      alone: true,
      render: group({
        lang: 'pl',
        cit: {
          ...CIT,
          nonDeductibleAccounts: [LONG_WORD, LONG_WORD, LONG_WORD],
        },
      }),
    },
  ],
  notApplicable: {
    disabled:
      'Only the owner gets Change; anyone else reads the rows (the reader state). Nothing in it is turned off.',
  },
});
