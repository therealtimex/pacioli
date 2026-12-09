import { h } from 'vue';
import NavBar from '../../src/components/NavBar.vue';
import { as, SIGNED_IN } from '../as';
import type { SampleSession } from '../as';
import { defineEntry } from '../types';

const bar = (who: SampleSession, idPrefix: string) =>
  as(who, () =>
    h('div', { style: 'width: 16rem; max-width: 100%' }, [
      h(NavBar, { idPrefix }),
    ])
  );

export default defineEntry({
  id: 'nav-bar',
  title: 'Menu',
  group: 'Shell',
  source: 'NavBar.vue',
  about:
    'The menu as a list (#71): Home and Approvals with how many wait, then the sections in their groups; the current page marked.',
  states: [
    {
      id: 'owner',
      kind: 'default',
      label: 'The owner: Home current, 3 waiting',
      render: () => bar(SIGNED_IN.owner, 'g-nav-1'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the current page',
      focus: '[aria-current="page"]',
      render: () => bar(SIGNED_IN.owner, 'g-nav-2'),
    },
    {
      id: 'nothing-waiting',
      kind: 'other',
      label: 'Nothing waiting: no count',
      alone: true,
      render: () => bar({ ...SIGNED_IN.owner, waiting: 0 }, 'g-nav-3'),
    },
    {
      id: 'many-waiting',
      kind: 'other',
      label: 'Many waiting',
      alone: true,
      render: () => bar({ ...SIGNED_IN.owner, waiting: 128 }, 'g-nav-4'),
    },
    {
      id: 'cashier',
      kind: 'other',
      label: 'A cashier: the till only (in the app a cashier has no menu)',
      alone: true,
      render: () => bar(SIGNED_IN.cashier, 'g-nav-5'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish, the longest words',
      alone: true,
      render: () => bar({ ...SIGNED_IN.owner, lang: 'pl' }, 'g-nav-6'),
    },
  ],
  notApplicable: {
    disabled: 'a page a sign-in can’t open isn’t listed, rather than disabled',
    loading: 'drawn at once; the count comes when known',
    error: 'a count that can’t be read isn’t shown',
  },
});
