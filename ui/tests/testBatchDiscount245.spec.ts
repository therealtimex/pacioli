/**
 * Issue 245 round 2 (task dw2 v2, Product/UX S2): a batch item that is an
 * invoice with a whole-invoice discount. Its ledger lines worked out from
 * the snapshot alone leave the discount out and do not balance, while the
 * batch's signed posting (each item's posting, signed through the batch
 * hash, summed under "What posts to the ledger") posts it exactly. The
 * item then says where its ledger rows are instead of a false red
 * "Does not balance"; an ordinary item keeps its lines; every genuine
 * failure (an item the summary could not itemise, a broken batch, totals
 * that differ, a bad signature, an item flagged unbalanced) keeps them too.
 * All data synthetic.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as agentAccess from '../src/lib/agentAccess';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { postsExactlyInBatch } from '../src/lib/view';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const plain = (s: string | null | undefined) =>
  String(s ?? '')
    .replace(/[\s\u00a0\u202f]+/g, ' ')
    .trim();
const flat = (n: TestNode | null | undefined) => (n ? plain(textOf(n)) : '');

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function useSession(lang: Lang) {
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
    role: 'approver',
    name: 'Sample Owner',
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

const invoice = (name: string, o: Record<string, unknown> = {}) => ({
  schemaName: 'SalesInvoice',
  name,
  party: 'Sample Customer An',
  date: '2026-12-15',
  account: '131 - Receivable',
  currency: 'VND',
  exchangeRate: '1',
  isReturn: false,
  discountAmount: '0.00',
  discountPercent: '0',
  discountAfterTax: false,
  items: [
    {
      item: 'Sample advice',
      account: '5113 - Services income',
      quantity: '1',
      rate: '100000.00',
      amount: '100000.00',
      tax: 'VAT-10-OUT',
      itemDiscountAmount: '0.00',
      itemDiscountPercent: '0',
    },
  ],
  taxes: [{ account: '33311 - Output VAT', rate: '10', amount: '10000.00' }],
  netTotal: '100000.00',
  grandTotal: '110000.00',
  baseGrandTotal: '110000.00',
  redeemLoyaltyPoints: false,
  sourceFiles: [],
  ...o,
});
/** 5% off the whole invoice before tax: 100,000 − 5,000, VAT 9,500. */
const DISCOUNTED = invoice('SINV-9003', {
  discountPercent: '5',
  taxes: [{ account: '33311 - Output VAT', rate: '10', amount: '9500.00' }],
  grandTotal: '104500.00',
  baseGrandTotal: '104500.00',
});
const ORDINARY = invoice('SINV-9004');
const item = (position: number, snapshot: Any) => ({
  id: `APB-0901-0000${position}`,
  position,
  schemaName: 'SalesInvoice',
  name: snapshot.name,
  isReturn: false,
  date: '2026-12-15',
  party: snapshot.party,
  total: snapshot.grandTotal,
  currency: 'VND',
  contentHash: `${position}`.repeat(64),
  posted: null,
  importSource: null,
  claimReceipts: null,
  snapshot,
});
/** The rig's APB-0001 shape: the signed posting, summed, balances. */
function batch(o: Record<string, unknown> = {}, summary: Any = {}): Any {
  return {
    id: 'APB-0901',
    kind: 'batch',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    batchHash: 'a'.repeat(64),
    integrity: { ok: true },
    documents: 2,
    posted: 0,
    requestedBy: 'sample-agent',
    requestReason: 'Two sales, one 5% off (synthetic)',
    requestedAt: '2026-12-21T08:00:00.000Z',
    draftedBy: 'sample-agent',
    decision: null,
    items: [item(1, DISCOUNTED), item(2, ORDINARY)],
    summary: {
      documents: 2,
      bySchema: { SalesInvoice: 2 },
      dateRange: { from: '2026-12-15', to: '2026-12-15' },
      accounts: [
        { account: '131 - Receivable', debit: '214500.00', credit: '0.00' },
        { account: '33311 - Output VAT', debit: '0.00', credit: '19500.00' },
        {
          account: '5113 - Services income',
          debit: '0.00',
          credit: '195000.00',
        },
      ],
      totals: { debit: '214500.00', credit: '214500.00' },
      balanced: true,
      unbalanced: [],
      partial: [],
      ...summary,
    },
    ...o,
  };
}

async function mount(row: Any, lang: Lang) {
  useSession(lang);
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
  const page = await mountPage(path.join(pages, 'BatchDetail.vue'), {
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
      'lib/focusHeading': { ...focusHeading, focusAfter: async () => true },
      'lib/agentAccess': { ...agentAccess },
    },
  });
  await settle(8);
  return page;
}
type Page = Awaited<ReturnType<typeof mount>>;

/** Open the nth item (0-based) and read what it shows. */
async function open(page: Page, n: number) {
  const toggles = page.byTest('doc-toggle');
  const handler = toggles[n]?.props.onClick;
  if (typeof handler !== 'function') throw new Error(`no toggle ${n}`);
  await (handler as (e: unknown) => unknown)({ preventDefault: () => 0 });
  await settle(4);
}
/** The opened item's DocumentContent subtree (doc-amounts / lines live in it). */
const shown = (page: Page) => {
  const lines = page.byTest('lines');
  const inBatch = page.byTest('doc-lines-in-batch');
  const amounts = page.byTest('doc-amounts');
  return { lines, inBatch, amounts };
};
/** Every element that says "Does not balance" in danger colour. */
const redTotals = (page: Page, lang: Lang) =>
  allNodes(page.root).filter(
    (n) =>
      n.children?.length !== undefined &&
      String(n.props.class ?? '').includes('text-status-danger-fg') &&
      flat(n).includes(words(lang)['doc.unbalancedShort'])
  ).length;

test('issue 245 v2: a discounted batch item points to the signed batch rows, no false red', async (t) => {
  for (const lang of LANGS) {
    const w = words(lang);
    const page = await mount(batch(), lang);
    try {
      t.equal(redTotals(page, lang), 0, `${lang}: nothing red before opening`);
      await open(page, 0);
      const s = shown(page);
      t.equal(s.amounts.length, 1, `${lang}: the Amounts box stays`);
      t.equal(s.lines.length, 0, `${lang}: no derived ledger table`);
      t.equal(s.inBatch.length, 1, `${lang}: says where its rows are`);
      t.equal(
        flat(s.inBatch[0]),
        plain(w['doc.linesInBatch'].replace('{posts}', w['review.posts'])),
        `${lang}: the words, naming the batch's ledger section`
      );
      t.equal(
        String(s.inBatch[0]?.props.class ?? '').includes('danger'),
        false,
        `${lang}: a neutral note`
      );
      t.equal(redTotals(page, lang), 0, `${lang}: no red "does not balance"`);
      t.equal(
        plain(page.text('doc-amounts')).includes(w['partial.discount']),
        false,
        `${lang}: the old "not itemised in these lines" note goes with the lines`
      );
      t.ok(
        page.one('review-posts'),
        `${lang}: the signed batch posting is there`
      );
      t.equal(
        String(page.one('summary-total')?.props.class ?? '').includes('danger'),
        false,
        `${lang}: and balances`
      );
      t.ok(
        page.before('doc-lines-in-batch', 'review-posts'),
        `${lang}: the note comes before the posting it names`
      );
      // The ordinary item keeps its lines (and they balance).
      await open(page, 1);
      const o = shown(page);
      t.equal(o.lines.length, 1, `${lang}: the ordinary item keeps its lines`);
      t.equal(o.inBatch.length, 1, `${lang}: the note stays on the first only`);
      t.equal(redTotals(page, lang), 0, `${lang}: still nothing red`);
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('issue 245 v2: an ordinary batch alone loses nothing', async (t) => {
  const page = await mount(
    batch({ items: [item(1, ORDINARY)], documents: 1 }),
    'en'
  );
  try {
    await open(page, 0);
    const s = shown(page);
    t.deepEqual(
      [s.lines.length, s.inBatch.length, s.amounts.length],
      [1, 0, 0],
      'lines, no note, no box'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

/** Each genuine failure keeps the derived lines (and their red total). */
const FAILURES: [string, Any][] = [
  [
    'the summary could not itemise the item (no signed posting)',
    batch(
      {},
      {
        partial: [
          {
            schemaName: 'SalesInvoice',
            name: 'SINV-9003',
            note: 'discounts are not itemised',
          },
        ],
      }
    ),
  ],
  [
    'the batch fails its integrity check',
    batch({ integrity: { ok: false, problem: 'hash' } }),
  ],
  [
    'the batch totals differ',
    batch(
      {},
      { totals: { debit: '214500.00', credit: '219500.00' }, balanced: false }
    ),
  ],
  [
    'the signature does not verify',
    batch({
      status: 'approved',
      effectiveStatus: 'approved',
      decision: {
        decision: 'approve',
        approverId: 'Sample Owner',
        approverKind: 'human',
        reason: 'synthetic',
        decidedAt: '2026-12-21T09:00:00.000Z',
        signatureValid: false,
        signatureCheck: 'bad',
      },
    }),
  ],
  [
    'the item is flagged unbalanced',
    batch(
      {},
      {
        unbalanced: [
          {
            schemaName: 'SalesInvoice',
            name: 'SINV-9003',
            debit: '104500.00',
            credit: '109500.00',
            difference: '-5000.00',
          },
        ],
      }
    ),
  ],
  [
    'a foreign invoice whose totals disagree, no discount (a page check)',
    batch({
      items: [
        item(
          1,
          invoice('SINV-9003', {
            currency: 'USD',
            exchangeRate: '25000',
            items: [
              {
                item: 'Sample advice',
                account: '5113 - Services income',
                quantity: '1',
                rate: '4.00',
                amount: '4.00',
                tax: 'VAT-10-OUT',
                itemDiscountAmount: '0.00',
                itemDiscountPercent: '0',
              },
            ],
            taxes: [
              { account: '33311 - Output VAT', rate: '10', amount: '0.40' },
            ],
            netTotal: '4.00',
            grandTotal: '4.50',
            baseGrandTotal: '112500.00',
          })
        ),
        item(2, ORDINARY),
      ],
    }),
  ],
  [
    'the item carries its own "does not balance" flag (a page check)',
    batch({
      items: [{ ...item(1, DISCOUNTED), balanced: false }, item(2, ORDINARY)],
    }),
  ],
];

test('issue 245 v2: a genuine failure keeps the item lines and their red total', async (t) => {
  for (const [why, row] of FAILURES) {
    const page = await mount(row, 'en');
    try {
      await open(page, 0);
      const s = shown(page);
      t.deepEqual(
        [s.lines.length, s.inBatch.length],
        [1, 0],
        `${why}: the lines stay, no note`
      );
      t.ok(redTotals(page, 'en') >= 1, `${why}: the red total stays`);
    } finally {
      page.unmount();
    }
  }
  t.end();
});

/** Lines that are not false for leaving a discount out stay as they are. */
const NOT_FALSE: [string, Any][] = [
  [
    'a discount the totals already balance (the Amounts box says to check)',
    invoice('SINV-9003', { discountPercent: '5' }),
  ],
  [
    'a foreign invoice: its lines in the document currency',
    invoice('SINV-9003', {
      currency: 'USD',
      exchangeRate: '25000',
      items: [
        {
          item: 'Sample advice',
          account: '5113 - Services income',
          quantity: '1',
          rate: '4.00',
          amount: '4.00',
          tax: 'VAT-10-OUT',
          itemDiscountAmount: '0.00',
          itemDiscountPercent: '0',
        },
      ],
      taxes: [{ account: '33311 - Output VAT', rate: '10', amount: '0.40' }],
      netTotal: '4.00',
      grandTotal: '4.40',
      baseGrandTotal: '110000.00',
    }),
  ],
];

test('issue 245 v2: lines not false for a left-out discount stay', async (t) => {
  for (const [why, snapshot] of NOT_FALSE) {
    const page = await mount(
      batch({ items: [item(1, snapshot), item(2, ORDINARY)] }),
      'en'
    );
    try {
      await open(page, 0);
      const s = shown(page);
      t.deepEqual(
        [s.lines.length, s.inBatch.length],
        [1, 0],
        `${why}: the lines stay, no note`
      );
      t.comment(`${why}: red totals ${redTotals(page, 'en')}`);
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('issue 245 v2: postsExactlyInBatch', (t) => {
  const it = { schemaName: 'SalesInvoice', name: 'SINV-9003' };
  t.equal(postsExactlyInBatch(batch(), it), true, 'exact');
  for (const [why, row] of FAILURES.filter(
    ([w]) => !w.startsWith('the signature') && !w.includes('(a page check)')
  ))
    t.equal(postsExactlyInBatch(row, it), false, why);
  t.equal(
    postsExactlyInBatch(
      batch(
        {},
        {
          partial: [
            { schemaName: 'SalesInvoice', name: 'SINV-9004', note: 'x' },
          ],
        }
      ),
      it
    ),
    true,
    'another item partial does not count'
  );
  t.equal(
    postsExactlyInBatch(
      batch(
        {},
        {
          partial: [
            { schemaName: 'PurchaseInvoice', name: 'SINV-9003', note: 'x' },
          ],
        }
      ),
      it
    ),
    true,
    'same name, other type does not count'
  );
  t.end();
});

test('issue 245 v2: the words, in each language', (t) => {
  for (const lang of LANGS) {
    const s = words(lang)['doc.linesInBatch'];
    t.ok(s && s.includes('{posts}'), `${lang}: names the section`);
  }
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
