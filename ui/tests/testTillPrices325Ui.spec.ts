/**
 * Issue 325 on the pages: what an approver reads of a till session whose
 * prices changed after its sales, or while the till was open, and why a sale
 * can't be taken as paid. In every language. Made-up data.
 */
import path from 'path';
import test from 'tape';
import * as agentAccess from '../src/lib/agentAccess';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import type { Words } from '../src/lib/couponUses';
import { translate, translateCount } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import {
  changedWhileOpenAbove,
  changedWhileOpenWords,
  noProofWords,
  pricePaidWords,
  pricesPaidAbove,
} from '../src/lib/tillPrices';
import type { ChangedWhileOpen, PricePaid } from '../src/lib/tillPrices';
import { TILL_REFUSAL_CODES } from '../src/lib/till';
import { mountPage, settle, textOf } from './sfc';
import { globalsAtLoad, takeBack } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const wordsIn = (lang: Lang): Words => ({
  t: (key, params) => translate(lang, key, params),
  tn: (key, count, params) => translateCount(lang, key, count, params),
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

const off = (value: string) => ({ kind: 'percentage' as const, value });
const paid = (o: Partial<PricePaid> = {}): PricePaid => ({
  kind: 'rule',
  name: 'PRLE-1001',
  title: 'Summer',
  item: 'Coffee',
  atSale: off('10'),
  now: { state: 'changed', discount: off('5') },
  changedAt: null,
  changedBy: null,
  sales: ['SINV-1001', 'SINV-1002'],
  total: '180000.00',
  ...o,
});
const open = (o: Partial<ChangedWhileOpen> = {}): ChangedWhileOpen => ({
  name: 'PRLE-1001',
  title: 'Summer',
  item: 'Coffee',
  changedAt: '2026-12-24',
  changedBy: 'shop-agent',
  before: off('10'),
  isNew: false,
  atSale: off('90'),
  sales: ['SINV-1003'],
  firstSaleAt: '2026-12-24T07:11:00.000Z',
  lessPaid: '80000.00',
  lessThanWithoutRule: '90000.00',
  ...o,
});
const en = wordsIn('en');
const plain = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ').trim();

test('325: what changed after the sales, in words', (t) => {
  const said = (o: Partial<PricePaid>) =>
    plain(pricePaidWords(paid(o), en, 'VND'));
  t.equal(
    said({}),
    'Summer on Coffee: 10% off at the sale, changed since to 5% off.'
  );
  t.equal(
    said({ now: { state: 'off', discount: off('10') } }),
    'Summer on Coffee: 10% off at the sale, switched off since.'
  );
  t.match(
    said({ now: { state: 'notApplicable', discount: off('10') } }),
    /^Summer on Coffee: 10% off at the sale\. Its dates or limits were changed since/
  );
  const none = { atSale: null, item: null };
  for (const [kind, state] of [
    ['coupon', 'off'],
    ['coupon', 'notApplicable'],
    ['loyaltyProgram', 'off'],
  ] as const)
    for (const lang of LANGS) {
      const text = pricePaidWords(
        paid({ ...none, kind, title: 'CLUB', now: { state, discount: null } }),
        wordsIn(lang),
        'VND'
      );
      t.ok(
        text.includes('CLUB') && !/tillPrices|[{}]/.test(text),
        `${lang}: ${text}`
      );
    }
  t.match(
    said({ changedAt: '2026-12-24', changedBy: 'shop-agent' }),
    /Changed .+ by shop-agent\.$/
  );
  t.match(said({ changedAt: '2026-12-24' }), /Changed [^y]+\.$/);
  t.end();
});

test('325: a rule changed while the till was open, in words', (t) => {
  const said = (o: Partial<ChangedWhileOpen>) =>
    plain(changedWhileOpenWords(open(o), en, 'VND'));
  t.match(
    said({}),
    /^Summer on Coffee was changed .+, from 10% off to 90% off\. By shop-agent\. Before tax, the customers paid 80,000 VND less than with the rule before\.$/
  );
  t.match(said({ lessPaid: '-500.00' }), /paid 500.* more than/);
  t.notOk(/customers paid/.test(said({ lessPaid: '0.00' })), 'nothing for 0');
  const unknown = { lessPaid: null, lessThanWithoutRule: null };
  t.notOk(/customers paid/.test(said(unknown)), 'nor unknown');
  t.match(
    said({ isNew: true, before: null, lessPaid: null }),
    /was made .+: 90% off\..* the customers paid 90[,.]?000.* less than without a price rule\.$/
  );
  t.match(
    said({ lessPaid: null, lessThanWithoutRule: '-500.00' }),
    /paid 500.* more than without a price rule\.$/
  );
  t.match(
    said({ before: null, changedBy: null }),
    /was changed .+\. At the sale it gave 90% off\./
  );
  for (const lang of LANGS)
    for (const o of [{}, { isNew: true }, { lessPaid: null }])
      t.notOk(
        /tillPrices|[{}]/.test(
          changedWhileOpenWords(open(o), wordsIn(lang), 'VND')
        ),
        lang
      );
  // It's read beside a decision: the amount names its currency.
  for (const [lang, less] of [
    ['en', /paid 80,000 VND less/],
    ['vi', /ít hơn 80\.000 VND so với/],
    ['pl', /o 80 000 VND mniej/],
  ] as const) {
    shared.session.lang = lang;
    for (const text of [
      changedWhileOpenWords(open(), wordsIn(lang), 'VND'),
      changedWhileOpenAbove([open()], wordsIn(lang), 'VND'),
    ])
      t.match(plain(text), less, lang);
  }
  shared.session.lang = 'en';
  t.end();
});

test('325: a sale with two changes counts once above the decision', (t) => {
  const two = [paid(), paid({ item: 'Tea', sales: ['SINV-1002'] })];
  t.match(pricesPaidAbove(two, en), /^2 sales post at the prices/);
  t.match(pricesPaidAbove([two[1]], en), /^1 sale posts at the price/);
  const above = (...rows: ChangedWhileOpen[]) =>
    plain(changedWhileOpenAbove(rows, en, 'VND'));
  t.match(above(open(), open()), /^1 sale was priced.+paid 160[,.]?000.* less/);
  t.match(
    above(open(), open({ lessPaid: null })),
    /paid 180[,.]?000.* less than without a price rule\.$/,
    'one has no rule before: both against none'
  );
  t.notOk(
    /paid/.test(
      above(open(), open({ lessPaid: null, lessThanWithoutRule: null }))
    ),
    'not a part'
  );
  t.end();
});

test('325: the till’s refusal has words of its own', (t) => {
  t.ok((TILL_REFUSAL_CODES as readonly string[]).includes('SALE_NOT_RECORDED'));
  t.equal(
    translate('en', 'till.refusal.SALE_NOT_RECORDED'),
    'The sale wasn’t recorded. Try again.'
  );
  t.end();
});

const batch = (o: Any = {}): Any => ({
  id: 'APB-0001',
  kind: 'batch',
  action: 'submit',
  status: 'pending',
  effectiveStatus: 'pending',
  batchHash: 'c'.repeat(64),
  integrity: { ok: true, itemsVerified: 0, problem: null },
  signatureCheck: null,
  signed: false,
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
    waitingCount: async () => 0,
  };
  const page = await mountPage(
    path.resolve(__dirname, '../src/pages/BatchDetail.vue'),
    {
      route: `/a/${String(row.id)}`,
      props: { id: row.id },
      mocks: {
        'lib/useApi': { api, token: () => 'synthetic', handleError: String },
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

test('325: the batch’s page', async (t) => {
  for (const lang of LANGS) {
    const page = await mount(
      batch({ pricesPaid: [paid()], changedWhileOpen: [open()] }),
      lang
    );
    try {
      const words = wordsIn(lang);
      t.ok(
        plain(page.text('till-prices-paid')).includes(
          plain(pricePaidWords(paid(), words, 'VND'))
        ),
        `${lang}: what changed`
      );
      for (const name of paid().sales)
        t.ok(page.text('till-prices-paid').includes(name), `${lang}: ${name}`);
      t.ok(
        plain(page.text('till-prices-open')).includes('SINV-1003'),
        `${lang}: the sale after the change`
      );
      t.notOk(page.one('approve')?.props.disabled, `${lang}: Approve is there`);
      t.notOk(page.one('no-proof'));
    } finally {
      page.unmount();
    }
    const none = await mount(batch(), lang);
    t.notOk(none.one('till-prices-paid') ?? none.one('till-prices-open'));
    t.notOk(none.one('notice-above'), `${lang}: nothing changed, nothing said`);
    none.unmount();
  }
});

test('325: many changes, and after the decision', async (t) => {
  const pricesPaid = Array.from({ length: 5 }, (_, i) =>
    paid({ item: `Tea ${i + 1}`, sales: [`SINV-${2001 + i}`] })
  );
  for (const lang of LANGS) {
    const page = await mount(batch({ pricesPaid }), lang);
    const rows = () => page.byTest('till-prices-paid-row').length;
    t.equal(rows(), 3, `${lang}: the first three`);
    t.equal(
      plain(page.text('till-prices-all')),
      plain(wordsIn(lang).t('tillPrices.showAll', { count: 5 }))
    );
    await page.click('till-prices-all');
    await settle(4);
    t.equal(rows(), 5, `${lang}: then all`);
    t.notOk(page.one('till-prices-all'));
    page.unmount();
  }
  const decision = {
    status: 'approved',
    by: 'Sample Owner',
    kind: 'human',
    reason: 'ok',
    at: '2026-12-21T09:00:00.000Z',
  };
  for (const [effectiveStatus, tone] of [
    ['approved', 'info'],
    ['posted', undefined],
  ] as const) {
    const page = await mount(
      batch({
        status: 'approved',
        effectiveStatus,
        posted: effectiveStatus === 'posted' ? 1 : 0,
        decision,
        pricesPaid,
        changedWhileOpen: [open()],
      }),
      'en'
    );
    for (const kind of ['paid', 'open'])
      t.equal(
        page.one(`till-prices-${kind}`)?.props['data-tone'],
        tone,
        `${effectiveStatus}, ${kind}`
      );
    t.notOk(page.one('notice-above'), 'nothing left to decide');
    page.unmount();
  }
});

test('325: a sale that can’t be taken as paid', async (t) => {
  const item = (name: string, noProof?: string) => ({
    schemaName: 'SalesInvoice',
    name,
    status: 'pricing changed',
    pricingDrift: ['english'],
    pricingDriftFacts: [
      { kind: 'rule', rule: 'PRLE-1001', item: 'Coffee', state: 'changed' },
    ],
    noProof,
  });
  const notCurrent = [
    item('SINV-1', 'noRecord'),
    item('SINV-2', 'saleChanged'),
    item('SINV-3'),
  ] as Any[];
  for (const lang of LANGS) {
    const page = await mount(
      batch({ effectiveStatus: 'stale', notCurrent }),
      lang
    );
    const { t: words } = wordsIn(lang);
    t.deepEqual(
      page.byTest('no-proof').map((n) => plain(textOf(n))),
      noProofWords({ notCurrent }, words).map(plain),
      `${lang}: why, and the way out, once each`
    );
    t.ok(
      plain(page.text('not-current')).includes(
        plain(words('tillPrices.notCurrent', { count: 3 }))
      ),
      `${lang}: not “ask the agent to request again”`
    );
    const approve = page.one('approve');
    t.ok(!approve || approve.props.disabled, `${lang}: no Approve`);
    page.unmount();
  }
  t.equal(
    noProofWords({ notCurrent: [item('SINV-3')] as Any }, en.t).length,
    0
  );
});

test('325: cleanup', (t) => {
  takeBack(t, before, shared);
});
