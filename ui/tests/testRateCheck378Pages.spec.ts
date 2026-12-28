/**
 * Issue 378: the rate of a document in another currency beside the books', on
 * its approval and in a batch, and what the approval rules count by it. All
 * data synthetic.
 */
import path from 'path';
import test from 'tape';
import type { RulesView } from '../../agent-tools/viewTypes';
import {
  atOne,
  booksAtOne,
  far,
  near,
  noRate,
  notApproved,
} from '../gallery/rateCheck';
import { ON_REQUEST } from '../gallery/sample/rules';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import { rateAbove } from '../src/lib/rateCheck';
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
// Not while it is loaded: a spec before this one signs out when it ends.
test('testRateCheck378Pages: signs in', (t) => {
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
  const low = far('below');
  const other = await approval({
    rateCheck: [{ ...low, books: { ...low.books!, counts: false } }],
  });
  t.ok(
    other
      .text('rate-check-books')
      .includes('No USD rate counts for these rules yet. The highest one'),
    'one that counts for no rule yet'
  );
  t.ok(other.one('rate-check-far'), 'with the notice');
  other.unmount();
  const nobody = await approval({ rateCheck: [notApproved()] });
  const words = nobody.text('rate-check-books');
  t.ok(words.includes('finds no approval by a person for it'), words);
  t.ok(nobody.one('rate-check-far'), 'with the notice too');
  nobody.unmount();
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

test('issue 378: above the decision, which rates to check', async (t) => {
  const above = async (more: Any, open = approval) => {
    const m = await open(more);
    const one = m.one('notice-above');
    const said = one ? m.text('notice-above') : null;
    if (one) t.ok(m.before('notice-above', 'decide'), 'before the decision');
    const heading = m.byTest('rate-check-heading').length;
    m.unmount();
    return { said, heading };
  };
  const low = await above({});
  t.ok(low.said?.includes('More than 5 percent away'), low.said ?? 'none');
  t.ok(low.said?.includes('JV-1001'), 'the document by its name');
  t.equal(low.heading, 1, 'and where the jump goes');
  const none = await above({ rateCheck: [noRate()] });
  t.ok(none.said?.includes('No books’ rate to compare with yet: JV-1001.'));
  const fault = await above({
    rateCheck: undefined,
    rateCheckUnavailable: true,
  });
  t.ok(fault.said?.includes('Couldn’t be compared'), 'a fault is said');
  t.equal(fault.heading, 1, 'with the whole of it by the document');
  t.equal((await above({ rateCheck: [near()] })).said, null, 'near: nothing');
  t.equal((await above({ rateCheck: undefined })).said, null);
  t.end();
});

test('issue 378: above a batch’s decision, the documents by name', async (t) => {
  const item = (position: number, more: Any) => ({
    ...ENTRY,
    name: `JV-100${position}`,
    position,
    posted: null,
    ...more,
  });
  const m = await batch({
    items: [
      item(1, { rateCheck: [near()] }),
      item(2, { rateCheck: [noRate()] }),
      item(3, { rateCheck: [far('above')] }),
      item(4, { rateCheck: undefined }),
    ],
  });
  const said = m.text('notice-above');
  t.ok(
    said.includes('More than 5 percent away from the books’ rate: JV-1003.')
  );
  t.ok(said.includes('No books’ rate to compare with yet: JV-1002.'));
  t.notOk(/JV-1001|JV-1004/.test(said), 'not the others');
  t.ok(m.before('notice-above', 'decide'));
  t.equal(m.byTest('rate-check-heading-3').length, 1);
  m.unmount();
  const all = await batch({ items: [item(1, { rateCheck: [near()] })] });
  t.equal(all.one('notice-above'), null, 'all near: nothing');
  all.unmount();
  const { text, target } = rateAbove(
    [1, 2, 3, 4, 5, 6, 7].map((n) => item(n, {})),
    shared.t
  )!;
  t.ok(text.includes('JV-1005 and 2 more'), text);
  t.equal(target, 'rate-check-heading-1', 'the first of them');
  t.end();
});

test('a rate of 1 between two currencies is named, whatever the books have', async (t) => {
  for (const inBooks of [false, true]) {
    const m = await approval({ rateCheck: [atOne(inBooks)] });
    t.ok(m.text('rate-check-one').includes('counts 1 USD as 1 VND'));
    t.ok(m.text('notice-above').includes('An exchange rate of 1'));
    t.ok(m.text('notice-above').includes('JV-1001'), 'above the decision');
    t.equal(m.one('rate-check-books-one'), null, 'its own is enough');
    m.unmount();
  }
  const right = await approval({ rateCheck: [booksAtOne()] });
  t.equal(right.one('rate-check-one'), null, 'a right one');
  t.ok(
    right
      .text('rate-check-books-one')
      .includes('PINV-1007 was probably posted'),
    'the books’ is the wrong one'
  );
  right.unmount();
  const m = await batch({
    items: [{ ...ENTRY, rateCheck: [atOne(true)], position: 1, posted: null }],
  });
  t.ok(m.text('notice-above').includes('An exchange rate of 1'), 'in a batch');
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
  const entry = await shown({
    what: 'moneyOut',
    amount: '1500',
    why: 'BOOKS_RATE',
    booksRate: {
      currency: 'USD',
      rate: '26100.00',
      document: {
        schemaName: 'JournalEntry',
        name: 'JV-1',
        date: '2026-07-01',
      },
    },
  });
  t.ok(entry.includes('its foreign part posts for over 5 percent less'), entry);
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
  const whys = await shown(ON_REQUEST.counted, {
    rulesApply: [
      {
        ...rule,
        together: {
          ...rule.together!,
          documents: ['NO_BOOKS_RATE', 'MORE_THAN_HELD'].map((why) => ({
            ...rule.together!.documents![0],
            name: why,
            amount: null,
            why,
          })),
        },
      },
    ],
  });
  t.ok(whys.includes('no exchange rate counts for it yet'), whys);
  t.ok(whys.includes('it took more than its account held'));
  t.notOk(whys.includes('couldn’t be read'));
  t.notOk((await shown(ON_REQUEST.counted)).includes('books’ rate'));
  t.end();
});

test('testRateCheck378Pages: takes back what it set', (t) => {
  takeBack(t, before, shared);
});
