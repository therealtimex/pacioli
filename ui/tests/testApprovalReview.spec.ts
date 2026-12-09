/**
 * Task 70b (#70 part 2): reviewing and deciding a request, mounted.
 *
 * 1. One review layout for batch and single pages: the summary, the
 *    documents (number linked, date, party, amount; lines on demand), what
 *    posts, then Verification (closed) holding the hashes and signatures.
 * 2. The decision in a side panel: "Deciding as <name>", the Delegate behind
 *    "Deciding for someone else?", one-tap reasons recorded word for word.
 * 3. After deciding: one status line that updates itself ("Posted 3 of 3"),
 *    then Next: … or "You're all caught up"; no tool names, no status boxes.
 * 4. A payment: What this payment settles (invoice link, owed now, after).
 * 5. A cancel: a danger panel, the replacement beside it, a destructive
 *    Approve the cancellation and a safe Keep the invoice.
 * 6. Ledger lines once; a till batch "as recorded at the till".
 *
 * Synthetic data only (rule 9): made-up parties, ids and figures.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
// The real modules other specs mock, listed in this spec's own mocks: the
// pages mounted here first bind them (a batch's opened documents load
// SourceViewer and lib/download; ApprovalDetail lib/focusHeading). Bound to
// the shared mock object, a later spec's recorder still reaches them
// (sfc.ts page mocks).
import * as agentAccess from '../src/lib/agentAccess';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');

const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
async function until(ok: () => boolean) {
  for (let i = 0; i < 60 && !ok(); i++) await settle(2);
}

let sharedSession: typeof import('../src/lib/session') | null = null;
function useSession(lang: Lang = 'en') {
  if (!sharedSession) {
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    sharedSession =
      require('../src/lib/session') as typeof import('../src/lib/session');
  }
  Object.assign(sharedSession.session, {
    role: 'approver',
    name: 'Lan Sample',
    cashier: null,
    lang,
    companyView: null,
    company: { id: 'sample', name: 'Sample Roasters', currency: 'USD' },
  });
  Object.assign(sharedSession.session.decider, {
    kind: 'human',
    delegateId: '',
    authority: '',
  });
}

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

const sinv = (name: string, party: string, total: string) => ({
  schemaName: 'SalesInvoice',
  name,
  date: '2026-06-02',
  party,
  currency: 'USD',
  grandTotal: total,
  account: 'Debtors',
  items: [
    { item: 'Coffee beans (sample)', quantity: 1, rate: total, amount: total },
  ],
});
const pay = {
  schemaName: 'Payment',
  name: 'PAY-2001',
  date: '2026-06-03',
  party: 'Green Fig',
  paymentType: 'Receive',
  amount: '200.00',
  account: 'Debtors',
  paymentAccount: 'Cash',
  for: [
    {
      referenceType: 'SalesInvoice',
      referenceName: 'SINV-2001',
      amount: '200.00',
    },
  ],
};
const SETTLES = [
  {
    schemaName: 'SalesInvoice',
    name: 'SINV-2001',
    party: 'Green Fig',
    date: '2026-06-01',
    grandTotal: '500.00',
    currency: 'USD',
    status: 'Submitted',
    paymentPosted: false,
    outstandingNow: '500.00',
    thisPayment: '200.00',
    outstandingAfter: '300.00',
    overpayment: null,
  },
];

function batch(o: Record<string, unknown> = {}): Any {
  return {
    id: 'APB-0201',
    kind: 'batch',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    batchHash: 'b'.repeat(64),
    integrity: { ok: true },
    documents: 3,
    posted: 0,
    summary: {
      bySchema: { SalesInvoice: 2, Payment: 1 },
      dateRange: { from: '2026-06-02', to: '2026-06-03' },
      accounts: [
        { account: 'Debtors', debit: '450.00', credit: '200.00' },
        { account: 'Sales', debit: '0.00', credit: '450.00' },
        { account: 'Cash', debit: '200.00', credit: '0.00' },
      ],
      totals: { debit: '650.00', credit: '650.00' },
      balanced: true,
      unbalanced: [],
      partial: [],
    },
    overview: overview({
      documents: 3,
      byType: [],
      total: { amount: '650.00', currency: 'USD' },
      parties: { first: 'Blue Door Café', more: 1 },
      dateRange: { from: '2026-06-02', to: '2026-06-03' },
    }),
    requestedBy: 'sample-agent',
    requestReason: 'June sales and a payment (sample)',
    requestedAt: '2026-06-03T02:00:00.000Z',
    draftedBy: null,
    selfApproved: false,
    decision: null,
    lapsed: null,
    submitRefusals: [],
    notCurrent: [],
    items: [
      {
        position: 1,
        schemaName: 'SalesInvoice',
        name: 'SINV-2002',
        date: '2026-06-02',
        party: 'Blue Door Café',
        total: '250.00',
        currency: 'USD',
        isReturn: false,
        contentHash: 'c'.repeat(64),
        posted: null,
        snapshot: sinv('SINV-2002', 'Blue Door Café', '250.00'),
      },
      {
        position: 2,
        schemaName: 'SalesInvoice',
        name: 'SINV-2003',
        date: '2026-06-02',
        party: 'Green Fig',
        total: '200.00',
        currency: 'USD',
        isReturn: false,
        contentHash: 'd'.repeat(64),
        posted: null,
        snapshot: sinv('SINV-2003', 'Green Fig', '200.00'),
      },
      {
        position: 3,
        schemaName: 'Payment',
        name: 'PAY-2001',
        date: '2026-06-03',
        party: 'Green Fig',
        total: '200.00',
        currency: 'USD',
        isReturn: false,
        contentHash: 'e'.repeat(64),
        posted: null,
        settles: SETTLES,
        snapshot: pay,
      },
    ],
    ...o,
  };
}

function single(o: Record<string, unknown> = {}): Any {
  return {
    id: 'APR-0301',
    kind: 'single',
    schemaName: 'JournalEntry',
    name: 'JV-3001',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    current: true,
    snapshotValid: true,
    contentHash: 'f'.repeat(64),
    currentContentHash: 'f'.repeat(64),
    documentStatus: 'Draft',
    requestedBy: 'sample-agent',
    requestReason: 'Rent for June (sample)',
    requestedAt: '2026-06-04T02:00:00.000Z',
    draftedBy: null,
    selfApproved: false,
    decision: null,
    posted: null,
    lapsed: null,
    submitRefusals: [],
    imbalance: null,
    snapshot: {
      schemaName: 'JournalEntry',
      name: 'JV-3001',
      date: '2026-06-04',
      accounts: [
        { account: 'Rent', debit: '900.00', credit: '0.00' },
        { account: 'Cash', debit: '0.00', credit: '900.00' },
      ],
    },
    posting: [
      { account: 'Rent', party: null, debit: '900.00', credit: '0.00' },
      { account: 'Cash', party: null, debit: '0.00', credit: '900.00' },
    ],
    postingChecked: true,
    postsDifferently: null,
    overview: overview({
      kind: 'journal',
      total: { amount: '900.00', currency: 'USD' },
      dateRange: { from: '2026-06-04', to: '2026-06-04' },
    }),
    ...o,
  };
}

const paymentSingle = () =>
  single({
    id: 'APR-0302',
    schemaName: 'Payment',
    name: 'PAY-2001',
    snapshot: pay,
    posting: [
      { account: 'Cash', party: null, debit: '200.00', credit: '0.00' },
      {
        account: 'Debtors',
        party: 'Green Fig',
        debit: '0.00',
        credit: '200.00',
      },
    ],
    settles: SETTLES,
  });

const cancelSingle = () =>
  single({
    id: 'APR-0303',
    schemaName: 'SalesInvoice',
    name: 'SINV-1012',
    action: 'cancel',
    documentStatus: 'Submitted',
    snapshot: {
      action: 'cancel',
      document: sinv('SINV-1012', 'Blue Door Café', '310.00'),
    },
    posting: null,
    cancels: {
      schemaName: 'SalesInvoice',
      name: 'SINV-1012',
      isReturn: false,
      date: '2026-06-02',
      party: 'Blue Door Café',
      total: '310.00',
      currency: 'USD',
    },
    replacement: {
      schemaName: 'SalesInvoice',
      name: 'SINV-1013',
      status: 'Submitted',
      isReturn: false,
      date: '2026-06-02',
      party: 'Blue Door Café',
      total: '301.00',
      currency: 'USD',
    },
  });

/** An inbox row for Next (the inbox's shape). */
const NEXT_ROW = {
  ...single({
    id: 'APR-0401',
    schemaName: 'SalesInvoice',
    name: 'SINV-4001',
    snapshot: sinv('SINV-4001', 'Green Fig', '75.00'),
  }),
  overview: overview({
    kind: 'invoice',
    byType: [
      {
        schemaName: 'SalesInvoice',
        isReturn: false,
        paymentType: null,
        count: 1,
        total: '75.00',
        currency: 'USD',
      },
    ],
    total: { amount: '75.00', currency: 'USD' },
    parties: { first: 'Green Fig', more: 0 },
  }),
};

function fakeApi(opts: {
  batch?: () => Any;
  approval?: () => Any;
  waiting?: Any[];
  decide?: (id: string, body: Any) => void;
}) {
  const decided: Any[] = [];
  const inboxAsked: Any[] = [];
  const api = {
    getBatch: async () => ({ batch: opts.batch!() }),
    getBatchItems: async () => ({ batch: opts.batch!() }),
    getApproval: async () => ({ approval: opts.approval!() }),
    approvalSettings: async () => ({
      settings: {
        requireSecondApprover: false,
        purchaseOrderApprovalAbove: null,
      },
    }),
    view: async () => ({ rows: [], actions: [] }),
    decide: async (_tk: string, id: string, body: Any) => {
      decided.push(body);
      opts.decide?.(id, body);
      return { replayed: false };
    },
    listInbox: async (_tk: string, q: Any) => {
      inboxAsked.push(q);
      const rows = opts.waiting ?? [];
      return {
        count: rows.length,
        total: rows.length,
        waitingCount: rows.length,
        offset: 0,
        limit: q.limit,
        requests: rows,
      };
    },
    waitingCount: async () => (opts.waiting ?? []).length,
  };
  return { api, decided, inboxAsked };
}

async function mount(file: string, id: string, api: object, lang: Lang = 'en') {
  useSession(lang);
  return mountPage(path.join(pages, file), {
    route: `/a/${id}`,
    props: { id },
    mocks: {
      'lib/useApi': {
        api,
        token: () => 'synthetic-token',
        handleError: (e: unknown) =>
          e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
      },
      'lib/build': { checkBuild: async () => false },
      'lib/download': { ...download },
      'lib/focusHeading': { ...focusHeading },
      'lib/agentAccess': { ...agentAccess },
    },
  });
}
type Page = Awaited<ReturnType<typeof mount>>;

function type(m: Page, test: string, value: string) {
  const box = m.byTest(test)[0];
  for (const key of ['onInput', 'onUpdate:modelValue']) {
    const h = box?.props[key];
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function')
        (f as (x: unknown) => unknown)(
          key === 'onInput' ? { target: { value } } : value
        );
  }
}
/** The page's text outside the Verification disclosure. */
function outsideVerification(m: Page): string {
  const v = m.one('verification');
  const inside = new Set(v ? allNodes(v) : []);
  return allNodes(m.root)
    .filter((n) => !inside.has(n) && n.kind === 'text')
    .map((n) => n.text)
    .join(' ')
    .replace(/\s+/g, ' ');
}
const within = (outer: TestNode | null, test: string) =>
  outer ? allNodes(outer).filter((n) => n.props['data-test'] === test) : [];
const linkTo = (n: TestNode | undefined) => {
  if (!n) return '';
  const a = [n, ...allNodes(n)].find((x) => x.props.href);
  return String(a?.props.href ?? '');
};

test('70b item 1: a batch reads summary, documents, what posts, then Verification (closed); one layout with the single page', async (t) => {
  const { api } = fakeApi({ batch: () => batch() });
  const m = await mount('BatchDetail.vue', 'APB-0201', api);
  try {
    await until(() => m.byTest('review-doc').length > 0);
    t.ok(m.one('review-layout'), 'the review layout');
    t.ok(
      m.before('review-summary', 'review-documents') &&
        m.before('review-documents', 'review-posts') &&
        m.before('review-posts', 'verification'),
      'summary, then documents, then what posts, then Verification'
    );
    t.ok(
      within(m.one('review-aside'), 'decide').length === 1 &&
        within(m.one('review-main'), 'decide').length === 0,
      'the decision sits in the side panel, not in the main column'
    );
    const v = m.one('verification');
    t.deepEqual(
      [v?.tag, Boolean(v?.props.open)],
      ['details', false],
      'Verification is a disclosure, closed when everything matches'
    );
    t.ok(
      within(v, 'batch-hash').length === 1 &&
        within(v, 'item-hash').length === 3 &&
        !outsideVerification(m).includes('b'.repeat(16)) &&
        !outsideVerification(m).includes('c'.repeat(16)),
      'the batch hash and the item hashes are inside Verification only'
    );
    const rows = m.byTest('review-doc');
    const cell = (r: TestNode, test: string) => flat(within(r, test)[0]);
    t.deepEqual(
      rows.map((r) => [
        cell(r, 'doc-number'),
        cell(r, 'doc-date'),
        cell(r, 'doc-party'),
        cell(r, 'doc-amount'),
      ]),
      [
        ['SINV-2002', '2026-06-02', 'Blue Door Café', '250.00 USD'],
        ['SINV-2003', '2026-06-02', 'Green Fig', '200.00 USD'],
        ['PAY-2001', '2026-06-03', 'Green Fig', '200.00 USD'],
      ],
      'each document: its number, date, party and amount, shown without opening it'
    );
    t.deepEqual(
      rows.map((r) => linkTo(within(r, 'doc-number')[0])),
      [
        '/doc/SalesInvoice/SINV-2002',
        '/doc/SalesInvoice/SINV-2003',
        '/doc/Payment/PAY-2001',
      ],
      'every document number links to its page'
    );
    t.equal(m.byTest('document').length, 0, 'lines on demand: closed at first');
    await m.click('show-every-line');
    t.equal(m.byTest('document').length, 3, 'Show every line opens them all');
    t.notOk(
      /submit_batch|submit_document|request_batch_approval/.test(
        outsideVerification(m)
      ),
      'no tool names in the main flow'
    );
  } finally {
    m.unmount();
  }
  const s = await mount(
    'ApprovalDetail.vue',
    'APR-0301',
    fakeApi({ approval: () => single() }).api
  );
  try {
    await until(() => Boolean(s.one('review-layout')));
    t.ok(
      s.one('review-layout') &&
        s.before('review-summary', 'review-documents') &&
        s.before('review-documents', 'review-posts') &&
        s.before('review-posts', 'verification'),
      'the single page has the same layout and order'
    );
    t.ok(
      within(s.one('verification'), 'content-hash').length === 1 &&
        !outsideVerification(s).includes('f'.repeat(16)),
      'the single page’s hash is inside Verification only'
    );
    t.deepEqual(
      [
        flat(within(s.one('review-doc'), 'doc-number')[0]),
        linkTo(within(s.one('review-doc'), 'doc-number')[0]),
      ],
      ['JV-3001', '/doc/JournalEntry/JV-3001'],
      'its document is a row too, its number linked'
    );
  } finally {
    s.unmount();
  }
  t.end();
});

test('70b item 1: Verification opens itself when something doesn’t match', async (t) => {
  const { api } = fakeApi({
    batch: () => batch({ integrity: { ok: false, problem: 'hash differs' } }),
  });
  const m = await mount('BatchDetail.vue', 'APB-0201', api);
  try {
    await until(() => Boolean(m.one('verification')));
    t.equal(
      Boolean(m.one('verification')?.props.open),
      true,
      'open on a mismatch'
    );
  } finally {
    m.unmount();
  }
  t.end();
});

test('70b item 2: Deciding as <name>; the Delegate behind "Deciding for someone else?"', async (t) => {
  const { api } = fakeApi({ batch: () => batch() });
  const m = await mount('BatchDetail.vue', 'APB-0201', api);
  try {
    await until(() => Boolean(m.one('decide')));
    t.equal(
      m.text('deciding-as'),
      'Deciding as Lan Sample',
      'the decider by name'
    );
    t.deepEqual(
      [m.byTest('as-delegate').length, m.byTest('delegate-id').length],
      [0, 0],
      'no Human/Delegate radio and no Delegate fields at first'
    );
    await m.click('deciding-for-other');
    await m.click('as-delegate').catch(() => undefined);
    t.ok(m.byTest('as-delegate').length === 1, 'the Delegate choice, revealed');
  } finally {
    m.unmount();
  }
  t.end();
});

test('70b item 2: deciderName() is the one place the name comes from', async (t) => {
  useSession();
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const decider = require('../src/lib/decider') as {
    deciderName: () => string;
  };
  t.equal(decider.deciderName(), 'Lan Sample', 'the sign-in’s name');
  sharedSession!.session.name = 'Mai Sample';
  t.equal(decider.deciderName(), 'Mai Sample', 'follows the session');
  t.end();
});

test('70b items 2–3: a one-tap reason, recorded word for word; then one status line, updating itself, and Next', async (t) => {
  let state: 'pending' | 'approved' | 'posted' = 'pending';
  const decision = {
    decision: 'approve',
    approverId: 'Lan Sample',
    approverKind: 'human',
    reason: 'Checked against the source documents',
    decidedAt: '2026-06-04T09:52:00.000Z',
    signatureValid: true,
  };
  const current = () =>
    state === 'pending'
      ? batch()
      : batch({
          status: 'approved',
          effectiveStatus: state === 'posted' ? 'posted' : 'partly-posted',
          posted: state === 'posted' ? 3 : 2,
          decision,
        });
  const { api, decided } = fakeApi({
    batch: current,
    waiting: [NEXT_ROW],
    decide: () => (state = 'approved'),
  });
  const m = await mount('BatchDetail.vue', 'APB-0201', api);
  try {
    await until(() => m.byTest('quick-reason').length > 0);
    t.deepEqual(
      m.byTest('quick-reason').map((n) => flat(n)),
      ['Checked against the source documents', 'Matches the bank statement'],
      'one-tap reasons for approving'
    );
    await m.click('quick-reason');
    await m.click('approve');
    await until(() => m.byTest('confirm-send').length > 0);
    await m.click('confirm-send');
    await until(() => Boolean(m.one('decision-status')));
    t.deepEqual(
      decided.map((d) => [d.approverKind, d.approverId, d.reason]),
      [['human', 'Lan Sample', 'Checked against the source documents']],
      'the tapped reason is recorded word for word, as the signed-in person'
    );
    t.ok(
      /^Approved by you at .+ · Posted 2 of 3$/.test(m.text('decision-status')),
      `one status line: ${m.text('decision-status')}`
    );
    t.deepEqual(
      ['notice', 'posting', 'posting-check', 'already'].map(
        (x) => m.byTest(x).length
      ),
      [0, 0, 0, 0],
      'no Recorded box, no posting box, no Check again, no Already decided'
    );
    t.notOk(
      /submit_batch|\(Human\)/.test(outsideVerification(m)),
      'no tool name, no "(Human)"'
    );
    await until(() => Boolean(m.one('next-request')));
    t.deepEqual(
      [m.text('next-request'), linkTo(m.one('next-request') ?? undefined)],
      ['Next: Sales invoice SINV-4001 · 75.00 USD', '/a/APR-0401'],
      'Next: the oldest other waiting request, with its total'
    );
    state = 'posted';
    for (
      let i = 0;
      i < 80 && !m.text('decision-status').includes('3 of 3');
      i++
    )
      await new Promise((r) => setTimeout(r, 100));
    t.ok(
      m.text('decision-status').endsWith('Posted 3 of 3'),
      'the line updates itself to Posted 3 of 3'
    );
  } finally {
    m.unmount();
  }
  t.end();
});

test('70b item 3: nothing else waiting: "You’re all caught up"', async (t) => {
  const decided = single({
    status: 'rejected',
    effectiveStatus: 'rejected',
    decision: {
      decision: 'reject',
      approverId: 'Lan Sample',
      approverKind: 'human',
      reason: 'Wrong month (sample)',
      decidedAt: '2026-06-04T09:52:00.000Z',
      signatureValid: true,
    },
  });
  const { api } = fakeApi({ approval: () => decided, waiting: [] });
  const m = await mount('ApprovalDetail.vue', 'APR-0301', api);
  try {
    await until(() => Boolean(m.one('caught-up')));
    t.equal(m.text('caught-up'), 'You’re all caught up', 'caught up');
    t.ok(
      m.text('decision-status').startsWith('Rejected by you at'),
      'the status line for a rejection'
    );
    t.equal(m.byTest('decide').length, 0, 'no decision panel once decided');
  } finally {
    m.unmount();
  }
  t.end();
});

test('70b item 2: Reject still needs a typed reason (a one-tap approve reason is not one)', async (t) => {
  const { api, decided } = fakeApi({ approval: () => single() });
  const m = await mount('ApprovalDetail.vue', 'APR-0301', api);
  try {
    await until(() => m.byTest('quick-reason').length > 0);
    await m.click('quick-reason');
    await m.click('reject');
    t.deepEqual(
      [m.byTest('confirm-send').length, m.where('data-field', 'reason').length],
      [0, 1],
      'no confirmation; the reason field asks for a reason'
    );
    type(m, 'reason', 'Wrong month (sample)');
    await settle();
    await m.click('reject');
    await until(() => m.byTest('confirm-send').length > 0);
    await m.click('confirm-send');
    await until(() => decided.length > 0);
    t.equal(
      decided[0]?.reason,
      'Wrong month (sample)',
      'a typed reason rejects'
    );
  } finally {
    m.unmount();
  }
  t.end();
});

test('70b item 4: a payment says what it settles: the invoice, owed now, owed after', async (t) => {
  const { api } = fakeApi({ approval: () => paymentSingle() });
  const m = await mount('ApprovalDetail.vue', 'APR-0302', api);
  try {
    await until(() => Boolean(m.one('payment-settles')));
    const card = m.one('payment-settles');
    t.ok(flat(card).startsWith('What this payment settles'), 'its heading');
    const row = within(card, 'settles-row')[0];
    t.deepEqual(
      [
        linkTo(within(row, 'settles-invoice')[0]),
        flat(within(row, 'settles-now')[0]),
        flat(within(row, 'settles-this')[0]),
        flat(within(row, 'settles-after')[0]),
      ],
      ['/doc/SalesInvoice/SINV-2001', '500.00 USD', '200.00 USD', '300.00 USD'],
      'the invoice linked, owed now, this payment, owed after'
    );
  } finally {
    m.unmount();
  }
  const { api: bapi } = fakeApi({ batch: () => batch() });
  const b = await mount('BatchDetail.vue', 'APB-0201', bapi);
  try {
    await until(() => b.byTest('review-doc').length > 0);
    t.equal(
      b.byTest('payment-settles').length,
      1,
      'a batch’s payment says what it settles too'
    );
  } finally {
    b.unmount();
  }
  t.end();
});

test('70b item 5: a cancel: the danger panel, the replacement beside it, Approve the cancellation and Keep the invoice', async (t) => {
  const { api, decided } = fakeApi({ approval: () => cancelSingle() });
  const m = await mount('ApprovalDetail.vue', 'APR-0303', api);
  try {
    await until(() => Boolean(m.one('cancel-danger')));
    t.equal(
      m.text('cancel-danger').startsWith('Approving cancels SINV-1012'),
      true,
      'the danger panel names what is cancelled'
    );
    const cmp = m.one('cancel-compare');
    t.deepEqual(
      [
        linkTo(within(cmp, 'compare-cancelled')[0]),
        linkTo(within(cmp, 'compare-replacement')[0]),
        flat(within(cmp, 'compare-cancelled-total')[0]),
        flat(within(cmp, 'compare-replacement-total')[0]),
      ],
      [
        '/doc/SalesInvoice/SINV-1012',
        '/doc/SalesInvoice/SINV-1013',
        '310.00 USD',
        '301.00 USD',
      ],
      'the cancelled invoice and its replacement, side by side, linked'
    );
    const approve = m.one('approve');
    const keep = m.one('reject');
    t.deepEqual(
      [
        flat(approve),
        approve?.props['data-variant'],
        flat(keep),
        keep?.props['data-variant'],
      ],
      [
        'Approve the cancellation',
        'destructive',
        'Keep the invoice',
        'outline',
      ],
      'a destructive Approve the cancellation, a safe Keep the invoice'
    );
    t.equal(
      m.text('quick-reason-keep'),
      'Keep the invoice: it shouldn’t be cancelled',
      'a one-tap reason for keeping it (lead)'
    );
    await m.click('quick-reason-keep');
    await m.click('reject');
    await until(() => m.byTest('confirm-send').length > 0);
    await m.click('confirm-send');
    await until(() => decided.length > 0);
    t.deepEqual(
      [decided[0]?.decision, decided[0]?.reason],
      ['reject', 'Keep the invoice: it shouldn’t be cancelled'],
      'Keep the invoice rejects the request, its reason word for word'
    );
  } finally {
    m.unmount();
  }
  t.end();
});

test('70b item 6: ledger lines once ("What posts to the ledger"); a till batch "as recorded at the till"', async (t) => {
  const { api } = fakeApi({ approval: () => single() });
  const m = await mount('ApprovalDetail.vue', 'APR-0301', api);
  try {
    await until(() => Boolean(m.one('signed-posting')));
    t.deepEqual(
      [m.byTest('lines').length, m.byTest('signed-posting-line').length],
      [0, 2],
      'the lines once, as signed'
    );
    t.ok(
      flat(m.one('review-posts')).startsWith('What posts to the ledger'),
      'under "What posts to the ledger"'
    );
  } finally {
    m.unmount();
  }
  const { api: tapi } = fakeApi({
    batch: () =>
      batch({ requestedBy: 'till:cashier-1', draftedBy: 'Mai Sample' }),
  });
  const b = await mount('BatchDetail.vue', 'APB-0201', tapi);
  try {
    await until(() => b.byTest('review-doc').length > 0);
    const words = flat(b.root);
    t.ok(
      words.includes('as recorded at the till') &&
        !words.includes('when the agent asked'),
      'a till batch: as recorded at the till'
    );
  } finally {
    b.unmount();
  }
  t.end();
});

test('70b: the new words in en, vi and pl', (t) => {
  const keys = [
    'review.verification',
    'review.documents',
    'review.posts',
    'review.showEveryLine',
    'decide.decidingAs',
    'decide.forSomeoneElse',
    'decide.quick.checked',
    'decide.quick.bank',
    'decide.quick.keep',
    'decide.approveCancel',
    'decide.keepInvoice',
    'after.approvedByYou',
    'after.rejectedByYou',
    'after.next',
    'after.caughtUp',
    'settles.title',
    'cancel.danger',
    'batch.actionTill',
  ];
  for (const lang of ['en', 'vi', 'pl'] as Lang[])
    for (const k of keys) {
      const w = translate(lang, k);
      t.ok(w && w !== k, `${lang} ${k}`);
    }
  t.end();
});
