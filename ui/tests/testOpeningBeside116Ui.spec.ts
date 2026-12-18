import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { amt, day } from '../src/lib/format';
import * as agentAccess from '../src/lib/agentAccess';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * Task vn12, piece 2 (issue 116), on synthetic data, the API mocked: an
 * opening entry beside another live one, on its approval page and its
 * batch's (the view's `openingBeside` and `openingsBeside`).
 * - The other entry, each account and party in both with both amounts, and
 *   the stock line; those who approve also read what to do; Approve stays.
 * - Nothing in both: said in one line, no list.
 * - A viewer isn't told what to do. Without the mark, no Notice.
 * - en, vi and pl.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const fill = (s: string, p: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (m, k: string) => (k in p ? p[k] : m));

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function useSession(lang: Lang, role: 'approver' | 'viewer') {
  if (!shared) {
    before = globalsNow();
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  Object.assign(shared.session, {
    role,
    name: role === 'viewer' ? 'Sample Viewer' : 'Sample Owner',
    cashier: null,
    lang,
    companyView: null,
    company: {
      id: 'sample-vn',
      name: 'Sample VN (synthetic)',
      currency: 'VND',
      timeZone: 'Asia/Ho_Chi_Minh',
    },
  });
  Object.assign(shared.session.decider, {
    kind: 'human',
    humanName: 'Sample Owner',
  });
  return shared;
}

const BESIDE = {
  others: [{ name: 'JV-1001', date: '2027-01-01', submitted: true }],
  both: [
    {
      account: '331 - NCC',
      party: 'An Phát',
      here: '-60000000.00',
      there: '25000000.00',
      entry: 'JV-1001',
    },
  ],
  stock: { why: 'openings', entries: ['JV-1001'] },
};
/** An opening entry's approval, pending, beside JV-1001. */
function approval(o: Record<string, unknown> = {}): Any {
  return {
    id: 'APR-0901',
    kind: 'single',
    schemaName: 'JournalEntry',
    name: 'JV-1002',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    current: true,
    snapshotValid: true,
    contentHash: 'c'.repeat(64),
    currentContentHash: 'c'.repeat(64),
    documentStatus: 'Draft',
    requestedBy: 'sample-agent',
    requestReason: 'Rest of the opening',
    requestedAt: '2026-12-01T02:00:00.000Z',
    draftedBy: null,
    selfApproved: false,
    decision: null,
    posted: null,
    lapsed: null,
    submitRefusals: [],
    imbalance: null,
    snapshot: {
      schemaName: 'JournalEntry',
      name: 'JV-1002',
      date: '2027-01-01',
      entryType: 'Opening Entry',
      accounts: [
        { account: '1111', debit: '60000000.00', credit: '0.00' },
        { account: '331 - NCC', debit: '0.00', credit: '60000000.00' },
      ],
    },
    posting: null,
    postingChecked: false,
    postsDifferently: null,
    overview: {
      kind: 'journal',
      documents: 1,
      postedCount: 0,
      byType: [],
      total: { amount: '60000000.00', currency: 'VND' },
      parties: { first: 'An Phát', more: 0 },
      dateRange: { from: '2027-01-01', to: '2027-01-01' },
    },
    openingBeside: BESIDE,
    ...o,
  };
}

async function mount(
  row: Any,
  lang: Lang,
  role: 'approver' | 'viewer',
  pageName = 'ApprovalDetail',
  focused: string[] = []
) {
  useSession(lang, role);
  const api = {
    getApproval: async () => ({ approval: row }),
    getBatch: async () => ({ batch: row }),
    getBatchItems: async () => ({ batch: row }),
    listInbox: async () => ({ requests: [], waitingCount: 0 }),
    approvalSettings: async () => ({
      settings: {
        requireSecondApprover: false,
        purchaseOrderApprovalAbove: null,
      },
    }),
    view: async () => ({ rows: [], actions: [] }),
    decide: async () => ({ replayed: false }),
    waitingCount: async () => 0,
  };
  const page = await mountPage(path.join(pages, `${pageName}.vue`), {
    route: `/a/${String(row.id)}`,
    props: { id: row.id },
    mocks: {
      'lib/useApi': {
        api,
        token: () => 'synthetic-token',
        handleError: (e: unknown) =>
          e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
      },
      'lib/build': { checkBuild: async () => false },
      'lib/download': { ...download },
      'lib/focusHeading': {
        ...focusHeading,
        focusAfter: async (sel: string) => {
          focused.push(sel);
          return true;
        },
      },
      'lib/agentAccess': { ...agentAccess },
    },
  });
  await settle(8);
  return page;
}

/** 60 and 25 million đồng in each language's number format. */
const M = {
  en: ['60,000,000', '25,000,000'],
  vi: ['60.000.000', '25.000.000'],
  pl: ['60 000 000', '25 000 000'],
};
const said = (lang: Lang, key: string, p: Record<string, string> = {}) =>
  fill(words(lang)[`openingBeside.${key}`], p);
const plain = (s: string | null | undefined) =>
  String(s ?? '')
    .replace(/[\s\u00a0\u202f]+/g, ' ')
    .trim();

test('issue 116: the approver sees what another opening entry holds too; Approve stays', async (t) => {
  for (const lang of LANGS) {
    const page = await mount(approval(), lang, 'approver');
    try {
      const notice = page.one('opening-beside');
      t.equal(notice?.props['data-level'], 'attention', `${lang}: attention`);
      const row = plain(page.text('opening-beside-both'));
      t.ok(
        row.startsWith('331 - NCC, An Phát:') &&
          row.indexOf(M[lang][0]) > 0 &&
          row.indexOf(M[lang][1]) > row.indexOf(M[lang][0]) &&
          row.includes('JV-1001') &&
          !row.includes('-60') &&
          !/\{\w+\}/.test(row),
        `${lang}: the account, the party and both amounts, no minus sign: ${row}`
      );
      const [credit, debit] = ['credit', 'debit'].map((k) =>
        said(lang, k, { amount: '' }).trim()
      );
      t.ok(
        row.indexOf(credit) > 0 && row.indexOf(debit) > row.indexOf(credit),
        `${lang}: a credit here, a debit in the other`
      );
      t.ok(
        plain(page.text('opening-beside-others')).includes('JV-1001'),
        `${lang}: the other entry`
      );
      t.equal(
        plain(page.text('opening-beside-stock')),
        said(lang, 'stockInBoth', { entries: 'JV-1001' }),
        `${lang}: stock in both`
      );
      t.equal(
        plain(page.text('opening-beside-step')),
        said(lang, 'step'),
        `${lang}: what to do`
      );
      t.equal(
        page.one('approve')?.props.disabled,
        false,
        `${lang}: Approve stays`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('issue 116: nothing in both, stock received by item, a viewer, and no mark', async (t) => {
  const apart = await mount(
    approval({ openingBeside: { ...BESIDE, both: [], stock: null } }),
    'en',
    'approver'
  );
  try {
    t.deepEqual(
      [
        plain(apart.text('opening-beside-none')),
        apart.one('opening-beside-both'),
        apart.one('opening-beside-stock'),
        apart.one('opening-beside-step'),
      ],
      [said('en', 'none'), null, null, null],
      'nothing in both: one line, nothing to do'
    );
  } finally {
    apart.unmount();
  }
  const received = await mount(
    approval({
      openingBeside: {
        others: [],
        both: [],
        stock: {
          why: 'receipts',
          here: true,
          value: '60000000.00',
          receipts: ['SMOV-1001'],
        },
      },
    }),
    'en',
    'approver'
  );
  try {
    const text = plain(received.text('opening-beside'));
    t.ok(
      text.startsWith(said('en', 'stockTitle')) &&
        text.includes('60,000,000') &&
        text.includes('SMOV-1001') &&
        !text.includes(said('en', 'title')),
      'one opening, its stock received by item: its own title, the value and the receipt'
    );
  } finally {
    received.unmount();
  }
  const viewer = await mount(approval(), 'en', 'viewer');
  try {
    t.deepEqual(
      [!!viewer.one('opening-beside-both'), viewer.one('opening-beside-step')],
      [true, null],
      'a viewer: the facts, not what to do'
    );
  } finally {
    viewer.unmount();
  }
  const none = await mount(
    approval({ openingBeside: undefined }),
    'en',
    'approver'
  );
  try {
    t.equal(none.one('opening-beside'), null, 'no mark: no Notice');
  } finally {
    none.unmount();
  }
  t.end();
});

test('issue 116: a batch names each of its opening entries with the same notice', async (t) => {
  const batch = {
    id: 'APB-0201',
    kind: 'batch',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    batchHash: 'b'.repeat(64),
    integrity: { ok: true },
    documents: 0,
    posted: 0,
    summary: {
      bySchema: {},
      dateRange: { from: '2027-01-01', to: '2027-01-01' },
      accounts: [],
      totals: { debit: '0.00', credit: '0.00' },
      balanced: true,
      unbalanced: [],
      partial: [],
    },
    requestedBy: 'sample-agent',
    requestReason: 'The opening (sample)',
    requestedAt: '2027-01-03T02:00:00.000Z',
    draftedBy: null,
    selfApproved: false,
    decision: null,
    lapsed: null,
    submitRefusals: [],
    notCurrent: [],
    items: [],
  };
  for (const openingsBeside of [[{ name: 'JV-1002', ...BESIDE }], undefined]) {
    const page = await mount(
      { ...batch, openingsBeside },
      'en',
      'approver',
      'BatchDetail'
    );
    try {
      if (!openingsBeside) {
        t.equal(page.one('opening-beside'), null, 'no mark: no Notice');
        continue;
      }
      t.ok(
        plain(page.text('opening-beside')).startsWith(
          `JV-1002: ${said('en', 'title')}`
        ),
        'the notice names the opening entry it is about'
      );
      t.ok(
        plain(page.text('opening-beside-both')).includes('An Phát'),
        'with what both hold'
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('issue 221 (Product/UX S2-1): a batch shows a purchase invoice its note', async (t) => {
  const item = {
    id: 'APB-0202:1',
    position: 1,
    schemaName: 'PurchaseInvoice',
    name: 'PINV-SYN-221',
    contentHash: 'c'.repeat(64),
    posted: null,
    receiptDiscount: {
      receipt: 'PREC-SYN-221',
      posted: false,
      rows: [
        {
          item: 'Hàng Thử',
          location: 'Kho Thử',
          units: 10,
          left: 6,
          discount: '100000.00',
          inStock: '60000.00',
          sold: '40000.00',
        },
      ],
    },
  };
  const page = await mount(
    {
      id: 'APB-0202',
      kind: 'batch',
      action: 'submit',
      status: 'pending',
      effectiveStatus: 'pending',
      batchHash: 'b'.repeat(64),
      integrity: { ok: true },
      documents: 1,
      posted: 0,
      summary: {
        bySchema: { PurchaseInvoice: 1 },
        dateRange: { from: '2026-11-10', to: '2026-11-10' },
        accounts: [],
        totals: { debit: '0.00', credit: '0.00' },
        balanced: true,
        unbalanced: [],
        partial: [],
      },
      requestedBy: 'sample-agent',
      requestReason: 'Supplier invoices (sample)',
      requestedAt: '2026-11-10T02:00:00.000Z',
      draftedBy: null,
      selfApproved: false,
      decision: null,
      lapsed: null,
      submitRefusals: [],
      notCurrent: [],
      items: [item],
    },
    'en',
    'approver',
    'BatchDetail'
  );
  try {
    t.equal(
      page.byTest('receipt-discount').length,
      1,
      'one note, under its item'
    );
    t.ok(
      plain(page.text('receipt-discount')).includes('PREC-SYN-221'),
      'naming the receipt'
    );
    t.ok(
      page.one('receipt-discount-preview'),
      'with the preview line (VN-Q12 open)'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('stock in another opening entry: said, with no step for this one', async (t) => {
  const step = async (here: boolean) => {
    const page = await mount(
      approval({
        openingBeside: {
          others: BESIDE.others,
          both: [],
          stock: {
            why: 'receipts',
            here,
            value: '70000000.00',
            receipts: ['SMOV-1001'],
          },
        },
      }),
      'en',
      'approver'
    );
    try {
      return [
        page.one('opening-beside')?.props['data-level'],
        flat(page.one('opening-beside-none')),
        !!page.one('opening-beside-stock'),
        !!page.one('opening-beside-step'),
      ];
    } finally {
      page.unmount();
    }
  };
  t.deepEqual(await step(false), [
    'note',
    'No account is in both.',
    true,
    false,
  ]);
  t.deepEqual(await step(true), [
    'attention',
    'No account is in both.',
    true,
    true,
  ]);
  t.end();
});

test('month end: opening stock counted twice, until its entry posts', async (t) => {
  const check = (openingStock?: Any) => ({
    fromDate: '2027-01-01',
    toDate: '2027-01-31',
    currency: 'VND',
    ready: true,
    drafts: { count: 0, documents: [] },
    openApprovals: { count: 0, approvals: [], batches: [] },
    unreconciledBankLines: { count: 0, lines: [] },
    trialBalance: { balanced: true, totals: {} },
    lock: { lockDate: '2026-12-31', lastChange: null, periodLocked: false },
    yearEnd: null,
    ...(openingStock ? { openingStock } : {}),
  });
  const periodLock = {
    lockDate: '2026-12-31',
    lastChange: null,
    history: [],
  };
  for (const lang of LANGS)
    for (const stock of [
      {
        state: 'twice',
        date: '2027-01-01',
        amount: '95000000.00',
        entries: [],
      },
      {
        state: 'waiting',
        date: '2027-01-01',
        amount: '95000000.00',
        entries: ['JV-1002'],
      },
      {
        state: 'changed',
        date: '2027-01-01',
        amount: null,
        entries: ['JV-1002'],
      },
      undefined,
    ]) {
      useSession(lang, 'approver');
      const page = await mountPage(path.join(pages, 'MonthEnd.vue'), {
        route: '/month-end?from=2027-01-01&to=2027-01-31',
        mocks: {
          'lib/useApi': {
            api: {
              periodLock: async () => ({ periodLock }),
              view: async () => ({ periodClose: check(stock) }),
            },
            token: () => 'synthetic',
            handleError: (e: unknown) => String(e),
          },
        },
      });
      try {
        await settle(8);
        t.ok(
          page.one('check-ready'),
          `${lang}: the period is as ready as before`
        );
        if (!stock) {
          t.equal(
            page.one('check-opening-stock'),
            null,
            'nothing twice: silent'
          );
          continue;
        }
        t.equal(
          flat(page.one('check-opening-stock')),
          [
            fill(words(lang)[`close.openingStock.${stock.state}`], {
              amount: amt(stock.amount ?? '0', 'VND'),
              entries: stock.entries.join(', '),
            }),
            fill(words(lang)['close.openingStock.first'], {
              date: day('2027-01-01'),
            }),
          ]
            .join(' ')
            .replace(/\s+/g, ' '),
          `${lang}, ${stock.state}: the amount and what is still to come`
        );
      } finally {
        page.unmount();
      }
    }
  t.end();
});

test('month end: the opening’s day already closed: reopen the books first', async (t) => {
  // The second: closed up to exactly the opening's day.
  for (const lockDate of ['2027-01-31', '2027-01-01']) {
    useSession('en', 'approver');
    const page = await mountPage(path.join(pages, 'MonthEnd.vue'), {
      route: '/month-end?from=2027-02-01&to=2027-02-28',
      mocks: {
        'lib/useApi': {
          api: {
            periodLock: async () => ({
              periodLock: {
                lockDate,
                lastChange: null,
                history: [],
              },
            }),
            view: async () => ({
              periodClose: {
                fromDate: '2027-02-01',
                toDate: '2027-02-28',
                currency: 'VND',
                ready: true,
                drafts: { count: 0, documents: [] },
                openApprovals: { count: 0, approvals: [], batches: [] },
                unreconciledBankLines: { count: 0, lines: [] },
                trialBalance: { balanced: true, totals: {} },
                lock: {
                  lockDate,
                  lastChange: null,
                  periodLocked: false,
                },
                yearEnd: null,
                openingStock: {
                  state: 'changed',
                  date: '2027-01-01',
                  amount: null,
                  entries: ['JV-1002'],
                },
              },
            }),
          },
          token: () => 'synthetic',
          handleError: (e: unknown) => String(e),
        },
      },
    });
    try {
      await settle(8);
      const text = plain(page.text('check-opening-stock'));
      t.ok(
        text.endsWith(
          fill(words('en')['close.openingStock.reopen'], {
            date: day('2027-01-01'),
            lock: day(lockDate),
          })
        ) && !text.includes('before you close'),
        `closed up to ${lockDate}: ${text}`
      );
      const links = allNodes(page.one('check-opening-stock')!).filter(
        (n) => n.tag === 'a'
      );
      t.deepEqual(
        [...new Set(links.map((n) => flat(n)))],
        ['JV-1002'],
        'the entry to undo is a link'
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('the same opening entered twice: what to do first, five accounts, then all', async (t) => {
  const both = Array.from({ length: 60 }, (_, n) => ({
    account: '131',
    party: `Khách ${n + 1}`,
    here: '1000000.00',
    there: '1000000.00',
    entry: 'JV-1001',
  }));
  const rows = (n: TestNode | null) =>
    n ? allNodes(n).filter((x) => x.tag === 'li') : [];
  const focused: string[] = [];
  const page = await mount(
    approval({ openingBeside: { ...BESIDE, both } }),
    'en',
    'approver',
    'ApprovalDetail',
    focused
  );
  try {
    const text = plain(page.text('opening-beside'));
    const at = (s: string) => text.indexOf(s);
    t.ok(
      at('JV-1001') > 0 &&
        at(said('en', 'step')) > at('JV-1001') &&
        at('Khách 1') > at(said('en', 'step')),
      'the other entry, what to do, then the accounts'
    );
    t.equal(rows(page.one('opening-beside-both')).length, 5, 'five of them');
    t.ok(
      plain(page.text('opening-beside-all')).includes('60'),
      'the button says how many there are'
    );
    await page.click('opening-beside-all');
    await settle(4);
    const now = rows(page.one('opening-beside-both'));
    t.deepEqual(
      [
        now.length,
        page.one('opening-beside-all'),
        now[5]?.props.id,
        focused.filter((f) => f.includes('opening-beside')),
      ],
      [60, null, 'opening-beside-one-5', ['#opening-beside-one-5']],
      'all of them, in place; focus goes to the first new row'
    );
    const links = allNodes(page.one('opening-beside-others')!).filter(
      (n) => n.tag === 'a'
    );
    t.deepEqual(
      links.map((n) => flat(n)),
      ['JV-1001'],
      'the entry is a link'
    );
  } finally {
    page.unmount();
  }
  const seven = await mount(
    approval({ openingBeside: { ...BESIDE, both: both.slice(0, 7) } }),
    'en',
    'approver'
  );
  try {
    t.deepEqual(
      [
        rows(seven.one('opening-beside-both')).length,
        seven.one('opening-beside-all'),
      ],
      [7, null],
      'one or two left over are shown, not hidden'
    );
  } finally {
    seven.unmount();
  }
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
