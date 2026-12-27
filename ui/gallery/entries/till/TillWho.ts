import { h } from 'vue';
import TillWho from '../../../src/components/till/TillWho.vue';
import { as, SIGNED_IN } from '../../as';
import type { SampleSession } from '../../as';
import { LONG_WORD } from '../../demo';
import { defineEntry } from '../../types';

const line =
  (more: Partial<SampleSession> = {}) =>
  () =>
    as({ ...SIGNED_IN.cashier, ...more }, () => h(TillWho));

export default defineEntry({
  id: 'till-who',
  title: 'Till: who is signed in, and Sign out',
  group: 'Till',
  source: 'till/TillWho.vue',
  about:
    'Issue 414: on a tablet that several cashiers use: whose till it is now, and Sign out in sight. The next one finds no key, no cart and no open question of the one before.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A cashier',
      render: line(),
      alone: true,
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Sign out',
      render: line(),
      focus: '[data-test=till-sign-out]',
      alone: true,
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long names',
      render: line({
        name: `Lan ${LONG_WORD}`,
        companyName: `Sample ${LONG_WORD}`,
      }),
      alone: true,
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: line({ lang: 'vi' }),
      alone: true,
    },
  ],
  notApplicable: {
    disabled: 'Signing out is always possible.',
    loading: 'It is known from the sign-in.',
    error: 'Nothing is read.',
  },
});
