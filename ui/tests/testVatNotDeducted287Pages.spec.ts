/**
 * Issue 287: where the note on VAT a company can't deduct shows: an approval,
 * a batch (one notice for all its documents) and a draft's own page, the way out in each one's
 * words, and the mark in the approvals list. None once posted. All data
 * synthetic.
 */
import path from 'path';
import test from 'tape';
import * as agentAccess from '../src/lib/agentAccess';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import { approvalRow } from '../src/lib/view';
import { LANGUAGES } from '../src/locales';
import { mountPage, settle, textOf } from './sfc';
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
  way: 'change',
  goods: false,
  receipts: [] as string[],
  receiptsToCheck: false,
  template: null as string | null,
  message: 'for the agent',
};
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
  click = false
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
    await m.click('vat-not-deducted-all');
    await settle(4);
  }
  const said = m.one('vat-not-deducted') && {
    said: text('vat-not-deducted-said'),
    todo: text('vat-not-deducted-do'),
    goods: text('vat-not-deducted-goods'),
    template: text('vat-not-deducted-template'),
    name: text('vat-not-deducted-documents'),
    notices: m.byTest('vat-not-deducted').length,
    each: text('vat-not-deducted-each'),
    more: text('vat-not-deducted-all'),
    approved: text('vat-not-deducted-approved'),
    reasons: each('vat-not-deducted-said'),
    ways: each('vat-not-deducted-do'),
    lists: each('vat-not-deducted-documents'),
  };
  m.unmount();
  return said;
}
const k = (key: string) => w[`vatNotDeducted.${key}`];
const single = (note?: Any, more: Any = {}) =>
  open(
    'ApprovalDetail.vue',
    '/a/APR-9287',
    { id: 'APR-9287' },
    {
      getApproval: async () => ({
        approval: approval({ vatNotDeducted: note, ...more }),
      }),
    }
  );

test('an approval: who, what, and the way out for this draft', async (t) => {
  const said = await single(NOTE);
  t.ok(said?.said?.includes('(tax group 2)'), 'the group');
  t.ok(/1[.,]200[.,]000/.test(said?.said ?? ''), 'the amount');
  t.ok(said?.said?.endsWith(k('incomeTax')), 'the income tax');
  t.equal(said?.todo, `${k('reject.change')} ${k('ownTax')}`);
  t.deepEqual([said?.goods, said?.template, said?.name], [null, null, null]);
  t.notOk(await single(undefined), 'nothing to say: no note');

  const none = await single({ ...NOTE, who: 'landlord', incomeTax: false });
  t.ok(none?.said?.startsWith(k('who.landlord')));
  t.notOk(none?.said?.includes(k('incomeTax')), 'no word on income tax');
  for (const [way, words] of [
    ['again', `${k('reject.again')} ${k('ownTax')}`],
    ['claim', k('reject.claim')],
    ['asset', k('reject.asset')],
    ['posting', k('reject.entry')],
    ['entry', k('reject.entry')],
  ])
    t.equal((await single({ ...NOTE, way }))?.todo, words, way);
  const goods = await single({
    ...NOTE,
    way: 'again',
    goods: true,
    receipts: ['PREC-1001'],
    template: 'Office rent',
  });
  t.ok(goods?.goods?.startsWith(k('goods')));
  t.ok(goods?.goods?.includes('PREC-1001'), 'the receipt to cancel first');
  t.ok(goods?.template?.includes('Office rent'));
  t.end();
});

/** A batch with these notes, one document each. */
const batchOf = (notes: Any[], click = false, more: Any = {}) => {
  const row = {
    batch: {
      ...batch(),
      ...more,
      vatsNotDeducted: notes.map((n, i) => ({
        ...NOTE,
        schemaName: 'PurchaseInvoice',
        name: `PINV-${1001 + i}`,
        ...n,
      })),
    },
  };
  return open(
    'BatchDetail.vue',
    '/a/APB-9287',
    { id: 'APB-9287' },
    { getBatch: async () => row, getBatchItems: async () => row },
    click
  );
};

test('a batch of one names its document', async (t) => {
  const said = await batchOf([{ name: DOC.name }]);
  t.deepEqual(
    [said?.name, said?.todo, said?.each],
    [DOC.name, `${k('reject.change')} ${k('ownTax')}`, null]
  );
  t.end();
});

test('a batch of ten has one notice', async (t) => {
  const goods = (r: string) => ({ way: 'again', goods: true, receipts: [r] });
  const ten = Array.from({ length: 10 }, (_, i) =>
    i === 4 ? goods('PREC-1') : i === 9 ? goods('PREC-2') : {}
  );
  const said = await batchOf(ten);
  t.equal(said?.notices, 1, 'one, not ten');
  t.ok(/12[.,]000[.,]000/.test(said?.said ?? ''), 'their total');
  t.ok(said?.said?.includes('These 10 documents'), 'how many');
  t.equal(said?.each, k('each'), 'the batch is rejected once');
  t.deepEqual(
    said?.ways,
    ['change', 'again'].map((x) => `${k(`draft.${x}`)} ${k('ownTax')}`),
    'each way out once'
  );
  t.equal(said?.goods, k('goods'), 'the receipt’s step once');
  t.equal(said?.lists[0].match(/PINV-/g)?.length, 8, 'the eight to change');
  t.ok(said?.lists[1].includes('PINV-1005'), 'the ninth is elsewhere');
  t.ok(
    /PINV-1005\. .*PREC-1\D.*PINV-1010\. .*PREC-2/.test(said?.lists[1] ?? ''),
    'each receipt beside its own bill'
  );
  t.notOk(said?.more, 'nothing hidden');
  t.end();
});

test('a batch of thirty: ten, then all; no way out is hidden', async (t) => {
  const notes = Array.from({ length: 30 }, (_, i) =>
    i === 29 ? { way: 'claim' } : {}
  );
  const count = (x: Any) => (x?.lists.join(' ').match(/PINV-/g) ?? []).length;
  const said = await batchOf(notes);
  t.equal(count(said), 11, 'ten, and one of the other way');
  t.equal(said?.ways.length, 2);
  t.ok(said?.lists[1].includes('PINV-1030'));
  t.ok(said?.more?.includes('30'), 'the button says how many');
  const all = await batchOf(notes, true);
  t.equal(count(all), 30);
  t.notOk(all?.more, 'then no button');
  const twelve = await batchOf(notes.slice(0, 12));
  t.deepEqual([count(twelve), twelve?.more], [12, null], 'two over: shown');
  t.end();
});

test('who can’t deduct changes inside a batch: a reason each', async (t) => {
  const said = await batchOf([{ group: 1 }, {}, {}]);
  t.equal(said?.reasons.length, 2);
  t.ok(said?.reasons[0].includes('(tax group 1)'));
  t.notOk(said?.reasons[0].includes('These'), 'one document: not "these"');
  t.ok(said?.reasons[1].includes('These 2 documents'));
  t.end();
});

test('only a waiting request can be rejected', async (t) => {
  const approved = { status: 'approved', effectiveStatus: 'approved' };
  const one = await single(NOTE, approved);
  t.equal(one?.approved, k('approved'));
  t.equal(one?.todo, `${k('draft.change')} ${k('ownTax')}`, 'no "Reject it"');
  t.equal((await single(NOTE))?.approved, null, 'waiting: not said');
  const two = await batchOf([{}, {}], false, approved);
  t.deepEqual([two?.approved, two?.each], [k('approved'), k('eachListed')]);
  const rejected = { status: 'rejected', effectiveStatus: 'rejected' };
  const over = await batchOf([{}, {}], false, rejected);
  t.deepEqual([over?.approved, over?.each], [null, k('eachListed')]);
  t.end();
});

test('an approved journal entry can only post first', async (t) => {
  const approved = { status: 'approved', effectiveStatus: 'approved' };
  const one = await single({ ...NOTE, way: 'entry' }, approved);
  t.deepEqual([one?.approved, one?.todo], [null, k('approvedEntry')]);
  // A bill on 242 has the entry's words, but it can be discarded.
  const on242 = await single({ ...NOTE, way: 'posting' }, approved);
  t.deepEqual(
    [on242?.approved, on242?.todo],
    [k('approved'), k('draft.entry')]
  );
  const both = await batchOf([{ way: 'entry' }, {}], false, approved);
  t.equal(both?.approved, k('approved'), 'for the bill');
  t.deepEqual(both?.ways, [
    `${k('draft.change')} ${k('ownTax')}`,
    k('approvedEntry'),
  ]);
  const entries = [{ way: 'entry' }, { way: 'entry' }];
  const only = await batchOf(entries, false, approved);
  t.equal(only?.approved, null, 'entries only: not said');
  t.deepEqual((await batchOf(entries))?.ways, [k('draft.entry')], 'waiting');
  t.end();
});

test('several receipts fit: which ones is asked', async (t) => {
  const said = await single({
    ...NOTE,
    way: 'again',
    goods: true,
    receipts: ['PREC-1', 'PREC-2'],
    receiptsToCheck: true,
  });
  t.ok(
    said?.goods?.endsWith(
      k('receiptsToCheck').replace('{names}', 'PREC-1, PREC-2')
    )
  );
  t.end();
});

test('a draft’s own page has nothing to reject, and none once posted', async (t) => {
  const page = (status: string, note: Any = NOTE, approvals: Any[] = []) =>
    open(
      'DocumentPage.vue',
      `/doc/${DOC.schemaName}/${DOC.name}`,
      { schemaName: DOC.schemaName, name: DOC.name },
      {
        view: async (_token: string, name: string) =>
          name.startsWith('document/')
            ? {
                document: { ...DOC, status, vatNotDeducted: note },
                approvals,
                batches: [],
              }
            : { rows: [], actions: [] },
      }
    );
  t.equal((await page('Draft'))?.todo, `${k('draft.change')} ${k('ownTax')}`);
  t.notOk(await page('Submitted'), 'posted: none');
  const entry = { ...NOTE, way: 'entry' };
  const asked = (o: Any) => [approval({ status: 'approved', ...o })];
  const todo = async (list: Any[]) => (await page('Draft', entry, list))?.todo;
  t.equal(
    await todo(asked({ effectiveStatus: 'approved' })),
    k('approvedEntry'),
    'approved already: as its approval says'
  );
  t.equal(
    await todo(asked({ effectiveStatus: 'stale' })),
    k('draft.entry'),
    'out of date: it can be discarded'
  );
  t.end();
});

test('the approvals list marks it', (t) => {
  t.ok(approvalRow(approval()).flags.includes('flag.vatNotDeducted'));
  t.notOk(
    approvalRow(approval({ vatNotDeducted: undefined })).flags.includes(
      'flag.vatNotDeducted'
    )
  );
  t.ok(w['flag.vatNotDeducted'], 'in words');
  t.end();
});

test('globals taken back', (t) => {
  takeBack(t, before, shared);
});
