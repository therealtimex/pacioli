/**
 * Issue 318: an entry's lines in another currency on the pages: an approval
 * and a batch, with its lines closed and open; the entry's own rates; the
 * currency of a related record's total. All data synthetic.
 */
import path from 'path';
import test from 'tape';
import { dollarsOut, foreign } from '../gallery/foreignLines';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import * as shared from '../src/lib/session';
import { mountPage, settle, waitFor } from './sfc';
import { globalsAtLoad, takeBack } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const src = (p: string) => path.resolve(__dirname, '../src', p);
const before = globalsAtLoad();
before.lang = shared.session.lang;
if (typeof navigator === 'undefined')
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { language: 'en' },
  });
// Not while it is loaded: a spec before this one signs out when it ends.
test('testForeignLines318Pages: signs in', (t) => {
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
  t.end();
});

const five = foreign(
  [1, 2, 3, 4, 5].map((n) => dollarsOut({ account: `Bank ${n}` })),
  { kind: 'loss', amount: '30000.00' }
);
const snapshot = {
  name: 'JV-1001',
  schemaName: 'JournalEntry',
  date: '2026-07-05',
  entryType: 'Bank Entry',
  accounts: [
    {
      account: 'Bank USD',
      debit: '0.00',
      credit: '10160000.00',
      currency: 'USD',
      foreignCredit: '400.00',
      exchangeRate: '25900',
    },
    { account: 'Rent', debit: '10160000.00', credit: '0.00' },
  ],
};
const ENTRY = {
  schemaName: 'JournalEntry',
  name: 'JV-1001',
  snapshot,
  foreignLines: five,
};
const REQUEST = {
  action: 'submit',
  status: 'pending',
  effectiveStatus: 'pending',
  integrity: { ok: true },
  requestedBy: 'sample-agent',
  requestReason: 'Rent (synthetic)',
  requestedAt: '2026-07-05T08:00:00.000Z',
  draftedBy: 'sample-agent',
  decision: null,
};

async function open(page: string, row: Any) {
  const m = await mountPage(src(`pages/${page}.vue`), {
    route: `/a/${row.id}`,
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
  return m;
}
const approval = (more: Any = {}) =>
  open('ApprovalDetail', {
    ...REQUEST,
    ...ENTRY,
    id: 'APR-0318',
    contentHash: 'a'.repeat(64),
    ...more,
  });
const batch = (more: Any = {}) =>
  open('BatchDetail', {
    ...REQUEST,
    id: 'APB-0318',
    kind: 'batch',
    batchHash: 'a'.repeat(64),
    documents: 1,
    posted: 0,
    items: [{ ...ENTRY, position: 1, posted: null }],
    summary: {
      documents: 1,
      bySchema: { JournalEntry: 1 },
      dateRange: { from: '2026-07-05', to: '2026-07-05' },
      accounts: [],
      totals: { debit: '10160000.00', credit: '10160000.00' },
      balanced: true,
      unbalanced: [],
      partial: [],
    },
    ...more,
  });

test('issue 318: the approval’s page has every line, before the decision', async (t) => {
  const m = await approval();
  t.equal(m.byTest('foreign-line').length, 5, 'all of them');
  t.ok(m.before('foreign-lines', 'decide'), 'before the decision');
  t.ok(m.text('foreign-lines').includes('It will post at'));
  t.ok(m.text('foreign-lines-exchange').includes('Exchange loss'));
  t.notOk(m.text('foreign-lines').includes('as the entry posted them'));
  m.unmount();

  const cancel = await approval({ action: 'cancel' });
  t.ok(
    cancel.text('foreign-lines').includes('as the entry posted them'),
    'a cancel: what the entry posted'
  );
  cancel.unmount();
  const none = await approval({ foreignLines: undefined });
  t.equal(none.one('foreign-lines'), null, 'nothing in another currency');
  none.unmount();
  t.end();
});

test('issue 318: a batch says it with the lines closed: three, then all', async (t) => {
  const m = await batch();
  t.equal(m.byTest('foreign-line').length, 3, 'closed: three');
  t.ok(m.text('foreign-lines-more').includes('2'), 'and how many more');
  await m.click('doc-toggle');
  await settle(4);
  t.equal(m.byTest('foreign-line').length, 5, 'opened: all');
  t.equal(m.one('foreign-lines-more'), null);
  m.unmount();
  const cancel = await batch({ action: 'cancel' });
  t.ok(cancel.text('foreign-lines').includes('as the entry posted them'));
  cancel.unmount();
  t.end();
});

test('issue 318: an entry’s own line says its rate in words', async (t) => {
  const m = await mountPage(src('components/DocumentContent.vue'), {
    props: { snapshot, lines: true },
  });
  await settle(2);
  t.ok(m.text('line').includes('25,900 VND for 1 USD'));
  m.unmount();
  t.end();
});

test('issue 318: a bank line’s total names its currency, on the card and in the picker', async (t) => {
  const record = {
    schemaName: 'BankStatementLine',
    name: 'BS-1-3',
    status: 'posted',
    date: '2026-07-05',
    party: null,
    total: '-400.00',
    currency: 'USD',
  };
  const card = await mountPage(src('components/RelatedRecords.vue'), {
    props: {
      rows: [
        {
          ...record,
          key: 'BS-1-3',
          how: 'bankLine',
          detail: null,
          badge: null,
          amount: { kind: 'total', value: '-400.00', currency: 'USD' },
        },
      ],
    },
  });
  t.ok(card.text('related-amount').includes('−400.00 USD'));
  t.ok(
    card.text('related-meta').includes('−400.00 USD'),
    'and in a phone’s second line'
  );
  card.unmount();
  const picker = await mountPage(src('components/LinkPicker.vue'), {
    props: { modelValue: [] },
    mocks: {
      'lib/useApi': {
        api: {
          view: async () => ({ records: [{ ...record, how: 'linked' }] }),
        },
        token: () => 'synthetic-token',
        handleError: String,
      },
    },
  });
  (picker.byTest('link-search')[0].props.onFocus as () => void)?.();
  await waitFor(() => picker.byTest('link-result').length > 0);
  t.ok(picker.text('link-result').includes('−400.00 USD'));
  picker.unmount();
  t.end();
});

test('testForeignLines318Pages: takes back what it set', (t) => {
  takeBack(t, before, shared);
});
