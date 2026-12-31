/**
 * Issue 287: what the pages say of VAT a company can't deduct: a journal
 * entry that puts it on 133, and a bill that has it in its cost. On an
 * approval, a batch (one notice for all its documents) and a draft's own
 * page, and the mark in the approvals list. None once posted. All data
 * synthetic.
 */
import path from 'path';
import test from 'tape';
import * as agentAccess from '../src/lib/agentAccess';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import { approvalRow } from '../src/lib/view';
import { LANGUAGES } from '../src/locales';
import { mountPage, renderSfc, settle, textOf } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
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
  Object.assign(shared.session.decider, {
    kind: 'human',
    humanName: 'Sample Owner',
  });
}

const NOTE = {
  who: 'micro',
  group: 2,
  date: '2026-08-05',
  amount: '1200000.00',
  incomeTax: true,
  template: null as string | null,
  message: 'for the agent',
};
const BILL = {
  who: 'micro',
  group: 2,
  incomeTax: true,
  date: '2026-08-05',
  amount: '1200000.00',
  selfOwed: null as string | null,
  left: [] as Any[],
  earlierYear: null as string | null,
  message: 'for the agent',
};
const left = (o: Any = {}) => ({
  item: 'Tea',
  kind: 'price',
  receipts: ['PREC-1001'],
  check: false,
  amount: '1750000.00',
  ...o,
});
const DOC = {
  schemaName: 'JournalEntry',
  name: 'SINV-9287',
  date: '2027-01-05',
  entryType: 'Journal Entry',
  accounts: [
    { account: '131 - Receivable', debit: '1100000.00', credit: '0.00' },
    { account: '5111 - Sales', debit: '0.00', credit: '1100000.00' },
  ],
};
const HASH = 'f'.repeat(64);
const ASKED = {
  action: 'submit',
  status: 'pending',
  effectiveStatus: 'pending',
  requestedBy: 'sample-agent',
  requestReason: 'December goods (synthetic)',
  requestedAt: '2027-01-05T02:00:00.000Z',
  draftedBy: null,
  decision: null,
  posted: null,
  lapsed: null,
};
const approval = (o: Any = {}): Any => ({
  ...ASKED,
  id: 'APR-9287',
  kind: 'single',
  schemaName: DOC.schemaName,
  name: DOC.name,
  current: true,
  snapshotValid: true,
  contentHash: HASH,
  currentContentHash: HASH,
  documentStatus: 'Draft',
  selfApproved: false,
  submitRefusals: [],
  imbalance: null,
  snapshot: DOC,
  posting: DOC.accounts.map((a) => ({ ...a, party: null })),
  postingChecked: true,
  postsDifferently: null,
  vatNotDeducted: NOTE,
  ...o,
});
const batch = (): Any => ({
  ...ASKED,
  id: 'APB-9287',
  kind: 'batch',
  batchHash: HASH,
  integrity: { ok: true },
  documents: 1,
  posted: 0,
  vatsNotDeducted: [{ schemaName: DOC.schemaName, name: DOC.name, ...NOTE }],
  items: [
    {
      ...DOC,
      position: 1,
      party: null,
      total: '1100000.00',
      currency: 'VND',
      contentHash: HASH,
      posted: null,
      importSource: null,
      claimReceipts: null,
      snapshot: DOC,
    },
  ],
  summary: {
    documents: 1,
    bySchema: { JournalEntry: 1 },
    dateRange: { from: DOC.date, to: DOC.date },
    accounts: DOC.accounts,
    totals: { debit: '1100000.00', credit: '1100000.00' },
    balanced: true,
    unbalanced: [],
    partial: [],
  },
});

async function open(
  file: string,
  route: string,
  props: Any,
  api: Any,
  click?: string
) {
  useSession();
  const m = await mountPage(path.join(pages, file), {
    route,
    props,
    mocks: {
      'lib/useApi': {
        api: {
          listInbox: async () => ({ requests: [], waitingCount: 0 }),
          approvalSettings: async () => ({
            settings: {
              requireSecondApprover: false,
              purchaseOrderApprovalAbove: null,
            },
          }),
          view: async () => ({ rows: [], actions: [] }),
          waitingCount: async () => 0,
          ...api,
        },
        token: () => 'synthetic-token',
        handleError: String,
      },
      'lib/build': { checkBuild: async () => false },
      'lib/download': { ...download },
      'lib/focusHeading': { ...focusHeading, focusAfter: async () => true },
      'lib/agentAccess': { ...agentAccess },
    },
  });
  await settle(12);
  const text = (id: string) => (m.one(id) ? m.text(id) : null);
  const each = (id: string) =>
    m.byTest(id).map((n) => textOf(n).replace(/\s+/g, ' ').trim());
  if (click) {
    await m.click(click);
    await settle(4);
  }
  const said = m.one('vat-not-deducted') && {
    said: text('vat-not-deducted-said'),
    todo: text('vat-not-deducted-do'),
    template: text('vat-not-deducted-template'),
    name: text('vat-not-deducted-documents'),
    notices: m.byTest('vat-not-deducted').length,
    each: text('vat-not-deducted-each'),
    more: text('vat-not-deducted-all'),
    reasons: each('vat-not-deducted-said'),
  };
  const cost = m.one('vat-in-cost') && {
    said: text('vat-in-cost-said'),
    left: each('vat-in-cost-left'),
    documents: text('vat-in-cost-documents'),
    first: text('vat-in-cost-first'),
    more: text('vat-in-cost-all'),
    notices: m.byTest('vat-in-cost').length,
    level: String(m.one('vat-in-cost')?.props['data-level']),
    heading: text('vat-in-cost-heading'),
    above: each('notice-above'),
  };
  m.unmount();
  return { ...said, cost };
}
const k = (key: string) => w[`vatNotDeducted.${key}`];
const single = (o: Any) =>
  open(
    'ApprovalDetail.vue',
    '/a/APR-9287',
    { id: 'APR-9287' },
    { getApproval: async () => ({ approval: approval(o) }) }
  );
const APPROVED = { status: 'approved', effectiveStatus: 'approved' };

test('an entry on 133: who, what, and the way out', async (t) => {
  const said = await single({});
  t.ok(said.said?.includes('(tax group 2)'), 'the group');
  t.ok(/1[.,]200[.,]000/.test(said.said ?? ''), 'the amount');
  t.ok(said.said?.endsWith(k('incomeTax')), 'the income tax');
  t.equal(said.todo, k('reject.entry'));
  t.deepEqual([said.template, said.name], [null, null]);
  t.notOk(
    (await single({ vatNotDeducted: undefined })).notices,
    'nothing to say: no note'
  );
  const none = await single({
    vatNotDeducted: { ...NOTE, who: 'landlord', incomeTax: false },
  });
  t.ok(none.said?.startsWith(k('who.landlord')));
  t.notOk(none.said?.includes(k('incomeTax')), 'no word on income tax');
  const rent = await single({
    vatNotDeducted: { ...NOTE, template: 'Office rent' },
  });
  t.ok(rent.template?.includes('Office rent'));
  t.equal((await single(APPROVED)).todo, k('approvedEntry'), 'posts first');
  t.end();
});

/** A batch with these notes, one document each. */
const batchOf = (more: Any, click?: string) => {
  const row = { batch: { ...batch(), vatsNotDeducted: undefined, ...more } };
  return open(
    'BatchDetail.vue',
    '/a/APB-9287',
    { id: 'APB-9287' },
    { getBatch: async () => row, getBatchItems: async () => row },
    click
  );
};
const entries = (notes: Any[]) => ({
  vatsNotDeducted: notes.map((n, i) => ({
    ...NOTE,
    schemaName: 'JournalEntry',
    name: `JV-${1001 + i}`,
    ...n,
  })),
});
const bills = (notes: Any[]) => ({
  vatsInCost: notes.map((n, i) => ({
    ...BILL,
    schemaName: 'PurchaseInvoice',
    name: `PINV-${1001 + i}`,
    ...n,
  })),
});
const count = (text: string | null | undefined, of: RegExp) =>
  (text?.match(of) ?? []).length;

test('entries in a batch: one notice', async (t) => {
  const one = await batchOf(entries([{}]));
  t.deepEqual(
    [one.name, one.todo, one.each],
    ['JV-1001', k('reject.entry'), null]
  );
  const thirty = entries(
    Array.from({ length: 30 }, (_, i) => (i ? {} : { template: 'Rent' }))
  );
  const said = await batchOf(thirty);
  t.equal(said.notices, 1, 'one, not thirty');
  t.ok(/36[.,]000[.,]000/.test(said.said ?? ''), 'their total');
  t.ok(said.said?.includes('These 30 documents'), 'how many');
  t.deepEqual([said.each, said.todo], [k('each'), k('draft.entry')]);
  t.equal(count(said.name, /JV-/g), 10, 'ten');
  t.ok(said.name?.includes('Rent'), 'a template beside its own entry');
  t.ok(said.more?.includes('30'), 'the button says how many');
  const all = await batchOf(thirty, 'vat-not-deducted-all');
  t.deepEqual([count(all.name, /JV-/g), all.more], [30, null]);
  const twelve = await batchOf(entries(Array.from({ length: 12 }, () => ({}))));
  t.deepEqual(
    [count(twelve.name, /JV-/g), twelve.more],
    [12, null],
    'two over: shown'
  );
  const groups = await batchOf(entries([{ group: 1 }, {}, {}]));
  t.equal(groups.reasons?.length, 2, 'who changes inside it: a reason each');
  t.ok(groups.reasons?.[1].includes('These 2 documents'));
  const approved = await batchOf({ ...entries([{}, {}]), ...APPROVED });
  t.deepEqual([approved.each, approved.todo], [null, k('approvedEntry')]);
  const rejected = { status: 'rejected', effectiveStatus: 'rejected' };
  t.deepEqual(
    [(await batchOf({ ...entries([{}, {}]), ...rejected })).each],
    [k('eachListed')]
  );
  t.end();
});

const c = (key: string, words: Record<string, string> = {}) =>
  Object.entries(words).reduce(
    (a, [name, v]) => a.split(`{${name}}`).join(v),
    w[`vatInCost.${key}`]
  );
const note = (o: Any = {}, more: Any = {}) =>
  single({ vatNotDeducted: undefined, vatInCost: { ...BILL, ...o }, ...more });

test('a bill: its VAT is in the cost, and only what needs someone', async (t) => {
  const { cost, notices } = await note();
  t.notOk(notices, 'not the entries’ notice');
  t.ok(cost?.said?.includes('(tax group 2)'));
  t.ok(/1[.,]200[.,]000.* is part of the cost\.$/.test(cost?.said ?? ''));
  t.deepEqual([cost?.left, cost?.first], [[], null], 'nothing to do');
  // Issue 351: what the company has to pay to the tax office itself.
  const owed = await note({ selfOwed: '100000.00' });
  t.equal(owed.cost?.left.length, 1);
  t.ok(
    /^100[.,]000.* pay to the tax office yourself/.test(
      owed.cost?.left[0] ?? ''
    ),
    owed.cost?.left[0]
  );
  t.equal(owed.cost?.first, null, 'nothing to reject');

  const says = async (l: Any, status: Any = {}) =>
    (await note({ left: [left(l)] }, status)).cost;
  const plain = (x?: string) => (x ?? '').replace(/\u00a0/g, ' ');
  const dearer = await says({});
  t.ok(plain(dearer?.left[0]).includes('more than receipt PREC-1001'));
  t.ok(/1[.,]750[.,]000/.test(dearer?.left[0] ?? ''));
  t.equal(dearer?.first, c('reject'));
  const cheaper = await says({ amount: '-1000000.00' });
  t.ok(plain(cheaper?.left[0]).includes('less than receipt PREC-1001'));
  t.notOk(cheaper?.left[0].includes('−'), 'no minus');
  const tied = { kind: 'notTied' };
  t.ok((await says(tied))?.left[0].includes('make it from the receipt'));
  t.equal(
    (await says({ ...tied, amount: null }))?.left[0],
    c('otherReceiptPrice', { item: 'Tea', receipts: 'PREC-1001' })
  );
  const two = { ...tied, amount: null, receipts: ['PREC-1001', 'PREC-1002'] };
  const names = { item: 'Tea', receipts: 'PREC-1001, PREC-1002' };
  t.equal((await says(two))?.left[0], c('severalReceipts', names));
  t.equal(
    (await says({ ...two, check: true }))?.left[0],
    c('receiptsFit', names)
  );
  const coming = await says({
    kind: 'notReceived',
    receipts: [],
    amount: null,
  });
  t.deepEqual(
    [coming?.left[0], coming?.first],
    [c('notReceived', { item: 'Tea' }), null],
    'still to come: it posts as it is'
  );
  // Issue 343: for the accountant; nothing to put right before it posts.
  const open343 = await says({ kind: 'billed', amount: null });
  t.deepEqual(
    [open343?.left[0], open343?.first],
    [c('billed', { item: 'Tea', receipts: 'PREC-1001' }), null]
  );
  const noted343 = await says({ kind: 'noted', amount: null, units: 5 });
  t.deepEqual(
    [noted343?.left[0], noted343?.first],
    [c('noted', { item: 'Tea', receipts: 'PREC-1001', units: '5' }), null]
  );
  const again343 = await says({ kind: 'priceAgain', amount: '55000.00' });
  t.ok(/55[.,]000 stays on/.test(plain(again343?.left[0])));
  t.equal(again343?.first, null);
  // Issue 355: whether the receipt's prices have the VAT.
  const assumed = await says({ kind: 'pricesAssumed', amount: null });
  t.deepEqual(
    [assumed?.left[0], assumed?.first],
    [c('pricesAssumed', { item: 'Tea', receipts: 'PREC-1001' }), null]
  );
  const other = await says({
    kind: 'pricesOther',
    amount: '55000.00',
    bills: ['PINV-0998'],
  });
  t.ok(
    /PINV-0998 took them.*55[.,]000.*goods on PINV-0998 been sold or used since it was posted\? If so, ask your accountant.*If not, cancel PINV-0998.*enter PINV-0998 again.*credit 632 by.*55[.,]000/.test(
      plain(other?.left[0])
    ),
    other?.left[0] ?? ''
  );
  // Goods went back since: no amount, and nothing about cancelling.
  const back = await says({
    kind: 'pricesOther',
    amount: null,
    bills: ['PINV-0998'],
  });
  const its = { item: 'Tea', receipts: 'PREC-1001', bills: 'PINV-0998' };
  t.equal(back?.left[0], c('pricesBack', its));
  t.equal((await says({}, APPROVED))?.first, c('approved'));
  const earlier = (await note({ earlierYear: '480000.00' })).cost;
  t.ok(/480[.,]000.*earlier financial year/.test(earlier?.left[0] ?? ''));
  t.end();
});

test('bills in a batch: the total once, then those that need something', async (t) => {
  const { cost } = await batchOf(bills([{}, { left: [left()] }, {}]));
  t.equal(cost?.notices, 1);
  t.ok(cost?.said?.includes('these 3 bills'));
  t.ok(/3[.,]600[.,]000/.test(cost?.said ?? ''));
  t.ok(cost?.documents?.startsWith('PINV-1002.'), 'only the one');
  t.equal(count(cost?.documents, /PINV-/g), 1);
  t.equal(cost?.first, c('rejectBatch'));
  const right = (await batchOf(bills([{}, {}]))).cost;
  t.deepEqual([right?.documents, right?.first], [null, null], 'all right');
  const thirty = bills(Array.from({ length: 30 }, () => ({ left: [left()] })));
  const some = (await batchOf(thirty)).cost;
  t.deepEqual(
    [count(some?.documents, /PINV-/g), some?.more?.includes('30')],
    [10, true]
  );
  const all = (await batchOf(thirty, 'vat-in-cost-all')).cost;
  t.deepEqual([count(all?.documents, /PINV-/g), all?.more], [30, null]);
  t.end();
});

test('goods that came in already: the two ways, and said above the decision', async (t) => {
  const l = left({ kind: 'cameIn', units: 4, amount: null });
  const fact = c('cameIn', { item: 'Tea', receipts: 'PREC-1001', units: '4' });
  const tell = c('sameTell');
  const other = c('otherDelivery');
  const one = (await note({ left: [l] })).cost;
  t.deepEqual(one?.left, [fact, `${c('sameAsked')} ${tell}`, other]);
  t.ok(one?.heading, 'the jump has where to go');
  t.equal(one?.above.length, 1);
  t.ok(
    one?.above[0].includes(
      c('cameInAbove', { bill: DOC.name, receipts: 'PREC-1001' })
    ),
    one?.above[0]
  );
  const approved = (await note({ left: [l] }, APPROVED)).cost;
  t.equal(approved?.left[1], `${c('sameApproved')} ${tell}`);
  // Two items: each said, the ways once, after what else there is.
  const two = (await note({ left: [l, { ...l, item: 'Cups' }, left()] })).cost;
  t.deepEqual(
    [two?.left.length, two?.left[1], two?.left[4], two?.first],
    [5, fact, other, c('reject')]
  );
  t.deepEqual((await note({ left: [left()] })).cost?.above, [], 'only these');

  const batchSaid = async (notes: Any[]) =>
    (await batchOf(bills(notes))).cost as Any;
  const b = await batchSaid([{}, { left: [l] }]);
  t.equal(
    b.documents,
    `PINV-1002. ${fact}${c('sameBatch', {
      bill: 'PINV-1002',
    })} ${tell}${other}`
  );
  t.ok(
    b.above[0].includes(
      c('cameInAboveBatch', { bill: 'PINV-1002', receipts: 'PREC-1001' })
    )
  );
  const many = await batchSaid(
    Array.from({ length: 7 }, () => ({ left: [l] }))
  );
  t.match(many.above[0], /PINV-1001 \(PREC-1001\), .*and 2 more/);
  t.match(many.above[0], /reject the batch/);
  t.end();
});

test('a draft’s own page has nothing to reject, and none once posted', async (t) => {
  const page = (status: string, notes: Any, approvals: Any[] = []) =>
    open(
      'DocumentPage.vue',
      `/doc/${DOC.schemaName}/${DOC.name}`,
      { schemaName: DOC.schemaName, name: DOC.name },
      {
        view: async (_token: string, name: string) =>
          name.startsWith('document/')
            ? { document: { ...DOC, status, ...notes }, approvals, batches: [] }
            : { rows: [], actions: [] },
      }
    );
  const entry = { vatNotDeducted: NOTE };
  const bill = { vatInCost: { ...BILL, left: [left()] } };
  t.equal((await page('Draft', entry)).todo, k('draft.entry'));
  t.notOk((await page('Submitted', entry)).notices, 'posted: none');
  const asked = (o: Any) => [approval({ status: 'approved', ...o })];
  t.equal(
    (await page('Draft', entry, asked({ effectiveStatus: 'approved' }))).todo,
    k('approvedEntry'),
    'approved already: as its approval says'
  );
  t.equal(
    (await page('Draft', entry, asked({ effectiveStatus: 'stale' }))).todo,
    k('draft.entry'),
    'out of date: it can be discarded'
  );
  const came = {
    vatInCost: {
      ...BILL,
      left: [left({ kind: 'cameIn', units: 4, amount: null })],
    },
  };
  t.deepEqual(
    [
      (await page('Draft', came)).cost?.left[1],
      (await page('Draft', came, [approval()])).cost?.left[1],
    ],
    [
      `${c('sameDraft')} ${c('sameTell')}`,
      `${c('sameAsked')} ${c('sameTell')}`,
    ],
    'issue 460: nothing to reject before it is asked for'
  );
  const own = (await page('Draft', bill)).cost;
  t.deepEqual([own?.left.length, own?.first], [1, null]);
  t.equal(
    (await page('Draft', bill, asked({ effectiveStatus: 'approved' }))).cost
      ?.first,
    c('approved')
  );
  t.notOk((await page('Submitted', bill)).cost, 'posted: none');
  // Issue 351: but for VAT the company has to pay to the tax office itself.
  const owed = { vatInCost: { ...BILL, selfOwed: '100000.00' } };
  const [draft, posted] = [
    (await page('Draft', owed)).cost,
    (await page('Submitted', owed)).cost,
  ];
  t.deepEqual(posted?.left, draft?.left, 'the same words once posted');
  t.equal(posted?.left.length, 1);
  t.deepEqual(
    [draft?.level, posted?.level],
    ['attention', 'note'],
    'plain once posted: it stays there for good'
  );
  t.end();
});

test('a request from before says why it is out of date', async (t) => {
  const stop = async (schemaName: string) => {
    useSession();
    const html = await renderSfc(
      path.resolve(pages, '../components/SignedPostingStop.vue'),
      {
        state: 'differs',
        approval: approval({
          schemaName,
          effectiveStatus: 'stale',
          postsDifferently: {
            account: '1331 - VAT',
            party: null,
            approved: 'Dr 100,000',
            now: 'nothing',
            vatInCost: { account: '1331 - VAT', amount: '100,000' },
          },
        }),
      }
    );
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  };
  t.ok(
    (await stop('PurchaseInvoice')).includes(w['signedPosting.vatInCostTitle'])
  );
  t.ok((await stop('JournalEntry')).includes(w['signedPosting.differsTitle']));
  const { itemStateText } = await import('../src/lib/drift');
  t.equal(
    itemStateText("posts VAT that can't be deducted in the cost", (x) => w[x]),
    w['batch.itemState.vatInCost'],
    'and in a batch'
  );
  t.end();
});

test('issue 302: a request from before the discount followed the goods', async (t) => {
  const stop = async (schemaName: string) => {
    useSession();
    const html = await renderSfc(
      path.resolve(pages, '../components/SignedPostingStop.vue'),
      {
        state: 'differs',
        approval: approval({
          schemaName,
          effectiveStatus: 'stale',
          postsDifferently: {
            account: '632 - Cost',
            party: null,
            approved: 'Cr 40,000',
            now: 'nothing',
            discountMoved: {
              account: '632 - Cost',
              amount: '40,000',
              to: ['242 - Prepaid', '6422 - Office'],
            },
          },
        }),
      }
    );
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  };
  const said = await stop('PurchaseInvoice');
  t.ok(said.includes(w['signedPosting.discountMovedTitle']), said);
  for (const x of ['40,000', '632 - Cost', '242 - Prepaid, 6422 - Office'])
    t.ok(said.includes(x), x);
  t.ok((await stop('JournalEntry')).includes(w['signedPosting.differsTitle']));
  const { itemStateText } = await import('../src/lib/drift');
  t.equal(
    itemStateText('takes its discount off where the goods went', (x) => w[x]),
    w['batch.itemState.discountMoved'],
    'and in a batch'
  );
  t.end();
});

test('issue 355: a request from before the VAT went to the goods of the bill', async (t) => {
  const stop = async (schemaName: string) => {
    useSession();
    const html = await renderSfc(
      path.resolve(pages, '../components/SignedPostingStop.vue'),
      {
        state: 'differs',
        approval: approval({
          schemaName,
          effectiveStatus: 'stale',
          postsDifferently: {
            account: '1561 - Goods',
            party: null,
            approved: 'nothing',
            now: 'Dr 30,000',
            vatOnGoods: {
              account: '3389 - Received',
              amount: '40,000',
              to: ['1561 - Goods', '632 - Cost'],
            },
          },
        }),
      }
    );
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  };
  const said = await stop('PurchaseInvoice');
  t.ok(said.includes(w['signedPosting.vatOnGoodsTitle']), said);
  for (const x of ['40,000', '3389 - Received', '1561 - Goods, 632 - Cost'])
    t.ok(said.includes(x), x);
  t.ok((await stop('JournalEntry')).includes(w['signedPosting.differsTitle']));
  const { itemStateText } = await import('../src/lib/drift');
  t.equal(
    itemStateText('puts its VAT on the goods it is for', (x) => w[x]),
    w['batch.itemState.vatOnGoods'],
    'and in a batch'
  );
  t.end();
});

test('the approvals list marks it', (t) => {
  const flags = (o: Any) => approvalRow(approval(o)).flags;
  t.ok(flags({}).includes('flag.vatNotDeducted'));
  t.notOk(flags({ vatNotDeducted: undefined }).includes('flag.vatNotDeducted'));
  const bill = (o: Any) => flags({ vatInCost: { ...BILL, ...o } });
  t.ok(bill({ left: [left()] }).includes('flag.vatInCostLeft'));
  t.notOk(bill({}).includes('flag.vatInCostLeft'), 'nothing left: no mark');
  t.ok(w['flag.vatNotDeducted'] && w['flag.vatInCostLeft'], 'in words');
  t.end();
});

test('globals taken back', (t) => {
  takeBack(t, before, shared);
});
