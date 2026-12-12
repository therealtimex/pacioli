import { h } from 'vue';
import SettingsPage from '../../screens/SettingsPage.vue';
import { SIGNED_IN } from '../../as';
import type { SampleSession } from '../../as';
import { COMPANY } from '../../sample/company';
import { LONG_COMPANY } from '../../sample/decided';
import { SAMPLE_NAMES } from '../../sample/settings';
import type { SampleCompanyKind } from '../../sample/settings';
import { inShell } from '../../screenShell';
import { defineEntry } from '../../types';

/** The Screen in the real shell, on /settings: the menu marks Settings. */
const screen = (
  company: SampleCompanyKind,
  who: SampleSession,
  props: Record<string, unknown> = {}
) =>
  inShell({ who, route: '/settings' }, () =>
    h(SettingsPage, { company, ...props })
  );

const vn = (k: 'vn-coop' | 'vn', more: Partial<SampleSession> = {}) => ({
  ...SIGNED_IN.vnOwner,
  companyName: SAMPLE_NAMES[k],
  ...more,
});

const FAIL =
  'This device’s approval key didn’t sign the change. Open Settings on the device that has the key.';

export default defineEntry({
  id: 'screen-settings-page',
  title: 'Settings',
  group: 'Screens',
  source: 'screens/SettingsPage.vue',
  about:
    'Settings as rows (G3 S7, D4), from the real parts: PageHeader, then SettingsGroup and SettingsRow in the settings audit’s order (Company; Tax; Owners and members; Approvals; Selling; Stock; Accounts Pacioli posts to; Your agent, and people; Approver actions), one row open at a time across the page. Change works on sample data: try opening a second row with an edit in the first.',
  states: [
    {
      id: 'vn',
      kind: 'default',
      label: 'The Vietnamese sample, a cooperative: all nine groups',
      render: () => screen('vn-coop', vn('vn-coop')),
    },
    {
      id: 'vn-company',
      kind: 'other',
      label:
        'The Vietnamese sample company (a limited company): no owners’ register, so no Owners and members',
      render: () => screen('vn', vn('vn')),
    },
    {
      id: 'us',
      kind: 'other',
      label:
        'The US sample company, a C corporation: no Tax rows yet, a till and its cashiers',
      render: () =>
        screen('us', { ...SIGNED_IN.owner, companyName: COMPANY.companyName }),
    },
    {
      id: 'open',
      kind: 'other',
      label: 'One row open: Whom the agent drafts for',
      render: () => screen('vn-coop', vn('vn-coop'), { openRow: 'drafts-for' }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'A save that failed: the row stays open and says why',
      render: () =>
        screen('vn-coop', vn('vn-coop'), {
          openRow: 'drafts-for',
          failRow: 'drafts-for',
          failWords: FAIL,
        }),
    },
    {
      id: 'viewer',
      kind: 'disabled',
      label: 'A viewer: every value, no Change',
      render: () => screen('vn-coop', vn('vn-coop'), { readOnly: true }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese, with a long company name',
      render: () =>
        screen(
          'vn-coop',
          vn('vn-coop', { lang: 'vi', companyName: LONG_COMPANY })
        ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the first Change',
      focus: '[data-test=setting-change]',
      render: () => screen('vn-coop', vn('vn-coop')),
    },
  ],
  notApplicable: {
    loading:
      'the page draws its groups once its settings are loaded; a row’s own wait is SettingsRow’s Saving',
  },
});
