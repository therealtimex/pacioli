import { h } from 'vue';
import TaxGroup from '../../src/components/TaxGroup.vue';
import type {
  ApprovalSettings,
  MicroTaxGroupSettings,
} from '../../src/lib/api';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { MICRO_GROUPS } from '../sample/microGroups';
import { SG_COMPANY } from '../sample/invoiceNowConfirm';
import {
  SG_CIT_CHART,
  SG_CIT_GROUP_AND_STALE,
  SG_CIT_NONE,
  SG_CIT_SAVED,
} from '../sample/sgCitLists';
import { answered, refused, views, WAITING } from '../sampleApi';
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

/** issue 143 (task set4): a US S corporation's two saved years. */
const TAX_DEP: NonNullable<ApprovalSettings['taxDepreciation']> = {
  years: [
    {
      taxYear: '2026',
      amount: '7000.00',
      source: `Form 4562, 2026, from our preparer (sample)`,
      savedOn: '2027-02-10',
      actionId: 'APA-0301',
    },
    {
      taxYear: '2025',
      amount: '4000.00',
      source: `Form 4562, 2025 (sample)`,
      savedOn: '2026-02-12',
      actionId: 'APA-0300',
    },
  ],
};

/** issue 120 (task cs1): a Singapore company's Form C-S lists row. */
type SgCit = typeof SG_CIT_SAVED;
const SG_CHART = views({
  accounts: { chart: { count: SG_CIT_CHART.length, accounts: SG_CIT_CHART } },
});
const SG_OPEN = ['#sg-cit-lists-change'];
const SG_SAVE: (string | [string, string])[] = [
  ...SG_OPEN,
  ['#sg-cit-lists-reason', 'Our accountant’s lists for YA 2026 (sample)'],
  '[data-row=sg-cit-lists] [data-test=setting-save]',
];

const group =
  (
    o: {
      sg?: SgCit;
      taxDep?: typeof TAX_DEP | null;
      sCorp?: boolean;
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
    as(
      o.sg
        ? {
            ...SIGNED_IN.owner,
            companyId: 'sample-sg',
            companyView: SG_COMPANY,
            lang: o.lang,
          }
        : { ...(o.taxDep ? SIGNED_IN.owner : SIGNED_IN.vnOwner), lang: o.lang },
      () =>
        answered(o.a ?? { setApprovalSettings: SAVED, view: SG_CHART }, () =>
          steps(o.act ?? [], () =>
            h(TaxGroup, {
              microGroup: o.micro === undefined ? MICRO : o.micro,
              thisYearStart: '2026-01-01',
              household: o.household ?? null,
              cit: o.cit === undefined ? CIT : o.cit,
              taxDep: o.taxDep ?? null,
              sCorp: o.sCorp ?? false,
              sgCit: o.sg ?? null,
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
    'Settings’ Tax group, Vietnam only (issue 142): a micro-enterprise’s tax group and a household business’s tax status change with a reason and the day they take effect; a day the group can’t apply from is said at its field. The CIT return’s saved choices are read only and open the CIT return page; a household has no CIT row. A US C or S corporation’s tax depreciation (issue 143) is read only here and opens its own form’s page at the latest saved year. A Singapore company’s three Form C-S account lists (issue 120) are changed here: three boxes of the accounts each list may hold; a ticked group shows its accounts ticked; an account another list holds is disabled and says where; a saved name the chart no longer has can be left out.',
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
      id: 'us-s-corp',
      kind: 'other',
      label:
        'A US S corporation: its tax depreciation, the latest year and how many earlier',
      render: group({ micro: null, cit: null, taxDep: TAX_DEP, sCorp: true }),
    },
    {
      id: 'us-c-corp-unset',
      kind: 'other',
      label: 'A US C corporation with nothing saved',
      render: group({ micro: null, cit: null, taxDep: { years: [] } }),
    },
    {
      id: 'sg-lists',
      kind: 'other',
      label: 'Singapore: the Form C-S account lists, two saved, one none',
      render: group({ micro: null, cit: null, sg: SG_CIT_SAVED }),
    },
    {
      id: 'sg-lists-none',
      kind: 'other',
      label: 'Singapore: nothing saved yet',
      render: group({ micro: null, cit: null, sg: SG_CIT_NONE }),
    },
    {
      id: 'sg-lists-open',
      kind: 'other',
      label:
        'Singapore, open: the three boxes; an account in the other income list',
      render: group({ micro: null, cit: null, sg: SG_CIT_SAVED, act: SG_OPEN }),
    },
    {
      id: 'sg-lists-group-stale',
      kind: 'other',
      label:
        'Singapore, open: a ticked group takes its accounts; a saved name not in the chart',
      render: group({
        micro: null,
        cit: null,
        sg: SG_CIT_GROUP_AND_STALE,
        act: SG_OPEN,
      }),
    },
    {
      id: 'sg-lists-refused',
      kind: 'other',
      label: 'Singapore: refused at a list (a name no longer in the chart)',
      render: group({
        micro: null,
        cit: null,
        sg: SG_CIT_GROUP_AND_STALE,
        a: {
          view: SG_CHART,
          setApprovalSettings: refused(
            422,
            'NOT_FOUND',
            'sgCitChoices.separateSourceAccounts[1]: "Old Rent" isn’t in this company’s chart of accounts.',
            {
              field: 'sgCitChoices.separateSourceAccounts[1]',
              refusal: 'notInChart',
              account: 'Old Rent',
            }
          ),
        },
        act: SG_SAVE,
      }),
    },
    {
      id: 'sg-lists-chart-failed',
      kind: 'other',
      label: 'Singapore, open: the chart couldn’t be read',
      render: group({
        micro: null,
        cit: null,
        sg: SG_CIT_SAVED,
        a: {
          setApprovalSettings: SAVED,
          view: () => refused(0, 'NETWORK', 'offline'),
        },
        act: SG_OPEN,
      }),
    },
    {
      id: 'sg-lists-reader',
      kind: 'other',
      label: 'Singapore, not the owner: the lists, no Change',
      render: group({ micro: null, cit: null, sg: SG_CIT_SAVED, owner: false }),
    },
    {
      id: 'sg-lists-vi',
      kind: 'other',
      label: 'Singapore, open, in Vietnamese',
      alone: true,
      render: group({
        micro: null,
        cit: null,
        sg: SG_CIT_GROUP_AND_STALE,
        act: SG_OPEN,
        lang: 'vi',
      }),
    },
    {
      id: 'sg-lists-pl',
      kind: 'other',
      label: 'Singapore, open, in Polish',
      alone: true,
      render: group({
        micro: null,
        cit: null,
        sg: SG_CIT_SAVED,
        act: SG_OPEN,
        lang: 'pl',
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
