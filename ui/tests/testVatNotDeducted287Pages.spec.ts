/**
 * Issue 287: where the note on VAT a company can't deduct shows: an approval,
 * a batch (by document) and a draft's own page, the way out in each one's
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
import { mountPage, settle } from './sfc';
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

async function open(file: string, route: string, props: Any, api: Any) {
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
  const said = m.one('vat-not-deducted') && {
    said: text('vat-not-deducted-said'),
    todo: text('vat-not-deducted-do'),
    goods: text('vat-not-deducted-goods'),
    template: text('vat-not-deducted-template'),
    name: text('vat-not-deducted-document'),
  };
  m.unmount();
  return said;
}
const k = (key: string) => w[`vatNotDeducted.${key}`];
const single = (note?: Any) =>
  open(
    'ApprovalDetail.vue',
    '/a/APR-9287',
    { id: 'APR-9287' },
    {
      getApproval: async () => ({
        approval: approval({ vatNotDeducted: note }),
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

test('a batch names the document', async (t) => {
  const row = { batch: batch() };
  const said = await open(
    'BatchDetail.vue',
    '/a/APB-9287',
    { id: 'APB-9287' },
    { getBatch: async () => row, getBatchItems: async () => row }
  );
  t.deepEqual(
    [said?.name, said?.todo],
    [DOC.name, `${k('reject.change')} ${k('ownTax')}`]
  );
  t.end();
});

test('a draft’s own page has nothing to reject, and none once posted', async (t) => {
  const page = (status: string) =>
    open(
      'DocumentPage.vue',
      `/doc/${DOC.schemaName}/${DOC.name}`,
      { schemaName: DOC.schemaName, name: DOC.name },
      {
        view: async (_token: string, name: string) =>
          name.startsWith('document/')
            ? {
                document: { ...DOC, status, vatNotDeducted: NOTE },
                approvals: [],
                batches: [],
              }
            : { rows: [], actions: [] },
      }
    );
  t.equal((await page('Draft'))?.todo, `${k('draft.change')} ${k('ownTax')}`);
  t.notOk(await page('Submitted'), 'posted: none');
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
