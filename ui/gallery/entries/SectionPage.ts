import { h } from 'vue';
import SectionPage from '../../src/components/SectionPage.vue';
import { as, SIGNED_IN } from '../as';
import type { SampleSession } from '../as';
import { defineEntry } from '../types';

const page = (section: 'nav.reports' | 'nav.lists', who: SampleSession) =>
  as(who, () => h(SectionPage, { section }));

export default defineEntry({
  id: 'section-page',
  title: 'Section page',
  group: 'Shell',
  source: 'SectionPage.vue',
  about:
    'G3 S6 (D3): Reports’ and Lists’ own page lists the section’s pages under short headings, each by its menu name with one line on what it shows; exactly the links the menu used to list for this company and sign-in.',
  states: [
    {
      id: 'reports-vn',
      kind: 'default',
      label: 'Reports, the Vietnamese sample company',
      render: () => page('nav.reports', SIGNED_IN.vnOwner),
    },
    {
      id: 'reports-us',
      kind: 'other',
      label: 'Reports, the US sample company (a C corporation)',
      render: () => page('nav.reports', SIGNED_IN.owner),
    },
    {
      id: 'lists-vn',
      kind: 'other',
      label: 'Lists, the Vietnamese sample company',
      render: () => page('nav.lists', SIGNED_IN.vnOwner),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'A viewer: only the reports it reads',
      alone: true,
      render: () => page('nav.reports', SIGNED_IN.viewer),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on a link',
      focus: '[data-test=section-link]',
      render: () => page('nav.reports', SIGNED_IN.vnOwner),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: () => page('nav.reports', { ...SIGNED_IN.vnOwner, lang: 'vi' }),
    },
  ],
  notApplicable: {
    disabled:
      'a page this sign-in can’t open isn’t listed, rather than disabled',
    loading: 'drawn at once: the links are the menu’s own',
    error: 'nothing to load, so nothing fails',
  },
});
