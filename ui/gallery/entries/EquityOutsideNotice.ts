import { h } from 'vue';
import EquityOutsideNotice from '../../src/components/EquityOutsideNotice.vue';
import type { EquityOutside } from '../../src/lib/statements';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/**
 * The Balance Sheet view's `equityOutside` (issue 243 piece 3): a sample
 * Indian company set up before, its capital under Liabilities (case B),
 * and a Singapore one with an Equity group (case A). Made-up figures.
 */
const LEDGER = { from: '2026-04-01', to: '2027-03-31' };
const INDIA: EquityOutside = {
  equityGroup: false,
  addEquityGroup: {
    root: 'Equity',
    accounts: ['Equity Share Capital', 'Other Equity'],
  },
  accounts: [
    {
      account: 'Reserves and Surplus',
      rootType: 'Liability',
      parentAccount: 'Capital Account',
      balance: '200000.00',
      balanceToday: '200000.00',
      movedSince: false,
    },
    {
      account: 'Shareholders Funds',
      rootType: 'Liability',
      parentAccount: 'Capital Account',
      balance: '1000000.00',
      balanceToday: '1000000.00',
      movedSince: false,
    },
  ],
};
const SINGAPORE: EquityOutside = {
  equityGroup: true,
  accounts: [
    {
      account: 'Shareholder Funds',
      rootType: 'Liability',
      parentAccount: 'Capital Account',
      balance: '250000.00',
      balanceToday: '250000.00',
      movedSince: false,
    },
  ],
};
const MOVED: EquityOutside = {
  ...SINGAPORE,
  accounts: [
    { ...SINGAPORE.accounts[0], balanceToday: '0.00', movedSince: true },
  ],
};
const LONG: EquityOutside = {
  equityGroup: true,
  accounts: [
    ...SINGAPORE.accounts,
    {
      account: 'Founder A (sample partner with a long account name, capital)',
      rootType: 'Liability',
      parentAccount: 'Capital Account',
      balance: '1234567890.12',
      balanceToday: '1234567890.12',
      movedSince: false,
    },
    {
      account: 'Patrimonio - 3',
      rootType: 'Asset',
      parentAccount: null,
      balance: '-250000.00',
      balanceToday: '-250000.00',
      movedSince: false,
    },
  ],
};
const notice = (
  outside: EquityOutside,
  o: { who?: typeof SIGNED_IN.owner; lang?: 'vi'; open?: boolean } = {}
) =>
  as({ ...(o.who ?? SIGNED_IN.owner), lang: o.lang }, () =>
    h(EquityOutsideNotice, {
      outside,
      ledger: LEDGER,
      back: {},
      confirmAtStart: o.open,
    })
  );

export default defineEntry({
  id: 'equity-outside-notice',
  title: 'Balance Sheet: capital counted outside equity',
  group: 'Statements',
  source: 'EquityOutsideNotice.vue',
  about:
    'Issue 243 piece 3: the Balance Sheet’s attention notice for equity the chart keeps under Liabilities or Assets with a balance on the sheet’s date, one line per account (its ledger, where it sits, its balance), the way out said once. With no Equity group, the owner’s “Add an Equity group…” in the action slot and its dialog; an approver is told the owner adds it; a viewer gets the fact only. A balance moved since is a note.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Singapore, an Equity group exists: the accountant’s entry',
      render: () => notice(SINGAPORE),
    },
    {
      id: 'no-group-owner',
      kind: 'other',
      label: 'India set up before, the owner: Add an Equity group…',
      render: () => notice(INDIA),
    },
    {
      id: 'no-group-approver',
      kind: 'other',
      label: 'India set up before, a named approver: the owner adds it',
      render: () => notice(INDIA, { who: SIGNED_IN.namedApprover }),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'A viewer: the fact only',
      render: () => notice(INDIA, { who: SIGNED_IN.viewer }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => notice(INDIA, { lang: 'vi' }),
    },
    {
      id: 'moved',
      kind: 'other',
      label: 'An older sheet, the balance moved since: a note',
      render: () => notice(MOVED),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Three accounts, a long name, a large figure, one under Assets',
      render: () => notice(LONG),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Add an Equity group…',
      focus: '[data-test=bs-equity-add]',
      render: () => notice(INDIA),
    },
    {
      id: 'dialog',
      kind: 'other',
      label: 'The dialog: the group, its accounts, nothing moves',
      alone: true,
      render: () => notice(INDIA, { open: true }),
    },
  ],
  notApplicable: {
    disabled:
      'Nothing in it is disabled: the button is there for the owner or not at all.',
    loading:
      'It draws from the Balance Sheet’s own answer: the page shows the wait.',
    error:
      'It draws from the Balance Sheet’s own answer: the page shows a failed read; a refused add is said in the dialog.',
  },
});
