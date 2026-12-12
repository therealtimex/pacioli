import { h } from 'vue';
import ReportsSection from '../../screens/ReportsSection.vue';
import { SIGNED_IN } from '../../as';
import type { SampleSession } from '../../as';
import { LONG_COMPANY } from '../../sample/decided';
import { inShell } from '../../screenShell';
import { defineEntry } from '../../types';

/** The Screen in the real shell, on /reports: the menu marks Reports. */
const screen = (who: SampleSession = SIGNED_IN.vnOwner, menuOpen = false) =>
  inShell({ who, route: '/reports', menuOpen }, () => h(ReportsSection));

export default defineEntry({
  id: 'screen-reports-section',
  title: 'Reports',
  group: 'Screens',
  source: 'screens/ReportsSection.vue',
  about:
    'Reports’ own page (G3 S6, D3) from the real parts: the shell and its menu (Reports current, each section with its icon), PageHeader and SectionPage. The links are the menu’s own for the company: the Vietnamese and the US sample companies list different ones.',
  states: [
    {
      id: 'vn',
      kind: 'default',
      label: 'The Vietnamese sample company (VND)',
      render: () => screen(),
    },
    {
      id: 'us',
      kind: 'other',
      label: 'The US sample company (a C corporation)',
      render: () => screen(SIGNED_IN.owner),
    },
    {
      id: 'menu',
      kind: 'other',
      label: 'Menu open (below 1024 px): Reports current, nothing under it',
      render: () => screen(SIGNED_IN.vnOwner, true),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese, with a long company name',
      render: () =>
        screen({ ...SIGNED_IN.vnOwner, lang: 'vi', companyName: LONG_COMPANY }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on a link',
      focus: '[data-test=section-link]',
      render: () => screen(),
    },
  ],
  notApplicable: {
    disabled:
      'a page this sign-in can’t open isn’t listed, rather than disabled',
    loading: 'drawn at once: the links are the menu’s own',
    error: 'nothing to load, so nothing fails',
  },
});
