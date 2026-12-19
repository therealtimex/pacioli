import { h } from 'vue';
import CovenantsRow from '../../src/components/CovenantsRow.vue';
import type { CovenantSet } from '../../src/lib/covenants';
import { as, SIGNED_IN, steps } from '../as';
import { BANK_D, COVENANT_CHART, LENDER_E } from '../sample/covenants';
import { answered, refused, views, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/**
 * Issue 241: one lender's covenants, a change row in Settings' Lenders
 * group (CovenantsGroup). With no set it adds a lender.
 */
const CHART = views({
  accounts: {
    chart: { count: COVENANT_CHART.length, accounts: COVENANT_CHART },
  },
});
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0303',
  covenantsRequest: {
    changed: true,
    actionId: 'APA-0303',
    lender: BANK_D.lender,
    words: '',
  },
};
const LENDERS = [BANK_D.lender, LENDER_E.lender];
const base = (set: CovenantSet | null) =>
  set ? `covenants-${LENDERS.indexOf(set.lender)}` : 'covenants-new';
const open = (set: CovenantSet | null) => [`#${base(set)}-change`];
const save = (set: CovenantSet | null) => [
  ...open(set),
  [`#${base(set)}-reason`, 'The facility letter (sample)'] as [string, string],
  `[data-row=${base(set)}] [data-test=setting-save]`,
];

const row =
  (
    set: CovenantSet | null,
    o: {
      owner?: boolean;
      a?: Answers;
      act?: (string | [string, string])[];
      lang?: 'vi' | 'pl';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang: o.lang }, () =>
      answered(o.a ?? { setApprovalSettings: SAVED, view: CHART }, () =>
        steps(o.act ?? [], () =>
          h(CovenantsRow, {
            set,
            lenders: LENDERS,
            owner: o.owner ?? true,
            reload: () => Promise.resolve(true),
          })
        )
      )
    );

export default defineEntry({
  id: 'covenants-row',
  title: 'Settings: a lender’s covenants',
  group: 'Setup',
  source: 'CovenantsRow.vue',
  about:
    'Settings’ Lenders group (issue 241): one lender’s covenants, a line of its terms and the day saved. The owner changes them here: a line per measure (tested or not, at least or at most, the limit, how often; debt to equity’s basis), boxes of the chart’s liability and expense accounts for the loan and interest accounts (a group counts every account under it), the optional lists under Other accounts, the stated repayments for the next 12 months and a note. What the server would refuse is said at its field before saving; a refusal it gives is said there too. With no set, the row adds a lender. Anyone else reads the line.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Bank D, four covenants',
      render: row(BANK_D),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Change, focused',
      render: row(BANK_D),
      focus: `#${base(BANK_D)}-change`,
    },
    {
      id: 'none',
      kind: 'other',
      label: 'A lender no longer tested',
      render: row(LENDER_E),
    },
    { id: 'add', kind: 'other', label: 'Add a lender', render: row(null) },
    {
      id: 'open',
      kind: 'other',
      label: 'Open: the measures and the account boxes',
      render: row(BANK_D, { act: open(BANK_D) }),
    },
    {
      id: 'open-vi',
      kind: 'other',
      label: 'Open, in Vietnamese: limits read and shown the vi way',
      render: row(BANK_D, { act: open(BANK_D), lang: 'vi' }),
    },
    {
      id: 'open-pl',
      kind: 'other',
      label: 'Open, in Polish: limits read and shown the pl way',
      render: row(BANK_D, { act: open(BANK_D), lang: 'pl' }),
    },
    {
      id: 'stale',
      kind: 'other',
      label: 'Open: a saved account no longer in the chart',
      render: row(LENDER_E, { act: open(LENDER_E) }),
    },
    {
      id: 'check',
      kind: 'other',
      label: 'Add, saved empty: the lender’s name asked for',
      render: row(null, { act: save(null) }),
    },
    {
      id: 'refused-field',
      kind: 'other',
      label: 'Refused at a list: an account not in the chart',
      render: row(BANK_D, {
        a: {
          view: CHART,
          setApprovalSettings: refused(
            422,
            'VALIDATION_ERROR',
            'covenants.interestAccounts[0]: "Interest on Loan" isn’t in this company’s chart of accounts.',
            {
              field: 'covenants.interestAccounts[0]',
              refusal: 'notInChart',
              account: 'Interest on Loan',
            }
          ),
        },
        act: save(BANK_D),
      }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Open: the chart being read',
      render: row(BANK_D, {
        a: { setApprovalSettings: SAVED, view: WAITING },
        act: open(BANK_D),
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Open: the chart couldn’t be read',
      render: row(BANK_D, {
        a: {
          setApprovalSettings: SAVED,
          view: () => refused(0, 'NETWORK', 'offline'),
        },
        act: open(BANK_D),
      }),
    },
    {
      id: 'reader',
      kind: 'other',
      label: 'Not the owner: the line, no Change',
      render: row(BANK_D, { owner: false }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'Open, in Vietnamese',
      alone: true,
      render: row(BANK_D, { act: open(BANK_D), lang: 'vi' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Open, in Polish',
      alone: true,
      render: row(BANK_D, { act: open(BANK_D), lang: 'pl' }),
    },
  ],
  notApplicable: {
    disabled:
      'Only the owner gets Change; anyone else reads the line (the reader state). The lender’s name is read-only once saved (the open state).',
  },
});
