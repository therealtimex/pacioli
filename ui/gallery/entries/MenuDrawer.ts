import { h } from 'vue';
import MenuDrawer from '../../src/components/MenuDrawer.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

export default defineEntry({
  id: 'menu-drawer',
  title: 'Menu panel',
  group: 'Shell',
  source: 'MenuDrawer.vue',
  about:
    'Below 1024 px, Menu opens the sidebar’s list as a modal panel from the left (#71): focus starts on the current page, or on its section (Reports or Lists) on a page they list; Escape, Close or the backdrop close it.',
  states: [
    {
      id: 'open',
      kind: 'default',
      label: 'Open: focus on the current page',
      alone: true,
      focus: '[aria-current="page"]',
      render: () => as(SIGNED_IN.owner, () => h(MenuDrawer, { open: true })),
    },
    {
      id: 'on-a-report',
      kind: 'other',
      label: 'Open on a report: focus on Reports, with nothing under it',
      alone: true,
      focus: '[aria-current]',
      render: () =>
        as({ ...SIGNED_IN.owner, route: '/pl' }, () =>
          h(MenuDrawer, { open: true })
        ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Close menu',
      alone: true,
      focus: '[data-test=menu-close]',
      render: () => as(SIGNED_IN.owner, () => h(MenuDrawer, { open: true })),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish',
      alone: true,
      render: () =>
        as({ ...SIGNED_IN.owner, lang: 'pl' }, () =>
          h(MenuDrawer, { open: true })
        ),
    },
  ],
  notApplicable: {
    disabled: 'the panel is open or not there',
    loading: 'drawn at once',
    error: 'no error of its own',
  },
});
