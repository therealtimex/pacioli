import { h } from 'vue';
import ReportPage from '../../screens/ReportPage.vue';
import { SIGNED_IN } from '../../as';
import type { SampleSession } from '../../as';
import {
  GL_ACCOUNTS,
  GL_PERIOD,
  VN_GL_LINES,
  VN_PL,
  VN_PL_COMPARED,
  VN_PL_LONG,
} from '../../sample/report';
import { inShell } from '../../screenShell';
import { defineEntry } from '../../types';

type State = 'ready' | 'loading' | 'error' | 'empty';
const vn = (more: Partial<SampleSession> = {}) => ({
  ...SIGNED_IN.vnOwner,
  ...more,
});

/** The profit and loss, on /pl (the menu marks Reports). */
const pl = (
  o: {
    compare?: boolean;
    long?: boolean;
    state?: State;
    who?: SampleSession;
    period?: { from: string; to: string };
  } = {}
) => {
  const period = o.period ?? GL_PERIOD;
  return inShell(
    {
      who: o.who ?? vn(),
      route: o.period ? `/pl?from=${period.from}&to=${period.to}` : '/pl',
      pageWidth: 'full',
    },
    () =>
      h(ReportPage, {
        kind: 'pl',
        pl: o.long ? VN_PL_LONG : VN_PL,
        plCompared: VN_PL_COMPARED,
        compare: o.compare ?? false,
        period,
        state: o.state ?? 'ready',
      })
  );
};

/** The general ledger, on /gl (and its page). */
const gl = (o: { page?: number; state?: State; account?: string } = {}) =>
  inShell(
    {
      who: vn(),
      route: o.page && o.page > 1 ? `/gl?page=${o.page}` : '/gl',
      pageWidth: 'full',
    },
    () =>
      h(ReportPage, {
        kind: 'gl',
        lines: VN_GL_LINES,
        accounts: GL_ACCOUNTS,
        period: GL_PERIOD,
        account: o.account ?? '',
        state: o.state ?? 'ready',
      })
  );

export default defineEntry({
  id: 'screen-report-page',
  title: 'Report: profit and loss, general ledger',
  group: 'Screens',
  source: 'screens/ReportPage.vue',
  about:
    'The Report template (G3 S9; docs/design.md, Page templates), from the real parts. A statement: PageHeader (back to Reports, Download CSV), StatementBar, and the statement in its own named, focusable box: a table at every width while it has up to four figure columns, the period said once (in the bar and the column heading), each figure opening its ledger; its rows and columns from lib/statements, as on the real page. A ledger: FilterBar (period, account, party) over its lines, 50 a page with Pager, each page brought and carried forward. StateBlock for loading, an empty period and a failure. Download CSV is the real CsvButton (G3 S10c): it saves a CSV of what the Screen shows. Signed in as the Vietnamese sample company’s owner (VND); Screen text is sample English.',
  states: [
    {
      id: 'pl',
      kind: 'default',
      label: 'Profit and loss, 2026 to date (Home’s figures)',
      render: () => pl(),
    },
    {
      id: 'pl-compare',
      kind: 'other',
      label: 'Compared with the same dates of 2025',
      render: () => pl({ compare: true }),
    },
    {
      id: 'gl',
      kind: 'other',
      label:
        'General ledger: 420 postings, page 2 of 9 (50 a page); no running balance across all accounts',
      render: () => gl({ page: 2 }),
    },
    {
      id: 'gl-account',
      kind: 'other',
      label:
        'The ledger filtered to the bank account: its running balance, brought and carried forward, and Clear filters',
      render: () => gl({ account: GL_ACCOUNTS[1] }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'The ledger’s first page: Previous is off',
      render: () => gl(),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'A period with nothing posted: it says so, not a table of zeros',
      render: () =>
        pl({
          state: 'empty',
          period: { from: '2024-01-01', to: '2024-12-31' },
        }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Loading: the bar stays, the statement holds its place',
      render: () => pl({ state: 'loading' }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The ledger didn’t load: it says so, with Try again',
      render: () => gl({ state: 'error' }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on a figure: it opens that account’s ledger',
      focus: '[data-test=pl-figure-link]',
      render: () => pl(),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long account name: it wraps in its column',
      render: () => pl({ long: true }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'Compared, in Vietnamese (the Screen’s sample text stays English)',
      render: () => pl({ compare: true, who: vn({ lang: 'vi' }) }),
    },
  ],
});
