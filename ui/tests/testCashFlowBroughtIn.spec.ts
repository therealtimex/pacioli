/**
 * #85 (lead core2-task r112): the cash flow page when the books start inside
 * the range, rendered (#58) from the real view on a synthetic company:
 * "Late Start Supply Co", an Opening Entry on 2026-07-01 (cash 12,000
 * against capital), 700 in on 07-20 and 300 out on 08-10.
 *
 * - By quarter: a row "Opening balances brought in" (Q3 and the Total
 *   12,000); the Total's tie-out reads 0 + 12,000 (the entry, its day) +
 *   400 = 12,400, and under it each column's, each marked as the view's
 *   `tiesOut` says (at v0.4.4 the Total read 0 + 400 = 12,400 under a
 *   check mark; before r112 the page had no brought-in term).
 * - One column: the same Total, no per-column list.
 * - A range before the books: no brought-in row, 0 + 0 = 0.
 * - A column the view says doesn't tie is marked so and the list opens.
 * - The statement of changes in equity says its opening takes the
 *   opening balances brought in on 2026-07-01, and not from that day on.
 * - en, vi, pl words.
 *
 * Rule 9: synthetic company, in memory.
 */
import path from 'path';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { resolveSetupWizardOptions } from 'server/core';
import { getTestFyo } from 'tests/helpers';
import { approvalsPostingGate } from '../../agent-tools/postingGate';
import { handleViewRequest } from '../../agent-tools/viewHttp';
import {
  Any,
  APPROVER_TOKEN,
  harness,
} from '../../agent-tools/tests/cashFlowHarness';
import { ApiError } from '../src/lib/api';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

const words = (n: TestNode) => textOf(n).replace(/\s+/g, ' ').trim();

const pages = path.resolve(__dirname, '../src/pages');
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const { write, post, je } = harness(fyo, 'ui-cf-brought-in');
let ob = '';

let sharedSession: typeof import('../src/lib/session') | null = null;
let savedSession: Record<string, unknown> | null = null;
let addedNavigator = false;

/** The real view for a route and query (the page's api.view). */
async function view(route: string, query: Record<string, unknown>) {
  const q = Object.fromEntries(
    Object.entries(query).filter(([, v]) => v !== undefined)
  ) as Record<string, string>;
  const out = (await handleViewRequest(
    {
      method: 'GET',
      route: route as Any,
      query: q,
      params: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as Any;
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  return out.payload;
}

function mocks(lang: Lang, edit?: (payload: Any) => void) {
  if (!sharedSession) {
    if (typeof navigator === 'undefined') {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
      addedNavigator = true;
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    sharedSession =
      require('../src/lib/session') as typeof import('../src/lib/session');
    savedSession = { ...sharedSession.session };
  }
  Object.assign(sharedSession.session, {
    role: 'approver',
    name: 'Sample owner',
    lang,
    companyView: null,
  });
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { checkBuild: async () => undefined },
    'lib/useApi': {
      api: {
        view: async (
          _tk: string,
          route: string,
          q: Record<string, unknown>
        ) => {
          const payload = await view(route, q ?? {});
          edit?.(payload);
          return payload;
        },
      },
      token: () => 'synthetic-token',
      handleError: (e: unknown) =>
        e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
    },
  };
}

/** The cash flow page at a query: its tie-outs and its brought-in row. */
async function cashFlowPage(
  lang: Lang,
  query: string,
  edit?: (payload: Any) => void
) {
  const m = await mountPage(path.join(pages, 'CashFlow.vue'), {
    route: `/cf?${query}`,
    mocks: mocks(lang, edit),
  });
  try {
    for (let i = 0; i < 40 && !m.byTest('cf-row').length; i++) await settle(2);
    const rows = m.byTest('cf-row');
    const brought = rows.find(
      (r) =>
        r.props['data-kind'] === 'total' && words(r).startsWith(BROUGHT[lang])
    );
    return {
      total: m.text('cf-reconciles'),
      totalTies: m.one('cf-reconciles')?.props['data-reconciles'],
      // The label and each cell, apart.
      broughtRow: brought
        ? brought.children
            .filter((c) => c.kind === 'element')
            .map(words)
            .join(' ')
        : null,
      // #85 S4 (core2 r113): each entry named in a tie-out, as a link.
      links: m
        .byTest('cf-tie-entry')
        .map((n) => [words(n), String(n.props.href ?? '')]),
      list: m.one('cf-tie-columns')
        ? {
            open: Boolean(m.one('cf-tie-columns')!.props.open),
            columns: m
              .byTest('cf-tie-column')
              .map((n) => [n.props['data-ties'], words(n)]),
          }
        : null,
    };
  } finally {
    m.unmount();
  }
}

const BROUGHT: Record<Lang, string> = {
  en: 'Opening balances brought in',
  vi: 'Số dư đầu kỳ mang sang',
  pl: 'Wprowadzone salda otwarcia',
} as Record<Lang, string>;

test('setup: Late Start Supply Co, books that start on 2026-07-01', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Late Start Supply Co',
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  const expense = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType: 'Expense', isGroup: false },
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  )[0].name as string;
  ob = (
    await write('create_draft_journal_entry', {
      date: '2026-07-01',
      entryType: 'Opening Entry',
      referenceNumber: 'OB-JUL',
      userRemark: 'synthetic opening balances, books start 1 July',
      lines: [
        { account: 'Cash', debit: '12000' },
        { account: 'Capital Stock', credit: '12000' },
      ],
    })
  ).name as string;
  await post([{ schemaName: 'JournalEntry', name: ob }]);
  await je('2026-07-20', 'IN-700', [
    { account: 'Cash', debit: '700' },
    { account: 'Sales', credit: '700' },
  ]);
  await je('2026-08-10', 'OUT-300', [
    { account: expense, debit: '300' },
    { account: 'Cash', credit: '300' },
  ]);
  t.ok(ob, `the opening entry ${ob} posted`);
});

const YEAR = 'from=2026-01-01&to=2026-12-31';

test('en: 2026 by quarter: the brought-in row, the Total and each column tie out', async (t) => {
  const got = await cashFlowPage('en', `${YEAR}&periodicity=quarterly`);
  const ok = (open: string, brought: string, change: string, close: string) =>
    brought
      ? `Cash at the start ${open} + opening balances brought in ${brought} + net change ${change} = cash at the end ${close}, as the cash accounts say.`
      : `Cash at the start ${open} + net change ${change} = cash at the end ${close}, as the cash accounts say.`;
  const entry = `12,000.00 (${ob}, 2026-07-01)`;
  t.deepEqual(
    got,
    {
      total: ok('0.00', entry, '400.00', '12,400.00'),
      totalTies: true,
      broughtRow:
        'Opening balances brought in 0.00 0.00 12,000.00 0.00 12,000.00',
      // The alert's, Q3's and the listed Total's: each the entry's page.
      links: [0, 1, 2].map(() => [ob, `/doc/JournalEntry/${ob}`]),
      list: {
        open: false,
        columns: [
          [true, `2026-01 – 2026-03: ${ok('0.00', '', '0.00', '0.00')}`],
          [true, `2026-04 – 2026-06: ${ok('0.00', '', '0.00', '0.00')}`],
          [
            true,
            `2026-07 – 2026-09: ${ok('0.00', entry, '400.00', '12,400.00')}`,
          ],
          [
            true,
            `2026-10 – 2026-12: ${ok('12,400.00', '', '0.00', '12,400.00')}`,
          ],
          [true, `Total: ${ok('0.00', entry, '400.00', '12,400.00')}`],
        ],
      },
    },
    'Q3 and the Total bring in 12,000 (the entry and its day); each column marked tying out (v0.4.4: Q3 read start 0 + 400 = 12,400)'
  );
  t.end();
});

test('en: 2026 in one column: the Total with the brought-in term; no per-column list', async (t) => {
  const got = await cashFlowPage('en', `${YEAR}&periodicity=none`);
  t.deepEqual(
    got,
    {
      total: `Cash at the start 0.00 + opening balances brought in 12,000.00 (${ob}, 2026-07-01) + net change 400.00 = cash at the end 12,400.00, as the cash accounts say.`,
      totalTies: true,
      broughtRow: 'Opening balances brought in 12,000.00',
      links: [[ob, `/doc/JournalEntry/${ob}`]],
      list: null,
    },
    'one column: 0 + 12,000 + 400 = 12,400'
  );
  t.end();
});

test('en: a range before the books (2026 H1 by month): nothing brought in, no such row', async (t) => {
  const got = await cashFlowPage(
    'en',
    'from=2026-01-01&to=2026-06-30&periodicity=monthly'
  );
  t.deepEqual(
    [got.total, got.totalTies, got.broughtRow, got.list?.columns.length],
    [
      'Cash at the start 0.00 + net change 0.00 = cash at the end 0.00, as the cash accounts say.',
      true,
      null,
      7,
    ],
    'H1: 0 + 0 = 0, no brought-in row; six months and the Total listed'
  );
  t.end();
});

test('en: a column the view says does not tie is marked so, and the list opens', async (t) => {
  const got = await cashFlowPage('en', `${YEAR}&periodicity=quarterly`, (p) => {
    // The view's own flag, not the page's sum: Q3's set false.
    p.cashFlow.tiesOut.amounts[2] = false;
  });
  t.deepEqual(
    [
      got.totalTies,
      got.list?.open,
      got.list?.columns.map((c) => c[0]),
      got.list?.columns[2][1],
    ],
    [
      true,
      true,
      [true, true, false, true, true],
      `2026-07 – 2026-09: Cash at the start 0.00 + opening balances brought in 12,000.00 (${ob}, 2026-07-01) + net change 400.00 isn't the cash at the end, 12,400.00, that the cash accounts say. Check the classification below.`,
    ],
    'Q3 marked not tying (its own words), the list open; the Total as the view says'
  );
  t.end();
});

for (const [lang, total] of [
  [
    'vi',
    (e: string) =>
      `Tiền đầu kỳ 0,00 + số dư đầu kỳ mang sang 12.000,00 (${e}, 2026-07-01) + thay đổi thuần 400,00 = tiền cuối kỳ 12.400,00, đúng như các tài khoản tiền.`,
  ],
  [
    'pl',
    (e: string) =>
      `Środki na początek 0,00 + wprowadzone salda otwarcia 12 000,00 (${e}, 01.07.2026) + zmiana netto 400,00 = środki na koniec 12 400,00, zgodnie z kontami środków pieniężnych.`,
  ],
] as [Lang, (e: string) => string][]) {
  test(`${lang}: 2026 by quarter: the Total's tie-out and the brought-in row in its words`, async (t) => {
    const got = await cashFlowPage(lang, `${YEAR}&periodicity=quarterly`);
    t.deepEqual(
      [got.total, got.broughtRow?.startsWith(BROUGHT[lang]) ?? false],
      [total(ob), true],
      `${lang}: the Total's tie-out names the entry and its day`
    );
    t.end();
  });
}

test('en: a range that starts where the books start (2026-07-01 – 12-31 by quarter): its start says which entry it takes, linked', async (t) => {
  const got = await cashFlowPage(
    'en',
    'from=2026-07-01&to=2026-12-31&periodicity=quarterly'
  );
  const opened = `12,000.00 (includes ${ob}'s opening balances)`;
  const ok = (open: string, change: string, close: string) =>
    `Cash at the start ${open} + net change ${change} = cash at the end ${close}, as the cash accounts say.`;
  t.deepEqual(
    got,
    {
      total: ok(opened, '400.00', '12,400.00'),
      totalTies: true,
      broughtRow: null,
      links: [0, 1, 2].map(() => [ob, `/doc/JournalEntry/${ob}`]),
      list: {
        open: false,
        columns: [
          [true, `2026-07 – 2026-09: ${ok(opened, '400.00', '12,400.00')}`],
          [true, `2026-10 – 2026-12: ${ok('12,400.00', '0.00', '12,400.00')}`],
          [true, `Total: ${ok(opened, '400.00', '12,400.00')}`],
        ],
      },
    },
    'the start (Q3 and the Total) names the opening entry it takes, as a link; Q4 starts from Q3 and names none (before S4: "Cash at the start 12,000.00 + …")'
  );
  t.end();
});

test('en: two opening entries in the start are both named, each linked', async (t) => {
  const got = await cashFlowPage(
    'en',
    'from=2026-07-01&to=2026-12-31&periodicity=none',
    (p) => {
      // A second book-start opening, as the view would list it.
      const d = p.cashFlow.basis.openingEntryDetails;
      d.push({
        ...d.find((x: Any) => x.countedIn === 'openingCash'),
        entry: 'JV-9001',
      });
    }
  );
  t.deepEqual(
    [got.total, got.links],
    [
      `Cash at the start 12,000.00 (includes the opening balances of ${ob}, JV-9001) + net change 400.00 = cash at the end 12,400.00, as the cash accounts say.`,
      [
        [ob, `/doc/JournalEntry/${ob}`],
        ['JV-9001', '/doc/JournalEntry/JV-9001'],
      ],
    ],
    'both named in the start, in order, each its own link'
  );
  t.end();
});

for (const [lang, total] of [
  [
    'vi',
    (e: string) =>
      `Tiền đầu kỳ 12.000,00 (gồm số dư đầu kỳ của ${e}) + thay đổi thuần 400,00 = tiền cuối kỳ 12.400,00, đúng như các tài khoản tiền.`,
  ],
  [
    'pl',
    (e: string) =>
      `Środki na początek 12 000,00 (w tym salda otwarcia z ${e}) + zmiana netto 400,00 = środki na koniec 12 400,00, zgodnie z kontami środków pieniężnych.`,
  ],
] as [Lang, (e: string) => string][]) {
  test(`${lang}: a range that starts where the books start: the start names its entry in its words`, async (t) => {
    const got = await cashFlowPage(
      lang,
      'from=2026-07-01&to=2026-12-31&periodicity=none'
    );
    t.deepEqual(
      [got.total, got.links],
      [total(ob), [[ob, `/doc/JournalEntry/${ob}`]]],
      `${lang}: the start names the entry, linked`
    );
    t.end();
  });
}

test('en: the statement of changes in equity says its opening takes the opening brought in on 2026-07-01; not from that day on', async (t) => {
  const line = async (query: string) => {
    const m = await mountPage(path.join(pages, 'ChangesInEquity.vue'), {
      route: `/ce?${query}`,
      mocks: mocks('en'),
    });
    try {
      for (let i = 0; i < 40 && !m.byTest('ce-current').length; i++)
        await settle(2);
      return m.byTest('ce-brought-in').map((n) => words(n));
    } finally {
      m.unmount();
    }
  };
  t.deepEqual(
    [
      await line(YEAR),
      await line('from=2026-07-01&to=2026-09-30'),
      await line('from=2026-08-01&to=2026-08-31'),
    ],
    [
      [
        `The opening balance includes the opening balances brought in on 2026-07-01 (${ob}), where the books start.`,
      ],
      [],
      [],
    ],
    '2026: said; Q3 from the books’ first day and August: nothing to say'
  );
  t.end();
});

test('cleanup', async (t) => {
  if (sharedSession && savedSession)
    Object.assign(sharedSession.session, savedSession);
  if (addedNavigator)
    delete (globalThis as unknown as { navigator?: unknown }).navigator;
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
  t.end();
});
