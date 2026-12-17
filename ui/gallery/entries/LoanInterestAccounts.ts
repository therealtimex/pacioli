import { h } from 'vue';
import LoanInterestAccounts from '../../src/components/LoanInterestAccounts.vue';
import { as, SIGNED_IN, steps } from '../as';
import type { SampleSession } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, views, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/**
 * Task vn10 (issue 205): the accounts that hold loan interest, on the
 * Vietnamese statutory forms with a line for it. Names made up.
 */
const account = (accountNumber: string, name: string, level = 1) => ({
  accountNumber,
  name,
  level,
});
const FINANCE = account('635', '635 - Chi phí tài chính');
const INTEREST = account('6351', '6351 - Chi phí lãi vay (mẫu)');
const OTHER = account('6352', '6352 - Chi phí tài chính khác (mẫu)');
const LONG = account('6353', `6353 - Lãi vay ${LONG_WORD} (mẫu)`);
const chart = (accounts: ReturnType<typeof account>[]) =>
  views({ accounts: { chart: { count: accounts.length, accounts } } });

const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0205',
};
const COUNTED = [{ code: '6351', account: INTEREST.name }];
const OPEN = ['[data-test=form-interest-open]'];
const SAVE = [...OPEN, '[data-test=form-interest-save]'];

const note =
  (
    o: {
      who?: SampleSession;
      accounts?: { code: string; account: string }[];
      cap?: boolean;
      a?: Answers;
      act?: string[];
    } = {}
  ) =>
  () =>
    as(o.who ?? SIGNED_IN.vnOwner, () =>
      answered(
        {
          view: chart([FINANCE, INTEREST, OTHER]),
          setApprovalSettings: SAVED,
          ...o.a,
        },
        () =>
          steps(o.act ?? [], () =>
            h(LoanInterestAccounts, {
              accounts: o.accounts ?? COUNTED,
              cap: !!o.cap,
            })
          )
      )
    );

export default defineEntry({
  id: 'loan-interest-accounts',
  title: 'Statutory forms: accounts that hold loan interest',
  group: 'Statements',
  source: 'LoanInterestAccounts.vue',
  about:
    'Vietnam’s income statement, cash flow statement and finance cost note (issue 205): names the 635 accounts counted as loan interest, or says why the form has no figure. The owner ticks them here, in the same list the CIT page saves for the interest cap, which it says before saving. Anyone else reads who can choose.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One account counted',
      render: note(),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Change the accounts, focused',
      render: note(),
      focus: '[data-test=form-interest-open]',
    },
    {
      id: 'none',
      kind: 'other',
      label: 'None chosen: why there is no figure',
      render: note({ accounts: [] }),
    },
    {
      id: 'open',
      kind: 'other',
      label: 'Open: the 635 accounts',
      render: note({ act: OPEN }),
    },
    {
      id: 'open-cap',
      kind: 'other',
      label: 'Open, with a related party: saving moves the interest cap',
      render: note({ act: OPEN, cap: true }),
    },
    {
      id: 'single',
      kind: 'other',
      label: 'Open: only 635 in the chart',
      render: note({
        accounts: [],
        act: OPEN,
        a: { view: chart([FINANCE]) },
      }),
    },
    {
      id: 'no-account',
      kind: 'other',
      label: 'Open: no 635 in the chart',
      render: note({ accounts: [], act: OPEN, a: { view: chart([]) } }),
    },
    {
      id: 'turned-off',
      kind: 'other',
      label: 'Open: a counted account turned off since, still to untick',
      render: note({ act: OPEN, a: { view: chart([FINANCE, OTHER]) } }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Open, the chart still loading',
      render: note({ act: OPEN, a: { view: WAITING } }),
    },
    {
      id: 'saving',
      kind: 'other',
      label: 'Saving',
      render: note({ act: SAVE, a: { setApprovalSettings: WAITING } }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Refused: said above Save, the list stays open',
      render: note({
        act: SAVE,
        a: {
          setApprovalSettings: refused(
            403,
            'OWNER_ONLY',
            'Only the owner can change which accounts hold loan interest.'
          ),
        },
      }),
    },
    {
      id: 'unread',
      kind: 'other',
      label: 'Open: the chart could not be read',
      render: note({
        act: OPEN,
        a: { view: refused(500, 'INTERNAL', 'The chart could not be read.') },
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long account name, counted and in the list',
      render: note({
        accounts: [...COUNTED, { code: '6353', account: LONG.name }],
        act: OPEN,
        a: { view: chart([FINANCE, INTEREST, OTHER, LONG]) },
      }),
    },
    {
      id: 'reader',
      kind: 'other',
      label: 'Not the owner: who can choose',
      render: note({
        who: {
          ...SIGNED_IN.vnOwner,
          name: 'Lee Chen (sample approver)',
          credential: 'APC-0002',
          owner: false,
        },
        accounts: [],
      }),
      alone: true,
    },
  ],
  notApplicable: {
    disabled:
      'Only the owner gets the button; anyone else reads who can choose (the reader state). Nothing in it is turned off.',
  },
});
