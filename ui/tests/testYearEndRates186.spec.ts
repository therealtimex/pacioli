/**
 * Issue 186 (task vn11): Month end at a fiscal year end shows the balances
 * in another currency at no revaluation's rate: the accounts and the open
 * invoices, ten of each, then all. A reminder: the period is as ready as
 * before. All names and figures are made up (shared rule 9). No server.
 */
import path from 'path';
import test from 'tape';
import { amt, day } from '../src/lib/format';
import { translate } from '../src/lib/i18n';
import * as focusHeading from '../src/lib/focusHeading';
import { allNodes, mountPage, settle, textOf, waitFor } from './sfc';
import type { TestNode } from './sfc';

const en = (k: string, p?: Record<string, string | number>) =>
  translate('en', k, p);
const END = '2026-12-31';

function signIn(credential: string | null) {
  if (typeof navigator === 'undefined')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en' },
    });
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { session } =
    require('../src/lib/session') as typeof import('../src/lib/session');
  Object.assign(session, {
    role: 'approver',
    credential,
    name: 'Chu Mau (synthetic)',
    cashier: null,
    lang: 'en',
    companyView: null,
    company: { id: 'sample', name: 'Sample Co.', currency: 'VND' },
  });
}

const account = (n: number, changedSince: string | null = null) => ({
  account: `1122-${String(n).padStart(2, '0')} - Sample bank`,
  currency: 'USD',
  foreignBalance: '100.00',
  bookBalance: '2500000',
  changedSince,
});
const invoice = (n: number) => ({
  schemaName: n % 2 ? 'SalesInvoice' : 'PurchaseInvoice',
  name: `INV-SYN-${n}`,
  party: 'Sample Party',
  currency: 'USD',
  owed: '600.00',
});
const checkOf = (yearEnd: Record<string, unknown> | null) => ({
  fromDate: '2026-12-01',
  toDate: END,
  currency: 'VND',
  ready: true,
  drafts: { count: 0, documents: [] },
  openApprovals: { count: 0, approvals: [], batches: [] },
  unreconciledBankLines: { count: 0, lines: [] },
  trialBalance: { balanced: true, totals: {} },
  lock: { lockDate: '2026-11-30', lastChange: null, periodLocked: false },
  yearEnd: yearEnd && {
    fiscalYearEnd: END,
    closingEntries: [],
    closingDrafts: [],
    ...yearEnd,
  },
});

/** What the page moved the focus to. */
const focused: string[] = [];
async function open(
  yearEnd: Record<string, unknown> | null,
  lockDate = '2026-11-30',
  credential: string | null = 'owner'
) {
  signIn(credential);
  const api = {
    periodLock: async () => ({
      periodLock: { lockDate, lastChange: null, history: [] },
    }),
    view: async () => ({ periodClose: checkOf(yearEnd) }),
  };
  const m = await mountPage(
    path.resolve(__dirname, '../src/pages/MonthEnd.vue'),
    {
      route: `/month-end?from=2026-12-01&to=${END}`,
      mocks: {
        'lib/focusHeading': {
          ...focusHeading,
          focusAfter: async (selector: string) => {
            focused.push(selector);
            return true;
          },
        },
        'lib/useApi': {
          api,
          token: () => 'synthetic',
          handleError: (e: unknown) => String(e),
        },
      },
    }
  );
  await waitFor(() => !!m.one('check-ready') && !!m.one('lock-state'));
  return m;
}
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const isOpen = (n: TestNode | null) =>
  !!n && n.props.open !== undefined && n.props.open !== false;
const rows = (n: TestNode | null) =>
  n
    ? allNodes(n)
        .filter((x) => x.tag === 'tr')
        .slice(1)
    : [];

test('the accounts and the invoices, each with what was found; the period stays ready', async (t) => {
  const m = await open({
    foreignAccountsNotRevalued: [account(1), account(2, 'JE-SYN-9')],
    foreignInvoicesNotRevalued: [invoice(1)],
  });
  try {
    t.ok(
      flat(m.one('check-rates')).startsWith(
        en('close.rates.title', { count: 3 })
      )
    );
    const card = m.one('year-end-rates')!;
    const text = flat(card);
    t.ok(text.includes(en('close.rates.help', { date: day(END) })));
    t.ok(
      flat(m.one('check-rates')).includes(en('close.rates.canClose')),
      'it stops nothing, said in the notice'
    );
    t.deepEqual(
      [m.one('year-end-locked'), m.one('year-end-closed')],
      [null, null],
      'nothing closed yet'
    );
    t.ok(isOpen(m.one('year-end-accounts')), 'a short list starts open');
    const [none, changed] = rows(m.one('year-end-accounts')).map(flat);
    t.ok(none.includes(en('close.rates.noneFound')), 'none found, not missing');
    t.ok(
      none.includes(`${amt('100.00', 'USD')} USD`) &&
        none.includes(`${amt('2500000', 'VND')} VND`)
    );
    t.ok(changed.endsWith(`${en('close.rates.changedSince')} JE-SYN-9`));
    const bill = rows(m.one('year-end-invoices')).map(flat)[0];
    t.ok(
      ['INV-SYN-1', 'Sample Party', `${amt('600.00', 'USD')} USD`].every((w) =>
        bill.includes(w)
      )
    );
    t.equal(m.one('check-decide'), null, 'ready: nothing to decide');
  } finally {
    m.unmount();
  }
});

test('a debt reads as owed; an overdrawn bank account keeps its minus', async (t) => {
  const minus = { foreignBalance: '-500.00', bookBalance: '-12500000' };
  const m = await open({
    foreignAccountsNotRevalued: [
      { ...account(1), ...minus, liability: true },
      { ...account(2), ...minus, liability: false },
      { ...account(3), liability: true },
    ],
  });
  try {
    const [loan, bank, overpaid] = rows(m.one('year-end-accounts')).map(flat);
    const owed = (amount: string, code: string) =>
      en('close.rates.owes', { amount: `${amt(amount, code)} ${code}` });
    t.ok(
      loan.includes(owed('500.00', 'USD')) &&
        loan.includes(owed('12500000', 'VND'))
    );
    t.ok(bank.includes(`${amt('-500.00', 'USD')} USD`));
    t.ok(
      overpaid.includes(`${amt('100.00', 'USD')} USD`),
      'a loan account with a debit balance owes nothing'
    );
  } finally {
    m.unmount();
  }
});

test('long lists start closed, ten of each, then all in place; See them opens both', async (t) => {
  const m = await open({
    foreignAccountsNotRevalued: Array.from({ length: 14 }, (_, i) =>
      account(i + 1)
    ),
    foreignInvoicesNotRevalued: Array.from({ length: 12 }, (_, i) =>
      invoice(i + 1)
    ),
  });
  try {
    const counts = () => [
      rows(m.one('year-end-accounts')).length,
      rows(m.one('year-end-invoices')).length,
    ];
    const opened = () => [
      isOpen(m.one('year-end-accounts')),
      isOpen(m.one('year-end-invoices')),
    ];
    t.deepEqual(opened(), [false, false]);
    await m.click('check-rates-link');
    await settle();
    t.deepEqual(opened(), [true, true]);
    t.deepEqual(counts(), [10, 12], 'two left over are shown, not hidden');
    t.equal(m.one('year-end-invoices-all'), null);
    await m.click('year-end-accounts-all');
    await settle();
    t.deepEqual(counts(), [14, 12]);
    t.equal(m.one('year-end-accounts-all'), null);
  } finally {
    m.unmount();
  }
});

test('nothing to check, no year end, or an older server: no lists; closed already: reopen first', async (t) => {
  for (const y of [
    null,
    {},
    { foreignAccountsNotRevalued: [], foreignInvoicesNotRevalued: [] },
  ]) {
    const m = await open(y);
    t.deepEqual([m.one('check-rates'), m.one('year-end-rates')], [null, null]);
    m.unmount();
  }
  const m = await open({ foreignAccountsNotRevalued: [account(1)] }, END);
  t.notOk(flat(m.one('check-rates')).includes(en('close.rates.canClose')));
  const closed = flat(m.one('year-end-rates'));
  const dates = { date: day(END), lock: day(END) };
  t.ok(closed.includes(en('close.rates.locked', dates)));
  t.ok(closed.includes(en('close.rates.helpLocked', dates)), 'reopen first');
  t.notOk(closed.includes(en('close.rates.help', dates)));
  t.equal(m.one('year-end-invoices'), null, 'accounts alone');
  m.unmount();
});

test('a named approver can’t close or reopen the books: the owner does, and they ask', async (t) => {
  const year = { foreignAccountsNotRevalued: [account(1)] };
  const before = await open(year, '2026-11-30', 'cred-synthetic-1');
  const notice = flat(before.one('check-rates'));
  t.ok(notice.includes(en('close.rates.ownerCanClose')));
  t.notOk(notice.includes(en('close.rates.canClose')));
  t.ok(
    flat(before.one('year-end-rates')).includes(
      en('close.rates.help', { date: day(END) })
    ),
    'not closed yet: the same words as the owner'
  );
  before.unmount();
  const m = await open(year, END, 'cred-synthetic-1');
  const closed = flat(m.one('year-end-rates'));
  const dates = { date: day(END), lock: day(END) };
  t.ok(closed.includes(en('close.rates.helpAskOwner', dates)));
  t.notOk(closed.includes(en('close.rates.helpLocked', dates)));
  t.notOk(flat(m.one('check-rates')).includes(en('close.rates.ownerCanClose')));
  m.unmount();
});

test('closing entries already posted: they are drafted again after a revaluation', async (t) => {
  const m = await open({
    closingEntries: ['JE-SYN-5'],
    foreignAccountsNotRevalued: [account(1)],
  });
  t.equal(flat(m.one('year-end-closed')), en('close.rates.closingAgain'));
  m.unmount();
});

test('issue 439: changed after the rates: the same rates again, with what is missing', async (t) => {
  const changed = {
    since: 'JV-1042',
    rate: '25400',
    gain: '400000',
    later: [] as string[],
  };
  const m = await open({
    closingEntries: ['JE-SYN-5'],
    foreignInvoicesNotRevalued: [
      { ...invoice(1), changed },
      {
        ...invoice(2),
        changed: { ...changed, gain: '-300000', later: ['JV-1057'] },
      },
      { ...invoice(3), owed: '0.00', changed, stillInBooks: '-400000' },
    ],
  });
  try {
    t.equal(
      flat(m.one('year-end-changed')),
      en('close.rates.changed', { date: day(END), count: 3 })
    );
    // Followed without these two, the year is wrong.
    t.match(
      flat(m.one('year-end-changed')),
      /by hand already\? Then don’t revalue again, for the others either: .* cancelled payment .* Do that first, .* If Pacioli refuses it, don’t revalue yet/
    );
    t.equal(
      m.one('year-end-help'),
      null,
      'not that there is nothing to do when the rate hasn’t changed'
    );
    t.ok(m.one('year-end-closed'), 'closing entries are drafted again after');
    const [gain, loss, paid] = rows(m.one('year-end-invoices')).map(flat);
    const said = (way: string, amount: string) =>
      en(`close.rates.changed.${way}`, {
        rates: 'JV-1042',
        rate: '25,400',
        amount: `${amt(amount, 'VND')} VND`,
      });
    t.ok(gain.includes(said('gain', '400000')), gain);
    t.ok(loss.includes(said('loss', '300000')), loss);
    const amount = `${amt('400000', 'VND')} VND`;
    t.ok(paid.includes(en('close.rates.changed.paid', { amount })), paid);
    t.notOk(paid.includes('JV-1042'), 'and nothing else of it');
    const later = en('close.rates.changed.later', { documents: 'JV-1057' });
    t.ok(loss.includes(later) && !gain.includes(later), 'what comes first');
  } finally {
    m.unmount();
  }
  const both = await open({
    foreignInvoicesNotRevalued: [{ ...invoice(1), changed }, invoice(3)],
  });
  t.ok(
    flat(both.one('year-end-help')).startsWith(en('close.rates.forTheRest')),
    'the usual words for the rest'
  );
  both.unmount();
});

test('issue 439: an account that rates had: the accountant first, when the year is closed', async (t) => {
  const again = [{ currency: 'USD', rate: '25400' }];
  const words = en('close.rates.accountsAgain');
  for (const one of [
    account(1),
    { ...account(2, 'JV-1'), ratesAgain: again },
  ]) {
    const m = await open({ foreignAccountsNotRevalued: [one] });
    const line = m.one('year-end-accounts-again');
    t.equal(line && flat(line), 'ratesAgain' in one ? words : null);
    m.unmount();
  }
});

test('issue 439: something came after the closing entries', async (t) => {
  for (const closingLeft of ['400000', '-400000']) {
    const m = await open({ closingEntries: ['JE-SYN-5'], closingLeft });
    const amount = `${amt('400000', 'VND')} VND`;
    t.equal(
      flat(m.one('check-closing-left')),
      en('close.closingLeft', { amount })
    );
    const top = flat(m.one('check-closing'));
    t.ok(top.startsWith(en('close.closingLeft.short')), 'said at the top too');
    t.ok(top.includes(en('close.rates.canClose')), 'it stops nothing');
    await m.click('check-closing-link');
    await settle();
    t.equal(focused.pop(), '#closing-left', 'to the amount and the steps');
    t.equal(m.one('check-closing-left')?.props.id, 'closing-left');
    m.unmount();
  }
  const m = await open({ closingEntries: ['JE-SYN-5'] });
  t.deepEqual(
    [m.one('check-closing-left'), m.one('check-closing')],
    [null, null]
  );
  m.unmount();
});
