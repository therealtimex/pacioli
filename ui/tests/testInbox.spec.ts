/**
 * Task 70 (#70 S2-1, lead's decisions): the approvals inbox, mounted.
 *
 * - Waiting for you is the default, oldest first; Decided is newest first
 *   with one filter; old addresses open the right tab.
 * - A row says what ("5 sales invoices"), the total and currency, who
 *   ("Blue Door Café and 4 more"), the dates, then the agent's note,
 *   marked; a decider by name, never "(Human)".
 * - Review the oldest is the primary action; New journal entry is not.
 * - Loading, the error with Try again, each tab's empty words, Show more.
 * - The count words for every type, in every language and plural form.
 *
 * Synthetic data only (rule 9): made-up parties, ids and figures.
 */
import path from 'path';
import test from 'tape';
import { ApiError, createApi } from '../src/lib/api';
import { TABLES, translate, translateCount } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { allNodes, mountPage, settle, textOf, waitFor } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');

const overview = (o: Record<string, unknown>) => ({
  kind: 'batch',
  documents: 1,
  postedCount: 0,
  byType: [],
  total: null,
  parties: { first: null, more: 0 },
  dateRange: { from: null, to: null },
  ...o,
});
const salesType = (count: number, total: string, currency = 'USD') => ({
  schemaName: 'SalesInvoice',
  isReturn: false,
  paymentType: null,
  count,
  total,
  currency,
});
function batch(o: Record<string, unknown>) {
  const ov = overview((o.overview as Record<string, unknown>) ?? {});
  return {
    kind: 'batch',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    integrity: { ok: true },
    documents: ov.documents,
    posted: 0,
    summary: {
      bySchema: { SalesInvoice: ov.documents },
      dateRange: ov.dateRange,
      totals: { debit: '1.00', credit: '1.00' },
      balanced: true,
      unbalanced: [],
    },
    requestedBy: 'sample-agent',
    requestReason: '',
    draftedBy: null,
    selfApproved: false,
    decision: null,
    lapsed: null,
    submitRefusals: [],
    notCurrent: [],
    ...o,
    overview: ov,
  };
}
function single(o: Record<string, unknown>) {
  return {
    kind: 'single',
    schemaName: 'SalesInvoice',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    snapshotValid: true,
    requestedBy: 'sample-agent',
    requestReason: '',
    draftedBy: null,
    selfApproved: false,
    decision: null,
    lapsed: null,
    submitRefusals: [],
    imbalance: null,
    ...o,
  };
}

/** Waiting, oldest first (as the server answers order=asc). */
const WAITING = [
  batch({
    id: 'APB-0101',
    requestedAt: '2026-06-01T02:00:00.000Z',
    requestReason:
      'May card sales from the bank feed, each matched to its till receipt; the long note goes on and on so that it needs more than two lines on a phone and is clamped there',
    overview: {
      documents: 5,
      byType: [salesType(5, '1250.00')],
      total: { amount: '1250.00', currency: 'USD' },
      parties: { first: 'Blue Door Café', more: 4 },
      dateRange: { from: '2026-05-28', to: '2026-05-31' },
    },
  }),
  single({
    id: 'APR-0102',
    name: 'SINV-1007',
    requestedAt: '2026-06-02T02:00:00.000Z',
    requestReason: 'Catering for the June tasting (sample)',
    snapshot: { name: 'SINV-1007', date: '2026-06-02', party: 'Green Fig' },
    overview: overview({
      kind: 'invoice',
      byType: [salesType(1, '480.00')],
      total: { amount: '480.00', currency: 'USD' },
      parties: { first: 'Green Fig', more: 0 },
      dateRange: { from: '2026-06-02', to: '2026-06-02' },
    }),
  }),
  batch({
    id: 'APB-0103',
    requestedAt: '2026-06-03T02:00:00.000Z',
    requestReason: 'Mixed batch (sample)',
    overview: {
      documents: 3,
      byType: [salesType(2, '200.00'), salesType(1, '90.00', 'EUR')],
      total: null,
      parties: { first: 'Green Fig', more: 1 },
      dateRange: { from: '2026-06-03', to: '2026-06-03' },
    },
  }),
];
/** Decided, newest first. */
const DECIDED = [
  batch({
    id: 'APB-0099',
    status: 'approved',
    effectiveStatus: 'partly-posted',
    requestedAt: '2026-05-30T02:00:00.000Z',
    posted: 3,
    decision: {
      decision: 'approve',
      approverId: 'Lan Sample',
      approverKind: 'human',
      reason: 'checked',
      decidedAt: '2026-05-30T03:00:00.000Z',
      signatureValid: true,
    },
    overview: {
      documents: 5,
      postedCount: 3,
      byType: [salesType(5, '500.00')],
      total: { amount: '500.00', currency: 'USD' },
      parties: { first: 'Blue Door Café', more: 0 },
      dateRange: { from: '2026-05-20', to: '2026-05-21' },
    },
  }),
  single({
    id: 'APR-0098',
    name: 'SINV-1001',
    status: 'rejected',
    effectiveStatus: 'rejected',
    requestedAt: '2026-05-29T02:00:00.000Z',
    snapshot: { name: 'SINV-1001', date: '2026-05-29' },
    decision: {
      decision: 'reject',
      approverId: 'spend-policy',
      approverKind: 'delegate',
      reason: 'over the limit',
      decidedAt: '2026-05-29T03:00:00.000Z',
      signatureValid: true,
    },
    overview: overview({
      kind: 'invoice',
      total: { amount: '75.00', currency: 'USD' },
      parties: { first: 'Green Fig', more: 0 },
    }),
  }),
  // Task 70 v2 (Product/UX S3 5): approved, then replaced before it posted.
  batch({
    id: 'APB-0097',
    status: 'approved',
    effectiveStatus: 'superseded',
    supersededBy: 'APB-0100',
    requestedAt: '2026-05-28T02:00:00.000Z',
    posted: 0,
    decision: {
      decision: 'approve',
      approverId: 'Lan Sample',
      approverKind: 'human',
      reason: 'checked',
      decidedAt: '2026-05-28T03:00:00.000Z',
      signatureValid: true,
    },
    overview: {
      documents: 2,
      byType: [salesType(2, '40.00')],
      total: { amount: '40.00', currency: 'USD' },
      parties: { first: 'Green Fig', more: 1 },
      dateRange: { from: '2026-05-27', to: '2026-05-27' },
    },
  }),
  // Approved, nothing posted yet: no "Posted 0 of 2".
  batch({
    id: 'APB-0096',
    status: 'approved',
    effectiveStatus: 'approved',
    requestedAt: '2026-05-27T02:00:00.000Z',
    posted: 0,
    decision: {
      decision: 'approve',
      approverId: 'spend-policy',
      approverKind: 'delegate',
      reason: 'within the limit',
      decidedAt: '2026-05-27T03:00:00.000Z',
      signatureValid: true,
    },
    overview: {
      documents: 2,
      byType: [salesType(2, '30.00')],
      total: { amount: '30.00', currency: 'USD' },
      parties: { first: 'Green Fig', more: 0 },
      dateRange: { from: '2026-05-26', to: '2026-05-26' },
    },
  }),
];

let sharedSession: typeof import('../src/lib/session') | null = null;
let savedSession: Record<string, unknown> | null = null;
let addedNavigator = false;
function useSession(lang: Lang) {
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
    name: 'Lan Sample',
    cashier: null,
    lang,
    companyView: null,
    company: { id: 'sample', name: 'Sample Roasters', currency: 'USD' },
  });
}

type Query = Record<string, unknown>;
/**
 * A fake server: the inbox list by its query, the old lists from the same
 * rows (so a page that still reads those has rows to show), and a log of
 * the inbox queries asked.
 */
function fakeApi(
  opts: {
    waiting?: Any[];
    decided?: Any[];
    total?: number;
    inbox?: (q: Query) => Promise<Any>;
  } = {}
) {
  const waiting = opts.waiting ?? WAITING;
  const decided = opts.decided ?? DECIDED;
  const asked: Query[] = [];
  const answer = (q: Query) => {
    const rows = q.waiting ? waiting : decided;
    const offset = Number(q.offset ?? 0);
    const limit = Number(q.limit ?? 50);
    return {
      count: Math.min(limit, rows.length),
      total: opts.total ?? rows.length,
      waitingCount: waiting.length,
      offset,
      limit,
      requests: rows.slice(offset, offset + limit),
    };
  };
  const api = {
    listInbox: async (_tk: string, q: Query) => {
      asked.push(q);
      return opts.inbox ? opts.inbox(q) : answer(q);
    },
    waitingCount: async () => waiting.length,
    listBatches: async (_tk: string, status?: string) => ({
      batches: [...waiting, ...decided].filter(
        (r) => r.kind === 'batch' && (!status || r.status === status)
      ),
    }),
    listApprovals: async (_tk: string, status?: string) => ({
      approvals: [...waiting, ...decided].filter(
        (r) => r.kind === 'single' && (!status || r.status === status)
      ),
    }),
  };
  return { api, asked };
}

async function mountInbox(route: string, api: object, lang: Lang = 'en') {
  useSession(lang);
  return mountPage(path.join(pages, 'ApprovalList.vue'), {
    route,
    mocks: {
      'lib/useApi': {
        api,
        token: () => 'synthetic-token',
        handleError: (e: unknown) =>
          e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
      },
    },
  });
}

type Page = Awaited<ReturnType<typeof mountInbox>>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
/** Task ga1: the list's failure, drawn by StateBlock (its error state). */
const failedBlock = (m: Page) =>
  allNodes(m.root).filter(
    (n) => n.props['data-state'] === 'error' && n.props.class === 'ui-state'
  );
const rowIds = (m: Page) =>
  m.byTest('row').map((n) => String(n.props['data-id']));
const rowOf = (m: Page, id: string) =>
  m.byTest('row').find((n) => n.props['data-id'] === id);
const inRow = (m: Page, id: string, test: string) => {
  const r = rowOf(m, id);
  return r ? flat(allNodes(r).find((n) => n.props['data-test'] === test)) : '';
};
const activeTab = (m: Page) =>
  allNodes(m.root)
    .filter((n) => n.props.role === 'tab' && n.props['aria-selected'] === true)
    .map((n) => String(n.props['data-tab']));
async function until(ok: () => boolean) {
  await waitFor(() => ok());
}

test('task 70: Waiting for you opens first, oldest first; a row says what, how much, who, when, and the agent’s note', async (t) => {
  const { api, asked } = fakeApi();
  const m = await mountInbox('/approvals', api);
  try {
    await until(() => rowIds(m).length > 0);
    t.deepEqual(activeTab(m), ['waiting'], 'the Waiting tab is chosen');
    t.equal(
      flat(m.byTest('tabs')[0]).includes('Waiting for you (3)'),
      true,
      'the tab counts what waits'
    );
    t.deepEqual(
      asked.find((q) => q.limit !== 1),
      {
        waiting: true,
        order: 'asc',
        limit: 25,
        offset: 0,
      },
      'it asks the server for what waits, oldest first, 25 rows (ga1: a page)'
    );
    t.deepEqual(
      rowIds(m),
      ['APB-0101', 'APR-0102', 'APB-0103'],
      'the rows in the server’s order (oldest first), nothing decided'
    );
    t.deepEqual(
      [
        inRow(m, 'APB-0101', 'row-what'),
        inRow(m, 'APB-0101', 'row-total'),
        inRow(m, 'APB-0101', 'row-who'),
        inRow(m, 'APB-0101', 'row-dates'),
      ],
      [
        '5 sales invoices',
        '1,250.00 USD',
        'Blue Door Café and 4 more ·',
        '2026-05-28 – 2026-05-31 ·',
      ],
      'a batch: "5 sales invoices", its total and currency, who, the dates'
    );
    t.deepEqual(
      [
        inRow(m, 'APR-0102', 'row-what'),
        inRow(m, 'APR-0102', 'row-total'),
        inRow(m, 'APR-0102', 'row-who'),
      ],
      ['Sales invoice SINV-1007', '480.00 USD', 'Green Fig ·'],
      'a single: its document, its total, its party'
    );
    t.deepEqual(
      [inRow(m, 'APB-0103', 'row-what'), inRow(m, 'APB-0103', 'row-total')],
      ['2 sales invoices (200.00 USD), 1 sales invoice (90.00 EUR)', ''],
      'no one total (two currencies): each type with its own, no row total'
    );
    const note = rowOf(m, 'APB-0101')
      ? allNodes(rowOf(m, 'APB-0101')!).find(
          (n) => n.props['data-test'] === 'row-note'
        )
      : undefined;
    t.ok(
      flat(note).startsWith('Agent: May card sales') &&
        String(note?.props.class).includes('inbox-note'),
      'the agent’s note, marked "Agent:", clamped (inbox-note: two lines)'
    );
    const review = m.one('review-oldest');
    t.deepEqual(
      [
        flat(review),
        String(
          review?.props.href ??
            allNodes(review!).find((n) => n.props.href)?.props.href
        ),
        m.before('review-oldest', 'new-je-link'),
      ],
      ['Review the oldest', '/a/APB-0101', true],
      'the primary action: Review the oldest, to the oldest waiting request, before New journal entry'
    );
    const variant = (id: string) =>
      allNodes(m.one(id)!).find((n) => n.props['data-variant'])?.props[
        'data-variant'
      ] ?? m.one(id)?.props['data-variant'];
    t.deepEqual(
      [variant('review-oldest'), variant('new-je-link')],
      ['primary', 'outline'],
      'New journal entry is secondary'
    );
  } finally {
    m.unmount();
  }
});

test('task 70: old addresses open the right tab; Decided is newest first with its filter; deciders by name, never "(Human)"', async (t) => {
  for (const [route, tab, query] of [
    ['/approvals?status=pending', 'waiting', { waiting: true, order: 'asc' }],
    [
      '/approvals?status=self-approved',
      'decided',
      { waiting: false, order: 'desc', selfApproved: true },
    ],
    [
      '/approvals?status=unused',
      'decided',
      { waiting: false, order: 'desc', status: 'unused' },
    ],
    [
      '/approvals?status=superseded&action=cancel',
      'decided',
      { waiting: false, order: 'desc', status: 'superseded', action: 'cancel' },
    ],
    ['/approvals?status=decided', 'decided', { waiting: false, order: 'desc' }],
    // Task 70 v2 (S3 1): every badge word a decided row can show is a filter.
    [
      '/approvals?status=asked-again',
      'decided',
      { waiting: false, order: 'desc', status: 'asked-again' },
    ],
    // ui r169 (core r128): a year-end close stale alone has its own word.
    [
      '/approvals?status=out-of-date',
      'decided',
      { waiting: false, order: 'desc', status: 'out-of-date' },
    ],
    [
      '/approvals?status=unverifiable',
      'decided',
      { waiting: false, order: 'desc', status: 'unverifiable' },
    ],
    [
      '/approvals?status=posted',
      'decided',
      { waiting: false, order: 'desc', status: 'posted' },
    ],
  ] as [string, string, Query][]) {
    const { api, asked } = fakeApi();
    const m = await mountInbox(route, api);
    try {
      await until(() => asked.length > 0 && !m.byTest('loading').length);
      t.deepEqual(
        [activeTab(m), asked.find((q) => q.limit !== 1)],
        [[tab], { ...query, limit: 25, offset: 0 }],
        `${route}: the ${tab} tab, asked as ${JSON.stringify(query)}`
      );
    } finally {
      m.unmount();
    }
  }

  const { api } = fakeApi();
  const m = await mountInbox('/approvals?status=decided', api);
  try {
    await until(() => rowIds(m).length > 0);
    t.deepEqual(
      rowIds(m),
      ['APB-0099', 'APR-0098', 'APB-0097', 'APB-0096'],
      'decided, newest first'
    );
    t.deepEqual(
      [
        inRow(m, 'APB-0099', 'row-decided-by'),
        inRow(m, 'APR-0098', 'row-decided-by'),
        inRow(m, 'APB-0096', 'row-decided-by'),
      ],
      [
        'Approved by Lan Sample',
        'Rejected by the Delegate',
        'Approved by the Delegate',
      ],
      'task 70 v2 (Product/UX S2): the decision by name, not the badge’s word; v3: a Delegate is "the Delegate", never its raw id'
    );
    t.deepEqual(
      [
        inRow(m, 'APB-0099', 'row-posted'),
        inRow(m, 'APB-0097', 'row-posted'),
        inRow(m, 'APB-0097', 'row-replaced'),
        inRow(m, 'APB-0096', 'row-posted'),
      ],
      ['Posted 3 of 5', '', 'asked again as APB-0100', ''],
      'task 70 v2 (S3 5): "Posted x of y" only on a posted row; a superseded batch names its replacement; approved, none posted: no count'
    );
    t.notOk(
      /\(Human\)|Human:/.test(flat(m.root)),
      'no "(Human)" or "Human:" anywhere in the list'
    );
    t.deepEqual(
      [Boolean(m.one('decided-filter')), Boolean(m.one('review-oldest'))],
      [true, true],
      'the Decided filter shows; Review the oldest stays (requests wait)'
    );
    // Choosing a filter writes the address; the Waiting tab drops it.
    const choose = (n: TestNode | null, value: string) => {
      const h = n?.props.onChange;
      for (const f of Array.isArray(h) ? h : [h])
        if (typeof f === 'function') f({ target: { value } });
    };
    choose(m.one('decided-filter'), 'rejected');
    await settle(4);
    const afterFilter = { ...m.route().query };
    try {
      await m.clickWhere('data-tab', 'waiting');
    } catch {
      // The tab's focus after choosing needs a DOM (querySelector): none here.
    }
    await settle(4);
    t.deepEqual(
      [afterFilter, { ...m.route().query }],
      [{ status: 'rejected' }, {}],
      'a filter goes in the address (status=rejected); Waiting has none'
    );
  } finally {
    m.unmount();
  }
});

test('task 70 v2 (Product/UX S2, S3 1): who decided in each language; the Decided filter offers the badges’ words', async (t) => {
  for (const [lang, approved, rejected] of [
    ['en', 'Approved by Lan Sample', 'Rejected by the Delegate'],
    ['vi', 'Duyệt bởi Lan Sample', 'Từ chối bởi Delegate'],
    ['pl', 'Zatwierdzone przez: Lan Sample', 'Odrzucone przez pełnomocnika'],
  ] as [Lang, string, string][]) {
    const { api } = fakeApi();
    const m = await mountInbox('/approvals?status=decided', api, lang);
    try {
      await until(() => rowIds(m).length > 0);
      t.deepEqual(
        [
          inRow(m, 'APB-0099', 'row-decided-by'),
          inRow(m, 'APR-0098', 'row-decided-by'),
        ],
        [approved, rejected],
        `${lang}: an approve row and a reject row name the decision and who made it`
      );
      if (lang === 'en') {
        const options = allNodes(m.one('decided-filter')!)
          .filter((n) => n.tag === 'option')
          .map((n) => `${n.props.value}=${flat(n)}`);
        t.deepEqual(
          options,
          [
            'decided=All decided',
            'approved=Approved',
            'posted=Posted',
            'partly-posted=Partly posted',
            'unused=Not used',
            'stale=Changed since request',
            'out-of-date=Out of date',
            'unverifiable=Needs a new request',
            'asked-again=Asked again',
            'lapsed=Lapsed',
            'superseded=Superseded',
            'rejected=Rejected',
            'invalid=INVALID',
            'self-approved=Self-approved',
          ],
          'the filter offers each word a decided row’s badge can show, as the badge says it, then Self-approved'
        );
      }
    } finally {
      m.unmount();
    }
  }
});

test('task 70: loading, the error and Try again, each tab’s empty words; ga1: 25 a page, the page in the address, past the end shows the last page', async (t) => {
  // Loading: skeleton rows, no stale rows.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  const slow = fakeApi({
    inbox: async (q) => {
      await held;
      return {
        count: 0,
        total: 0,
        waitingCount: 0,
        offset: 0,
        limit: q.limit,
        requests: [],
      };
    },
  });
  const loading = await mountInbox('/approvals', slow.api);
  try {
    t.deepEqual(
      [loading.byTest('loading').length, rowIds(loading).length],
      [1, 0],
      'loading: skeleton rows, no rows'
    );
    release();
    await until(() => loading.byTest('empty').length > 0);
    t.deepEqual(
      [
        flat(loading.one('empty')).startsWith('You’re all caught up.'),
        String(
          allNodes(loading.one('to-decided')!).find((n) => n.props.href)?.props
            .href ?? loading.one('to-decided')?.props.href
        ),
        loading.one('review-oldest'),
      ],
      [true, '/approvals?status=decided', null],
      'nothing waits: "You’re all caught up." and a link to Decided; no Review the oldest'
    );
  } finally {
    loading.unmount();
  }

  const none = fakeApi({ waiting: [], decided: [] });
  const decidedEmpty = await mountInbox('/approvals?status=decided', none.api);
  const filteredEmpty = await mountInbox(
    '/approvals?status=rejected',
    none.api
  );
  try {
    await until(
      () =>
        decidedEmpty.byTest('empty').length > 0 &&
        filteredEmpty.byTest('empty').length > 0
    );
    t.deepEqual(
      [flat(decidedEmpty.one('empty')), flat(filteredEmpty.one('empty'))],
      ['Nothing has been decided yet.', 'Nothing decided matches this filter.'],
      'Decided empty, and Decided filtered empty: their own words'
    );
  } finally {
    decidedEmpty.unmount();
    filteredEmpty.unmount();
  }

  // The error, then Try again.
  let fail = true;
  const flaky = fakeApi();
  const listInbox = flaky.api.listInbox;
  flaky.api.listInbox = async (tk: string, q: Query) => {
    if (fail) throw new ApiError(0, 'NETWORK', 'offline');
    return listInbox(tk, q);
  };
  const err = await mountInbox('/approvals', flaky.api);
  try {
    // Task ga1: the failure is StateBlock's, with its Try again.
    await until(() => failedBlock(err).length > 0);
    const shown = flat(failedBlock(err)[0]);
    fail = false;
    await err.click('state-retry');
    await until(() => rowIds(err).length > 0);
    t.deepEqual(
      [
        // Task gp2: the block's hidden line ("Didn't load") comes first.
        shown.includes(
          'Couldn’t load the approvals. Nothing was decided or posted.'
        ),
        rowIds(err).length,
        failedBlock(err).length,
      ],
      [true, 3, 0],
      'the error says nothing was decided or posted; Try again loads the rows'
    );
  } finally {
    err.unmount();
  }

  // Task ga1 (lead Q1, Product/UX ga1 4): 150 decided, 25 a page.
  const many = Array.from({ length: 150 }, (_, i) =>
    single({
      id: `APR-${String(2000 - i).padStart(4, '0')}`,
      name: `SINV-${2000 - i}`,
      status: 'approved',
      effectiveStatus: 'posted',
      requestedAt: '2026-05-01T00:00:00.000Z',
      snapshot: { name: `SINV-${2000 - i}` },
      overview: overview({ kind: 'invoice' }),
    })
  );
  const paged = fakeApi({ decided: many });
  const pg = await mountInbox('/approvals?status=decided', paged.api);
  try {
    await until(() => rowIds(pg).length > 0);
    const first = [rowIds(pg).length, rowIds(pg)[0], pg.text('pager-count')];
    await pg.push('/approvals?status=decided&page=2');
    await until(() => rowIds(pg)[0] === 'APR-1975');
    const second = [rowIds(pg).length, pg.text('pager-count')];
    // An old link past the end (6 pages): the last page, in the address.
    await pg.push('/approvals?status=decided&page=9');
    await until(() => rowIds(pg)[0] === 'APR-1875');
    t.deepEqual(
      [
        ...first,
        ...second,
        pg.route().query.page,
        rowIds(pg).length,
        paged.asked.filter((q) => q.limit === 25).map((q) => q.offset),
      ],
      [
        25,
        'APR-2000',
        '150 requests decided · Showing 1–25',
        25,
        '150 requests decided · Showing 26–50',
        '6',
        25,
        [0, 25, 200, 125],
      ],
      'pages of 25 by ?page= (offset 25 for page 2); the count says the whole; a page past the end goes to the last page with rows'
    );
  } finally {
    pg.unmount();
  }
});

test('task 70: the API client asks the server for the inbox and the waiting count', async (t) => {
  const urls: string[] = [];
  const client = createApi('/', (async (url: string) => {
    urls.push(url);
    return {
      ok: true,
      json: async () => ({
        success: true,
        count: 0,
        total: 4,
        waitingCount: 4,
        offset: 0,
        limit: 0,
        requests: [],
      }),
    };
  }) as unknown as typeof fetch) as Any;
  // Any: on a master without them, the file still compiles and this fails.
  const count = await client.waitingCount?.('synthetic-token');
  await client.listInbox?.('synthetic-token', {
    waiting: false,
    order: 'desc',
    status: 'unused',
    action: 'cancel',
    limit: 100,
    offset: 200,
  });
  t.deepEqual(
    [count, urls],
    [
      4,
      [
        '/api/approvals?kind=all&waiting=1&limit=0',
        '/api/approvals?kind=all&waiting=0&order=desc&status=unused&action=cancel&limit=100&offset=200',
      ],
    ],
    'the count from waiting=1&limit=0; the list with its tab, filter, action and page'
  );
});

test('task 70: the count words: every type, every language, every plural form', (t) => {
  const forms: Record<string, string[]> = {
    en: ['one', 'other'],
    vi: ['other'],
    pl: ['one', 'few', 'many', 'other'],
  };
  // Loaded here, not at the top: the file then runs (and fails) on a
  // master without lib/inbox.ts (task 70's fail-before).
  let COUNTED_TYPES: readonly string[] = [];
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    COUNTED_TYPES = require('../src/lib/inbox').COUNTED_TYPES;
  } catch (e) {
    t.fail(`lib/inbox.ts: ${String(e)}`);
  }
  t.ok(COUNTED_TYPES.length >= 13, 'the counted types are listed');
  const missing: string[] = [];
  for (const lang of Object.keys(forms))
    for (const type of COUNTED_TYPES)
      for (const f of forms[lang]) {
        const v = TABLES[lang as Lang][`inbox.n.${type}.${f}`];
        if (!v || !v.includes('{count}'))
          missing.push(`${lang} inbox.n.${type}.${f}`);
      }
  t.deepEqual(missing, [], 'each form there, each with its {count}');
  t.deepEqual(
    (['en', 'vi', 'pl'] as Lang[]).flatMap((l) =>
      (
        [
          ['inbox.approvedBy', / \{name\}$/],
          ['inbox.rejectedBy', / \{name\}$/],
          // v3: a Delegate's words name no one (its id isn't a name).
          ['inbox.approvedByDelegate', /^[^{}]+$/],
          ['inbox.rejectedByDelegate', /^[^{}]+$/],
          ['inbox.askedAt', / \{when\}$/],
          // #84: the time first, its zone's words after (the row keeps each whole).
          ['time.zoned', /^\{time\} \S/],
        ] as [string, RegExp][]
      )
        .filter(([k, end]) => !end.test(TABLES[l][k] ?? ''))
        .map(([k]) => `${l} ${k}`)
    ),
    [],
    'the decider’s and the time asked’s words end with " {name}" / " {when}" in every language (the value is one piece after them)'
  );
  t.deepEqual(
    [
      translateCount('en', 'inbox.n.SalesInvoice', 1),
      translateCount('en', 'inbox.n.JournalEntry', 2),
      translateCount('vi', 'inbox.n.SalesInvoice', 5),
      translateCount('pl', 'inbox.n.SalesInvoice', 1),
      translateCount('pl', 'inbox.n.SalesInvoice', 3),
      translateCount('pl', 'inbox.n.SalesInvoice', 5),
      translateCount('pl', 'inbox.n.SalesInvoice', 22),
      translate('pl', 'inbox.partiesMore', {
        first: 'Blue Door Café',
        count: 4,
      }),
    ],
    [
      '1 sales invoice',
      '2 journal entries',
      '5 hóa đơn bán hàng',
      '1 faktura sprzedaży',
      '3 faktury sprzedaży',
      '5 faktur sprzedaży',
      '22 faktury sprzedaży',
      'Blue Door Café i jeszcze 4',
    ],
    'English, Vietnamese and Polish counts read right'
  );
  t.end();
});

for (const lang of ['vi', 'pl'] as const) {
  test(`task 70 ${lang}: the inbox in its own words`, async (t) => {
    const { api } = fakeApi();
    const m = await mountInbox('/approvals', api, lang);
    try {
      await until(() => rowIds(m).length > 0);
      t.deepEqual(
        [
          inRow(m, 'APB-0101', 'row-what'),
          flat(m.one('review-oldest')),
          flat(m.byTest('tabs')[0]).includes(
            translate(lang, 'inbox.tab.waitingCount', { count: 3 })
          ),
          flat(
            allNodes(rowOf(m, 'APB-0101')!).find(
              (n) => n.props['data-test'] === 'row-note'
            )
          ).startsWith(translate(lang, 'inbox.agentNote')),
        ],
        [
          translateCount(lang, 'inbox.n.SalesInvoice', 5),
          translate(lang, 'inbox.reviewOldest'),
          true,
          true,
        ],
        `${lang}: what, the primary action, the tab and the note, in its words`
      );
    } finally {
      m.unmount();
    }
  });
}

test('task 70 (#84): the time asked in two pieces, the time then the zone’s words, together as when() says it', (t) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fmt =
    require('../src/lib/format') as typeof import('../src/lib/format');
  const AT = '2026-12-07T07:05:00.000Z';
  const got: unknown[] = [];
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    useSession(lang);
    sharedSession!.session.companyView = {
      timeZone: 'Asia/Ho_Chi_Minh',
      timeZoneSource: 'set',
    } as Any;
    const p = fmt.whenParts(AT);
    got.push([
      lang,
      p.time === fmt.whenBare(AT),
      `${p.time} ${p.zone}` === fmt.when(AT),
      p.zone.length > 0 && !p.zone.includes(p.time),
    ]);
  }
  useSession('en');
  t.deepEqual(
    got,
    [
      ['en', true, true, true],
      ['vi', true, true, true],
      ['pl', true, true, true],
    ],
    'en, vi, pl: whenBare’s time, then the zone’s words; joined by a space they are when()'
  );
  t.deepEqual(
    [fmt.whenParts(null), fmt.whenParts('not a time')],
    [
      { time: '', zone: '' },
      { time: 'not a time', zone: '' },
    ],
    'no time: nothing; not a time: as when() gives it, one piece'
  );
  t.end();
});

test('task 70 v2 (S3 4, S4s): a till closing with no sales, waiting badges, a changed single, the drafter once, the link’s name, the error’s words, the age', async (t) => {
  const jeType = {
    schemaName: 'JournalEntry',
    isReturn: false,
    paymentType: null,
    count: 1,
    total: '100.00',
    currency: 'USD',
  };
  const waiting = [
    batch({
      id: 'APB-0201',
      requestedAt: '2026-06-01T02:00:00.000Z',
      draftedBy: 'Lan Pham',
      overview: {
        kind: 'tillSession',
        documents: 1,
        byType: [jeType],
        total: { amount: '0.00', currency: 'USD' },
        dateRange: { from: '2026-06-01', to: '2026-06-01' },
      },
    }),
    single({
      id: 'APR-0202',
      name: 'SINV-1010',
      requestedAt: '2026-06-02T02:00:00.000Z',
      effectiveStatus: 'stale',
      snapshot: { name: 'SINV-1010', date: '2026-06-02' },
      overview: overview({
        kind: 'invoice',
        byType: [salesType(1, '10.00')],
        total: { amount: '10.00', currency: 'USD' },
        parties: { first: 'Green Fig', more: 0 },
      }),
    }),
    single({
      id: 'APR-0203',
      name: 'SINV-1011',
      requestedAt: '2026-06-03T02:00:00.000Z',
      draftedBy: 'Lan Pham',
      requestReason: 'Drafted in the approval UI by Lan Pham: office chairs',
      snapshot: { name: 'SINV-1011', date: '2026-06-03' },
      overview: overview({
        kind: 'invoice',
        byType: [salesType(1, '20.00')],
        total: { amount: '20.00', currency: 'USD' },
        parties: { first: 'Green Fig', more: 0 },
      }),
    }),
  ];
  const { api } = fakeApi({ waiting });
  const m = await mountInbox('/approvals', api);
  try {
    await until(() => rowIds(m).length === 3);
    t.deepEqual(
      [inRow(m, 'APB-0201', 'row-what'), inRow(m, 'APB-0201', 'row-total')],
      ['Till closing · 1 journal entry (100.00 USD)', ''],
      'S3 4: a till closing with no sales: each type’s own total, no "0.00" takings'
    );
    const badges = (id: string) =>
      allNodes(rowOf(m, id)!)
        .filter((n) => n.props['data-status'] !== undefined)
        .map((n) => String(n.props['data-status']));
    t.deepEqual(
      [badges('APB-0201'), badges('APR-0202'), badges('APR-0203')],
      [[], ['stale'], []],
      'S4: a waiting row’s badge only when it says more than Pending'
    );
    t.ok(
      inRow(m, 'APR-0202', 'row-not-current').includes(
        'Approving will be refused'
      ),
      'S4: a changed single gets the refusal line a changed batch has'
    );
    t.deepEqual(
      [
        inRow(m, 'APR-0203', 'row-drafted-in-ui'),
        inRow(m, 'APR-0203', 'row-note'),
        inRow(m, 'APB-0201', 'row-drafted-in-ui'),
      ],
      [
        '· Lan Pham, drafted in the UI',
        'office chairs',
        '· Lan Pham, at the till',
      ],
      'S4: an owner’s draft names the drafter once; an owner’s till closing is "at the till"'
    );
    const link = allNodes(rowOf(m, 'APR-0203')!).find(
      (n) => n.props['aria-labelledby'] !== undefined
    );
    t.equal(
      String(link?.props['aria-labelledby']),
      'inbox-row-APR-0203-what inbox-row-APR-0203-total inbox-row-APR-0203-who',
      'S4: the row’s link is named by what, the total and who'
    );
  } finally {
    m.unmount();
  }

  const down = fakeApi();
  down.api.listInbox = async () => {
    throw new ApiError(503, 'UNAVAILABLE', 'The server is busy.');
  };
  const e = await mountInbox('/approvals', down.api);
  try {
    await until(() => failedBlock(e).length > 0);
    const words = flat(failedBlock(e)[0]);
    t.ok(
      words.includes('The server is busy.') && !words.includes('UNAVAILABLE'),
      'S4: the error’s words without its code'
    );
  } finally {
    e.unmount();
  }

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { daysAgo } =
    require('../src/lib/format') as typeof import('../src/lib/format');
  t.deepEqual(
    [
      daysAgo('2026-06-01T02:00:00.000Z', new Date('2026-06-03T02:00:00.000Z')),
      daysAgo('2026-06-03T01:00:00.000Z', new Date('2026-06-03T02:00:00.000Z')),
      daysAgo('2026-06-03', new Date('2026-06-05T02:00:00.000Z')),
      translateCount('en', 'inbox.daysAgo', 2),
      translateCount('pl', 'inbox.daysAgo', 5),
    ],
    [2, null, null, '2 days ago', '5 dni temu'],
    'S4: the age in days before today (none today or for a calendar date), in words'
  );
});

test('task 70 v2 (verifier v1 note 4): the empty Waiting link keeps the action; ga1: a new filter or tab starts at page 1, Refresh keeps the page', async (t) => {
  const many = Array.from({ length: 60 }, (_, i) =>
    single({
      id: `APR-${String(500 - i).padStart(4, '0')}`,
      name: `SINV-${2000 + i}`,
      status: 'rejected',
      effectiveStatus: 'rejected',
      requestedAt: '2026-05-01T02:00:00.000Z',
      snapshot: { name: `SINV-${2000 + i}`, date: '2026-05-01' },
      overview: overview({ kind: 'invoice' }),
    })
  );
  const paged = fakeApi({ decided: many });
  const m = await mountInbox('/approvals?status=decided&page=2', paged.api);
  try {
    await until(() => rowIds(m)[0] === 'APR-0475');
    await m.click('refresh');
    await until(() => rowIds(m).length === 25);
    const refreshed = [m.route().query.page, rowIds(m)[0]];
    const h = m.one('action-filter')?.props.onChange;
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function') f({ target: { value: 'cancel' } });
    await until(() => m.route().query.action === 'cancel');
    t.deepEqual(
      [...refreshed, m.route().query.page ?? null],
      ['2', 'APR-0475', null],
      'Refresh keeps page 2; a new action filter drops the page (page 1)'
    );
  } finally {
    m.unmount();
  }
  const none = fakeApi({ waiting: [], decided: [] });
  const e = await mountInbox('/approvals?action=cancel', none.api);
  try {
    await until(() => e.byTest('empty').length > 0);
    t.equal(
      String(
        allNodes(e.one('to-decided')!).find((n) => n.props.href)?.props.href ??
          e.one('to-decided')?.props.href
      ),
      '/approvals?status=decided&action=cancel',
      'the link to Decided keeps the action filter'
    );
  } finally {
    e.unmount();
  }
});

test('task 70 v3 (Product/UX on v2: S3 1, S3 2, S4s): Back to the same page (ga1: in the address) and the place, the New panel on a tap outside, the words', async (t) => {
  const g = globalThis as Any;
  const savedWindow = g.window;
  const savedDocument = g.document;
  const scrolled: number[][] = [];
  g.window = {
    history: { state: {} },
    scrollY: 1234,
    scrollTo: (x: number, y: number) => scrolled.push([x, y]),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    localStorage: savedWindow?.localStorage,
  };
  const many = Array.from({ length: 130 }, (_, i) =>
    single({
      id: `APR-${String(900 - i).padStart(4, '0')}`,
      name: `SINV-${3000 + i}`,
      status: 'rejected',
      effectiveStatus: 'rejected',
      requestedAt: '2026-05-01T02:00:00.000Z',
      snapshot: { name: `SINV-${3000 + i}`, date: '2026-05-01' },
      overview: overview({ kind: 'invoice' }),
    })
  );
  try {
    const first = fakeApi({ decided: many });
    const m = await mountInbox('/approvals?status=decided&page=3', first.api);
    try {
      await until(() => rowIds(m).length === 25);
      // The request opens: the route is the request's before the list goes.
      await m.push('/a/APR-0850');
    } finally {
      m.unmount();
    }
    g.window.history.state = { forward: '/a/APR-0850' };
    const back = fakeApi({ decided: many });
    const b = await mountInbox('/approvals?status=decided&page=3', back.api);
    try {
      await until(() => rowIds(b).length === 25);
      t.deepEqual(
        [back.asked.find((q) => q.limit !== 1), rowIds(b)[0], scrolled.at(-1)],
        [
          { waiting: false, order: 'desc', limit: 25, offset: 50 },
          'APR-0850',
          [0, 1234],
        ],
        'S3 1 (ga1): Back to the list asks for the same page (3, offset 50) and goes back to the place'
      );
    } finally {
      b.unmount();
    }
    g.window.history.state = {};
    scrolled.length = 0;
    const fresh = fakeApi({ decided: many });
    const f = await mountInbox('/approvals?status=decided', fresh.api);
    try {
      await until(() => rowIds(f).length === 25);
      t.deepEqual(
        [fresh.asked.find((q) => q.limit !== 1)?.offset, scrolled],
        [0, []],
        'a visit that isn’t Back starts at page 1, at the top'
      );
    } finally {
      f.unmount();
    }

    // S3 2: a pointerdown outside the open New panel closes it.
    let handler: Any = null;
    g.document = {
      addEventListener: (type: string, h: (e: Any) => void) => {
        if (type === 'pointerdown') handler = h;
      },
      removeEventListener: (type: string) => {
        if (type === 'pointerdown') handler = null;
      },
      querySelector: () => ({ contains: (n: Any) => n?.inside === true }),
    };
    const { api } = fakeApi();
    const n = await mountInbox('/approvals', api);
    try {
      await until(() => rowIds(n).length > 0);
      const expanded = () =>
        String(n.one('new-toggle')?.props['aria-expanded']);
      await n.click('new-toggle');
      await settle(2);
      const opened = expanded();
      handler?.({ target: { inside: true } });
      await settle(2);
      const afterInside = expanded();
      handler?.({ target: { inside: false } });
      await settle(2);
      t.deepEqual(
        [opened, afterInside, expanded(), handler],
        ['true', 'true', 'false', null],
        'S3 2: a tap inside keeps the New panel open; a tap outside closes it and stops listening'
      );
    } finally {
      n.unmount();
    }
  } finally {
    g.window = savedWindow;
    g.document = savedDocument;
  }

  // S4s: the age after the time; an Asked again row names the new request;
  // a changed single's words; pl's menu word.
  const asked = single({
    id: 'APR-0301',
    name: 'SINV-1301',
    status: 'approved',
    effectiveStatus: 'stale',
    askedAgainAs: 'APR-0314',
    requestedAt: '2026-05-01T02:00:00.000Z',
    snapshot: { name: 'SINV-1301', date: '2026-05-01' },
    decision: {
      decision: 'approve',
      approverId: 'Lan Sample',
      approverKind: 'human',
      reason: 'ok',
      decidedAt: '2026-05-01T03:00:00.000Z',
      signatureValid: true,
    },
    overview: overview({ kind: 'invoice' }),
  });
  const changed = single({
    id: 'APR-0302',
    name: 'SINV-1302',
    effectiveStatus: 'stale',
    requestedAt: '2026-05-02T02:00:00.000Z',
    snapshot: { name: 'SINV-1302', date: '2026-05-02' },
    overview: overview({ kind: 'invoice' }),
  });
  for (const lang of ['en', 'pl'] as Lang[]) {
    const w = fakeApi({ waiting: [changed], decided: [asked] });
    const d = await mountInbox('/approvals?status=decided', w.api, lang);
    try {
      await until(() => rowIds(d).length > 0);
      const line = inRow(d, 'APR-0301', 'row-asked');
      t.ok(
        /^\S+ .*\d{2}:\d{2} \(.+\) · \d+ \S+/.test(line) &&
          line.endsWith(inRow(d, 'APR-0301', 'row-age')),
        `${lang}: the age after the time (${line})`
      );
      // ui r185 (the bookkeeper's v0.4.16 check): the space before the
      // zone is the end of the time's own text node, not a node of its
      // own, which the accessibility tree dropped ("06:54(Ho Chi Minh)").
      const row = rowOf(d, 'APR-0301');
      const at = row
        ? allNodes(row).find((n) => n.props['data-test'] === 'row-asked-at')
        : undefined;
      const texts = at ? allNodes(at).filter((n) => n.kind === 'text') : [];
      t.deepEqual(
        [texts.length, /\d{2}:\d{2} $/.test(texts[0]?.text ?? '')],
        [1, true],
        `${lang}: the time's one text ends in the space before the zone`
      );
      if (lang === 'en')
        t.equal(
          inRow(d, 'APR-0301', 'row-replaced'),
          'asked again as APR-0314',
          'an Asked again row names the new request'
        );
      if (lang === 'pl')
        t.equal(
          flat(d.one('new-toggle')),
          'Utwórz',
          'pl: the menu is "Utwórz"'
        );
    } finally {
      d.unmount();
    }
  }
  const w = fakeApi({ waiting: [changed], decided: [] });
  const c = await mountInbox('/approvals', w.api);
  try {
    await until(() => rowIds(c).length > 0);
    t.equal(
      inRow(c, 'APR-0302', 'row-not-current'),
      '⚠ This document changed since the request. Approving will be refused; ask the agent to request again.',
      'a changed single: "This document changed since the request."'
    );
  } finally {
    c.unmount();
  }
});

/* ui r167 (core r126; Product/UX r166 S3 and the list gap) */
const R167_STALE = {
  code: 'CLOSING_ENTRY_STALE',
  since:
    'since it was drafted, entries in the year 2025-01-01 – 2025-12-31 were posted or cancelled',
};
for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui r167 (${lang}): the list: a single close out of date says so and reads “Out of date”, not “changed”; a batch only out of date too; one with a changed document stays “Changed since request”`, async (t) => {
    const T = (k: string, p?: Any) => translate(lang, k, p);
    const ov = overview({
      kind: 'journal',
      byType: [],
      total: { amount: '300000.00', currency: 'USD' },
      parties: { first: null, more: 0 },
    });
    const closeItem = {
      schemaName: 'JournalEntry',
      name: 'JV-1010',
      status: 'close out of date',
      closingStale: R167_STALE,
    };
    const waiting = [
      single({
        id: 'APR-0701',
        schemaName: 'JournalEntry',
        name: 'JV-1012',
        effectiveStatus: 'stale',
        current: true,
        postsDifferently: null,
        closingStale: R167_STALE,
        requestedAt: '2026-06-01T02:00:00.000Z',
        snapshot: { name: 'JV-1012', date: '2025-12-31' },
        overview: ov,
      }),
      single({
        id: 'APR-0702',
        schemaName: 'JournalEntry',
        name: 'JV-1013',
        effectiveStatus: 'stale',
        current: false,
        closingStale: R167_STALE,
        requestedAt: '2026-06-02T02:00:00.000Z',
        snapshot: { name: 'JV-1013', date: '2025-12-31' },
        overview: ov,
      }),
      batch({
        id: 'APB-0703',
        effectiveStatus: 'stale',
        notCurrent: [closeItem],
        requestedAt: '2026-06-03T02:00:00.000Z',
        overview: {
          documents: 1,
          byType: [],
          total: { amount: '1.00', currency: 'USD' },
        },
      }),
      batch({
        id: 'APB-0704',
        effectiveStatus: 'stale',
        notCurrent: [
          { schemaName: 'SalesInvoice', name: 'SINV-1', status: 'changed' },
          closeItem,
        ],
        requestedAt: '2026-06-04T02:00:00.000Z',
        overview: {
          documents: 2,
          byType: [],
          total: { amount: '1.00', currency: 'USD' },
        },
      }),
    ];
    const { api } = fakeApi({ waiting });
    const m = await mountInbox('/approvals', api, lang);
    try {
      await until(() => rowIds(m).length === 4);
      const badge = (id: string) =>
        allNodes(rowOf(m, id)!)
          .filter((n) => n.props['data-status'] !== undefined)
          .map((n) => `${n.props['data-status']}: ${flat(n)}`);
      t.deepEqual(
        ['APR-0701', 'APR-0702', 'APB-0703', 'APB-0704'].map(badge),
        [
          [`outOfDate: ${T('status.outOfDate')}`],
          [`stale: ${T('status.stale')}`],
          [`outOfDate: ${T('status.outOfDate')}`],
          [`stale: ${T('status.stale')}`],
        ],
        'the badge: “Out of date” only when stale through closes alone'
      );
      t.deepEqual(
        [
          inRow(m, 'APR-0701', 'row-not-current'),
          inRow(m, 'APR-0701', 'row-closes-stale'),
          inRow(m, 'APB-0703', 'row-not-current'),
          inRow(m, 'APB-0703', 'row-closes-stale'),
          inRow(m, 'APB-0704', 'row-closes-stale'),
        ],
        [
          '',
          `⚠ ${T('signedPosting.closingTitle')}`,
          '',
          `⚠ ${T('batch.closesStale', { count: 1 })}`,
          `⚠ ${T('batch.closesStale', { count: 1 })}`,
        ],
        'a single close out of date: the close’s words, not “changed”; batches as r166'
      );
      t.ok(
        inRow(m, 'APR-0702', 'row-not-current').length > 0,
        'a close whose rows changed too: still “changed”'
      );
    } finally {
      m.unmount();
    }
    t.end();
  });
}

test('ui r169 (core r128): the Decided filter “Out of date”: the row’s badge word and the server’s filter word agree on every case, so each filter finds the rows that say it', async (t) => {
  const { inboxRow, DECIDED_FILTERS, filterKey } = await import(
    '../src/lib/inbox'
  );
  const { shownStatusOf } = await import('../../agent-tools/approverHttp');
  const stale = {
    code: 'CLOSING_ENTRY_STALE',
    since: 'since it was drafted, …',
  };
  const ov = overview({ kind: 'journal' });
  const closeItem = {
    schemaName: 'JournalEntry',
    name: 'JV-1010',
    status: 'close out of date',
    closingStale: stale,
  };
  const changedItem = {
    schemaName: 'SalesInvoice',
    name: 'SINV-1',
    status: 'changed',
  };
  const one = single({
    id: 'APR-0801',
    schemaName: 'JournalEntry',
    name: 'JV-1012',
    status: 'approved',
    effectiveStatus: 'stale',
    current: true,
    postsDifferently: null,
    closingStale: stale,
    overview: ov,
  });
  const rows: Any[] = [
    one,
    { ...one, current: false },
    { ...one, postsDifferently: { account: 'Sales' } },
    { ...one, pricingDrift: ['a price'] },
    { ...one, closingStale: undefined },
    { ...one, askedAgainAs: 'APR-0002' },
    batch({
      id: 'APB-0802',
      status: 'approved',
      effectiveStatus: 'stale',
      notCurrent: [closeItem],
    }),
    batch({
      id: 'APB-0803',
      status: 'approved',
      effectiveStatus: 'stale',
      notCurrent: [closeItem, changedItem],
    }),
  ];
  // The badge's words are camel-cased keys; the filter's, the server's.
  const asFilter = (w: string) =>
    ((
      { outOfDate: 'out-of-date', askedAgain: 'asked-again' } as Record<
        string,
        string
      >
    )[w] ?? w);
  t.deepEqual(
    rows.map((r) => asFilter(inboxRow(r).shown)),
    rows.map((r) => shownStatusOf(r)),
    'the page’s word is the server’s, case by case'
  );
  t.deepEqual(
    rows.map((r) => shownStatusOf(r)),
    [
      'out-of-date',
      'stale',
      'stale',
      'stale',
      'stale',
      'asked-again',
      'out-of-date',
      'stale',
    ],
    'out of date only through a close'
  );
  const i = DECIDED_FILTERS.indexOf('out-of-date' as never);
  t.deepEqual(
    [DECIDED_FILTERS[i - 1], filterKey('out-of-date' as never)],
    ['stale', 'status.outOfDate'],
    'a filter next to “Changed since request”, in the badge’s words'
  );
  t.end();
});

test('ac1 (#245): a payment with a write-off: the row says what was received first, its link too', async (t) => {
  const payment = {
    paymentType: 'Receive',
    moved: '971.00',
    writtenOff: '29.00',
    settled: '1000.00',
  };
  const row = (id: string, more: Record<string, unknown>) =>
    single({
      id,
      schemaName: 'Payment',
      name: `PAY-${id}`,
      requestedAt: '2026-06-02T02:00:00.000Z',
      snapshot: { name: `PAY-${id}`, paymentType: 'Receive' },
      overview: overview({
        kind: 'payment',
        total: { amount: '1000.00', currency: 'USD' },
        parties: { first: 'Green Fig', more: 0 },
        ...more,
      }),
    });
  const { api } = fakeApi({
    waiting: [row('0301', { payment }), row('0302', {})],
  });
  const m = await mountInbox('/approvals', api);
  await waitFor(() => m.byTest('row-total').length === 2);
  t.deepEqual(
    m.byTest('row-total').map(flat),
    [
      '971.00 USD received · 29.00 written off · 1,000.00 settled',
      '1,000.00 USD',
    ],
    'with a write-off; without one, as before'
  );
  const id = String(m.byTest('row-total')[0].props.id);
  t.ok(
    allNodes(m.root).some((n) =>
      String(n.props['aria-labelledby'] ?? '')
        .split(' ')
        .includes(id)
    ),
    'the row’s link is named by it'
  );
  m.unmount();
  t.end();
});

test('task 70: put the session back', (t) => {
  if (sharedSession && savedSession)
    Object.assign(sharedSession.session, savedSession);
  if (addedNavigator)
    delete (globalThis as unknown as { navigator?: unknown }).navigator;
  t.end();
});
