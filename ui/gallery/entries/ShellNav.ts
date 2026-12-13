import { h } from 'vue';
import ShellNav from '../../src/components/ShellNav.vue';
import { as, SIGNED_IN } from '../as';
import type { SampleSession } from '../as';
import { defineEntry } from '../types';
import { LONG_WORD } from '../demo';

/** The sidebar's band: 16 rem wide, as App's .sidebar. */
const nav = (who: SampleSession, mode: 'side' | 'panel' = 'side') =>
  as(who, () =>
    h(
      'div',
      {
        class: 'bg-chrome border border-border',
        style: 'width: 16rem; max-width: 100%',
      },
      [h(ShellNav, { mode })]
    )
  );

export default defineEntry({
  id: 'shell-nav',
  title: 'Sidebar',
  group: 'Shell',
  source: 'ShellNav.vue',
  about:
    'What the sidebar (from 1024 px) and the Menu panel hold (#71): Pacioli and the company, the menu (each item with its icon; Reports and Lists open their own pages), and at the foot the account and Hide menu, with its sidebar icon.',
  states: [
    {
      id: 'owner',
      kind: 'default',
      label: 'The owner, in the sidebar',
      render: () => nav(SIGNED_IN.owner),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Hide',
      focus: '[data-test=sidebar-hide]',
      render: () => nav(SIGNED_IN.owner),
    },
    {
      id: 'panel',
      kind: 'other',
      label: 'In the Menu panel: no Hide (the panel has Close)',
      render: () => nav(SIGNED_IN.owner, 'panel'),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'A viewer: the pages it reads only',
      alone: true,
      render: () => nav(SIGNED_IN.viewer),
    },
    {
      id: 'named-approver',
      kind: 'other',
      label: 'A named approver: no owner pages',
      alone: true,
      render: () => nav(SIGNED_IN.namedApprover),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long company name, in Polish',
      alone: true,
      render: () =>
        nav({ ...SIGNED_IN.owner, lang: 'pl', companyName: LONG_WORD }),
    },
  ],
  notApplicable: {
    disabled: 'the menu is never disabled',
    loading: 'drawn at once; the count beside Approvals comes when known',
    error: 'no error of its own: a count that can’t be read isn’t shown',
  },
});
