import { h } from 'vue';
import SgCitListsRow from '../../src/components/SgCitListsRow.vue';
import { as, SIGNED_IN, steps } from '../as';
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
 * Issue 120 (task cs1; Product/UX PRODUCTUX-1): a Singapore company's three
 * Form C-S account lists, a change row in Settings' Tax group (TaxGroup
 * mounts it for a Singapore company).
 */
type SgCit = typeof SG_CIT_SAVED;
const CHART = views({
  accounts: { chart: { count: SG_CIT_CHART.length, accounts: SG_CIT_CHART } },
});
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0410',
  sgCitChoicesRequest: { changed: true, actionId: 'APA-0410', words: '' },
};
const OPEN = ['#sg-cit-lists-change'];
const SAVE: (string | [string, string])[] = [
  ...OPEN,
  ['#sg-cit-lists-reason', 'Our accountant’s lists for YA 2026 (sample)'],
  '[data-row=sg-cit-lists] [data-test=setting-save]',
];

const row =
  (
    sg: SgCit,
    o: {
      owner?: boolean;
      a?: Answers;
      act?: (string | [string, string])[];
      lang?: 'vi' | 'pl';
    } = {}
  ) =>
  () =>
    as(
      {
        ...SIGNED_IN.owner,
        companyId: 'sample-sg',
        companyView: SG_COMPANY,
        lang: o.lang,
      },
      () =>
        answered(o.a ?? { setApprovalSettings: SAVED, view: CHART }, () =>
          steps(o.act ?? [], () =>
            h(SgCitListsRow, {
              lists: sg.lists,
              savedOn: sg.savedOn,
              owner: o.owner ?? true,
              reload: () => Promise.resolve(true),
            })
          )
        )
    );

export default defineEntry({
  id: 'sg-cit-lists-row',
  title: 'Settings: Form C-S account lists',
  group: 'Setup',
  source: 'SgCitListsRow.vue',
  about:
    'Settings’ Tax group, Singapore (issue 120): the three Form C-S account lists (non-deductible, non-taxable, separate-source), a line each with its names and the day saved. The owner changes them here: three boxes of the accounts each list may hold (the non-deductible one taller from 640); a ticked group shows its accounts ticked and disabled; an account another list holds is disabled and says where; a saved name the chart no longer has can be left out; a refusal is said at its list. Anyone else reads the lines.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two lists saved, one none',
      render: row(SG_CIT_SAVED),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Change, focused',
      render: row(SG_CIT_SAVED),
      focus: '#sg-cit-lists-change',
    },
    {
      id: 'none',
      kind: 'other',
      label: 'Nothing saved yet',
      render: row(SG_CIT_NONE),
    },
    {
      id: 'open',
      kind: 'other',
      label: 'Open: the three boxes; an account in the other income list',
      render: row(SG_CIT_SAVED, { act: OPEN }),
    },
    {
      id: 'group-stale',
      kind: 'other',
      label:
        'Open: a ticked group takes its accounts; a saved name not in the chart',
      render: row(SG_CIT_GROUP_AND_STALE, { act: OPEN }),
    },
    {
      id: 'refused-field',
      kind: 'other',
      label: 'Refused at a list: a name no longer in the chart',
      render: row(SG_CIT_GROUP_AND_STALE, {
        a: {
          view: CHART,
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
        act: SAVE,
      }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Open: the chart being read',
      render: row(SG_CIT_SAVED, {
        a: { setApprovalSettings: SAVED, view: WAITING },
        act: OPEN,
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Open: the chart couldn’t be read',
      render: row(SG_CIT_SAVED, {
        a: {
          setApprovalSettings: SAVED,
          view: () => refused(0, 'NETWORK', 'offline'),
        },
        act: OPEN,
      }),
    },
    {
      id: 'reader',
      kind: 'other',
      label: 'Not the owner: the lines, no Change',
      render: row(SG_CIT_SAVED, { owner: false }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'Open, in Vietnamese',
      alone: true,
      render: row(SG_CIT_GROUP_AND_STALE, { act: OPEN, lang: 'vi' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Open, in Polish',
      alone: true,
      render: row(SG_CIT_SAVED, { act: OPEN, lang: 'pl' }),
    },
  ],
  notApplicable: {
    disabled:
      'Only the owner gets Change; anyone else reads the lines (the reader state). In the open row, the accounts a ticked group or another list holds are disabled (the open and group-stale states).',
  },
});
