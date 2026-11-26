/**
 * The read-only views (Spike 06 WP5), without a server: the view model over
 * the synthetic fixtures in ui/tests/fixtures/view/. Those fixtures follow
 * team/ui-dev/wp5-view-contract.md. Company, trial balances, the purchase
 * VAT list and the agent actions were captured from the tools on a synthetic
 * VND company; the rest were written to match the same postings.
 *
 * When the WP4 routes are on master, testApprovalUi.spec.ts calls them for
 * real; these stay as the view model's unit tests.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { createApi, unwrapView } from '../src/lib/api';
import { documentView } from '../src/lib/view';
import {
  BankView,
  DocumentViewPayload,
  LedgerView,
  PlainTrialBalance,
  Tt133TrialBalance,
  bankState,
  defaultPeriod,
  ledgerProblems,
  lineMatch,
  periodFrom,
  referenceLink,
  sided,
  trialBalanceRows,
  BankLinesView,
} from '../src/lib/views';
import { toUnits, unitsToString } from '../src/lib/money';

const dir = path.join(__dirname, 'fixtures', 'view');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const fx = <T = any>(name: string): T =>
  JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8')) as T;

test('views: trial balance, plain and TT133, in one table shape', (t) => {
  const plain = trialBalanceRows(fx<PlainTrialBalance>('trial-balance-plain'));
  t.ok(plain.rows.length > 5, `${plain.rows.length} accounts`);
  t.ok(
    plain.rows.every((r) => !r.isGroup && r.level === 0),
    'plain: leaf accounts only'
  );
  t.equal(plain.balanced, true);
  t.equal(plain.totals.debit, plain.totals.credit, 'period debit = credit');

  const tt = trialBalanceRows(fx<Tt133TrialBalance>('trial-balance-tt133'));
  t.ok(
    tt.rows.some((r) => r.isGroup),
    'TT133: group rows'
  );
  const leaf = tt.rows.find((r) => r.account.startsWith('1111 '))!;
  const group = tt.rows.find((r) => r.account.startsWith('111 '))!;
  t.equal(group.isGroup, true);
  t.ok(leaf.level > group.level, 'a sub-account is indented under its group');
  t.equal(tt.totals.debit, tt.totals.credit, 'TT133 totals balance');
  t.end();
});

test('views: each ledger fixture closes at its trial-balance closing (the brief’s WP4 check)', (t) => {
  const tb = fx<PlainTrialBalance>('trial-balance-plain');
  for (const name of ['ledger-1121-01', 'ledger-1122-01', 'ledger-131']) {
    const l = fx<LedgerView>(name);
    const row = tb.accounts.find((a) => a.account === l.account)!;
    t.ok(row, `${l.account} is in the trial balance`);
    const closing =
      (toUnits(row.closingDebit) ?? 0n) - (toUnits(row.closingCredit) ?? 0n);
    t.equal(
      l.closing.balance,
      unitsToString(closing),
      `${name}: closing ${l.closing.balance}`
    );
    t.deepEqual(
      ledgerProblems(l),
      [],
      `${name}: running balance, totals and closing add up`
    );
  }
  t.end();
});

test('views: a ledger that does not add up is flagged, never smoothed over', (t) => {
  const l = fx<LedgerView>('ledger-131');
  const badLine = {
    ...l,
    lines: l.lines.map((x, i) =>
      i === 1 ? { ...x, balance: '-2991000.00' } : x
    ),
  };
  t.deepEqual(
    ledgerProblems(badLine).map((p) => p.key),
    ['ledger.problemRunning', 'ledger.problemClosing'],
    'a wrong running balance, and so the closing'
  );
  t.deepEqual(
    ledgerProblems({
      ...l,
      totals: { debit: '1.00', credit: l.totals.credit },
    }).map((p) => p.key),
    ['ledger.problemTotals']
  );
  t.deepEqual(
    ledgerProblems({ ...l, closing: { balance: '0.00' } }).map((p) => p.key),
    ['ledger.problemClosing']
  );
  t.deepEqual(sided('-2992000.00'), { amount: '2992000.00', side: 'credit' });
  t.deepEqual(sided('30492000.00'), { amount: '30492000.00', side: 'debit' });
  t.deepEqual(sided('0.00'), { amount: '0', side: null });
  const usd = fx<LedgerView>('ledger-1122-01');
  t.equal(usd.accountCurrency, 'USD', 'foreign account');
  t.equal(usd.lines[0].foreignDebit, '1200.00', 'with its foreign amount');
  t.equal(usd.lines[0].exchangeRate, '25410', 'and rate');
  t.end();
});

test('views: bank accounts, ledger next to statement, the difference as stated', (t) => {
  const bank = fx<BankView>('bank');
  t.deepEqual(
    bank.accounts.map((a) => bankState(a)),
    ['matches', 'differs', 'noStatement'],
    'reconciles / differs by 50.00 / no statement'
  );
  t.equal(
    bankState({ ...bank.accounts[0], reconciled: false }),
    'differs',
    'reconciled:false is a difference too'
  );
  const lines = fx<BankLinesView>('bank-lines-1121-01');
  t.deepEqual(
    lineMatch(lines.lines[0]),
    { schemaName: 'JournalEntry', name: 'JV-1002' },
    'a matched line links to its document'
  );
  t.equal(lineMatch(lines.lines[1]), null, 'an unmatched line links nowhere');
  t.deepEqual(lineMatch({ ...lines.lines[1], payment: 'PAY-1001' }), {
    schemaName: 'Payment',
    name: 'PAY-1001',
  });
  t.end();
});

test('views: a document renders with the approval renderer; reversed rows are marked', (t) => {
  const d = fx<DocumentViewPayload>('document-JournalEntry-JV-1004');
  const v = documentView(d.content, 'VND');
  t.equal(v.balanced, true);
  t.equal(v.lines[0].currency, 'USD', 'foreign line: currency');
  t.equal(v.lines[0].rate, '25410', 'foreign line: rate');
  t.equal(d.batches[0].id, 'APB-0001', 'the batch it was approved in');
  const c = fx<DocumentViewPayload>('document-JournalEntry-JV-1009');
  t.equal(c.status, 'Cancelled');
  t.ok(
    c.ledgerEntries.every((e) => e.reverted),
    'a cancelled document: every row reverted'
  );
  t.deepEqual(
    c.approvals.map((a) => a.action),
    ['submit', 'cancel']
  );
  t.end();
});

test('views: links from activity, periods, envelopes, and the client sends the approver token', async (t) => {
  t.deepEqual(referenceLink('JournalEntry', 'JV-1001'), {
    name: 'document',
    params: { schemaName: 'JournalEntry', name: 'JV-1001' },
  });
  t.deepEqual(referenceLink('AgentApprovalBatch', 'APB-0001'), {
    name: 'detail',
    params: { id: 'APB-0001' },
  });
  t.deepEqual(referenceLink('AgentApproval', 'APR-0001'), {
    name: 'detail',
    params: { id: 'APR-0001' },
  });
  t.equal(
    referenceLink('Party', 'Khách hàng Mẫu A'),
    null,
    'no page for a party yet'
  );
  t.equal(referenceLink(null, null), null);
  const actions = fx('agent-actions');
  t.ok(
    actions.actions.length > 0 && 'nextBefore' in actions,
    'agent actions page with nextBefore'
  );

  const company = fx('company');
  t.deepEqual(
    defaultPeriod(company, '2027-03-01'),
    { from: '2026-01-01', to: '2026-12-31' },
    'fiscal year'
  );
  t.deepEqual(
    defaultPeriod(null, '2027-03-01'),
    { from: '2027-01-01', to: '2027-12-31' },
    'else the calendar year'
  );
  t.deepEqual(
    periodFrom({ from: '2026-10-01', to: 'nope' }, { from: 'a', to: 'b' }),
    { from: '2026-10-01', to: 'b' }
  );
  t.equal(
    company.currencyDecimals,
    0,
    'VND: the company context says 0 decimals'
  );

  t.deepEqual(
    unwrapView({ success: true, result: { a: 1 } }),
    { a: 1 },
    'result envelope'
  );
  t.deepEqual(
    unwrapView({ success: true, ledger: { a: 1 } }),
    { a: 1 },
    'named envelope'
  );

  const seen: {
    url: string;
    auth: string | undefined;
    method: string | undefined;
  }[] = [];
  const fake = (async (
    url: string,
    init: { headers: Record<string, string>; method?: string }
  ) => {
    seen.push({ url, auth: init.headers.authorization, method: init.method });
    return new Response(
      JSON.stringify({ success: true, result: { ok: true } }),
      { status: 200 }
    );
  }) as unknown as typeof fetch;
  const client = createApi('', fake);
  t.deepEqual(
    await client.view('tk-approver', 'ledger', {
      account: '131 - Phải thu',
      from: '2026-01-01',
      to: '',
      x: undefined,
    }),
    { ok: true }
  );
  t.equal(
    seen[0].url,
    'api/view/ledger?account=131+-+Ph%E1%BA%A3i+thu&from=2026-01-01',
    'empty params dropped, values encoded'
  );
  t.equal(seen[0].auth, 'Bearer tk-approver', 'the approver token as Bearer');
  t.equal(seen[0].method, 'GET', 'GET only');
});
