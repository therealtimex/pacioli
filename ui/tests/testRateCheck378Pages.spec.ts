/**
 * Issue 378: the rate of a document in another currency beside the books', on
 * its approval and in a batch, and what the approval rules count by it. All
 * data synthetic.
 */
import path from 'path';
import test from 'tape';
import type { RulesView } from '../../agent-tools/viewTypes';
import { far, near, noRate } from '../gallery/rateCheck';
import { ON_REQUEST } from '../gallery/sample/rules';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import * as shared from '../src/lib/session';
import { mountPage, settle, textOf } from './sfc';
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
  rateCheck: [far('below')],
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

test('issue 378: both rates on the approval’s page, before the decision', async (t) => {
  const m = await approval();
  t.ok(m.before('rate-check', 'decide'), 'before the decision');
  const said = m.text('rate-check');
  for (const words of [
    '261 VND for 1 USD',
    '26,100 VND for 1 USD',
    'PINV-1007',
  ])
    t.ok(said.includes(words), words);
  t.ok(m.text('rate-check-far').includes('gives less than at the books’ rate'));
  t.ok(m.text('rate-check-far').includes('in VND'), 'in the books’ currency');
  m.unmount();

  const above = await approval({ rateCheck: [far('above')] });
  t.ok(
    above.text('rate-check-far').includes('gives more than at the books’ rate')
  );
  above.unmount();
  const close = await approval({ rateCheck: [near()] });
  t.ok(close.text('rate-check-books').includes('26,100 VND for 1 USD'));
  t.equal(close.one('rate-check-far'), null, 'within 5 percent: no notice');
  close.unmount();
  const first = await approval({ rateCheck: [noRate()] });
  t.ok(first.text('rate-check-none').includes('no EUR rate'));
  t.equal(first.one('rate-check-books'), null);
  first.unmount();
  const own = await approval({ rateCheck: undefined });
  t.equal(own.one('rate-check'), null, 'the company’s own currency: nothing');
  own.unmount();
  t.end();
});

test('issue 378: a batch says it on the document’s row, closed too', async (t) => {
  const m = await batch({
    items: [
      { ...ENTRY, position: 1, posted: null },
      {
        ...ENTRY,
        name: 'JV-1002',
        rateCheck: undefined,
        position: 2,
        posted: null,
      },
    ],
  });
  t.equal(m.byTest('rate-check').length, 1, 'only on the foreign one');
  t.ok(m.text('rate-check-far').includes('gives less'));
  m.unmount();
  t.end();
});

test('issue 378: what a rule counts by the books’ rate', async (t) => {
  const shown = async (counted: RulesView['counted'], more: Any = {}) => {
    const m = await mountPage(src('components/RulesOnRequest.vue'), {
      props: { view: { ...ON_REQUEST, ...more, counted } },
    });
    const text = textOf(m.root).replace(/\s+/g, ' ');
    m.unmount();
    return text;
  };
  const at = await shown({
    what: 'total',
    amount: '26100000',
    why: 'BOOKS_RATE',
    booksRate: {
      currency: 'USD',
      rate: '26100.00',
      document: {
        schemaName: 'PurchaseInvoice',
        name: 'PINV-1007',
        date: '2026-07-01',
      },
    },
  });
  t.ok(
    at.includes(
      'Counted: its total, 26,100,000 VND. That is at the books’ rate, 26,100 VND for 1 USD'
    ),
    at
  );
  const none = await shown({
    what: 'total',
    amount: null,
    why: 'NO_BOOKS_RATE',
    currency: 'EUR',
  } as RulesView['counted']);
  t.ok(none.includes('No document in EUR counts yet'), none);
  t.notOk(none.includes('Counted:'), 'and no amount');
  const [rule] = ON_REQUEST.rulesApply!;
  const together = await shown(ON_REQUEST.counted, {
    rulesApply: [
      {
        ...rule,
        together: {
          ...rule.together!,
          documents: rule.together!.documents!.map((d) => ({
            ...d,
            why: 'BOOKS_RATE',
          })),
        },
      },
    ],
  });
  t.ok(together.includes('at the books’ rate'), together);
  t.notOk((await shown(ON_REQUEST.counted)).includes('books’ rate'));
  t.end();
});

test('testRateCheck378Pages: takes back what it set', (t) => {
  takeBack(t, before, shared);
});
