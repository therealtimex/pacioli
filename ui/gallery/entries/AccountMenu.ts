import { h } from 'vue';
import AccountMenu from '../../src/components/AccountMenu.vue';
import { as, clicked, SIGNED_IN } from '../as';
import type { SampleSession } from '../as';
import { defineEntry } from '../types';
import { LONG_WORD } from '../demo';

/** At the sidebar's foot (`up`), or at the bar's right end (App's .bar-account). */
const menu = (who: SampleSession, up = true, role = 'Owner') =>
  as(who, () =>
    up
      ? h('div', { style: 'width: 15rem; max-width: 100%' }, [
          h(AccountMenu, { up, role, menuId: 'g-account' }),
        ])
      : h('div', { class: 'flex' }, [
          h(AccountMenu, {
            class: 'bar-account',
            up,
            role,
            menuId: 'g-account',
          }),
        ])
  );

export default defineEntry({
  id: 'account-menu',
  title: 'Account menu',
  group: 'Shell',
  source: 'AccountMenu.vue',
  about:
    'Who is signed in, the language, the theme and Sign out (#71): at the foot of the sidebar; in the bar for a cashier and on the sign-in page.',
  states: [
    {
      id: 'closed',
      kind: 'default',
      label: 'Closed: the name and the role',
      render: () => menu(SIGNED_IN.owner),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the button',
      focus: '[data-test=account-button]',
      render: () => menu(SIGNED_IN.owner),
    },
    {
      id: 'open',
      kind: 'other',
      label: 'Open, in the bar: the language, the theme, Sign out',
      render: () =>
        clicked('[data-test=account-button]', () =>
          menu(SIGNED_IN.owner, false)
        ),
    },
    {
      id: 'cashier',
      kind: 'other',
      label: 'A cashier, open',
      alone: true,
      render: () =>
        clicked('[data-test=account-button]', () =>
          menu(SIGNED_IN.cashier, false, 'Cashier')
        ),
    },
    {
      id: 'signed-out',
      kind: 'other',
      label: 'Signed out: Preferences (language and theme only)',
      alone: true,
      render: () =>
        clicked('[data-test=account-button]', () =>
          menu({ ...SIGNED_IN.owner, signedOut: true }, false, '')
        ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name, in Polish',
      alone: true,
      render: () =>
        menu(
          { ...SIGNED_IN.owner, name: LONG_WORD, lang: 'pl' },
          true,
          'Zatwierdzający (własne logowanie)'
        ),
    },
    {
      id: 'long-open',
      kind: 'other',
      label: 'The same, open in a sidebar that scrolls: as wide as its button',
      alone: true,
      render: () =>
        clicked('[data-test=account-button]', () =>
          h(
            'div',
            {
              class: 'flex flex-col justify-end',
              style:
                'width: 16rem; max-width: 100%; height: 24rem; padding: 0.75rem; overflow-y: auto',
            },
            [
              menu(
                { ...SIGNED_IN.owner, name: LONG_WORD, lang: 'pl' },
                true,
                'Zatwierdzający (własne logowanie)'
              ),
            ]
          )
        ),
    },
  ],
  notApplicable: {
    disabled: 'always open to whoever is at the screen',
    loading: 'drawn at once',
    error: 'no error of its own; signing out always works',
  },
});
