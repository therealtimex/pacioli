import { h } from 'vue';
import SettingsAgentGroups from '../../src/components/SettingsAgentGroups.vue';
import type { SettingsView } from '../../../agent-tools/viewTypes';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { SETTINGS_VIEW, SETTINGS_VIEW_NEW } from '../sample/settingsView';
import { defineEntry } from '../types';

/**
 * Task set3 (issue 142): what the agent sets, read only in Settings:
 * Selling, Stock, Accounts Pacioli posts to, and Your agent and people,
 * from GET /api/view/settings.
 */
const groups = (view: SettingsView | null, lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.owner, lang }, () =>
    h(SettingsAgentGroups, { view, selling: true })
  );

const LONG: SettingsView = {
  ...SETTINGS_VIEW,
  stock: SETTINGS_VIEW.stock && {
    ...SETTINGS_VIEW.stock,
    defaultLocation: LONG_WORD,
    stockInHand: `${LONG_WORD} ${LONG_WORD}`,
  },
  accounts: { ...SETTINGS_VIEW.accounts, writeOff: LONG_WORD },
  selling: {
    ...SETTINGS_VIEW.selling,
    numbering: [
      ...SETTINGS_VIEW.selling.numbering,
      {
        schemaName: 'Payment',
        prefix: LONG_WORD,
        nextName: `${LONG_WORD}-0001`,
      },
    ],
  },
};

export default defineEntry({
  id: 'settings-agent-groups',
  title: 'Settings: what the agent sets',
  group: 'Setup',
  source: 'SettingsAgentGroups.vue',
  about:
    'Settings’ read-only groups for what the agent sets (issue 142): Selling (part payments, terms, document numbers, pricing, tills), Stock (valuation, fixed once stock has moved; location; accounts), Accounts Pacioli posts to, and Your agent and people (the agent key; issue 247: sign-ins are under Approvals and cashiers under Selling, so an older server’s sign-ins only). Each row says what is in force and that the agent changes it; the owner opens the pages that hold the rest.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A company with stock, a till and payroll',
      render: groups(SETTINGS_VIEW),
    },
    {
      id: 'focus',
      kind: 'focus',
      // Issue 247: Sign-ins are under Approvals now (this group keeps them
      // for an older server only): the agent key's Open, focused.
      label: 'Open on the agent key, focused',
      render: groups(SETTINGS_VIEW),
      focus: '[data-row=agent-key] [data-test=setting-open]',
    },
    {
      id: 'new',
      kind: 'other',
      label: 'A new company: nothing set yet, no stock',
      render: groups(SETTINGS_VIEW_NEW),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Not read (an older server): Selling and people only',
      render: groups(null),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: groups(SETTINGS_VIEW, 'vi'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish, long names',
      alone: true,
      render: groups(LONG, 'pl'),
    },
  ],
  notApplicable: {
    disabled:
      'Every row is read only (the agent sets these); nothing in it is turned off.',
    error:
      'The rows read one view; when it fails, the page leaves them out (the loading state) and says nothing is wrong with the company.',
  },
});
