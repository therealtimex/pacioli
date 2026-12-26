/**
 * ui r153 (lead handoff team-ab53259687294100569ee415, issue 70, Product/UX's
 * older S3): a decision refused as already decided on another screen.
 * Agent r197's 409 CONFLICT, details.reason ALREADY_DECIDED, said in words:
 * "Already approved by <name> at 07:31 (<zone>), on another screen.
 * Decisions are final." No code, no ISO instant, no "ask the agent" when
 * the same sign-in decided. One button, "Show the decision": the request
 * read again, the decide panel gone, the waiting count read again.
 * Fail-first. Synthetic only (rule 9). The harness is testApprovalReview's.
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
import { translate, translateCount } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { amt } from '../src/lib/format';
import { allNodes, mountPage, settle, textOf, waitFor } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');

const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
async function until(ok: () => boolean) {
  await waitFor(() => ok());
}

let sharedSession: typeof import('../src/lib/session') | null = null;
/** verifier-2 r114 S2-1: what this spec found, taken back at its end. */
let before: GlobalsBefore | null = null;
function useSession(lang: Lang = 'en') {
  if (!sharedSession) {
    before = globalsNow();
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    sharedSession =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = sharedSession.session.lang;
  }
  Object.assign(sharedSession.session, {
    role: 'approver',
    name: 'Lan Sample',
    cashier: null,
    lang,
    companyView: null,
    // ui r155 (verifier-2 r115 S3-1): the company's zone, as the server's
    // replies give it; without one "today" was the process zone's, and
    // 1b's "today" lost a day outside Ho Chi Minh.
    company: {
      id: 'sample',
      name: 'Sample Roasters',
      currency: 'USD',
      timeZone: 'Asia/Ho_Chi_Minh',
    },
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

const cancelSingle = (o: Record<string, unknown> = {}) =>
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
    ...o,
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

async function mount(
  file: string,
  id: string,
  api: object,
  lang: Lang = 'en',
  extra: Record<string, Record<string, unknown>> = {}
) {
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
      ...extra,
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

/** A server where screen A has approved what screen B still shows waiting. */
function twoScreens(o: {
  kind: 'single' | 'batch';
  decision?: 'approved' | 'rejected';
  sameSignIn?: boolean;
  decidedOn?: string | null;
  decidedAt?: string;
}) {
  let decidedOnA = false;
  const decision = o.decision ?? 'approved';
  const by = {
    name: 'Minh Sample',
    approverKind: 'human',
    approverId: 'Minh Sample',
  };
  const done = {
    decision: decision === 'approved' ? 'approve' : 'reject',
    approverId: by.approverId,
    approverKind: 'human',
    reason: 'Checked (sample)',
    decidedAt: o.decidedAt ?? '2026-12-08T00:31:14.873Z',
    signatureValid: true,
  };
  const row = () =>
    !decidedOnA
      ? o.kind === 'batch'
        ? batch()
        : single()
      : (o.kind === 'batch' ? batch : single)({
          status: decision,
          effectiveStatus: decision,
          decision: done,
        });
  const sent: Any[] = [];
  const reads = { request: 0, waiting: 0 };
  const told = { elsewhere: 0 };
  const f = fakeApi({ batch: row, approval: row });
  const api: Any = {
    ...f.api,
    getBatch: async () => (reads.request++, { batch: row() }),
    getApproval: async () => (reads.request++, { approval: row() }),
    waitingCount: async () => (reads.waiting++, 0),
    approvalsChangedElsewhere: () => {
      told.elsewhere++;
    },
    decide: async (_tk: string, id: string, body: Any) => {
      sent.push(body);
      // Screen A decided first: B's decision is refused.
      decidedOnA = true;
      throw new ApiError(
        409,
        'CONFLICT',
        `Approval ${id} was already ${decision} by ${by.name} at ${done.decidedAt}; decisions are final. Ask the agent to request a new approval if the document should be reconsidered.`,
        {
          reason: 'ALREADY_DECIDED',
          approval: id,
          decision,
          status: decision,
          decidedBy: by,
          decidedAt: done.decidedAt,
          ...(o.decidedOn === null
            ? {}
            : { decidedOn: o.decidedOn ?? '2026-12-08T07:31:14' }),
          timeZone: 'Asia/Ho_Chi_Minh',
          sameSignIn: o.sameSignIn ?? true,
        }
      );
    },
  };
  return { api, sent, reads, told };
}

async function rejectOnB(m: Page) {
  await until(() => m.byTest('reject').length > 0);
  type(m, 'reason', 'Wrong month (sample)');
  await settle();
  await m.click('reject');
  await until(() => m.byTest('confirm-send').length > 0);
  // ui r180: before sending, the dialog says the reason it will send.
  if (!m.text('confirm-reason').includes('Wrong month (sample)'))
    throw new Error('ui r180: the confirm dialog lost its reason line');
  await m.click('confirm-send');
  await until(() => m.byTest('confirm-error').length > 0);
}
const RAW =
  /CONFLICT|ALREADY_DECIDED|T\d{2}:\d{2}:\d{2}|\d{2}\.\d{3}Z|ask the agent|Ask the agent/;

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui r153 1a (${lang}): approved on screen A, rejected on screen B: B says who and when, in words; nothing else is sent (issue 70, fail-first)`, async (t) => {
    const s = twoScreens({ kind: 'single' });
    const m = await mount('ApprovalDetail.vue', 'APR-0301', s.api, lang);
    try {
      await rejectOnB(m);
      const zone = translate(lang, 'zone.city.Asia/Ho_Chi_Minh');
      // ui r154 (Product/UX r153 S4-1, S4-3): the same sign-in's own
      // decision is "by you"; the time and zone as the status line writes
      // them (`time.zoned`: vi "07:31 (giờ …)").
      const when = translate(lang, 'time.zoned', {
        time: '07:31',
        zone: zone === 'zone.city.Asia/Ho_Chi_Minh' ? 'Ho Chi Minh' : zone,
      });
      const want = translate(lang, 'decide.already.approvedOnYou', {
        date: '2026-12-08',
        when,
      });
      t.equal(
        m.text('confirm-error'),
        want,
        'the words: by you, the day, 07:31 in the company’s zone; decisions are final'
      );
      t.ok(
        m.text('confirm-error').includes(when) &&
          (lang !== 'vi' || when.includes('(giờ ')) &&
          !m.text('confirm-error').includes('Minh Sample'),
        `as the status line writes the time (${when}); no name for one’s own`
      );
      // ui r154 (Product/UX r153 S4-2): the title no longer asks to confirm.
      const title = allNodes(m.one('confirm') ?? m.root)
        .filter((n) => n.tag === 'h2')
        .map((n) => flat(n))
        .join(' ');
      t.equal(
        title,
        translate(lang, 'decide.already.title'),
        `the title says it is decided: ${title}`
      );
      t.notOk(
        RAW.test(m.text('confirm-error')),
        'no CONFLICT, no ISO instant, no “ask the agent” (the same sign-in decided)'
      );
      t.deepEqual(
        [
          m.byTest('confirm-send').length,
          m.byTest('confirm-cancel').length,
          m.byTest('show-decision').length,
        ],
        [0, 0, 1],
        'one button: Show the decision (no Yes, reject left)'
      );
      t.equal(
        m.byTest('confirm-reason').length,
        0,
        'ui r180: no “your reason” line: it was never sent'
      );
      t.equal(
        m.text('show-decision'),
        translate(lang, 'decide.already.show'),
        'its words'
      );
      t.equal(s.sent.length, 1, 'B sent its one decision, nothing more');
      const before = s.reads.request;
      await m.click('show-decision');
      await until(() => Boolean(m.one('decision-status')));
      t.ok(s.reads.request > before, 'the request read again');
      t.deepEqual(
        [
          m.byTest('decide').length,
          m.byTest('confirm').filter((n) => n.props.open).length,
          s.told.elsewhere,
        ],
        [0, 0, 1],
        'the decide panel gone, the dialog closed; the shell told to read the waiting count again'
      );
      t.equal(s.sent.length, 1, 'still nothing else sent');
    } finally {
      m.unmount();
    }
    t.end();
  });
}

test('ui r153 1b: a batch the same; today’s decision without its date; someone else’s decision adds “ask the agent”', async (t) => {
  const s = twoScreens({
    kind: 'batch',
    decision: 'rejected',
    sameSignIn: false,
    decidedOn: null,
    decidedAt: new Date().toISOString(),
  });
  const m = await mount('BatchDetail.vue', 'APB-0201', s.api);
  try {
    await until(() => m.byTest('approve').length > 0);
    await m.click('quick-reason');
    await m.click('approve');
    await until(() => m.byTest('confirm-send').length > 0);
    await m.click('confirm-send');
    await until(() => m.byTest('confirm-error').length > 0);
    const text = m.text('confirm-error');
    t.ok(
      text.startsWith('Already rejected by Minh Sample at ') &&
        !/ on \d{4}-/.test(text),
      `today: the time without the day: ${text}`
    );
    t.ok(
      text.endsWith(translate('en', 'decide.already.askAgent')),
      'someone else decided: ask the agent for a new approval'
    );
    t.deepEqual(
      [m.byTest('show-decision').length, s.sent.length],
      [1, 1],
      'one button; one decision sent'
    );
  } finally {
    m.unmount();
  }
  t.end();
});

test('ui r153 1c: the lib: only a 409 ALREADY_DECIDED; the wall clock as the server gives it, else the instant in the zone', async (t) => {
  const ad = await import('../src/lib/alreadyDecided');
  const e = (status: number, d: Any) =>
    new ApiError(status, 'CONFLICT', 'x', d);
  t.equal(
    ad.alreadyDecidedOf(e(409, { reason: 'OTHER' }), 'UTC'),
    null,
    'another conflict: not this'
  );
  t.equal(
    ad.alreadyDecidedOf(
      e(409, {
        reason: 'STALE_DRAFT',
        decision: 'approved',
        decidedBy: { name: 'An' },
      }),
      'UTC'
    ),
    null,
    'another 409 reason, even one naming a decision: not this'
  );
  t.equal(
    ad.alreadyDecidedOf(
      e(422, { reason: 'ALREADY_DECIDED', decision: 'approved' }),
      'UTC'
    ),
    null,
    'not a 409: not this'
  );
  t.equal(ad.alreadyDecidedOf(new Error('x'), 'UTC'), null, 'not an ApiError');
  const a = ad.alreadyDecidedOf(
    e(409, {
      reason: 'ALREADY_DECIDED',
      status: 'rejected',
      decidedBy: { name: 'An' },
      decidedAt: '2026-12-08T23:30:00Z',
    }),
    'Asia/Ho_Chi_Minh'
  );
  t.deepEqual(
    a && [a.decision, a.name, a.date, a.time, a.zone, a.sameSignIn],
    ['rejected', 'An', '2026-12-09', '06:30', 'Asia/Ho_Chi_Minh', false],
    'no decidedOn: the instant read in the company’s zone (the next day there); status for an older server'
  );
  // verifier-2 r114 S4-2: the reply's zone, not the session's.
  const la = (d: Any) =>
    ad.alreadyDecidedOf(
      e(409, {
        reason: 'ALREADY_DECIDED',
        decision: 'approved',
        decidedBy: { name: 'An' },
        timeZone: 'America/Los_Angeles',
        ...d,
      }),
      'Asia/Ho_Chi_Minh'
    );
  t.deepEqual(
    [
      la({ decidedAt: '2026-12-08T00:31:00Z' }),
      la({ decidedOn: '2026-12-07T16:31:00' }),
    ].map((x) => x && [x.zone, x.date, x.time]),
    [
      ['America/Los_Angeles', '2026-12-07', '16:31'],
      ['America/Los_Angeles', '2026-12-07', '16:31'],
    ],
    'the server’s timeZone over the session’s: its zone named, the instant read in it'
  );
  const { createApi } = await import('../src/lib/api');
  const api = createApi('', async () => new Response('{}'));
  let told = 0;
  const stop = api.onApprovalsChanged(() => told++);
  api.approvalsChangedElsewhere();
  stop();
  api.approvalsChangedElsewhere();
  t.equal(
    told,
    1,
    'approvalsChangedElsewhere tells the listeners (the shell’s waiting count)'
  );
  t.end();
});

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui r153 6 (${lang}): a Circular 58 book whose kept days skip Circular 132 ones says why, under the group’s line (Product/UX r150b S3, tools r150b; fail-first)`, async (t) => {
    const s = await import('../gallery/sample/accountingBooks');
    useSession(lang);
    const tt132 = {
      days: [{ fromDate: '2026-11-01', toDate: '2026-11-30' }],
      note: {
        en: 'No Circular 58 book holds 2026-11-01 – 2026-11-30: that fiscal year is still on Circular 132 (sample).',
        vi: 'Không sổ nào theo Thông tư 58 ghi 2026-11-01 – 2026-11-30: năm tài chính đó vẫn theo Thông tư 132 (mẫu).',
        pl: 'Żadna księga okólnika 58 nie obejmuje 2026-11-01 – 2026-11-30: ten rok obrotowy jest jeszcze na okólniku 132 (próbka).',
      },
    };
    const kept = {
      local: 'Sổ ghi từ 2026-12-01 (nhóm 1).',
      en: 'Kept from 2026-12-01 (group 1).',
    };
    const book = {
      ...s.S2B_DNSN_TT132,
      micro: {
        spans: [
          {
            fromDate: '2026-12-01',
            toDate: '2026-12-31',
            groups: [1],
            regime: 'TT58' as const,
            regimeNote: null,
          },
        ],
        note: kept,
        tt132,
      },
    };
    const page = await mountPage(
      path.join(__dirname, '../src/components/AccountingBookSheet.vue'),
      {
        props: { book },
        mocks: {
          'lib/useApi': {
            api: {},
            token: () => 'synthetic-token',
            handleError: String,
          },
          'lib/build': { checkBuild: async () => false },
        },
      }
    );
    try {
      await settle(4);
      t.deepEqual(
        page.byTest('book-micro-note').map((n) => flat(n)),
        [lang === 'vi' ? kept.local : kept.en, tt132.note[lang]],
        'the group’s line, then why the Circular 132 days are left out, in the reader’s language'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });
}

// verifier-2 r114 S2-1: the language too (the last loop is pl), so the
// next file in the process reads its own; the takeBack all specs share.
test('ui r164 (the r162 as-built follow-up): a business-rule refusal of a decision reads as its sentence, without its code; another code keeps it', async (t) => {
  const at = async (code: string) => {
    const s = twoScreens({ kind: 'single' });
    s.api.decide = async () => {
      throw new ApiError(
        400,
        code,
        'Journal Entry JV-1007 is dated 2025-06-30, in the partnership’s closed year to 2025-12-31 (sample).',
        {}
      );
    };
    const m = await mount('ApprovalDetail.vue', 'APR-0301', s.api, 'en');
    try {
      await rejectOnB(m);
      return m.text('confirm-error');
    } finally {
      m.unmount();
    }
  };
  const sentence =
    'Journal Entry JV-1007 is dated 2025-06-30, in the partnership’s closed year to 2025-12-31 (sample).';
  t.deepEqual(
    [await at('BUSINESS_RULE_VIOLATION'), await at('VALIDATION_ERROR')],
    [
      translate('en', 'decide.refused', { message: sentence }),
      translate('en', 'decide.refused', {
        message: `VALIDATION_ERROR: ${sentence}`,
      }),
    ],
    'BUSINESS_RULE_VIOLATION: the sentence alone; another code as before'
  );
  t.end();
});

/* ui r166 (core r125/r125b, #118; Product/UX words-r125, words-r166, r125 S2) */
const SINCE =
  'since it was drafted, entries in the year 2025-01-01 – 2025-12-31 were posted or cancelled, and Sales for the year now comes to 300,350.00, but the close moves 300,000.00 from it';
const STALE = { code: 'CLOSING_ENTRY_STALE', since: SINCE };
const SINCE_SENTENCE = `S${SINCE.slice(1)}.`;
const POSTING = {
  posting: [
    { account: 'Sales', party: null, debit: '300000.00', credit: '0.00' },
    {
      account: 'Retained Earnings',
      party: null,
      debit: '0.00',
      credit: '300000.00',
    },
  ],
  postsDifferently: null,
  postingChecked: true,
};
const flatText = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

test('ui r166 1: the lib: a stale close is its own state, never “same”; Approve withheld while pending; in a batch, not “changed” but its own count', async (t) => {
  const v = await import('../src/lib/view');
  const a = single({ ...POSTING, name: 'JV-1012' });
  const stale = { ...a, effectiveStatus: 'stale', closingStale: STALE };
  t.deepEqual(
    [
      v.signedPostingState(a),
      v.signedPostingState(stale),
      v.approvalApproveBlockers(stale),
      v.approvalApproveBlockers({ ...stale, status: 'approved' }),
    ],
    ['same', 'closing', ['block.closingStale'], []],
    'a stale close: "closing", not "same"; pending: Approve withheld saying why; approved: nothing to approve'
  );
  const closeItem = {
    schemaName: 'JournalEntry',
    name: 'JV-1010',
    status: 'close out of date',
    closingStale: STALE,
  };
  const changedItem = {
    schemaName: 'SalesInvoice',
    name: 'SINV-1',
    status: 'changed',
  };
  const closes = batch({ effectiveStatus: 'stale', notCurrent: [closeItem] });
  const both = batch({
    effectiveStatus: 'stale',
    notCurrent: [changedItem, closeItem],
  });
  t.deepEqual(
    [
      v
        .batchApproveBlockers(closes)
        .filter(
          (b: string) => b.startsWith('block.') && b !== 'block.integrity'
        ),
      v
        .batchApproveBlockers(both)
        .filter((b: string) => b !== 'block.integrity'),
      [v.batchRow(closes).notCurrent, v.batchRow(closes).closesStale],
      [v.batchRow(both).notCurrent, v.batchRow(both).closesStale],
    ],
    [
      ['block.closingStale'],
      ['block.notCurrent', 'block.closingStale'],
      [0, 1],
      [1, 1],
    ],
    'a close out of date isn’t counted as changed; its own blocker and count'
  );
  const d = await import('../src/lib/drift');
  t.equal(
    d.itemStateText('close out of date', (k: string) => translate('en', k)),
    'close out of date',
    'the item state in words (not raw)'
  );
  t.ok(
    translate('vi', 'batch.itemState.closeOutOfDate') !== 'close out of date',
    'vi: its own words'
  );
  t.end();
});

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui r166 2 (${lang}): the approval page: pending, “This close is out of date.”, the server’s clause (English), Reject as the way out, no ✓, Approve withheld; approved, “This close won’t post.”`, async (t) => {
    const T = (k: string, p?: Any) => translate(lang, k, p);
    for (const status of ['pending', 'approved']) {
      const row = single({
        ...POSTING,
        name: 'JV-1012',
        status,
        effectiveStatus: 'stale',
        closingStale: STALE,
        ...(status === 'approved'
          ? {
              decision: {
                decision: 'approve',
                approverId: 'Minh Sample',
                approverKind: 'human',
                reason: 'Checked (sample)',
                decidedAt: '2026-06-04T03:00:00.000Z',
                signatureValid: true,
              },
            }
          : {}),
      });
      const { api } = fakeApi({ approval: () => row });
      const m = await mount('ApprovalDetail.vue', 'APR-0301', api, lang);
      try {
        await waitFor(() => m.byTest('closing-stale').length > 0);
        const box = m.one('closing-stale');
        const approved = status === 'approved';
        t.equal(
          flatText(box),
          [
            T(
              approved
                ? 'signedPosting.closingApprovedTitle'
                : 'signedPosting.closingTitle'
            ),
            SINCE_SENTENCE,
            T(
              approved
                ? 'signedPosting.closingApprovedWayOut'
                : 'signedPosting.closingWayOut'
            ),
          ].join(' '),
          `${status}: title, the clause, the way out`
        );
        t.ok(
          allNodes(box!).some(
            (n) => n.props.lang === 'en' && flatText(n) === SINCE_SENTENCE
          ),
          `${status}: the server’s clause marked English`
        );
        t.notOk(
          m.byTest('signed-posting-same').length ||
            flatText(m.root).includes(T('signedPosting.sameContent')),
          `${status}: never “the draft is unchanged since the request”`
        );
        // ui r185 (Product/UX's v0.4.16 check): nor “Approving posts this
        // draft … exactly as shown”.
        t.deepEqual(
          [
            m.byTest('approving-posts').length,
            flatText(m.root).includes(T('doc.post')),
          ],
          [0, false],
          `${status}: no “${T('doc.post')}”`
        );
        if (!approved)
          t.ok(
            // task os1: the reason is in the page's stop; the panel points
            // to it.
            m.byTest('closing-stale').length === 1 &&
              m.byTest('blockers-above').length === 1,
            'pending: Approve withheld, saying the close is out of date'
          );
      } finally {
        m.unmount();
      }
    }
    // The control: a pending approval that isn't out of date keeps it.
    const plain = single({ ...POSTING, name: 'JV-1013' });
    const { api } = fakeApi({ approval: () => plain });
    const m = await mount('ApprovalDetail.vue', 'APR-0301', api, lang);
    try {
      await waitFor(() => m.byTest('approving-posts').length > 0);
      t.equal(
        flatText(m.one('approving-posts')),
        T('doc.post'),
        'not out of date: the line as before'
      );
    } finally {
      m.unmount();
    }
    // Issue 383: approved, and a later rejection took it back.
    const back = {
      ...single({ ...POSTING, name: 'JV-1013' }),
      status: 'approved',
      effectiveStatus: 'approved',
      overruled: { by: 'APR-0302', why: 'REJECTED_LATER' },
    };
    const taken = await mount(
      'ApprovalDetail.vue',
      'APR-0301',
      fakeApi({ approval: () => back as typeof plain }).api,
      lang
    );
    try {
      await waitFor(() => taken.byTest('review-summary').length > 0);
      t.notOk(
        taken.byTest('approving-posts').length ||
          flatText(taken.root).includes(T('doc.post')),
        'taken back: nothing says that approving posts it'
      );
    } finally {
      taken.unmount();
    }
    t.end();
  });
}

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui r166 3 (${lang}): Approve refused because the close went out of date meanwhile: the server’s sentence (en), else the page’s words around the clause; never “the draft changed after it was approved”`, async (t) => {
    const W3 =
      'Year-end close JV-1012 can’t be posted: ' +
      SINCE +
      '. Nothing was approved. Once APR-0301 is rejected, the agent discards JV-1012 and drafts the close again.';
    const row = single({ ...POSTING, name: 'JV-1012' });
    const { api } = fakeApi({
      approval: () => row,
      decide: () => {
        throw new ApiError(409, 'APPROVAL_STALE', W3, {
          field: 'id',
          approvalId: 'APR-0301',
          closingStale: STALE,
        });
      },
    });
    const m = await mount('ApprovalDetail.vue', 'APR-0301', api, lang);
    try {
      await until(() => m.byTest('approve').length > 0);
      type(m, 'reason', 'Year end checked (sample)');
      await settle();
      await m.click('approve');
      await until(() => m.byTest('confirm-send').length > 0);
      await m.click('confirm-send');
      await until(() => m.byTest('confirm-error').length > 0);
      const T = (k: string) => translate(lang, k);
      t.equal(
        m.text('confirm-error'),
        lang === 'en'
          ? W3
          : [
              T('signedPosting.closingTitle'),
              SINCE_SENTENCE,
              T('signedPosting.closingWayOut'),
            ].join(' '),
        'the close’s words'
      );
      t.notOk(
        m.text('confirm-error').includes(T('own.refused.stale')),
        'not “the draft changed after it was approved”'
      );
    } finally {
      m.unmount();
    }
    t.end();
  });
}

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui r166 4 (${lang}): the batch page: a close out of date in its own box, the clause under it, reject as the way out; changed documents as before, without it`, async (t) => {
    const T = (k: string, p?: Any) => translate(lang, k, p);
    const closeItem = {
      schemaName: 'JournalEntry',
      name: 'JV-1010',
      status: 'close out of date',
      closingStale: STALE,
    };
    const changedItem = {
      schemaName: 'SalesInvoice',
      name: 'SINV-1001',
      status: 'changed',
    };
    for (const notCurrent of [[closeItem], [changedItem, closeItem]]) {
      const row = batch({ effectiveStatus: 'stale', notCurrent });
      const { api } = fakeApi({ batch: () => row });
      const m = await mount('BatchDetail.vue', 'APB-0201', api, lang);
      try {
        await waitFor(() => m.byTest('closes-stale').length > 0);
        const box = m.one('closes-stale');
        t.ok(
          flatText(box).startsWith(T('batch.closesStale', { count: 1 })) &&
            flatText(box).includes(T('batch.itemState.closeOutOfDate')) &&
            flatText(box).endsWith(T('batch.closesStaleWayOut')),
          `${notCurrent.length} not current: the close’s count, state and way out`
        );
        t.ok(
          allNodes(box!).some(
            (n) => n.props.lang === 'en' && flatText(n) === SINCE_SENTENCE
          ),
          'the server’s clause under it, marked English'
        );
        const changed = m.one('not-current');
        t.equal(
          changed
            ? flatText(changed).includes(T('batch.notCurrent', { count: 1 })) &&
                !flatText(changed).includes('JV-1010')
            : null,
          notCurrent.length === 2 ? true : null,
          notCurrent.length === 2
            ? 'the changed document alone under “changed since the request”'
            : 'only a close: no “changed since the request”'
        );
      } finally {
        m.unmount();
      }
    }
    t.end();
  });
}

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui r166 5 (${lang}, core r125c): a batch’s Approve refused for a close out of date: the server’s sentence (en), else the close’s count, clause and way out, then the changed documents`, async (t) => {
    const B =
      'Approval batch APB-0201 can’t be approved. Year-end close JV-1010 can’t be posted: ' +
      SINCE +
      '. Nothing was approved. Once batch APB-0201 is rejected, the agent discards JV-1010 and drafts the close again.';
    const T = (k: string, p?: Any) => translate(lang, k, p);
    for (const withChanged of [false, true]) {
      const notCurrent = [
        ...(withChanged
          ? [
              {
                schemaName: 'SalesInvoice',
                name: 'SINV-1001',
                status: 'changed',
              },
            ]
          : []),
        {
          schemaName: 'JournalEntry',
          name: 'JV-1010',
          status: 'close out of date',
          closingStale: STALE,
        },
      ];
      const row = batch();
      const { api } = fakeApi({
        batch: () => row,
        decide: () => {
          throw new ApiError(409, 'APPROVAL_STALE', B, {
            field: 'id',
            notCurrent,
          });
        },
      });
      const m = await mount('BatchDetail.vue', 'APB-0201', api, lang);
      try {
        await until(() => m.byTest('approve').length > 0);
        type(m, 'reason', 'Year end checked (sample)');
        await settle();
        await m.click('approve');
        await until(() => m.byTest('confirm-send').length > 0);
        await m.click('confirm-send');
        await until(() => m.byTest('confirm-error').length > 0);
        t.equal(
          m.text('confirm-error'),
          lang === 'en'
            ? B
            : [
                T('batch.closesStale', { count: 1 }),
                SINCE_SENTENCE,
                T('batch.closesStaleWayOut'),
                ...(withChanged ? [T('batch.notCurrent', { count: 1 })] : []),
              ].join(' '),
          `${
            withChanged ? 'with a changed document' : 'a close alone'
          }: the close’s words`
        );
        t.notOk(
          m.text('confirm-error').includes(T('own.refused.stale')),
          'not “the draft changed after it was approved”'
        );
      } finally {
        m.unmount();
      }
    }
    t.end();
  });
}

test('ui r167 1: the lib: “Out of date” only when stale through a year-end close alone; Asked again still takes over; a single close’s list count', async (t) => {
  const v = await import('../src/lib/view');
  const { shownStatus } = await import('../src/lib/statusShown');
  const { inboxRow } = await import('../src/lib/inbox');
  const a = single({
    ...POSTING,
    name: 'JV-1012',
    effectiveStatus: 'stale',
    closingStale: STALE,
  });
  t.deepEqual(
    [
      v.approvalOutOfDate(a),
      v.approvalOutOfDate({ ...a, closingStale: undefined }),
      v.approvalOutOfDate({ ...a, current: false }),
      v.approvalOutOfDate({ ...a, postsDifferently: { account: 'Sales' } }),
      v.approvalOutOfDate({ ...a, pricingDrift: ['x'] }),
      v.approvalOutOfDate({ ...a, effectiveStatus: 'pending' }),
    ],
    [true, false, false, false, false, false],
    'a single: the close alone; anything changed besides, not'
  );
  const closeItem = {
    schemaName: 'JournalEntry',
    name: 'JV-1010',
    status: 'close out of date',
    closingStale: STALE,
  };
  const changedItem = {
    schemaName: 'SalesInvoice',
    name: 'SINV-1',
    status: 'changed',
  };
  t.deepEqual(
    [
      v.batchOutOfDate(
        batch({ effectiveStatus: 'stale', notCurrent: [closeItem] })
      ),
      v.batchOutOfDate(
        batch({
          effectiveStatus: 'stale',
          notCurrent: [changedItem, closeItem],
        })
      ),
      v.batchOutOfDate(batch({ effectiveStatus: 'stale', notCurrent: [] })),
    ],
    [true, false, false],
    'a batch: closes alone'
  );
  t.deepEqual(
    [
      shownStatus({
        status: 'pending',
        effectiveStatus: 'stale',
        outOfDate: true,
      }),
      shownStatus({ status: 'pending', effectiveStatus: 'stale' }),
      shownStatus({
        status: 'approved',
        effectiveStatus: 'stale',
        outOfDate: true,
      }),
      shownStatus({
        status: 'pending',
        effectiveStatus: 'stale',
        outOfDate: true,
        askedAgainAs: 'APR-9',
      }),
      shownStatus({
        status: 'rejected',
        effectiveStatus: 'rejected',
        outOfDate: true,
      }),
    ],
    ['outOfDate', 'stale', 'outOfDate', 'askedAgain', 'rejected'],
    'the badge’s word'
  );
  const row = v.approvalRow(a);
  t.deepEqual(
    [
      row.closesStale,
      row.outOfDate,
      v.approvalRow({ ...a, status: 'approved' }).closesStale,
    ],
    [1, true, 0],
    'a pending single close out of date counts on its row; approved, the badge says it'
  );
  t.equal(
    inboxRow({ ...a, overview: { kind: 'journal', postedCount: 0 } } as never)
      .shown,
    'outOfDate',
    'the inbox row’s shown word'
  );
  t.ok(
    ['vi', 'pl'].every(
      (l) =>
        translate(l as Lang, 'status.outOfDate') !==
        translate('en', 'status.outOfDate')
    ),
    'vi, pl: their own words'
  );
  t.end();
});

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui r167 2 (${lang}): the detail pages’ badge: “Out of date” for a close alone, “Changed since request” when more changed`, async (t) => {
    const T = (k: string) => translate(lang, k);
    const badgeOf = (m: Page) =>
      allNodes(m.root)
        .filter((n) => n.props['data-status'] !== undefined)
        .map((n) => `${n.props['data-status']}: ${flatText(n)}`)[0];
    for (const [row, want] of [
      [
        single({
          ...POSTING,
          name: 'JV-1012',
          effectiveStatus: 'stale',
          closingStale: STALE,
        }),
        'outOfDate',
      ],
      [
        single({
          ...POSTING,
          name: 'JV-1012',
          effectiveStatus: 'stale',
          current: false,
          closingStale: STALE,
        }),
        'stale',
      ],
    ] as [Any, string][]) {
      const { api } = fakeApi({ approval: () => row });
      const m = await mount('ApprovalDetail.vue', 'APR-0301', api, lang);
      try {
        await until(() =>
          allNodes(m.root).some((n) => n.props['data-status'] !== undefined)
        );
        t.equal(
          badgeOf(m),
          `${want}: ${T(`status.${want}`)}`,
          `a single: ${want}`
        );
      } finally {
        m.unmount();
      }
    }
    const closeItem = {
      schemaName: 'JournalEntry',
      name: 'JV-1010',
      status: 'close out of date',
      closingStale: STALE,
    };
    const changedItem = {
      schemaName: 'SalesInvoice',
      name: 'SINV-1001',
      status: 'changed',
    };
    for (const [notCurrent, want] of [
      [[closeItem], 'outOfDate'],
      [[changedItem, closeItem], 'stale'],
    ] as [Any[], string][]) {
      const row = batch({ effectiveStatus: 'stale', notCurrent });
      const { api } = fakeApi({ batch: () => row });
      const m = await mount('BatchDetail.vue', 'APB-0201', api, lang);
      try {
        await until(() =>
          allNodes(m.root).some((n) => n.props['data-status'] !== undefined)
        );
        t.equal(
          badgeOf(m),
          `${want}: ${T(`status.${want}`)}`,
          `a batch: ${want}`
        );
      } finally {
        m.unmount();
      }
    }
    t.end();
  });
}

/* ui r168 (core2 r167 facts; Product/UX words-r167, PRODUCTUX-words-r167) */
const VY = { fromDate: '2026-01-01', toDate: '2026-12-31' };
const REV = { number: '5113-05', name: 'Doanh thu dịch vụ (thử nghiệm)' };
const S911 = { number: '911', name: 'Xác định kết quả kinh doanh' };
const S4212 = {
  number: '4212',
  name: 'Lợi nhuận sau thuế chưa phân phối năm nay',
};
const FACTS = {
  a: {
    entry: 'income',
    ...VY,
    accounts: [{ ...REV, now: '1050000', moved: '1000000' }],
  },
  a0: {
    entry: 'income',
    ...VY,
    accounts: [
      {
        number: '515-05',
        name: 'Lãi tỷ giá (thử nghiệm)',
        now: '0',
        moved: '20000',
      },
    ],
  },
  b: {
    entry: 'expense',
    ...VY,
    accounts: [
      {
        number: '635-05',
        name: 'Lỗ tỷ giá (thử nghiệm)',
        now: '-25000',
        moved: '0',
      },
    ],
  },
  c: {
    entry: 'income',
    ...VY,
    accounts: [
      {
        number: '5111',
        name: 'Doanh thu bán hàng hóa',
        now: '30000',
        moved: '0',
      },
      { number: '711', name: 'Thu nhập khác', now: '40000', moved: '0' },
    ],
  },
  profit: {
    entry: 'result',
    ...VY,
    result: { now: '670000', moved: '620000', from: S911, to: S4212 },
  },
  zero: {
    entry: 'result',
    ...VY,
    result: { now: '0', moved: '755000', from: S911, to: S4212 },
  },
  loss: {
    entry: 'result',
    ...VY,
    result: { now: '-100000', moved: '755000', from: S911, to: S4212 },
  },
};
const OPEN = {
  vi: 'Từ khi lập bút toán này, đã có bút toán trong năm 2026-01-01 – 2026-12-31 được ghi sổ hoặc bị hủy, và',
  pl: 'Od przygotowania tego zapisu zaksięgowano lub anulowano zapisy w roku 01.01.2026 – 31.12.2026, a',
};

test('ui r168 1: a Vietnamese close’s reason in vi and pl from its facts: (a), (a′) now 0, (b) not moved and a negative, (c) several, the result at a profit, 0 and a loss', async (t) => {
  const { session } = await import('../src/lib/session');
  const { vnCloseWords } = await import('../src/lib/vnClose');
  const before = session.lang;
  // pl groups thousands with a no-break space: compared as a space.
  const sp = (x: string | undefined) => x?.replace(/[\u00a0\u202f]/g, ' ');
  const lead = (f: unknown) => sp(vnCloseWords(f as never)?.lead);
  try {
    session.lang = 'vi';
    t.deepEqual(
      [
        lead(FACTS.a),
        lead(FACTS.a0),
        lead(FACTS.b),
        lead(FACTS.profit),
        lead(FACTS.zero),
        lead(FACTS.loss),
      ],
      [
        `${OPEN.vi} số phát sinh trong năm của tài khoản 5113-05 Doanh thu dịch vụ (thử nghiệm) nay là 1.050.000, nhưng bút toán này kết chuyển 1.000.000.`,
        `${OPEN.vi} số phát sinh trong năm của tài khoản 515-05 Lãi tỷ giá (thử nghiệm) nay là 0, nhưng bút toán này kết chuyển 20.000.`,
        `${OPEN.vi} tài khoản 635-05 Lỗ tỷ giá (thử nghiệm) hiện có số phát sinh trong năm là 25.000 (bên Có), mà bút toán này không kết chuyển.`,
        `${OPEN.vi} nay kết quả kinh doanh trong năm là lãi 670.000, nhưng bút toán này kết chuyển lãi 620.000 từ 911 Xác định kết quả kinh doanh sang 4212 Lợi nhuận sau thuế chưa phân phối năm nay.`,
        `${OPEN.vi} nay kết quả kinh doanh trong năm là 0, nhưng bút toán này kết chuyển lãi 755.000 từ 911 Xác định kết quả kinh doanh sang 4212 Lợi nhuận sau thuế chưa phân phối năm nay.`,
        `${OPEN.vi} nay kết quả kinh doanh trong năm là lỗ 100.000, nhưng bút toán này kết chuyển lãi 755.000 từ 911 Xác định kết quả kinh doanh sang 4212 Lợi nhuận sau thuế chưa phân phối năm nay.`,
      ],
      'vi: (a), (a′), (b) with the side, the result (“nay kết quả … trong năm là”, Edit 1) at a profit, 0, a loss'
    );
    t.deepEqual(
      vnCloseWords(FACTS.c as never),
      {
        lead: `${OPEN.vi} số liệu trong năm của 2 tài khoản khác với số bút toán này kết chuyển:`,
        lines: [
          '5111 Doanh thu bán hàng hóa: nay 30.000, bút toán kết chuyển 0',
          '711 Thu nhập khác: nay 40.000, bút toán kết chuyển 0',
        ],
        more: null,
      },
      'vi: (c) several, a list'
    );
    session.lang = 'pl';
    t.deepEqual(
      [lead(FACTS.a), lead(FACTS.b), lead(FACTS.profit), lead(FACTS.loss)],
      [
        `${OPEN.pl} konto 5113-05 Doanh thu dịch vụ (thử nghiệm) ma teraz za rok 1 050 000, ale ten zapis przenosi z niego 1 000 000.`,
        `${OPEN.pl} konto 635-05 Lỗ tỷ giá (thử nghiệm) ma teraz za rok 25 000 (po stronie Ma), czego ten zapis nie przenosi.`,
        `${OPEN.pl} wynik roku to teraz zysk 670 000, ale ten zapis przenosi zysk 620 000 z konta 911 Xác định kết quả kinh doanh na konto 4212 Lợi nhuận sau thuế chưa phân phối năm nay.`,
        `${OPEN.pl} wynik roku to teraz strata 100 000, ale ten zapis przenosi zysk 755 000 z konta 911 Xác định kết quả kinh doanh na konto 4212 Lợi nhuận sau thuế chưa phân phối năm nay.`,
      ],
      'pl: (a), (b) with the side, the result at a profit and a loss (nominative after “to teraz”)'
    );
    t.equal(
      lead({
        ...FACTS.loss,
        result: { ...FACTS.loss.result, now: '0', moved: '-100000' },
      })?.includes('przenosi stratę 100 000'),
      true,
      'pl: a loss moved, accusative'
    );
  } finally {
    session.lang = before;
  }
  t.end();
});

test('ui r168 2: a ‘both’ entry: the side from kind; with a negative and no kind, the English clause (null); six accounts: five lines, then “and 1 more” (vi, pl)', async (t) => {
  const { session } = await import('../src/lib/session');
  const { vnCloseWords } = await import('../src/lib/vnClose');
  const before = session.lang;
  const acc = (i: number, now: string, kind?: string) => ({
    number: `6${i}1`,
    name: `Chi phí ${i}`,
    now,
    moved: '0',
    ...(kind ? { kind } : {}),
  });
  const both = (accounts: unknown[]) => ({ entry: 'both', ...VY, accounts });
  try {
    session.lang = 'vi';
    t.equal(
      vnCloseWords(
        both([acc(1, '-5000', 'expense'), acc(2, '-7000', 'income')]) as never
      )?.lines.join(' | '),
      '611 Chi phí 1: nay 5.000 (bên Có), bút toán kết chuyển 0 | 621 Chi phí 2: nay 7.000 (bên Nợ), bút toán kết chuyển 0',
      'with kind: a cost’s unusual side is Có, revenue’s Nợ'
    );
    t.equal(
      vnCloseWords(both([acc(1, '-5000'), acc(2, '7000')]) as never),
      null,
      'a negative with no kind: no guess, the English clause'
    );
    t.ok(
      vnCloseWords(both([acc(1, '5000'), acc(2, '7000')]) as never),
      'no negative, no kind needed'
    );
    const six = both(
      [1, 2, 3, 4, 5, 6].map((i) => acc(i, `${i}000`, 'expense'))
    );
    const w = vnCloseWords(six as never)!;
    t.deepEqual(
      [w.lines.length, w.more],
      [5, 'và 1 tài khoản khác.'],
      'vi: five lines, then “và 1 tài khoản khác.”'
    );
    session.lang = 'pl';
    t.deepEqual(
      [
        vnCloseWords(six as never)!.more,
        vnCloseWords(
          both(
            [1, 2, 3, 4, 5, 6, 7, 8].map((i) => acc(i, '1000', 'expense'))
          ) as never
        )!.more,
        vnCloseWords(
          both(
            [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) =>
              acc(i, '1000', 'expense')
            )
          ) as never
        )!.more,
      ],
      ['i jeszcze 1 konto.', 'i jeszcze 3 konta.', 'i jeszcze 7 kont.'],
      'pl: one, few, many'
    );
  } finally {
    session.lang = before;
  }
  t.end();
});

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui r168 3 (${lang}): the approval page, a Vietnamese close pending and approved: the reason (vi/pl from facts, en the server’s), the way out naming every draft that goes`, async (t) => {
    const T = (k: string, p?: Any) => translate(lang, k, p);
    const VSTALE = { ...STALE, facts: FACTS.a };
    for (const status of ['pending', 'approved']) {
      const row = single({
        ...POSTING,
        name: 'JV-1012',
        status,
        effectiveStatus: 'stale',
        closingStale: VSTALE,
      });
      const { api } = fakeApi({ approval: () => row });
      const m = await mount('ApprovalDetail.vue', 'APR-0301', api, lang);
      try {
        await waitFor(() => m.byTest('closing-stale').length > 0);
        const box = m.one('closing-stale');
        const reason = allNodes(box!).find(
          (n) => n.props['data-test'] === 'closing-reason'
        );
        const approved = status === 'approved';
        t.deepEqual(
          [reason?.props['data-words'], reason?.props.lang ?? null],
          lang === 'en' ? ['server', 'en'] : ['facts', null],
          `${status}: ${
            lang === 'en' ? 'the server’s clause, English' : 'the page’s words'
          }`
        );
        t.ok(
          flatText(box).endsWith(
            T(
              approved
                ? 'signedPosting.closingApprovedWayOutVn'
                : 'signedPosting.closingWayOutVn'
            )
          ),
          `${status}: the Vietnamese way out`
        );
        if (lang !== 'en')
          t.ok(
            flatText(box).includes(OPEN[lang as 'vi' | 'pl']),
            `${status}: the reason in ${lang}`
          );
      } finally {
        m.unmount();
      }
    }
    t.end();
  });
}

for (const lang of ['vi', 'pl'] as Lang[]) {
  test(`ui r168 4 (${lang}): the batch page lists a close’s accounts as a real list; a refused Approve words it too, with the Vietnamese way out; a US close (no facts) keeps the English`, async (t) => {
    const T = (k: string, p?: Any) => translate(lang, k, p);
    const six = {
      entry: 'income',
      ...VY,
      accounts: [1, 2, 3, 4, 5, 6].map((i) => ({
        number: `51${i}`,
        name: `Doanh thu ${i}`,
        now: `${i}000`,
        moved: '0',
      })),
    };
    const row = batch({
      effectiveStatus: 'stale',
      notCurrent: [
        {
          schemaName: 'JournalEntry',
          name: 'JV-1010',
          status: 'close out of date',
          closingStale: { ...STALE, facts: six },
        },
        {
          schemaName: 'JournalEntry',
          name: 'JV-1011',
          status: 'close out of date',
          closingStale: STALE,
        },
      ],
    });
    const { api } = fakeApi({ batch: () => row });
    const m = await mount('BatchDetail.vue', 'APB-0201', api, lang);
    try {
      await waitFor(() => m.byTest('closes-stale').length > 0);
      const reasons = m.byTest('closing-reason');
      t.deepEqual(
        reasons.map((n) => [
          n.tag,
          n.props['data-words'],
          n.props.lang ?? null,
        ]),
        [
          ['div', 'facts', null],
          ['span', 'server', 'en'],
        ],
        'the VN close in the page’s words; the US close’s clause English'
      );
      t.deepEqual(
        [
          allNodes(reasons[0]).filter((n) => n.tag === 'ul').length,
          m.byTest('closing-reason-line').length,
          m.text('closing-reason-more'),
        ],
        [1, 5, translateCount(lang, 'vnClose.more', 1)],
        'a ul of five li, then one more'
      );
    } finally {
      m.unmount();
    }
    const W3 = 'Year-end close JV-1012 can’t be posted: …';
    const one = single({ ...POSTING, name: 'JV-1012' });
    const { api: api2 } = fakeApi({
      approval: () => one,
      decide: () => {
        throw new ApiError(409, 'APPROVAL_STALE', W3, {
          field: 'id',
          approvalId: 'APR-0301',
          closingStale: { ...STALE, facts: FACTS.b },
        });
      },
    });
    const d = await mount('ApprovalDetail.vue', 'APR-0301', api2, lang);
    try {
      await until(() => d.byTest('approve').length > 0);
      type(d, 'reason', 'Year end checked (sample)');
      await settle();
      await d.click('approve');
      await until(() => d.byTest('confirm-send').length > 0);
      await d.click('confirm-send');
      await until(() => d.byTest('confirm-error').length > 0);
      const { session } = await import('../src/lib/session');
      session.lang = lang;
      const { vnCloseWords } = await import('../src/lib/vnClose');
      t.equal(
        d.text('confirm-error'),
        [
          T('signedPosting.closingTitle'),
          vnCloseWords(FACTS.b as never)!.lead,
          T('signedPosting.closingWayOutVn'),
        ]
          .join(' ')
          .replace(/\s+/g, ' '),
        'the refusal: title, the reason in words, the Vietnamese way out'
      );
    } finally {
      d.unmount();
    }
    t.end();
  });
}

/* ui r170 (core2 r170; Product/UX words-r170, PRODUCTUX-words-r170) */
const COST = { number: '6422', name: 'Chi phí quản lý doanh nghiệp' };
const COST_FACTS = {
  entry: 'expense',
  ...VY,
  accounts: [{ ...COST, now: '6000000', moved: '5000000', kind: 'expense' }],
};
const UNIT = [
  { id: 'APR-0001', name: 'JV-1001', entry: 'income' },
  { id: 'APR-0002', name: 'JV-1002', entry: 'expense' },
  { id: 'APR-0003', name: 'JV-1003', entry: 'result' },
  { id: 'APR-0004', name: 'JV-1004', entry: 'yearStart' },
];
const SINCE_COST =
  'since it was drafted, entries in the year 2026-01-01 – 2026-12-31 were posted or cancelled, and 6422 Chi phí quản lý doanh nghiệp for the year now comes to 6,000,000, but the entry moves 5,000,000 from it';
const UNIT_STALE = {
  code: 'CLOSING_ENTRY_STALE',
  since: SINCE_COST,
  facts: COST_FACTS,
  otherEntry: { name: 'JV-1002', entry: 'expense' },
  closeApprovals: UNIT,
};

test('ui r170 1: the other entry named under W1 (vi, pl); r168’s own unchanged but pl “ale”; each entry’s name (W0); lists as the language says them', async (t) => {
  const { session } = await import('../src/lib/session');
  const v = await import('../src/lib/vnClose');
  const before = session.lang;
  const sp = (x: string | undefined) => x?.replace(/[  ]/g, ' ');
  try {
    session.lang = 'vi';
    t.deepEqual(
      [
        v.vnCloseWords(COST_FACTS as never, { named: 'JV-1002' })?.lead,
        v.vnCloseWords(FACTS.b as never, { named: 'JV-1002' })?.lead,
        v.vnCloseWords(FACTS.profit as never, { named: 'JV-1003' })?.lead,
        v.vnCloseWords(FACTS.c as never, { named: 'JV-1001' })?.lead,
      ],
      [
        'từ khi lập JV-1002, đã có bút toán trong năm 2026-01-01 – 2026-12-31 được ghi sổ hoặc bị hủy, và số phát sinh trong năm của tài khoản 6422 Chi phí quản lý doanh nghiệp nay là 6.000.000, nhưng JV-1002 kết chuyển 5.000.000.',
        'từ khi lập JV-1002, đã có bút toán trong năm 2026-01-01 – 2026-12-31 được ghi sổ hoặc bị hủy, và tài khoản 635-05 Lỗ tỷ giá (thử nghiệm) hiện có số phát sinh trong năm là 25.000 (bên Có), mà JV-1002 không kết chuyển.',
        'từ khi lập JV-1003, đã có bút toán trong năm 2026-01-01 – 2026-12-31 được ghi sổ hoặc bị hủy, và nay kết quả kinh doanh trong năm là lãi 670.000, nhưng JV-1003 kết chuyển lãi 620.000 từ 911 Xác định kết quả kinh doanh sang 4212 Lợi nhuận sau thuế chưa phân phối năm nay.',
        'từ khi lập JV-1001, đã có bút toán trong năm 2026-01-01 – 2026-12-31 được ghi sổ hoặc bị hủy, và số liệu trong năm của 2 tài khoản khác với số JV-1001 kết chuyển:',
      ],
      'vi: lowercase after the colon; JV-… where it said “bút toán này” (opening and amount clause)'
    );
    t.deepEqual(
      ['income', 'expense', 'both', 'result', 'yearStart'].map(
        v.closeEntryWords
      ),
      [
        'kết chuyển doanh thu sang 911',
        'kết chuyển chi phí sang 911',
        'kết chuyển doanh thu và chi phí sang 911',
        'kết chuyển kết quả kinh doanh từ 911 sang 4212',
        'kết chuyển đầu năm sau, từ 4212 sang 4211',
      ],
      'vi: W0'
    );
    session.lang = 'pl';
    t.deepEqual(
      [
        sp(v.vnCloseWords(COST_FACTS as never, { named: 'JV-1002' })?.lead),
        sp(v.vnCloseWords(FACTS.b as never, { named: 'JV-1002' })?.lead),
        sp(v.vnCloseWords(COST_FACTS as never)?.lead),
      ],
      [
        'od przygotowania JV-1002 zaksięgowano lub anulowano zapisy w roku 01.01.2026 – 31.12.2026, a konto 6422 Chi phí quản lý doanh nghiệp ma teraz za rok 6 000 000, ale zapis JV-1002 przenosi z niego 5 000 000.',
        'od przygotowania JV-1002 zaksięgowano lub anulowano zapisy w roku 01.01.2026 – 31.12.2026, a konto 635-05 Lỗ tỷ giá (thử nghiệm) ma teraz za rok 25 000 (po stronie Ma), czego zapis JV-1002 nie przenosi.',
        'Od przygotowania tego zapisu zaksięgowano lub anulowano zapisy w roku 01.01.2026 – 31.12.2026, a konto 6422 Chi phí quản lý doanh nghiệp ma teraz za rok 6 000 000, ale ten zapis przenosi z niego 5 000 000.',
      ],
      'pl: “zapis JV-…” named; r168’s own sentence with “ale” (Product/UX r168 S4)'
    );
    t.deepEqual(
      [v.closeEntryWords('yearStart'), v.closeEntryWords('expense')],
      [
        'przeniesienie z 4212 na 4211 pierwszego dnia następnego roku',
        'przeniesienie kosztów na 911',
      ],
      'pl: W0, the year start a transfer (Product/UX edit)'
    );
  } finally {
    session.lang = before;
  }
  t.deepEqual(
    (['en', 'vi', 'pl'] as Lang[]).map((l) =>
      v.andText(['APR-0002', 'APR-0003', 'APR-0004'], l)
    ),
    [
      'APR-0002, APR-0003 and APR-0004',
      'APR-0002, APR-0003 và APR-0004',
      'APR-0002, APR-0003 i APR-0004',
    ],
    'the list in each language (en without a serial comma, as Product/UX writes it)'
  );
  t.end();
});

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui r170 2 (${lang}): an entry itself current, its close out of date: the title, “can’t be approved on its own”, the other entry named, its reason, and the owner’s way out with the other approvals as links`, async (t) => {
    const T = (k: string, p?: Any) => translate(lang, k, p);
    const sp = (x: string) => x.replace(/\s+/g, ' ').trim();
    const row = single({
      ...POSTING,
      id: 'APR-0001',
      name: 'JV-1001',
      effectiveStatus: 'stale',
      closingStale: UNIT_STALE,
    });
    const { api } = fakeApi({ approval: () => row });
    const m = await mount('ApprovalDetail.vue', 'APR-0001', api, lang);
    const { session } = await import('../src/lib/session');
    const { vnCloseWords } = await import('../src/lib/vnClose');
    try {
      await waitFor(() => m.byTest('closing-stale').length > 0);
      session.lang = lang;
      const box = m.one('closing-stale');
      const reason =
        lang === 'en'
          ? `${SINCE_COST}.`
          : sp(vnCloseWords(COST_FACTS as never, { named: 'JV-1002' })!.lead);
      const wayOut = T('closeUnit.wayOut', {
        others: {
          en: 'APR-0002, APR-0003 and APR-0004',
          vi: 'APR-0002, APR-0003 và APR-0004',
          pl: 'APR-0002, APR-0003 i APR-0004',
        }[lang],
      });
      t.equal(
        flatText(box),
        sp(
          [
            T('signedPosting.closingTitle'),
            T('closeUnit.notAlone', { name: 'JV-1001' }),
            T('closeUnit.otherEntry', {
              name: 'JV-1002',
              entry: T('closeUnit.entry.expense'),
            }),
            reason,
            wayOut,
          ].join(' ')
        ),
        'title, W1, the reason, the way out'
      );
      const links = m.byTest('close-unit-link');
      t.deepEqual(
        links.map((n) => [flatText(n), linkTo(n)]),
        [
          ['APR-0002', '/a/APR-0002'],
          ['APR-0003', '/a/APR-0003'],
          ['APR-0004', '/a/APR-0004'],
        ],
        'each other approval a link to its page; this one (“it”) not'
      );
      t.notOk(
        flatText(box).includes('Nothing was approved'),
        'no “Nothing was approved.” on the page (Q2)'
      );
    } finally {
      m.unmount();
    }
    t.end();
  });
}

for (const lang of ['vi', 'pl'] as Lang[]) {
  test(`ui r170 3 (${lang}): the last one left reads as r168 (no links); a refused Approve: the server’s passive with every pending approval and “Nothing was approved.”`, async (t) => {
    const T = (k: string, p?: Any) => translate(lang, k, p);
    const row = single({
      ...POSTING,
      id: 'APR-0004',
      name: 'JV-1004',
      effectiveStatus: 'stale',
      closingStale: { ...UNIT_STALE, closeApprovals: [UNIT[3]] },
    });
    const { api } = fakeApi({ approval: () => row });
    const m = await mount('ApprovalDetail.vue', 'APR-0004', api, lang);
    try {
      await waitFor(() => m.byTest('closing-stale').length > 0);
      t.deepEqual(
        [
          m.byTest('close-unit-link').length,
          flatText(m.one('closing-stale')).endsWith(
            T('signedPosting.closingWayOutVn')
          ),
        ],
        [0, true],
        'one left: r168’s Vietnamese way out'
      );
    } finally {
      m.unmount();
    }
    const one = single({ ...POSTING, id: 'APR-0001', name: 'JV-1001' });
    const { api: api2 } = fakeApi({
      approval: () => one,
      decide: () => {
        throw new ApiError(409, 'APPROVAL_STALE', 'server words', {
          field: 'id',
          approvalId: 'APR-0001',
          closingStale: UNIT_STALE,
        });
      },
    });
    const d = await mount('ApprovalDetail.vue', 'APR-0001', api2, lang);
    try {
      await until(() => d.byTest('approve').length > 0);
      type(d, 'reason', 'Year end checked (sample)');
      await settle();
      await d.click('approve');
      await until(() => d.byTest('confirm-send').length > 0);
      await d.click('confirm-send');
      await until(() => d.byTest('confirm-error').length > 0);
      const { session } = await import('../src/lib/session');
      session.lang = lang;
      const { vnCloseWords } = await import('../src/lib/vnClose');
      const ids = {
        vi: 'APR-0001, APR-0002, APR-0003 và APR-0004',
        pl: 'APR-0001, APR-0002, APR-0003 i APR-0004',
      }[lang as 'vi' | 'pl'];
      t.equal(
        d.text('confirm-error'),
        [
          T('signedPosting.closingTitle'),
          T('closeUnit.notAlone', { name: 'JV-1001' }),
          T('closeUnit.otherEntry', {
            name: 'JV-1002',
            entry: T('closeUnit.entry.expense'),
          }),
          vnCloseWords(COST_FACTS as never, { named: 'JV-1002' })!.lead,
          translateCount(lang, 'closeUnit.refused', 4, { ids }),
        ]
          .join(' ')
          .replace(/\s+/g, ' '),
        'title, W1, the reason, the passive with all four'
      );
      t.ok(
        d
          .text('confirm-error')
          .includes(
            lang === 'vi'
              ? 'Chưa có gì được duyệt.'
              : 'Nic nie zostało zatwierdzone.'
          ),
        '“Nothing was approved.” at the decision'
      );
    } finally {
      d.unmount();
    }
    t.end();
  });
}

test('ui r170 4 (agent r214; lead’s core2 r168 sweep): a redemption’s value in its own column, an earned entry none (not 0.00); Worth exact, to the currency’s unit, half away from zero', async (t) => {
  const { pointsWorth } = await import('../src/lib/lists');
  t.deepEqual(
    [
      pointsWorth(333, '0.015'),
      pointsWorth(300, '0.01'),
      pointsWorth(333, '0.015', 0),
      pointsWorth(1, '0.5', 0),
      pointsWorth(3, '1000', 0),
      pointsWorth(7, '0.001'),
      pointsWorth(3, 'x'),
    ],
    ['5.00', '3.00', '5', '1', '3000', '0.01', ''],
    '333 × 0.015 is 5.00 as the invoice takes it (never 4.99); VND rounds once, to 0 places'
  );
  const entries = [
    {
      invoice: 'SINV-1',
      date: '2026-11-01',
      points: 500,
      program: 'Sample Club',
      tier: 'Base',
      expiryDate: '2027-11-01',
      lastDay: '2027-10-31',
      invoiceTotal: '500.00',
      redeemedValue: null,
    },
    {
      invoice: 'SINV-2',
      date: '2026-11-20',
      points: -333,
      program: 'Sample Club',
      tier: null,
      expiryDate: null,
      lastDay: null,
      invoiceTotal: '95.00',
      redeemedValue: '5.00',
    },
  ];
  const program = {
    name: 'Sample Club',
    enabled: true,
    fromDate: null,
    toDate: null,
    tiers: [],
    pointValue: '0.015',
    expiryDays: 365,
    expenseAccount: 'Loyalty Expense',
    maximumUse: null,
    used: 1,
    customers: 1,
  };
  const api = {
    view: async (_tk: string, n: string) =>
      n.startsWith('customer-loyalty/')
        ? {
            customerLoyalty: {
              party: 'Sample Loyal',
              program: 'Sample Club',
              points: 167,
              asOf: '2026-11-29',
              redeemable: 333,
              uncovered: [],
              entries,
            },
          }
        : { loyaltyPrograms: { loyaltyPrograms: [program] } },
  };
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    useSession(lang);
    const m = await mountPage(path.join(pages, 'CustomerLoyalty.vue'), {
      route: '/loyalty/customer/Sample%20Loyal',
      props: { party: 'Sample Loyal' },
      mocks: {
        'lib/useApi': {
          api,
          token: () => 'synthetic-token',
          handleError: String,
        },
      },
    });
    try {
      await until(() => m.byTest('loyalty-entry').length === 2);
      const cells = m.byTest('loyalty-entry-redeemed-value');
      const { amt } = await import('../src/lib/format');
      t.deepEqual(
        [
          cells.map((n) => flatText(n)),
          cells.map((n) => n.props['data-label']),
        ],
        [
          ['', amt('5.00')],
          [
            translate(lang, 'loyalty.redeemedValue'),
            translate(lang, 'loyalty.redeemedValue'),
          ],
        ],
        `${lang}: earned: none; redeemed: 5.00, under its own heading`
      );
      t.ok(
        flatText(m.one('loyalty-redeemable')).includes(
          translate(lang, 'loyalty.worth', { amount: amt('5.00') })
        ),
        `${lang}: Worth 5.00 for 333 points at 0.015`
      );
    } finally {
      m.unmount();
    }
  }
  t.end();
});

/* ui r173 (core2 r170b; Product/UX words-r173) */
const SINCE_RESULT =
  'since it was drafted, entries in the year 2026-01-01 – 2026-12-31 were posted or cancelled, and the year’s result is now a profit of 670,000, but the entry moves a profit of 620,000 from 911 to 4212';
const PENDING_THREE = [
  { id: 'APR-0001', name: 'JV-1001', entry: 'income' },
  { id: 'APR-0002', name: 'JV-1002', entry: 'expense' },
  { id: 'APR-0003', name: 'JV-1003', entry: 'result' },
];
for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui r173 (${lang}): an approved year start whose result is out of date: “won’t post” once, why, and the approvals still pending as links; none pending: r168’s approved line`, async (t) => {
    const T = (k: string, p?: Any) => translate(lang, k, p);
    const sp = (x: string) => x.replace(/\s+/g, ' ').trim();
    const { vnCloseWords } = await import('../src/lib/vnClose');
    const { session } = await import('../src/lib/session');
    const page = async (closeApprovals: Any[]) => {
      const row = single({
        ...POSTING,
        id: 'APR-0004',
        name: 'JV-1004',
        status: 'approved',
        effectiveStatus: 'stale',
        closingStale: {
          code: 'CLOSING_ENTRY_STALE',
          since: SINCE_RESULT,
          facts: FACTS.profit,
          otherEntry: { name: 'JV-1003', entry: 'result' },
          closeApprovals,
        },
      });
      const { api } = fakeApi({ approval: () => row });
      const m = await mount('ApprovalDetail.vue', 'APR-0004', api, lang);
      await waitFor(() => m.byTest('closing-stale').length > 0);
      const before = session.lang;
      session.lang = lang;
      const reason =
        lang === 'en'
          ? `${SINCE_RESULT}.`
          : sp(vnCloseWords(FACTS.profit as never, { named: 'JV-1003' })!.lead);
      session.lang = before;
      const out = {
        text: flatText(m.one('closing-stale')),
        when: m.one('closing-stale').props['data-when'],
        links: m.byTest('close-unit-link').map((n) => [flatText(n), linkTo(n)]),
        reason,
      };
      m.unmount();
      return out;
    };
    const three = await page(PENDING_THREE);
    const ids = {
      en: 'APR-0001, APR-0002 and APR-0003',
      vi: 'APR-0001, APR-0002 và APR-0003',
      pl: 'APR-0001, APR-0002 i APR-0003',
    }[lang];
    t.equal(
      three.text,
      sp(
        [
          T('signedPosting.closingApprovedTitle'),
          T('closeUnit.yearStartWaits', { name: 'JV-1003' }),
          three.reason,
          T('closeUnit.wayOutApproved', { others: ids }),
        ].join(' ')
      ),
      'the title, why (the result named), the reason, the owner’s step'
    );
    t.deepEqual(
      [three.when, three.links],
      [
        'approved',
        [
          ['APR-0001', '/a/APR-0001'],
          ['APR-0002', '/a/APR-0002'],
          ['APR-0003', '/a/APR-0003'],
        ],
      ],
      'three links; this one’s approval not among them'
    );
    t.equal(
      three.text.split(T('signedPosting.closingApprovedTitle')).length - 1,
      1,
      '“won’t post” said once'
    );
    t.notOk(
      three.text.includes(T('closeUnit.notAlone', { name: 'JV-1004' })),
      'not r170’s “can’t be approved on its own”: it was approved'
    );
    const none = await page([]);
    t.deepEqual(
      [
        none.links.length,
        none.text.endsWith(T('signedPosting.closingApprovedWayOutVn')),
      ],
      [0, true],
      'none pending: r168’s approved line, no links'
    );
    t.end();
  });
}

// ui r171 (verifier-2 r146 S4): a PENDING year start whose other entry is
// the result (core2 r170b's shape) reads r170's W1, not r173's approved
// sentence.
test('ui r171: a pending year start naming its out-of-date result: r170’s “can’t be approved on its own”, not the approved sentence', async (t) => {
  const T = (k: string, p?: Any) => translate('en', k, p);
  const row = single({
    ...POSTING,
    id: 'APR-0004',
    name: 'JV-1004',
    effectiveStatus: 'stale',
    closingStale: {
      code: 'CLOSING_ENTRY_STALE',
      since: SINCE_RESULT,
      facts: FACTS.profit,
      otherEntry: { name: 'JV-1003', entry: 'result' },
      closeApprovals: PENDING_THREE,
    },
  });
  const { api } = fakeApi({ approval: () => row });
  const m = await mount('ApprovalDetail.vue', 'APR-0004', api, 'en');
  await waitFor(() => m.byTest('closing-stale').length > 0);
  const text = flatText(m.one('closing-stale'));
  const out = [
    m.one('closing-stale').props['data-when'] === 'approved',
    text.includes(T('closeUnit.notAlone', { name: 'JV-1004' })),
    text.includes(T('closeUnit.yearStartWaits', { name: 'JV-1003' })),
    m.byTest('close-unit-link').map(linkTo),
  ];
  m.unmount();
  t.deepEqual(
    out,
    [false, true, false, ['/a/APR-0001', '/a/APR-0002', '/a/APR-0003']],
    'W1 and its links; no “It moves the result of …”'
  );
  t.end();
});

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui r182 1 (${lang}, core2 r174): a batch holding a Vietnamese close out of date names the close’s approvals asked singly, as links, oldest first, each once, with the single’s words; none, or another country’s close: the batch’s own way out`, async (t) => {
    const T = (k: string, p?: Any) => translate(lang, k, p);
    const vnClose = (name: string, closeApprovals: Any[]) => ({
      schemaName: 'JournalEntry',
      name,
      status: 'close out of date',
      closingStale: { ...UNIT_STALE, closeApprovals },
    });
    const cases: [string, Any[], string[]][] = [
      [
        'two closes, the singles shared',
        [
          vnClose('JV-1003', [UNIT[1], UNIT[0]]),
          vnClose('JV-1004', [UNIT[1], UNIT[0], UNIT[3]]),
        ],
        ['APR-0002', 'APR-0001', 'APR-0004'],
      ],
      ['none asked singly', [vnClose('JV-1003', [])], []],
      [
        'another country’s close',
        [
          {
            schemaName: 'JournalEntry',
            name: 'JV-1010',
            status: 'close out of date',
            closingStale: { ...STALE, closeApprovals: [UNIT[0]] },
          },
        ],
        [],
      ],
    ];
    for (const [what, notCurrent, ids] of cases) {
      const row = batch({ effectiveStatus: 'stale', notCurrent });
      const { api } = fakeApi({ batch: () => row });
      const m = await mount('BatchDetail.vue', 'APB-0201', api, lang);
      try {
        await waitFor(() => m.byTest('closes-stale').length > 0);
        const way = flatText(m.one('closes-stale-way-out'));
        const links = m.byTest('close-unit-link');
        t.deepEqual(
          links.map((n) => [flatText(n), linkTo(n)]),
          ids.map((id) => [id, `/a/${id}`]),
          `${what}: the links`
        );
        if (ids.length) {
          const [before, after] = T('batch.closesWayOutLinked', {
            others: '\u0001',
          }).split('\u0001');
          t.ok(
            way.startsWith(before.trim()) &&
              way.endsWith(after.trim()) &&
              !way.includes(T('batch.closesStaleWayOut')),
            `${what}: the single’s way out, “it” being the batch: ${way.slice(
              0,
              60
            )}`
          );
        } else
          t.equal(
            way,
            T('batch.closesStaleWayOut'),
            `${what}: the batch’s own way out`
          );
      } finally {
        m.unmount();
      }
    }
    t.end();
  });
}

// Task lp1 (vn9 follow-up 1): a household has no year start, so its old one
// is discarded and no close is drafted again: not on the batch page, nor when
// the decision is refused.
for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`task lp1 (${lang}): a household's old year start in a batch is discarded, not drafted again, on the page and in both refusals`, async (t) => {
    const T = (k: string, p?: Any) => translate(lang, k, p);
    const item = (name: string, closingStale: Any) => ({
      schemaName: 'JournalEntry',
      name,
      status: 'close out of date',
      closingStale,
    });
    const household = {
      code: 'CLOSING_YEAR_START_HOUSEHOLD',
      since: 'a household has no year start',
    };
    const why = T('signedPosting.householdYearStartTitle');
    const gone = T('batch.householdYearStartWayOut');
    const rest = `${gone} ${T('batch.householdYearStartRest')}`;
    const again = T('batch.closesStaleWayOut');
    const { closingStaleWords } = await import('../src/lib/ownDraft');
    const { session } = await import('../src/lib/session');
    const refused = (details: Any) =>
      closingStaleWords(
        new ApiError(409, 'APPROVAL_STALE', 'The server’s words.', details),
        T
      );
    for (const [what, notCurrent, documents, way] of [
      ['alone', [item('JV-1010', household)], 1, gone],
      ['with other documents', [item('JV-1010', household)], 3, rest],
      [
        'with another close out of date',
        [item('JV-1010', household), item('JV-1011', STALE)],
        2,
        again,
      ],
    ] as [string, Any[], number, string][]) {
      const row = batch({ effectiveStatus: 'stale', notCurrent, documents });
      const { api } = fakeApi({ batch: () => row });
      const m = await mount('BatchDetail.vue', 'APB-0201', api, lang);
      try {
        await waitFor(() => m.byTest('closes-stale').length > 0);
        t.deepEqual(
          [
            flatText(m.one('closes-stale-way-out')),
            flatText(m.byTest('closing-reason')[0]),
          ],
          [way, why],
          `${what}: the page`
        );
      } finally {
        m.unmount();
      }
      session.lang = lang;
      const words = refused({ notCurrent, documents }) ?? '';
      t.ok(
        lang === 'en'
          ? words === 'The server’s words.'
          : words.includes(why) && words.endsWith(way),
        `${what}: the batch refused: ${words}`
      );
    }
    t.equal(
      refused({ approvalId: 'APR-0001', closingStale: household }),
      lang === 'en'
        ? 'The server’s words.'
        : `${why} ${T('signedPosting.householdYearStartWayOut')}`,
      'the single approval refused'
    );
    t.end();
  });
}

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui r184 1 (${lang}, #104 P2, core2 r178): a fund transfer’s approval says what it does: the amount, from which fund to which, nothing spent; the other way round the same; none without fundTransfer`, async (t) => {
    const T = (k: string, p?: Any) => translate(lang, k, p);
    const lower = (s: string) =>
      lang === 'en' ? s.charAt(0).toLowerCase() + s.slice(1) : s;
    const cases: [string, Any, string | null][] = [
      [
        'into the reserve, with the decimal',
        {
          from: 'Operating fund',
          to: 'Reserve fund',
          amount: '20,000.00',
          amountValue: '20000.00',
          sentence: 'x',
        },
        null,
      ],
      [
        'back to operating, the server’s amount only',
        {
          from: 'Reserve fund',
          to: 'Operating fund',
          amount: '5,000.00',
          sentence: 'x',
        },
        '5,000.00',
      ],
      ['not a transfer', null, null],
    ];
    for (const [what, fundTransfer, raw] of cases) {
      const row = single(fundTransfer ? { fundTransfer } : {});
      const { api } = fakeApi({ approval: () => row });
      const m = await mount('ApprovalDetail.vue', 'APR-0301', api, lang);
      try {
        await waitFor(() => m.byTest('approve').length > 0);
        const card = m.one('fund-transfer-card');
        if (!fundTransfer) {
          t.notOk(card, `${what}: no card`);
          continue;
        }
        t.deepEqual(
          [
            flatText(within(card, 'fund-transfer-words')[0] ?? null),
            flatText(card).startsWith(T('fundTransfer.title')),
          ],
          [
            T('fundTransfer.moves', {
              amount: raw ?? amt(fundTransfer.amountValue, 'USD'),
              from: lower(fundTransfer.from),
              to: lower(fundTransfer.to),
            })
              .replace(/\s+/g, ' ')
              .trim(),
            true,
          ],
          `${what}: the card’s words`
        );
      } finally {
        m.unmount();
      }
    }
    t.end();
  });
}

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, sharedSession);
});
