/**
 * Issue 264: where the note on goods that left at 8 % shows: an approval, a
 * batch (by document) and a draft's own page, each with its own way out, and
 * the mark in the approvals list. None once posted. All data synthetic.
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

const LEFT = {
  issued: false,
  lines: [
    {
      line: 1,
      of: 'shipment',
      part: false,
      words: { en: 'Line 1: at 8% then', vi: 'vi', pl: 'pl' },
    },
  ],
};
const DOC = {
  schemaName: 'JournalEntry',
  name: 'SINV-9264',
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
  id: 'APR-9264',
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
  vatCutLeft: LEFT,
  ...o,
});
const batch = (): Any => ({
  ...ASKED,
  id: 'APB-9264',
  kind: 'batch',
  batchHash: HASH,
  integrity: { ok: true },
  documents: 1,
  posted: 0,
  vatCutsLeft: [{ schemaName: DOC.schemaName, name: DOC.name, ...LEFT }],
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
  const said = m.one('vat-cut-left') && {
    line: m.text('vat-cut-line'),
    todo: m.text('vat-cut-left-do'),
    name: m.one('vat-cut-document') && m.text('vat-cut-document'),
  };
  m.unmount();
  return said;
}
const line = LEFT.lines[0].words.en;

test('an approval and a batch, each with its own way out', async (t) => {
  const single = (o?: Any) =>
    open(
      'ApprovalDetail.vue',
      '/a/APR-9264',
      { id: 'APR-9264' },
      {
        getApproval: async () => ({ approval: approval(o) }),
      }
    );
  t.deepEqual(await single(), {
    line,
    todo: w['vatCutLeft.approval'],
    name: null,
  });
  t.notOk(await single({ vatCutLeft: undefined }), 'nothing to say: no note');
  const row = { batch: batch() };
  t.deepEqual(
    await open(
      'BatchDetail.vue',
      '/a/APB-9264',
      { id: 'APB-9264' },
      {
        getBatch: async () => row,
        getBatchItems: async () => row,
      }
    ),
    { line, todo: w['vatCutLeft.batch'], name: DOC.name }
  );
  t.end();
});

test('a draft’s own page, and none once it is posted', async (t) => {
  const page = (status: string) =>
    open(
      'DocumentPage.vue',
      `/doc/${DOC.schemaName}/${DOC.name}`,
      { schemaName: DOC.schemaName, name: DOC.name },
      {
        view: async (_token: string, name: string) =>
          name.startsWith('document/')
            ? {
                document: { ...DOC, status, vatCutLeft: LEFT },
                approvals: [],
                batches: [],
              }
            : { rows: [], actions: [] },
      }
    );
  t.deepEqual(await page('Draft'), {
    line,
    todo: w['vatCutLeft.draft'],
    name: null,
  });
  t.notOk(await page('Submitted'), 'posted: none');
  t.end();
});

test('the approvals list marks it', (t) => {
  t.ok(approvalRow(approval()).flags.includes('flag.vatCutLeft'));
  t.notOk(
    approvalRow(approval({ vatCutLeft: undefined })).flags.includes(
      'flag.vatCutLeft'
    )
  );
  t.ok(w['flag.vatCutLeft'], 'in words');
  t.end();
});

test('globals taken back', (t) => {
  takeBack(t, before, shared);
});
