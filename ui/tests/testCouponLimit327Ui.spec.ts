/**
 * Issue 327: a coupon with no use left, on the pages: the till's words
 * before payment, and what the owner reads on a till session's batch whose
 * sales need more uses than the coupon has. In every language. Made-up data.
 */
import path from 'path';
import test from 'tape';
import {
  ASK_AGAIN,
  couponLimitWords,
  POST_IT,
} from 'agent-tools/till/couponUses';
import * as agentAccess from '../src/lib/agentAccess';
import { ApiError } from '../src/lib/api';
import { blockersLeft, stopReasons } from '../src/lib/approvalStop';
import {
  CouponShort,
  couponNotAppliedWords,
  couponShortRefusal,
  couponShortWords,
  Words,
} from '../src/lib/couponUses';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import { translate, translateCount } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { batchStopText, refusalText } from '../src/lib/ownDraft';
import { tillRefusalText } from '../src/lib/useTillSend';
import { batchApproveBlockers, batchRow, changedItems } from '../src/lib/view';
import { mountPage, settle } from './sfc';
import { globalsAtLoad, takeBack } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const wordsIn = (lang: Lang): Words => ({
  t: (key, params) => translate(lang, key, params),
  tn: (key, count, params) => translateCount(lang, key, count, params),
});
const at = (limit: number, used: number, held: number) => ({
  code: 'TWICE',
  applied: false,
  message: 'the server’s words',
  limit: { limit, used, held },
});
const short = (o: Partial<CouponShort> = {}): CouponShort => ({
  code: 'TWICE',
  limit: 1,
  used: 1,
  sales: ['SINV-1003'],
  elsewhere: 0,
  raiseTo: 2,
  ...o,
});

const before = globalsAtLoad();
if (typeof navigator === 'undefined')
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { language: 'en' },
  });
// eslint-disable-next-line @typescript-eslint/no-var-requires
const shared =
  require('../src/lib/session') as typeof import('../src/lib/session');
before.lang = shared.session.lang;

test('327: the till says why, before the customer pays', (t) => {
  const en = wordsIn('en');
  const said = (limit: number, used: number, held: number) =>
    couponNotAppliedWords(at(limit, used, held), en);
  t.equal(
    said(3, 2, 1),
    'Coupon TWICE was not applied: it allows 3 uses; 2 have been used, and 1 is held by a sale waiting at a till. The price is without it.'
  );
  t.equal(
    said(1, 1, 0),
    'Coupon TWICE was not applied: it allows 1 use; 1 has been used. The price is without it.'
  );
  t.equal(
    said(2, 0, 2),
    'Coupon TWICE was not applied: it allows 2 uses; 2 are held by sales waiting at a till. The price is without it.'
  );
  for (const [limit, used, held] of [
    [3, 2, 1],
    [3, 1, 2],
    [1, 1, 0],
    [1, 0, 1],
  ])
    t.equal(
      said(limit, used, held),
      `Coupon TWICE was not applied: ${couponLimitWords({
        limit,
        used,
        held,
      })}`,
      'the same as the server says it'
    );
  t.equal(
    couponNotAppliedWords({ code: 'X', applied: false, message: 'why' }, en),
    'Coupon X was not applied: why',
    'any other reason, as before'
  );
  t.equal(
    couponNotAppliedWords(at(3, 2, 1), wordsIn('vi')),
    'Mã giảm giá TWICE không được áp dụng: mã cho phép dùng 3 lần; đã dùng 2 lần và 1 lần do lượt bán đang chờ tại quầy giữ. Giá đang tính là giá không có mã.'
  );
  t.equal(
    couponNotAppliedWords(at(3, 2, 1), wordsIn('pl')),
    'Kupon TWICE nie został zastosowany: pozwala na 3 użycia; wykorzystano 2, a 1 zajmuje sprzedaż czekająca przy kasie. Cena jest bez kuponu.'
  );
  t.end();
});

test('327: the owner reads how many uses are missing, and one way out', (t) => {
  const en = wordsIn('en');
  t.equal(
    couponShortWords(short(), en),
    'Coupon TWICE allows 1 use. It has been used 1 time, and this batch has 1 more sale with it (SINV-1003). Ask your agent to raise its limit to 2, then approve this batch. If you have rejected the batch already, choose “Ask for approval again” on the session’s page after that.'
  );
  t.equal(
    couponShortWords(
      short({ used: 0, sales: ['S-1', 'S-2'], elsewhere: 1, raiseTo: 3 }),
      en
    ),
    'Coupon TWICE allows 1 use. This batch has 2 sales with it (S-1, S-2). 1 sale with it is waiting in another till session. Ask your agent to raise its limit to 3, then approve this batch. If you have rejected the batch already, choose “Ask for approval again” on the session’s page after that.'
  );
  t.match(
    couponShortWords(short({ approved: true }), en),
    /Ask your agent to raise its limit to 2, then choose “Post it” on the batch’s page\.$/,
    'approved already: the owner posts it, with that page’s button'
  );
  t.match(
    couponShortWords(
      short({ sales: ['1', '2', '3', '4', '5', '6'], raiseTo: 7 }),
      en
    ),
    /6 more sales with it \(1, 2, 3, 4, 5, …\)/,
    'five numbers at most'
  );
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const w = wordsIn(lang);
    const button = w.t('till.session.requestAgain');
    for (const c of [
      short(),
      short({ used: 0, sales: ['S-1', 'S-2'], elsewhere: 5 }),
      short({ approved: true }),
    ]) {
      const said = couponShortWords(c, w);
      t.ok(
        said.includes(c.approved ? w.t('own.postNow') : button),
        `${lang}: names the button as it is`
      );
      t.notOk(/[{}]|couponShort\./.test(said), `${lang}: every word is there`);
    }
    t.notOk(
      /[{}]|till\.[a-z]/.test(couponNotAppliedWords(at(5, 5, 5), w)),
      `${lang}: and at the till`
    );
  }
  t.equal(
    ASK_AGAIN,
    en.t('till.session.requestAgain'),
    'the agent’s words name the same button'
  );
  t.equal(POST_IT, en.t('own.postNow'), 'and the button that posts it');
  t.end();
});

test('327: a refusal at approving, and where a post stopped', (t) => {
  Object.assign(shared.session, { lang: 'en' });
  const details = { couponsShort: [short()] };
  const t0 = shared.t as Words['t'];
  t.equal(
    refusalText(
      new ApiError(409, 'APPROVAL_STALE', 'the server', details),
      'decide.refused',
      t0
    ),
    `${couponShortWords(short(), wordsIn('en'))} Nothing was approved.`,
    'approving: the owner’s words, not the agent’s'
  );
  const stop = batchStopText(
    2,
    {
      schemaName: 'SalesInvoice',
      name: 'SINV-1003',
      code: 'APPROVAL_STALE',
      error: 'the server',
      details: { couponsShort: [short({ approved: true })] },
    },
    t0
  );
  t.ok(
    stop.includes('then choose “Post it” on the batch’s page.') &&
      !stop.includes('server'),
    `posting: ${stop}`
  );
  // At the till: its last use taken between the price and the sale.
  for (const code of ['PRICE_CHANGED', 'PAYMENT_MISMATCH'])
    t.equal(
      tillRefusalText(
        new ApiError(409, code, 'the server', { coupon: at(3, 2, 1) })
      ),
      `${t0(`till.refusal.${code}`)} ${couponNotAppliedWords(
        at(3, 2, 1),
        wordsIn('en')
      )}`,
      `${code}: the coupon’s words, not the server’s`
    );
  t.equal(couponShortRefusal({ couponsShort: [] }, wordsIn('en')), null);
  t.equal(couponShortRefusal(null, wordsIn('en')), null, 'any other: null');
  t.end();
});

const fact = (code: string, state = 'usedUp') => ({
  schemaName: 'SalesInvoice',
  name: `SINV-${code}`,
  status: 'pricing changed',
  pricingDrift: [`coupon ${code} is used up`],
  pricingDriftFacts: [{ kind: 'coupon', code, state }],
});
const batch = (o: Record<string, unknown> = {}): Any => ({
  id: 'APB-0327',
  kind: 'batch',
  action: 'submit',
  status: 'pending',
  effectiveStatus: 'pending',
  batchHash: 'a'.repeat(64),
  integrity: { ok: true },
  documents: 1,
  posted: 0,
  requestedBy: 'sample-cashier',
  requestReason: 'Till session (made up)',
  requestedAt: '2026-12-21T08:00:00.000Z',
  draftedBy: 'sample-cashier',
  decision: null,
  items: [],
  summary: {
    documents: 1,
    bySchema: { SalesInvoice: 1 },
    dateRange: { from: '2026-12-15', to: '2026-12-15' },
    accounts: [],
    totals: { debit: '90000.00', credit: '90000.00' },
    balanced: true,
    unbalanced: [],
    partial: [],
  },
  ...o,
});

test('327: what the batch’s page counts as a reason', (t) => {
  const used = batch({
    couponsShort: [short()],
    notCurrent: [fact('TWICE'), fact('OTHER'), fact('TWICE', 'off')],
  });
  t.deepEqual(
    changedItems(used).map((n) => [n.name, n.pricingDriftFacts?.[0]]),
    [
      ['SINV-OTHER', { kind: 'coupon', code: 'OTHER', state: 'usedUp' }],
      ['SINV-TWICE', { kind: 'coupon', code: 'TWICE', state: 'off' }],
    ],
    'a coupon that is only short of uses isn’t “changed since the request”'
  );
  t.deepEqual(
    batchApproveBlockers(
      batch({ couponsShort: [short()], notCurrent: [fact('TWICE')] })
    ),
    ['block.couponsShort'],
    'Approve isn’t offered, for that reason alone'
  );
  t.deepEqual(batchApproveBlockers(batch()), [], 'enough uses: offered');
  t.equal(batchRow(used).notCurrent, 3, 'the list flags it as before');
  t.deepEqual(stopReasons({ couponsShort: true, cantPost: true }), [
    'couponsShort',
    'cantPost',
  ]);
  t.deepEqual(
    blockersLeft(['block.couponsShort'], { couponsShort: true }),
    [],
    'said once'
  );
  t.end();
});

async function mount(row: Any, lang: Lang) {
  Object.assign(shared.session, {
    role: 'approver',
    name: 'Sample Owner',
    cashier: null,
    lang,
    companyView: null,
    company: { id: 'sample', name: 'Sample shop', currency: 'VND' },
  });
  Object.assign(shared.session.decider, {
    kind: 'human',
    humanName: 'Sample Owner',
  });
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
  const page = await mountPage(
    path.resolve(__dirname, '../src/pages/BatchDetail.vue'),
    {
      route: `/a/${String(row.id)}`,
      props: { id: row.id },
      mocks: {
        'lib/useApi': {
          api,
          token: () => 'synthetic-token',
          handleError: String,
        },
        'lib/build': { checkBuild: async () => false },
        'lib/download': { ...download },
        'lib/focusHeading': { ...focusHeading, focusAfter: async () => true },
        'lib/agentAccess': { ...agentAccess },
      },
    }
  );
  await settle(8);
  return page;
}
const plain = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ').trim();

test('327: the batch’s page', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const page = await mount(
      batch({ couponsShort: [short()], notCurrent: [fact('TWICE')] }),
      lang
    );
    try {
      t.equal(
        plain(page.text('coupons-short')),
        plain(couponShortWords(short(), wordsIn(lang))),
        `${lang}: the count and the way out`
      );
      t.notOk(page.one('not-current'), `${lang}: not “changed”`);
      t.ok(page.one('approve')?.props.disabled, `${lang}: no Approve yet`);
      t.notOk(page.one('reject')?.props.disabled, `${lang}: Reject is there`);
    } finally {
      page.unmount();
    }
  }
  // Approved, and the use taken since: only a person posts such a batch.
  const stuck = await mount(
    batch({
      status: 'approved',
      effectiveStatus: 'stale',
      decision: {
        decision: 'approve',
        approverId: 'Sample Owner',
        approverKind: 'human',
        reason: 'counted',
        at: '2026-12-21T09:00:00.000Z',
      },
      couponsShort: [short({ approved: true })],
      notCurrent: [fact('TWICE')],
    }),
    'en'
  );
  try {
    t.match(
      plain(stuck.text('coupons-short')),
      /then choose “Post it” on the batch’s page\.$/,
      'approved already: which button, and where'
    );
    t.equal(plain(stuck.text('own-post-send')), 'Post it', 'and it is there');
  } finally {
    stuck.unmount();
  }
  const free = await mount(batch(), 'en');
  try {
    t.notOk(free.one('coupons-short'), 'enough uses: nothing is said');
    t.notOk(free.one('approve')?.props.disabled, 'and Approve is offered');
  } finally {
    free.unmount();
  }
});

test('327: cleanup', (t) => {
  takeBack(t, before, shared);
});
