/**
 * Task gp3: G3's shared files, round 3.
 *
 * 1. A Button wider than its container wraps its words, never the page
 *    (Product/UX confirm-nowrap S4, L42 as built): one line while its words
 *    fit, never shrunk beside other controls, its heights minimums.
 * 2. The ledger and the party statement keep `page` on a period change
 *    (gp2 follow-up 1): PeriodPicker drops it when the owner picks a
 *    period; Back brings back the old period with its own page. Another
 *    account, filter, party or side still starts at page 1.
 * 5. gp1's follow-ups: the trial balance's unbalanced Total keeps its tint
 *    in its sticky cell; ProjectComparison on `tbl-sticky`; a band's name
 *    stays in view (`sticky-label`, Budgets and ProjectComparison);
 *    CsvButton's failure in words, without the code.
 *
 * (Item 3, Back keeps the place, is testKeepPlace.spec.ts.)
 * Synthetic answers only. No server.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const root = path.resolve(__dirname, '..', '..');
const pages = path.resolve(__dirname, '../src/pages');
const components = path.resolve(__dirname, '../src/components');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

let session: typeof import('../src/lib/session') | null = null;
function signIn(lang = 'en') {
  if (!session) {
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    session =
      require('../src/lib/session') as typeof import('../src/lib/session');
  }
  Object.assign(session.session, {
    role: 'approver',
    name: 'Chu Mau (synthetic)',
    cashier: null,
    lang,
    credential: 'owner',
    companyView: {
      country: 'Vietnam',
      currency: 'VND',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    },
    company: { id: 'sample', name: 'Sample Books Co.', currency: 'VND' },
  });
}

/** An API answering a view by its name, recording each read. */
function stubApi(
  answer: (view: string, q: Record<string, unknown>) => unknown
) {
  const calls: [string, Record<string, unknown>][] = [];
  const api = new Proxy(
    {},
    {
      get: (_t, name) => {
        if (name === 'then') return undefined;
        return (...args: unknown[]) => {
          const view = String(args[1] ?? '');
          const q = (args[2] ?? {}) as Record<string, unknown>;
          calls.push([view, q]);
          try {
            return Promise.resolve(answer(view, q));
          } catch (e) {
            return Promise.reject(e);
          }
        };
      },
    }
  );
  return { api, calls };
}
// eslint-disable-next-line @typescript-eslint/no-var-requires
const realFocus =
  require('../src/lib/focusHeading') as typeof import('../src/lib/focusHeading');
const mocks = (api: object) => ({
  'lib/useApi': {
    api,
    token: () => 'synthetic-token',
    handleError: (e: unknown) =>
      e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
  },
  'lib/focusHeading': {
    ...realFocus,
    focusAfter: async () => true,
    focusAfterIfStill: async () => true,
  },
});

/** Type a whole date into the PeriodPicker's From (or To). */
function typeDate(m: { root: TestNode }, which: 'from' | 'to', v: string) {
  const field = allNodes(m.root).find((n) => n.props['data-test'] === which);
  if (!field || typeof field.props.onInput !== 'function')
    throw new Error(`no ${which} field`);
  (field.props.onInput as (e: unknown) => void)({ target: { value: v } });
}

test('setup: the pages compile afresh, bound to the stand-ins', (t) => {
  forgetCompiled();
  t.end();
});

test('task gp3 item 1: a Button wraps its words only when they are wider than its container', (t) => {
  const src = read('ui/src/components/ui/Button.vue');
  const base = /\.ui-btn \{([^}]*)\}/.exec(src)?.[1] ?? '';
  const has = (rule: string) => base.includes(rule);
  t.ok(
    has('white-space: normal;') && !/white-space: nowrap/.test(base),
    'no longer nowrap: words may wrap'
  );
  t.ok(has('overflow-wrap: normal;'), 'between words only, never mid-word');
  t.ok(has('max-width: 100%;'), 'never wider than its container');
  t.ok(
    has('flex-shrink: 0;'),
    'never shrunk beside other controls (a tight row keeps it on one line)'
  );
  t.ok(has('text-align: center;'), 'a second line centred, as the first');
  t.ok(
    has('min-height: 2.5rem;') &&
      !/\bheight: 2\.5rem/.test(base.replace('min-height', '')),
    'default: 40 px at least, taller when two lines'
  );
  const size = (s: string) =>
    new RegExp(`\\.ui-btn\\[data-size='${s}'\\] \\{([^}]*)\\}`).exec(
      src
    )?.[1] ?? '';
  t.ok(
    /min-height: 2\.25rem;/.test(size('sm')) &&
      !/(^|[^-])height:/.test(size('sm')),
    'sm: 36 px at least'
  );
  t.ok(
    /min-height: 2\.75rem;/.test(size('lg')) &&
      !/(^|[^-])height:/.test(size('lg')),
    'lg: 44 px at least'
  );
  t.ok(
    /width: 2\.5rem;/.test(size('icon')) &&
      /(^|[^-])height: 2\.5rem;/.test(size('icon')),
    'icon: 40 × 40, fixed'
  );
  // The two Buttons with their own wrapping rules keep them.
  t.ok(
    /\.print-papers \.ui-btn \{[^}]*white-space: normal;[^}]*text-wrap: balance;/.test(
      read('ui/src/components/PrintButton.vue')
    ),
    'PrintButton keeps its balanced lines'
  );
  t.ok(
    /\.quick-chip\.ui-btn\[data-size='sm'\] \{[^}]*text-align: left;/.test(
      read('ui/src/components/DecidePanel.vue')
    ),
    'DecidePanel’s quick chips keep their left-aligned lines'
  );
  t.end();
});

/** A ledger with `n` lines, numbered from JV-3001. */
function ledgerAnswer(account: string, n: number) {
  const lines = Array.from({ length: n }, (_, i) => ({
    date: '2026-09-01',
    referenceType: 'JournalEntry',
    referenceName: `JV-${3001 + i}`,
    account,
    party: null,
    remark: null,
    debit: '0.00',
    credit: '0.00',
    balance: '0.00',
  }));
  return {
    ledger: {
      account,
      isGroup: false,
      accounts: [account],
      rootType: 'Asset',
      currency: 'VND',
      foreignCurrency: null,
      from: '2026-08-01',
      to: '2026-11-30',
      openingBalance: '0.00',
      totals: { debit: '0.00', credit: '0.00' },
      closingBalance: '0.00',
      count: n,
      lines,
    },
  };
}

test('task gp3 item 2: the ledger: a new period is page 1 (PeriodPicker), Back keeps its page; another account or filter is page 1', async (t) => {
  signIn();
  const { api, calls } = stubApi((view, q) =>
    view === 'ledger' ? ledgerAnswer(String(q.account ?? ''), 130) : {}
  );
  const m = await mountPage(path.join(pages, 'Ledger.vue'), {
    route: '/ledger?account=1111%20Cash&from=2026-08-01&to=2026-11-30',
    mocks: mocks(api),
  });
  let navs = 0;
  const stop = m.router.afterEach(() => void (navs += 1));
  const reads = () => calls.filter(([v]) => v === 'ledger').length;
  try {
    await settle(10);
    await m.router.push({ query: { ...m.route().query, page: '2' } });
    await settle(10);
    await m.router.push({ query: { ...m.route().query, page: '3' } });
    await settle(10);
    t.equal(m.route().query.page, '3', 'on page 3');

    navs = 0;
    const before = reads();
    typeDate(m, 'from', '2026-09-01');
    await settle(10);
    t.deepEqual(
      [m.route().query.from, m.route().query.page, navs, reads() - before],
      ['2026-09-01', undefined, 1, 1],
      'a new From: page 1 in one navigation (PeriodPicker), one read'
    );

    navs = 0;
    const before2 = reads();
    m.router.back();
    await settle(12);
    t.deepEqual(
      [m.route().query.from, m.route().query.page, navs, reads() - before2],
      ['2026-08-01', '2', 1, 1],
      'Back: the old period at its own page (2), kept; no second navigation; one read'
    );
    t.ok(flat(m.root).includes('JV-3051'), 'page 2’s lines: 51 onwards');

    // A filter: page 1, as before.
    await m.router.push({ query: { ...m.route().query, project: 'P-1' } });
    await settle(12);
    t.deepEqual(
      [m.route().query.project, m.route().query.page],
      ['P-1', undefined],
      'a filter: page 1'
    );

    // Another account: page 1, as before.
    await m.router.push({ query: { ...m.route().query, page: '2' } });
    await settle(10);
    await m.router.push({
      query: { ...m.route().query, account: '1121 Bank' },
    });
    await settle(12);
    t.deepEqual(
      [m.route().query.account, m.route().query.page],
      ['1121 Bank', undefined],
      'another account: page 1'
    );
  } finally {
    stop();
    m.unmount();
  }
  t.end();
});

/** A party statement with `n` lines, numbered from SINV-4001. */
function statementAnswer(party: string, side: string, n: number) {
  const lines = Array.from({ length: n }, (_, i) => ({
    date: '2026-09-01',
    schemaName: 'SalesInvoice',
    name: `SINV-${4001 + i}`,
    kind: 'Invoice',
    against: null,
    amount: '0.00',
    balance: '0.00',
    foreign: null,
  }));
  return {
    partyStatement: {
      party,
      side: side || 'receivable',
      currency: 'VND',
      fromDate: '2026-08-01',
      toDate: '2026-11-30',
      opening: '0.00',
      lines,
      closing: '0.00',
      ageing: {
        asOf: '2026-11-30',
        buckets: {
          notDue: '0.00',
          '1-30': '0.00',
          '31-60': '0.00',
          '61-90': '0.00',
          over90: '0.00',
        },
        onAccount: '0.00',
        total: '0.00',
        difference: '0.00',
        items: [],
      },
    },
  };
}

test('task gp3 item 2: the party statement: a new period is page 1, Back keeps its page; another side or party is page 1', async (t) => {
  signIn();
  const { api, calls } = stubApi((view, q) =>
    view === 'contacts'
      ? { contacts: { party: { role: 'Both' } } }
      : view === 'party-statement'
      ? statementAnswer(String(q.party ?? ''), String(q.side ?? ''), 130)
      : {}
  );
  const m = await mountPage(path.join(pages, 'PartyStatement.vue'), {
    route:
      '/statement?party=Buyer%20A%20(synthetic)&from=2026-08-01&to=2026-11-30',
    mocks: mocks(api),
  });
  let navs = 0;
  const stop = m.router.afterEach(() => void (navs += 1));
  const reads = () => calls.filter(([v]) => v === 'party-statement').length;
  try {
    await settle(12);
    await m.router.push({ query: { ...m.route().query, page: '2' } });
    await settle(10);
    await m.router.push({ query: { ...m.route().query, page: '3' } });
    await settle(10);
    t.equal(m.route().query.page, '3', 'on page 3');

    navs = 0;
    typeDate(m, 'to', '2026-10-31');
    await settle(12);
    t.deepEqual(
      [m.route().query.to, m.route().query.page, navs],
      ['2026-10-31', undefined, 1],
      'a new To: page 1 in one navigation (PeriodPicker)'
    );

    navs = 0;
    const before = reads();
    m.router.back();
    await settle(14);
    t.deepEqual(
      [m.route().query.to, m.route().query.page, navs, reads() - before],
      ['2026-11-30', '2', 1, 1],
      'Back: the old period at its own page (2), kept; no second navigation; one read'
    );

    // Another side (the switch): page 1, as before.
    await m.router.push({ query: { ...m.route().query, side: 'payable' } });
    await settle(14);
    t.deepEqual(
      [m.route().query.side, m.route().query.page],
      ['payable', undefined],
      'another side: page 1'
    );

    // Another party by its address: page 1, as before.
    await m.router.push({ query: { ...m.route().query, page: '2' } });
    await settle(10);
    await m.router.push({
      query: { ...m.route().query, party: 'Buyer B (synthetic)' },
    });
    await settle(14);
    t.deepEqual(
      [m.route().query.party, m.route().query.page],
      ['Buyer B (synthetic)', undefined],
      'another party: page 1'
    );
  } finally {
    stop();
    m.unmount();
  }
  t.end();
});

test('task gp3 item 5: the sticky column: a tinted Total keeps its tint; a band’s name stays in view; ProjectComparison on the shared rule', (t) => {
  const css = read('ui/src/styles.css');
  t.ok(
    /@media \(min-width: 640px\) \{[\s\S]*?\.tbl-sticky > tfoot > tr\[class\*='bg-'\] > td:first-child \{\s*background-color: inherit;/.test(
      css
    ),
    'from 640: a tinted footer row’s sticky cell takes its row’s tint (the TB’s unbalanced Total)'
  );
  t.ok(
    /\.tbl-statement\.tbl-sticky:not\(\.tbl-cards\):not\(\.tbl-cards-wide\)\s*> tfoot\s*> tr\[class\*='bg-'\]\s*> td:first-child \{\s*background-color: inherit;/.test(
      css
    ),
    'below 640, the statement’s rule too'
  );
  t.ok(
    /\.tbl-sticky \.sticky-label \{\s*position: sticky;\s*left: 0\.75rem;/.test(
      css
    ),
    'sticky-label: a band’s name stays in view'
  );
  const tb = read('ui/src/pages/TrialBalance.vue');
  t.ok(
    /tbl tbl-statement tbl-sticky/.test(tb) &&
      /'font-bold bg-status-danger-surface text-status-danger-fg'/.test(tb),
    'the TB: a tbl-sticky statement whose unbalanced Total row is tinted'
  );

  const budgets = read('ui/src/pages/Budgets.vue');
  t.ok(
    /tbl tbl-cards tbl-cards-wide tbl-sticky/.test(budgets),
    'Budgets is tbl-sticky'
  );
  t.ok(
    /data-test="budget-section"\s*>[\s\S]{0,200}<span class="sticky-label">\{\{\s*t\(`budgets\.root\.\$\{s\.rootType\}`\)/.test(
      budgets
    ),
    'Budgets: the band’s name in a sticky-label span'
  );

  const pc = read('ui/src/pages/ProjectComparison.vue');
  t.ok(
    /class="tbl tbl-sticky pc-table"/.test(pc),
    'ProjectComparison: tbl-sticky'
  );
  t.ok(
    /<span class="sticky-label">\{\{\s*t\(`projects\.section\.\$\{s\}`\)/.test(
      pc
    ),
    'its section names: sticky-label'
  );
  t.notOk(
    /\.pc-table \.pc-stick \{\s*position: sticky/.test(pc),
    'its own sticky rule is gone (the shared one, with the 1 px edge)'
  );
  t.notOk(/pc-stick-span/.test(pc), 'and its own span class');
  t.ok(
    /\.pc-frame\.pc-scrolled \.pc-table \.pc-stick::after/.test(pc),
    'the fade after scrolling stays'
  );
  t.ok(
    /@media print \{[\s\S]*\.pc-page \.pc-table :is\(th, td\),\s*\.pc-page \.sticky-label \{\s*position: static !important;\s*box-shadow: none !important;/.test(
      pc
    ),
    'printed: nothing sticks, no edge'
  );
  t.end();
});

test('task gp3 item 5: CsvButton says a failure in words, without the code (en, vi, pl)', async (t) => {
  for (const lang of ['en', 'vi', 'pl']) {
    signIn(lang);
    const m = await mountPage(path.join(components, 'CsvButton.vue'), {
      props: {
        fileName: 'synthetic.csv',
        fetchCsv: () =>
          Promise.reject(
            new ApiError(500, 'INTERNAL', 'The server could not make the file.')
          ),
      },
      mocks: mocks({}),
    });
    try {
      await m.clickWhere('data-test', 'csv');
      await settle(6);
      const alert = allNodes(m.root).find((n) => n.props.role === 'alert');
      t.equal(
        flat(alert),
        'The server could not make the file.',
        `${lang}: the words alone, no "INTERNAL: "`
      );
    } finally {
      m.unmount();
    }
  }
  t.ok(
    /error\.value = errorWords\(handleError\(err\)\);/.test(
      read('ui/src/components/CsvButton.vue')
    ),
    'errorWords, as StateBlock'
  );
  t.end();
});

test('task gp3: docs/design.md says each rule', (t) => {
  const doc = read('docs/design.md');
  t.ok(
    /Its words stay on one line while they fit its container; wider \(a phone at 200% zoom\), they wrap between words, never mid-word/.test(
      doc
    ),
    'item 1: the Button'
  );
  t.ok(
    /The ledger and the party statement too \(task gp3\): their own watchers drop `\?page=` only for another account or filter, party or side\./.test(
      doc
    ),
    'item 2: the ledger and the party statement'
  );
  t.ok(
    /A tinted row's sticky cell keeps its row's tint[\s\S]{0,200}`sticky-label` span/.test(
      doc
    ),
    'item 5: the tint and sticky-label'
  );
  t.end();
});

test('task gp3 item 4: the root stays pinned (Product/UX: A), and the doc says zoom is the way', (t) => {
  t.ok(
    /html \{\s*font-size: 16px;\s*\}/.test(read('ui/src/styles.css')),
    'styles.css: html stays 16 px'
  );
  t.ok(
    /The root stays pinned \(`html \{ font-size: 16px \}`\), so the browser's own font-size setting doesn't change Pacioli: zoom is how an owner gets larger text/.test(
      read('docs/design.md')
    ),
    'docs/design.md: zoom is the way'
  );
  t.end();
});

test('task gp3 item 1: in a table’s cell a Button keeps one line; in each card layout it wraps again', (t) => {
  t.ok(
    /:is\(td, th\) \.ui-btn \{\s*white-space: nowrap;\s*\}/.test(
      read('ui/src/components/ui/Button.vue')
    ),
    'Button.vue: a table column never squeezes it onto two lines'
  );
  const css = read('ui/src/styles.css');
  for (const cls of [
    'tbl-cards',
    'tbl-cards-wide',
    'tbl-cards-md',
    'tbl-cards-content',
  ])
    t.ok(
      new RegExp(
        `\\.${cls} td \\.ui-btn \\{\\s*white-space: normal;\\s*\\}`
      ).test(css),
      `${cls}: a card’s Button wraps again`
    );
  t.end();
});
