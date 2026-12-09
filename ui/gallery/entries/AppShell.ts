import { h } from 'vue';
import AppShell from '../../src/components/AppShell.vue';
import Card from '../../src/components/ui/Card.vue';
import { t } from '../../src/lib/session';
import { as, SIGNED_IN } from '../as';
import type { SampleSession } from '../as';
import { defineEntry } from '../types';
import { LONG_SENTENCE, LONG_WORD } from '../demo';

/** A page in the shell's slot: its heading and one card. */
const page = (width = '72', title = 'nav.home') =>
  h('main', { class: 'mx-auto max-w-5xl p-3 sm:p-6 space-y-4' }, [
    h('h1', { class: 'text-xl font-semibold' }, t(title)),
    h(Card, null, () =>
      h('p', { class: 'p-4 text-sm' }, `Page width: ${width}`)
    ),
  ]);

interface Shell {
  sidebarHidden?: boolean;
  drawerOpen?: boolean;
  newer?: boolean;
  pageWidth?: string;
  pageCentred?: boolean;
}

const shell = (who: SampleSession, o: Shell = {}) =>
  as(who, () =>
    h(
      AppShell,
      {
        hasNav: !who.signedOut && who.role !== 'cashier',
        sidebarHidden: Boolean(o.sidebarHidden),
        drawerOpen: Boolean(o.drawerOpen),
        menuCount: who.waiting && who.waiting > 0 ? who.waiting : null,
        pageWidth: o.pageWidth ?? '72',
        pageCentred: Boolean(o.pageCentred),
        newer: Boolean(o.newer),
      },
      () =>
        page(
          o.pageWidth,
          who.route === '/approvals' ? 'nav.approvals' : 'nav.home'
        )
    )
  );

/** r95: each page width (lib/nav PAGE_WIDTHS), as the shell lays it out. */
const widths = () =>
  h(
    'div',
    { class: 'space-y-3' },
    ['72', '56', '48', 'full'].map((w) =>
      h(
        'div',
        {
          class: 'shell-content border border-dashed border-border',
          'data-width': w,
        },
        [
          h(
            'main',
            { class: 'mx-auto max-w-5xl p-3 bg-surface' },
            `data-width="${w}"`
          ),
        ]
      )
    )
  );

const owner = SIGNED_IN.owner;

export default defineEntry({
  id: 'app-shell',
  title: 'App shell',
  group: 'Shell',
  source: 'AppShell.vue',
  about:
    'The frame around every page (#71, #95): the sidebar from 1024 px, or the one-row bar with Menu; the new-build notice; the wait for the company’s zone; a viewer’s banner; each page’s width.',
  states: [
    {
      id: 'owner',
      kind: 'default',
      label: 'The owner: the sidebar (from 1024 px) or the bar, 3 waiting',
      render: () => shell(owner),
    },
    {
      id: 'sidebar-hidden',
      kind: 'focus',
      label: 'The sidebar hidden: the one-row bar, focus on Menu and its count',
      focus: '[data-test=menu-button]',
      render: () => shell(owner, { sidebarHidden: true }),
    },
    {
      id: 'menu-open',
      kind: 'other',
      label: 'Menu pressed: the panel from the left (below 1024 px)',
      alone: true,
      render: () => shell(owner, { sidebarHidden: true, drawerOpen: true }),
    },
    {
      id: 'cashier',
      kind: 'other',
      label: 'A cashier: the bar and the account only, no menu',
      alone: true,
      render: () => shell(SIGNED_IN.cashier),
    },
    {
      id: 'viewer',
      kind: 'other',
      label:
        'A viewer (#95): on Approvals with its count (no Home), the read-only menu, the banner on every page',
      alone: true,
      render: () => shell(SIGNED_IN.viewer),
    },
    {
      id: 'named-approver',
      kind: 'other',
      label: 'A named approver (#95): their own name, no owner pages',
      alone: true,
      render: () => shell(SIGNED_IN.namedApprover),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish, the sidebar open (see 1024)',
      alone: true,
      render: () => shell({ ...owner, lang: 'pl' }),
    },
    {
      id: 'new-build',
      kind: 'other',
      label: 'A newer build: the Reload notice',
      render: () => shell(owner, { newer: true, sidebarHidden: true }),
    },
    {
      id: 'zone-loading',
      kind: 'loading',
      label: 'Waiting for the company’s zone: the page waits',
      alone: true,
      render: () => shell({ ...owner, zoneLoading: true }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long company name: it gives way first',
      alone: true,
      render: () =>
        shell(
          { ...owner, companyName: `${LONG_SENTENCE} ${LONG_WORD}` },
          { sidebarHidden: true }
        ),
    },
    {
      id: 'widths',
      kind: 'other',
      label: 'Page widths: 72, 56 and 48 rem, and full',
      render: widths,
    },
  ],
  notApplicable: {
    disabled: 'the shell is never disabled; a viewer’s pages are read-only',
    error:
      'the shell has no error of its own; a page’s errors are the page’s (Patterns: Loading, error, empty)',
  },
});
