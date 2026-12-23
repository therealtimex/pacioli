/**
 * Issue 321: what the pages say of VAT added to a sale in a company that pays
 * it as a percentage of revenue: on an approval, a batch and a draft's own
 * page, in the approvals list, on the form's line, and the accountant's list
 * on "VAT to check". Each case has its own way out. All data synthetic.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { check } from '../gallery/refundChecks';
import * as build from '../src/lib/build';
import { lineRefusalWords } from '../src/lib/draftForm';
import * as format from '../src/lib/format';
import * as focusHeading from '../src/lib/focusHeading';
import { translate } from '../src/lib/i18n';
import { approvalRow } from '../src/lib/view';
import { LANGUAGES } from '../src/locales';
import { mountPage, settle } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const src = (p: string) => path.resolve(__dirname, '../src', p);
const w = LANGUAGES.find((l) => l.code === 'en')!.messages as Record<
  string,
  string
>;
let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function useSession() {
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
    lang: 'en',
    companyView: null,
    company: {
      id: 'sample-vn',
      name: 'Sample VN (synthetic)',
      currency: 'VND',
      timeZone: 'Asia/Ho_Chi_Minh',
    },
  });
}

const ITEM = {
  item: 'Cup',
  group: null as string | null,
  priceLists: [],
  pricingRules: [],
};
const NOTE = {
  who: 'direct',
  amount: '100000.00',
  issued: null,
  date: '2026-08-05',
  ask: null as string | null,
  since: null as Any,
  till: null,
  template: null,
  items: [] as Any[],
  schemaName: 'SalesInvoice',
  name: 'SINV-1001',
};
const words = (key: string, params: Record<string, string> = {}) =>
  translate('en', `vatOnSale.${key}`, params);

async function notice(notes: Any[], more: Any = {}, click?: string) {
  useSession();
  const m = await mountPage(src('components/VatOnDirectSaleNotice.vue'), {
    props: {
      notes: notes.map((n) => ({ ...NOTE, ...n })),
      currency: 'VND',
      context: 'approval',
      status: 'pending',
      ...more,
    },
    mocks: {
      'lib/focusHeading': { ...focusHeading, focusAfter: async () => true },
    },
  });
  await settle(4);
  if (click) {
    await m.click(click);
    await settle(4);
  }
  const text = (id: string) =>
    m.one(`vat-on-sale-${id}`) ? m.text(`vat-on-sale-${id}`) : null;
  const out = {
    said: text('said'),
    again: text('again'),
    issued: text('issued'),
    till: text('till'),
    since: m.byTest('vat-on-sale-since').length ? text('since') : null,
    ask: text('askMethod') ?? text('askTaxpayer'),
    template: text('template'),
    more: text('all'),
    documents: ['again', 'issued', 'till'].map((g) => text(`${g}-documents`)),
  };
  m.unmount();
  return out;
}

test('a sale: who the company is, how much, and the way out', async (t) => {
  const one = await notice([{}]);
  t.ok(one.said?.startsWith(words('who.direct')));
  t.ok(/100[.,]000/.test(one.said ?? '') && one.said?.includes('33311'));
  t.equal(one.again, words('reject'));
  t.deepEqual(
    [one.issued, one.till, one.documents],
    [null, null, [null, null, null]]
  );
  for (const [who, key] of [
    ['micro', 'micro'],
    ['household', 'household'],
    ['landlord', 'household'],
  ])
    t.ok((await notice([{ who }])).said?.startsWith(words(`who.${key}`)), who);

  const own = await notice([{ items: [ITEM] }]);
  t.equal(own.again, `${words('reject')} ${words('items')}`);
  const inGroup = await notice([{ items: [{ ...ITEM, group: 'Drinks' }] }]);
  t.equal(
    inGroup.again,
    `${words('reject')} ${words('itemsGroup')}`,
    'a group’s tax: never the item’s own off'
  );
  const listed = await notice([
    { items: [{ ...ITEM, priceLists: ['Retail'] }] },
  ]);
  t.ok(listed.again?.endsWith(words('prices')), 'a price list too');
  for (const more of [{ context: 'draft' }, { status: 'approved' }])
    t.equal(
      (await notice([{}], more)).again,
      words('change'),
      'nothing to reject'
    );
  t.ok((await notice([{ template: 'Rent' }])).template?.includes('Rent'));
  t.end();
});

test('a VAT invoice given already, and a till sale: never "reject this"', async (t) => {
  const given = await notice([{ issued: '00000123', items: [ITEM] }]);
  t.equal(given.issued, words('issued', { number: '00000123' }));
  t.equal(given.again, null);
  const till = await notice([{ till: 'TILL-1', items: [ITEM] }]);
  t.ok(till.till?.includes('don’t reject the session'));
  t.ok(till.till?.includes(w['purchaseVat.title']), 'the list by its name');
  t.ok(till.till?.endsWith(words('tillItems')));
  t.equal(till.again, null);
  t.end();
});

test('around a change: the day decides, is asked for, or is the accountant’s', async (t) => {
  const since = { day: '2026-08-01', taxpayer: false };
  const open = await notice([{ since }]);
  const saidDay = (key: string, date: string) =>
    words(key, { day: format.day(date) });
  t.equal(open.since, saidDay('since', '2026-08-01'));
  t.equal(open.again, words('reject'), 'and then the way out as before');
  const other = await notice([{ since: { ...since, taxpayer: true } }]);
  t.equal(other.since, saidDay('sinceTaxpayer', '2026-08-01'));
  t.equal((await notice([{ since, issued: '7' }])).since, null);
  for (const ask of ['askMethod', 'askTaxpayer']) {
    const one = await notice([{ ask, date: '2026-07-30', issued: '7' }]);
    t.equal(one.ask, saidDay(ask, '2026-07-30'), ask);
    t.deepEqual([one.again, one.issued, one.since], [null, null, null]);
    t.notOk(one.said?.includes(words('who.direct')), 'nor that it has no VAT');
  }
  const batch = await notice(
    [
      { since },
      { name: 'SINV-1002', since },
      { name: 'SINV-1003', ask: 'askMethod', date: '2026-07-30' },
    ],
    { context: 'batch' }
  );
  t.equal(batch.since, saidDay('since', '2026-08-01'), 'once');
  t.equal(batch.ask, words('askMethodMany'));
  t.end();
});

test('a batch: one notice, each document under its own way out', async (t) => {
  const mixed = await notice(
    [{}, { name: 'SINV-1002', issued: '7' }, { name: 'SINV-1003', till: 'T' }],
    { context: 'batch' }
  );
  t.ok(mixed.said?.includes('These 3 invoices'));
  t.ok(/300[.,]000/.test(mixed.said ?? ''));
  t.deepEqual(mixed.documents, [
    'SINV-1001',
    'SINV-1002, invoice 7',
    'SINV-1003',
  ]);
  const thirty = Array.from({ length: 30 }, (_, i) => ({
    name: `SINV-${1001 + i}`,
  }));
  const count = (x: { documents: (string | null)[] }) =>
    (x.documents[0]?.match(/SINV-/g) ?? []).length;
  const some = await notice(thirty, { context: 'batch' });
  t.deepEqual([count(some), some.more?.includes('30')], [10, true]);
  const all = await notice(thirty, { context: 'batch' }, 'vat-on-sale-all');
  t.deepEqual([count(all), all.more], [30, null]);
  t.end();
});

test('above the decision: how much, and a jump to the whole notice', async (t) => {
  useSession();
  const above = async (notes: Any[]) => {
    const m = await mountPage(src('components/VatOnDirectSaleAbove.vue'), {
      props: { notes: notes.map((n) => ({ ...NOTE, ...n })), currency: 'VND' },
    });
    await settle(2);
    const out = m.one('vat-on-sale-above') ? m.text('vat-on-sale-above') : null;
    m.unmount();
    return out;
  };
  const one = await above([{}]);
  t.ok(one?.includes(words('title')) && one.includes(words('see')));
  t.ok(/This invoice books 100[.,]000/.test(one ?? ''), String(one));
  t.ok(
    /These 3 invoices book 300[.,]000/.test((await above([{}, {}, {}])) ?? '')
  );
  t.equal(await above([]), null, 'nothing to say');
  // Before the panel in the page's order, so on a narrow screen too.
  for (const page of ['ApprovalDetail', 'BatchDetail']) {
    const text = fs.readFileSync(src(`pages/${page}.vue`), 'utf8');
    const at = text.indexOf('<VatOnDirectSaleAbove');
    t.ok(at > 0 && at < text.indexOf('<DecidePanel'), page);
  }
  t.end();
});

/** The batch page, of one waiting sale with the note. */
async function batchPage(more: Any = {}, role = 'approver') {
  useSession();
  shared!.session.role = role as Any;
  const row = {
    id: 'APB-0321',
    kind: 'batch',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    batchHash: 'a'.repeat(64),
    integrity: { ok: true },
    documents: 1,
    posted: 0,
    requestedBy: 'sample-agent',
    requestReason: 'One sale (synthetic)',
    requestedAt: '2026-08-05T08:00:00.000Z',
    draftedBy: 'sample-agent',
    decision: null,
    items: [],
    summary: {
      documents: 1,
      bySchema: { SalesInvoice: 1 },
      dateRange: { from: '2026-08-05', to: '2026-08-05' },
      accounts: [],
      totals: { debit: '0.00', credit: '0.00' },
      balanced: true,
      unbalanced: [],
      partial: [],
    },
    vatsOnDirectSales: [NOTE],
    ...more,
  };
  const m = await mountPage(src('pages/BatchDetail.vue'), {
    route: '/a/APB-0321',
    props: { id: row.id },
    mocks: {
      'lib/useApi': {
        api: {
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
          waitingCount: async () => 0,
        },
        token: () => 'synthetic-token',
        handleError: String,
      },
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/focusHeading': { ...focusHeading, focusAfter: async () => true },
    },
  });
  await settle(8);
  const out = [m.one('vat-on-sale'), m.one('vat-on-sale-above')].map(Boolean);
  // Issue 317's, when the batch also has a refund to check.
  if (m.one('refund-above')) {
    out.push(true);
  }
  m.unmount();
  return out;
}

test('a batch’s page: the notice, and the short one above the decision', async (t) => {
  t.deepEqual(await batchPage(), [true, true], 'waiting for a decision');
  t.deepEqual(await batchPage({ vatsOnDirectSales: [] }), [false, false]);
  t.deepEqual(
    await batchPage({}, 'viewer'),
    [true, false],
    'a viewer decides nothing'
  );
  const refund = {
    schemaName: 'Payment',
    name: 'PAY-1009',
    date: '2026-08-05',
    party: 'Blue Door Café',
    amount: '200.00',
    refundChecks: [check()],
  };
  t.deepEqual(
    await batchPage({ documents: 2, items: [refund] }),
    [true, true, true],
    'a sale with VAT and a refund to check: both are said'
  );
  t.end();
});

test('the list of approvals marks it, and the form names the item', (t) => {
  const row = (o: Any) =>
    approvalRow({
      id: 'APR-1',
      schemaName: 'SalesInvoice',
      name: 'SINV-1001',
      status: 'pending',
      effectiveStatus: 'pending',
      snapshot: {},
      ...o,
    } as Any).flags;
  t.ok(row({ vatOnDirectSale: NOTE }).includes('flag.vatOnDirectSale'));
  t.notOk(row({}).includes('flag.vatOnDirectSale'));
  t.ok(w['flag.vatOnDirectSale'], 'in words');
  const facts = { item: 'Cup', tax: 'VAT-10-OUT', group: 'Drinks' };
  for (const code of ['ITEM_TAX_ON_REVENUE', 'ITEM_TAX_ON_REVENUE_GROUP']) {
    const said = lineRefusalWords({ code, facts });
    for (const lang of ['en', 'vi', 'pl'] as const) {
      const s = translate(lang, said!.key, said!.params);
      t.ok(s.includes('Cup') && s.includes('VAT-10-OUT'), `${code} ${lang}`);
      t.notOk(/[{}]/.test(s));
    }
  }
  t.end();
});

const SALE = {
  schemaName: 'SalesInvoice',
  name: 'SINV-1001',
  date: '2026-08-05',
  party: 'Sample Customer',
  amount: '100000.00',
  notes: [] as string[],
  closed: false,
  earlierYear: false,
  issued: null as string | null,
  ask: null as string | null,
  since: null as Any,
};
async function page(rows: Any[], items: Any[] = []) {
  useSession();
  const none = { rows: [], total: '0.00' };
  const m = await mountPage(src('pages/PurchaseVat.vue'), {
    route: '/purchase-vat',
    mocks: {
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/focusHeading': { ...focusHeading, focusAfter: async () => true },
      'lib/useApi': {
        api: {
          view: async () => ({
            purchaseVat: { toCost: none, toDeduct: none, balance133: '0.00' },
            salesVat: { rows, total: '100000.00', items },
          }),
        },
        token: () => 'synthetic-token',
        handleError: String,
      },
    },
  });
  await settle(8);
  return m;
}
const s = (key: string) => w[`salesVat.${key}`];

test('the accountant’s list: only the steps a row here needs', async (t) => {
  let p = await page(
    [SALE],
    [
      { item: 'Cup', tax: 'VAT-10-OUT', group: null, fullRate: '1100000.00' },
      { item: 'Nut', tax: 'VAT-10-OUT', group: 'Food', fullRate: '13.20' },
    ]
  );
  t.equal(p.one('purchase-vat-none'), null, 'sales alone are something');
  t.equal(p.byTest('sales-vat-row').length, 1);
  let steps = p.text('sales-vat-steps');
  t.ok(steps.includes(s('askFirst')) && steps.includes(s('again')));
  t.ok(steps.includes(s('entry')) && steps.includes(s('ownVat')));
  t.notOk(steps.includes(s('entrySession')) || steps.includes(s('issued')));
  t.ok(/Cup.*VAT-10-OUT.*1[.,]100[.,]000/.test(p.text('sales-vat-items')));
  t.ok(
    /Nut.*13[.,]2.*Food/.test(p.text('sales-vat-items')),
    'exact, and its group'
  );
  p.unmount();

  p = await page([{ ...SALE, issued: '00000123' }]);
  steps = p.text('sales-vat-steps');
  t.ok(steps.includes(s('issued')));
  t.notOk(steps.includes(s('again')) || steps.includes(s('entry')));
  t.ok(p.text('sales-vat-issued').includes('00000123'));
  p.unmount();

  p = await page([
    { ...SALE, since: { day: '2026-08-01', taxpayer: false } },
    { ...SALE, name: 'SINV-1002', ask: 'askMethod', issued: '7' },
  ]);
  steps = p.text('sales-vat-steps');
  t.equal(
    p.text('sales-vat-since'),
    translate('en', 'salesVat.since', { day: format.day('2026-08-01') })
  );
  t.equal(
    p.text('sales-vat-askMethod').replace(/\s+/g, ' ').trim(),
    words('askMethodMany')
  );
  const group = (id: string) => p.text(id).replace(/\s+/g, ' ');
  const [asked, others] = [group('sales-vat-asked'), group('sales-vat-others')];
  t.ok(asked.includes(s('askedTitle')) && asked.includes('SINV-1002'));
  t.ok(others.includes(s('others')) && others.includes('SINV-1001'));
  t.notOk(asked.includes('SINV-1001') || others.includes('SINV-1002'));
  t.ok(
    asked.includes('100,000') && !asked.includes('200,000'),
    'its own total'
  );
  t.notOk(asked.includes(s('why')), 'never that its VAT isn’t owed');
  t.ok(steps.includes(s('othersSteps')), 'whose steps they are');
  const page1 = p.text('sales-vat');
  t.ok(
    page1.indexOf('SINV-1002') < page1.indexOf('SINV-1001') &&
      page1.indexOf('SINV-1001') < page1.indexOf(s('askFirst')),
    'both groups before the steps'
  );
  t.equal(p.text('sales-vat').split(s('why')).length, 2, 'said once');
  t.equal(p.text('sales-vat-ask'), s('askRow'));
  t.ok(steps.includes(s('again')) && !steps.includes(s('issued')));
  p.unmount();

  p = await page([{ ...SALE, ask: 'askTaxpayer' }]);
  t.ok(p.text('sales-vat-asked').includes(words('askTaxpayerMany')));
  t.equal(p.one('sales-vat-steps'), null, 'nothing is cancelled, no entry');
  t.equal(p.one('sales-vat-others'), null);
  t.equal(p.byTest('sales-vat-row').length, 1);
  t.notOk(p.text('sales-vat').includes(s('why')));
  p.unmount();

  p = await page([
    {
      ...SALE,
      schemaName: 'TillSession',
      name: 'TILL-1',
      party: null,
      sales: { count: 3, link: 'SINV-1002' },
    },
  ]);
  steps = p.text('sales-vat-steps');
  t.ok(steps.includes(s('entrySession')), 'one entry for a session');
  t.notOk(steps.includes(s('again')), 'nobody cancels a till sale');
  t.ok(/3 sales.*SINV-1002/.test(p.text('sales-vat-session')));
  p.unmount();

  p = await page([{ ...SALE, earlierYear: true, closed: true }]);
  steps = p.text('sales-vat-steps');
  t.ok(steps.includes(s('earlierYear')));
  t.notOk(steps.includes(s('entry')), 'the accountant decides first');
  t.ok(p.one('sales-vat-closed') && p.one('sales-vat-earlier-year'));
  p.unmount();

  p = await page(
    Array.from({ length: 30 }, (_, i) => ({
      ...SALE,
      name: `SINV-${1001 + i}`,
    }))
  );
  t.equal(p.byTest('sales-vat-row').length, 25);
  await p.click('sales-vat-all');
  await settle(4);
  t.equal(p.byTest('sales-vat-row').length, 30, 'the rest in place');
  p.unmount();

  p = await page(
    Array.from({ length: 31 }, (_, i) => ({
      ...SALE,
      name: `SINV-${1001 + i}`,
      ask: i ? ('askMethod' as const) : null,
    }))
  );
  t.ok(
    p.text('sales-vat-others').includes('SINV-1001'),
    'many for the accountant never hide the others'
  );
  t.equal(p.byTest('sales-vat-row').length, 26);
  await p.click('sales-vat-all');
  await settle(4);
  t.equal(p.byTest('sales-vat-row').length, 31);
  p.unmount();

  p = await page([]);
  t.ok(p.one('purchase-vat-none'));
  t.equal(p.one('sales-vat'), null);
  p.unmount();
  t.end();
});

test('globals taken back', (t) => {
  takeBack(t, before, shared);
});
