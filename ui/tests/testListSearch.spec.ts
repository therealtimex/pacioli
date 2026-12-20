/**
 * Task ls1 (issue 148): the search box on Approvals, Quotes and Orders.
 *
 * - The search goes in the address (`?search=`), Enter at once or 400 ms
 *   after the last key, with `page` dropped. The read carries it, and an
 *   address with one (Back, a link) fills the box.
 * - A new tab keeps it. Clear empties it and puts focus back in the box.
 * - Nothing found: the search's own empty words, with Clear.
 * - Product/UX ls1:
 *   - S2-1: a search read keeps the rows, dimmed and aria-busy, never the
 *     skeleton;
 *   - S2-2: the box keeps what is typed while its search arrives, and a
 *     search never moves focus to the list;
 *   - S3-1: on Quotes and Orders the box is the tab's own row, never folded;
 *   - S3-2: 200 characters at most, an over-long address cut.
 *
 * Synthetic only: no server, the API stubbed.
 */
import path from 'path';
import test from 'tape';
import { translate } from '../src/lib/i18n';
import {
  SEARCH_DELAY,
  keepSearch,
  searchEcho,
  searchOf,
  searchSaid,
  withSearch,
} from '../src/lib/listSearch';
import { inboxQuery, inboxSearch } from '../src/lib/inbox';
import {
  allNodes,
  forgetCompiled,
  mountPage,
  settle,
  textOf,
  waitFor,
} from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
const en = (k: string, p?: Record<string, string | number>) =>
  translate('en', k, p);
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

test('setup: the pages compile afresh', (t) => {
  forgetCompiled();
  t.end();
});

test('the address’s search: trimmed, cut to 200, page dropped, kept by a new tab', (t) => {
  t.equal(searchOf({ search: '  nguyen  ' }), 'nguyen', 'trimmed');
  t.equal(searchOf({ search: ['dong', 'x'] }), 'dong', 'the first of two');
  t.equal(searchOf({}), '', 'none');
  t.equal(
    searchOf({ search: 'x'.repeat(250) }).length,
    200,
    'cut to 200 (S3-2)'
  );
  t.deepEqual(
    withSearch({ show: 'open', page: '3', search: 'old' }, ' new '),
    { show: 'open', search: 'new' },
    'a new search: the page dropped, the rest kept'
  );
  t.deepEqual(
    withSearch({ show: 'open', page: '3', search: 'old' }, '  '),
    { show: 'open' },
    'a blank one: no search'
  );
  t.deepEqual(
    keepSearch({ search: 'dong', page: '2', show: 'all' }, { show: 'open' }),
    { show: 'open', search: 'dong' },
    'a new tab keeps the search, not the page'
  );
  t.deepEqual(keepSearch({ page: '2' }, {}), {}, 'none to keep');
  t.end();
});

test('the status line’s words and the title’s echo (Product/UX ls1 S2-1, S4-2)', (t) => {
  const words = (text: string) => `none: ${text}`;
  t.equal(searchSaid('zzz', true, words), 'none: zzz', 'nothing found: said');
  t.equal(searchSaid('zzz', false, words), '', 'rows found: the Pager speaks');
  t.equal(searchSaid('', true, words), '', 'no search: nothing to say');
  t.equal(searchEcho('x'.repeat(40)), 'x'.repeat(40), '40 characters: whole');
  t.equal(searchEcho('x'.repeat(41)), `${'x'.repeat(40)}…`, '41: cut, then …');
  t.equal(
    searchEcho(`${'a'.repeat(39)} tail`),
    `${'a'.repeat(39)}…`,
    'no space before the …'
  );
  t.equal(
    [...searchEcho('đ'.repeat(60))].length,
    41,
    'counted in characters, not code units'
  );
  t.end();
});

test('the inbox query carries the search to the server', (t) => {
  const q = inboxQuery('decided', 'decided', 'all', 25, 25, '  nguyen ');
  t.equal(q.search, 'nguyen', 'trimmed');
  t.ok(inboxSearch(q).includes('search=nguyen'), 'in the request’s address');
  const none = inboxQuery('waiting', 'decided', 'all', 0, 25, ' ');
  t.equal(none.search, undefined, 'a blank one is none');
  t.notOk(inboxSearch(none).includes('search'), 'and not in the address');
  t.end();
});

// ------------------------------------------------------------ the pages
let session: typeof import('../src/lib/session') | null = null;
function signIn() {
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
    role: 'owner',
    name: 'Lan Sample',
    cashier: null,
    lang: 'en',
    companyView: null,
    company: { id: 'sample', name: 'Sample Roasters', currency: 'USD' },
  });
}
// eslint-disable-next-line @typescript-eslint/no-var-requires
const realFocus =
  require('../src/lib/focusHeading') as typeof import('../src/lib/focusHeading');
const focusAsked: unknown[] = [];
const mocks = (api: object) => ({
  'lib/useApi': {
    api,
    token: () => 'synthetic-token',
    handleError: (e: unknown) => String(e),
  },
  'lib/focusHeading': {
    ...realFocus,
    focusAfter: async (sel: unknown) => {
      focusAsked.push(sel);
      return true;
    },
  },
});

const quote = (i: number, party: string) => ({
  name: `SQUOT-${2000 - i}`,
  date: '2026-11-20',
  party,
  grandTotal: '100.00',
  invoices: [],
  orderedAs: null,
  orderedAsStatus: null,
  orderedMore: 0,
});
const order = (i: number, party: string) => ({
  schemaName: 'SalesOrder',
  name: `SO-${3000 - i}`,
  date: '2026-11-20',
  party,
  expectedDate: null,
  status: 'draft',
  state: null,
  grandTotal: '100.00',
  currency: null,
  lines: [],
});
const single = (id: string, party: string) => ({
  kind: 'single',
  id,
  name: `SINV-${id.slice(4)}`,
  schemaName: 'SalesInvoice',
  action: 'submit',
  status: 'pending',
  effectiveStatus: 'pending',
  snapshotValid: true,
  requestedBy: 'sample-agent',
  requestReason: '',
  requestedAt: '2026-06-02T02:00:00.000Z',
  draftedBy: null,
  selfApproved: false,
  decision: null,
  lapsed: null,
  submitRefusals: [],
  imbalance: null,
  snapshot: { party },
  overview: {
    kind: 'invoice',
    documents: 1,
    postedCount: 0,
    byType: [],
    total: { amount: '10.00', currency: 'USD' },
    parties: { first: party, more: 0 },
    dateRange: { from: '2026-06-02', to: '2026-06-02' },
  },
});
const PARTIES = ['Nguyễn Văn An', 'Đông Hải', 'Sample Birch'];
/** A fold as the server's, for the fake server's answers. */
const fold = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase();
const found = (search: unknown, party: string) =>
  !search || fold(party).includes(fold(String(search)));

/**
 * A fake server for the three lists: 30 rows, each with one of PARTIES;
 * `hold` makes the next search read wait until released.
 */
function fakeServer() {
  const reads: Record<string, unknown>[] = [];
  let held: (() => void) | null = null;
  let holdNext = false;
  const answer = async <T>(q: Record<string, unknown>, value: () => T) => {
    reads.push(q);
    if (holdNext && q.search) {
      holdNext = false;
      await new Promise<void>((r) => (held = r));
    }
    return value();
  };
  const rows = <T>(make: (i: number, party: string) => T, search: unknown) =>
    Array.from({ length: 30 }, (_, i) => make(i, PARTIES[i % 3])).filter((r) =>
      found(search, (r as Any).party ?? (r as Any).snapshot.party)
    );
  const api = {
    view: (_tk: string, view: string, q: Record<string, unknown>) =>
      answer({ view, ...q }, () =>
        view === 'quotes'
          ? { quotes: { quotes: rows(quote, q.search), truncated: false } }
          : { orders: { filter: 'open', orders: rows(order, q.search) } }
      ),
    listInbox: (_tk: string, q: Record<string, unknown>) =>
      answer({ view: 'inbox', ...q }, () => {
        const all = rows(
          (i, party) => single(`APR-${1000 + i}`, party),
          q.search
        );
        const offset = Number(q.offset ?? 0);
        const limit = Number(q.limit ?? 25);
        return {
          count: Math.min(limit, all.length),
          total: all.length,
          waitingCount: 30,
          offset,
          limit,
          requests: all.slice(offset, offset + limit),
        };
      }),
    waitingCount: async () => 30,
  };
  return {
    api,
    reads,
    hold: () => (holdNext = true),
    release: () => held?.(),
  };
}

const PAGES = [
  {
    file: 'Quotes.vue',
    path: '/quotes',
    box: 'quotes-search',
    view: 'quotes',
    label: 'search.quotes.label',
    row: 'data-quote',
    empty: () => en('quotes.empty'),
    clear: 'search-clear-row',
  },
  {
    file: 'Orders.vue',
    path: '/orders',
    box: 'orders-search',
    view: 'orders',
    label: 'search.orders.label',
    row: 'data-order',
    empty: () => en('orders.empty.open'),
    clear: 'search-clear-row',
  },
  {
    file: 'ApprovalList.vue',
    path: '/approvals',
    box: 'list-search',
    view: 'inbox',
    label: 'search.approvals.label',
    row: 'data-id',
    empty: () => en('inbox.empty.waiting'),
    clear: 'filters-clear',
  },
] as const;

type Mounted = Awaited<ReturnType<typeof mountPage>>;
const input = (m: Mounted, id: string) =>
  allNodes(m.root).find((n) => n.props.id === id && n.tag === 'input');
async function type(m: Mounted, id: string, text: string) {
  const el = input(m, id);
  (el?.props.onInput as (e: unknown) => void)({ target: { value: text } });
}
/**
 * Task ga8 follow-up 20: run `act` with the list box's timers (those of
 * SEARCH_DELAY) held instead of set, and settle; resolves with those still
 * due, each to run by hand. Other timers run as ever.
 */
async function heldTimers(act: () => Promise<void>) {
  const g = globalThis as Any;
  const realSet = g.setTimeout;
  const realClear = g.clearTimeout;
  const due = new Map<number, { ms: number; run: () => void }>();
  let id = 1e9;
  g.setTimeout = (fn: () => void, ms?: number, ...rest: unknown[]) => {
    if (ms !== SEARCH_DELAY) return realSet(fn, ms, ...rest);
    const n = ++id;
    due.set(n, { ms, run: () => (due.delete(n), fn()) });
    return n;
  };
  g.clearTimeout = (n: unknown) =>
    typeof n === 'number' && due.has(n) ? due.delete(n) : realClear(n);
  try {
    await act();
    await settle();
  } finally {
    g.setTimeout = realSet;
    g.clearTimeout = realClear;
  }
  return [...due.values()];
}
async function enter(m: Mounted) {
  const form = m.one('list-search');
  (form?.props.onSubmit as (e: unknown) => void)({ preventDefault() {} });
}
const rowsOf = (m: Mounted, key: string) =>
  allNodes(m.root).filter((n) => n.props[key] !== undefined).length;
const searchReads = (reads: Record<string, unknown>[], view: string) =>
  reads.filter((r) => r.view === view).map((r) => r.search ?? '');
const blockOf = (m: Mounted) =>
  allNodes(m.root).find((n) =>
    String(n.props.class ?? '').includes('ui-state')
  );

test('each page: the box, typed + Enter: the address, page 1, the read; the box keeps its text', async (t) => {
  signIn();
  for (const p of PAGES) {
    const s = fakeServer();
    const m = await mountPage(path.join(pages, p.file), {
      route: `${p.path}?page=2`,
      mocks: mocks(s.api),
    });
    try {
      await waitFor(() => rowsOf(m, p.row) > 0);
      const label = allNodes(m.root).find(
        (n) => n.tag === 'label' && n.props.for === p.box
      );
      t.equal(flat(label), en(p.label), `${p.file}: the box’s label`);
      const el = input(m, p.box);
      t.deepEqual(
        [
          el?.props.type,
          el?.props.maxlength,
          el?.props.autocomplete,
          el?.props.enterkeyhint,
        ],
        ['search', '200', 'off', 'search'],
        `${p.file}: a search input, 200 at most, no suggestions, Search on a phone`
      );
      await type(m, p.box, '  nguyen ');
      await enter(m);
      await settle();
      await waitFor(() => searchReads(s.reads, p.view).includes('nguyen'));
      t.deepEqual(
        [
          m.route().query.search,
          m.route().query.page,
          input(m, p.box)?.props.value,
        ],
        ['nguyen', undefined, '  nguyen '],
        `${p.file}: search in the address, page dropped; the box as typed`
      );
      await waitFor(() => rowsOf(m, p.row) === 10);
      t.equal(rowsOf(m, p.row), 10, `${p.file}: the 10 rows found`);
    } finally {
      m.unmount();
    }
  }
});

test('each page: 400 ms after the last key, the search goes in; the box keeps what was typed since (S2-2)', async (t) => {
  signIn();
  for (const p of PAGES) {
    const s = fakeServer();
    const m = await mountPage(path.join(pages, p.file), {
      route: p.path,
      mocks: mocks(s.api),
    });
    try {
      await waitFor(() => rowsOf(m, p.row) > 0);
      // Task ga8 follow-up 20: the box's timer held, not a wall clock. A
      // real 150 ms wait ran past 400 ms on a loaded runner (dtf 467227).
      const due = await heldTimers(() => type(m, p.box, 'ngu'));
      t.deepEqual(
        [due.map((d) => d.ms), m.route().query.search],
        [[SEARCH_DELAY], undefined],
        `${p.file}: not before 400 ms`
      );
      due[0]?.run();
      await waitFor(() => m.route().query.search === 'ngu');
      // Enter puts "ngu y" in; before the address has it, more is typed:
      // when "ngu y" arrives, the box keeps "ngu yen" (not written back).
      await type(m, p.box, 'ngu y');
      await enter(m);
      // Sweep 12-19 (vn12 follow-ups): "ngu yen"'s own 400 ms timer held
      // too. Run for real, it could go off inside settle() on a loaded
      // runner, so the address already said "ngu yen" (dtf 2ba287).
      const typed = await heldTimers(() => type(m, p.box, 'ngu yen'));
      t.deepEqual(
        [m.route().query.search, input(m, p.box)?.props.value],
        ['ngu y', 'ngu yen'],
        `${p.file}: its own search arriving leaves what was typed since`
      );
      t.deepEqual(
        typed.map((d) => d.ms),
        [SEARCH_DELAY],
        `${p.file}: "ngu yen" waits for its own timer`
      );
      typed[0]?.run();
      await waitFor(() => m.route().query.search === 'ngu yen');
      await type(m, p.box, 'nguyen');
      await settle();
      t.equal(
        input(m, p.box)?.props.value,
        'nguyen',
        `${p.file}: the box keeps "nguyen"`
      );
      await waitFor(() => m.route().query.search === 'nguyen');
      t.equal(
        input(m, p.box)?.props.value,
        'nguyen',
        `${p.file}: then "nguyen" goes in`
      );
      // Enter on a search already in: no read.
      const before = s.reads.length;
      await enter(m);
      await settle();
      t.equal(
        s.reads.length,
        before,
        `${p.file}: Enter on the same search reads nothing`
      );
    } finally {
      m.unmount();
    }
  }
});

test('each page: an address with a search fills the box and reads it; a new tab keeps it', async (t) => {
  signIn();
  for (const p of PAGES) {
    const s = fakeServer();
    const m = await mountPage(path.join(pages, p.file), {
      route: `${p.path}?search=${encodeURIComponent('Đông')}`,
      mocks: mocks(s.api),
    });
    try {
      await waitFor(() => rowsOf(m, p.row) > 0);
      t.deepEqual(
        [input(m, p.box)?.props.value, searchReads(s.reads, p.view)[0]],
        ['Đông', 'Đông'],
        `${p.file}: the box and the first read`
      );
      // Back to another search (from outside): the box follows.
      await m.push(`${p.path}?search=birch`);
      await waitFor(() => input(m, p.box)?.props.value === 'birch');
      t.pass(`${p.file}: Back to "birch" fills the box`);
      const tab =
        p.file === 'Quotes.vue'
          ? ['data-filter', 'open']
          : p.file === 'Orders.vue'
          ? ['data-side', 'purchase']
          : ['data-tab', 'decided'];
      await m.clickWhere(tab[0], tab[1]);
      await settle();
      t.equal(
        m.route().query.search,
        'birch',
        `${p.file}: a new tab keeps the search`
      );
    } finally {
      m.unmount();
    }
  }
});

test('each page: nothing found says so, with Clear; Clear empties the box and the address', async (t) => {
  signIn();
  for (const p of PAGES) {
    const s = fakeServer();
    const m = await mountPage(path.join(pages, p.file), {
      route: `${p.path}?search=zzz`,
      mocks: mocks(s.api),
    });
    try {
      await waitFor(() =>
        allNodes(m.root).some((n) => n.props['data-state'] === 'empty')
      );
      const words = flat(blockOf(m));
      t.ok(
        words.includes(en('search.empty', { text: 'zzz' })) &&
          words.includes(en('search.emptyHelp')) &&
          !words.includes(p.empty()),
        `${p.file}: "${en('search.empty', {
          text: 'zzz',
        })}", the help, not the tab’s own words`
      );
      t.ok(m.one('search-clear'), `${p.file}: Clear in the empty state`);
      await m.click('search-clear');
      await settle();
      t.deepEqual(
        [m.route().query.search, input(m, p.box)?.props.value],
        [undefined, ''],
        `${p.file}: Clear: no search, the box empty`
      );
      await waitFor(() => rowsOf(m, p.row) > 0);
      t.ok(
        flat(m.root).indexOf(en('search.empty', { text: 'zzz' })) < 0,
        `${p.file}: the rows again`
      );
    } finally {
      m.unmount();
    }
  }
});

test('each page: nothing found is said in a status line outside the busy wrapper; rows found say nothing there (S2-1)', async (t) => {
  signIn();
  for (const p of PAGES) {
    const s = fakeServer();
    const m = await mountPage(path.join(pages, p.file), {
      route: p.path,
      mocks: mocks(s.api),
    });
    const said = () => m.one('search-said');
    try {
      await waitFor(() => rowsOf(m, p.row) > 0);
      t.deepEqual(
        [said()?.props.role, flat(said())],
        ['status', ''],
        `${p.file}: the line is there before any search, and says nothing`
      );
      t.notOk(
        allNodes(m.one('search-reading')).some(
          (n) => n.props['data-test'] === 'search-said'
        ),
        `${p.file}: not inside the aria-busy wrapper`
      );
      s.hold();
      await type(m, p.box, 'zzz');
      await enter(m);
      await waitFor(() => searchReads(s.reads, p.view).includes('zzz'));
      await settle();
      t.equal(flat(said()), '', `${p.file}: while it reads: nothing yet`);
      s.release();
      await waitFor(() => flat(said()) !== '');
      t.equal(
        flat(said()),
        en('search.empty', { text: 'zzz' }),
        `${p.file}: the read ends with no rows: "${en('search.empty', {
          text: 'zzz',
        })}"`
      );
      // From nothing found to another search: not said until it answers.
      s.hold();
      await type(m, p.box, 'zzzz');
      await enter(m);
      await waitFor(() => searchReads(s.reads, p.view).includes('zzzz'));
      await settle();
      t.equal(
        flat(said()),
        '',
        `${p.file}: nothing found, then another search reading: nothing said yet`
      );
      s.release();
      await waitFor(() => flat(said()) !== '');
      t.equal(
        flat(said()),
        en('search.empty', { text: 'zzzz' }),
        `${p.file}: its answer, no rows: said again with the new search`
      );
      await type(m, p.box, 'birch');
      await enter(m);
      await waitFor(() => rowsOf(m, p.row) > 0);
      await settle();
      t.equal(flat(said()), '', `${p.file}: rows found: the line is empty`);
      const long = `${'q'.repeat(45)}`;
      await type(m, p.box, long);
      await enter(m);
      await waitFor(() => flat(said()) !== '');
      const title = en('search.empty', { text: `${'q'.repeat(40)}…` });
      t.deepEqual(
        [
          flat(said()),
          flat(blockOf(m)).includes(title),
          input(m, p.box)?.props.value,
        ],
        [title, true, long],
        `${p.file}: a long search: 40 characters and … in the title and the line, all of it in the box (S4-2)`
      );
    } finally {
      m.unmount();
    }
  }
});

test('Quotes and Orders: the box is the tab’s own row, not in a FilterBar (S3-1); Clear beside it while set', async (t) => {
  signIn();
  for (const p of PAGES.slice(0, 2)) {
    const s = fakeServer();
    const m = await mountPage(path.join(pages, p.file), {
      route: `${p.path}?search=birch`,
      mocks: mocks(s.api),
    });
    try {
      await waitFor(() => rowsOf(m, p.row) > 0);
      t.deepEqual(
        [m.byTest('filter-bar').length, m.byTest('list-search').length],
        [0, 1],
        `${p.file}: no FilterBar to fold it; the box`
      );
      t.equal(
        m.text(p.clear),
        en('search.clear'),
        `${p.file}: Clear search beside it`
      );
      await m.click(p.clear);
      await settle();
      t.equal(m.route().query.search, undefined, `${p.file}: cleared`);
      t.equal(
        m.byTest(p.clear).length,
        0,
        `${p.file}: no Clear without a search`
      );
    } finally {
      m.unmount();
    }
  }
});

test('ApprovalList: the box first in the FilterBar, counted as a filter; Clear filters empties it', async (t) => {
  signIn();
  const s = fakeServer();
  const m = await mountPage(path.join(pages, 'ApprovalList.vue'), {
    route: '/approvals?search=dong&action=submit',
    mocks: mocks(s.api),
  });
  try {
    await waitFor(() => rowsOf(m, 'data-id') > 0);
    const bar = m.one('filter-bar');
    const ids = allNodes(bar as TestNode)
      .filter((n) => n.tag === 'input' || n.tag === 'select')
      .map((n) => n.props.id);
    t.equal(ids[0], 'list-search', 'the search is the bar’s first field');
    t.ok(m.text('filters-toggle').includes('2'), 'Filters counts it: 2 set');
    t.ok(
      searchReads(s.reads, 'inbox').includes('dong'),
      'the list read with the search'
    );
    await m.click('filters-clear');
    await settle();
    t.deepEqual(
      [
        m.route().query.search,
        m.route().query.action,
        input(m, 'list-search')?.props.value,
      ],
      [undefined, undefined, ''],
      'Clear filters: the search and the action go'
    );
  } finally {
    m.unmount();
  }
});

test('each page: a search read keeps the rows, dimmed and aria-busy, never the skeleton (S2-1); focus stays (S2-2)', async (t) => {
  signIn();
  for (const p of PAGES) {
    const s = fakeServer();
    const m = await mountPage(path.join(pages, p.file), {
      route: `${p.path}?page=2`,
      mocks: mocks(s.api),
    });
    const doc = (globalThis as Any).document;
    const lookup = doc.querySelector;
    const looked: string[] = [];
    doc.querySelector = (sel: string) => {
      looked.push(sel);
      return null;
    };
    try {
      await waitFor(() => rowsOf(m, p.row) > 0);
      const shown = rowsOf(m, p.row);
      focusAsked.length = 0;
      s.hold();
      await type(m, p.box, 'birch');
      await enter(m);
      await settle();
      await waitFor(() => searchReads(s.reads, p.view).includes('birch'));
      await settle();
      const block = blockOf(m);
      const dim = m.one('search-reading');
      t.deepEqual(
        [
          rowsOf(m, p.row) > 0 && rowsOf(m, p.row) <= shown + 20,
          block?.props['data-state'],
          String(dim?.props.class).includes('opacity-60'),
          dim?.props['aria-busy'],
        ],
        [true, 'ready', true, 'true'],
        `${p.file}: while it reads: the rows kept, dimmed, aria-busy, no skeleton`
      );
      s.release();
      await waitFor(() => rowsOf(m, p.row) === 10);
      await new Promise((r) => setTimeout(r, 5));
      const after = m.one('search-reading');
      t.deepEqual(
        [
          String(after?.props.class).includes('opacity-60'),
          after?.props['aria-busy'],
        ],
        [false, undefined],
        `${p.file}: the answer: the rows found, no longer dimmed`
      );
      t.deepEqual(
        [
          focusAsked.filter((x) => String(x).includes('panel')),
          looked.filter((x) => x.includes('panel')),
        ],
        [[], []],
        `${p.file}: a search (page 2 dropped) moves no focus to the list`
      );
    } finally {
      doc.querySelector = lookup;
      m.unmount();
    }
  }
});

test('the new words are in every language', (t) => {
  for (const lang of ['en', 'vi', 'pl'] as const)
    for (const k of [
      'search.approvals.label',
      'search.quotes.label',
      'search.orders.label',
      'search.empty',
      'search.emptyHelp',
      'search.clear',
    ]) {
      const w = translate(lang, k, { text: 'x' });
      t.ok(w && w !== k, `${lang} ${k}: "${w}"`);
    }
  t.ok(
    translate('vi', 'search.empty', { text: 'dong' }).includes('“dong”'),
    'vi: the text in its quotes'
  );
  t.end();
});
