/**
 * The read-only views (Spike 06 WP5), without a server: the view model over
 * the synthetic fixtures in ui/tests/fixtures/view/. Each fixture is a
 * response body captured from the real /api/view/… routes
 * (agent-tools/VIEW.md) on a synthetic VND company: made-up names, tax ids
 * 99…, made-up amounts.
 *
 * testApprovalUi.spec.ts calls the real routes through the UI's client;
 * these are the view model's unit tests.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { createApi, unwrapView } from '../src/lib/api';
import { documentSummary, documentView } from '../src/lib/view';
import {
  BankLinesView,
  BankView,
  DocumentViewPayload,
  LedgerView,
  PlainTrialBalance,
  Tt133TrialBalance,
  bankAccountInUse,
  bankState,
  defaultPeriod,
  documentState,
  groupOwnAccounts,
  ledgerProblems,
  lineCell,
  lineMatch,
  lineState,
  periodFrom,
  referenceLink,
  sided,
  trialBalanceRows,
} from '../src/lib/views';
import { toUnits, unitsToString } from '../src/lib/money';

const dir = path.join(__dirname, 'fixtures', 'view');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const fx = <T = any>(name: string): T =>
  JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8')) as T;
const ledgerOf = (name: string) => fx<{ ledger: LedgerView }>(name).ledger;
const docOf = (name: string) => fx<DocumentViewPayload>(name);

test('views: trial balance, plain and TT133, in one table shape', (t) => {
  const plain = trialBalanceRows(
    fx<{ trialBalance: PlainTrialBalance }>('trial-balance-plain').trialBalance
  );
  t.ok(plain.rows.length > 5, `${plain.rows.length} accounts`);
  t.ok(
    plain.rows.every((r) => !r.isGroup && r.level === 0),
    'plain: leaf accounts only'
  );
  t.equal(plain.balanced, true);
  t.equal(plain.totals.debit, plain.totals.credit, 'period debit = credit');

  const tt = trialBalanceRows(
    fx<{ trialBalance: Tt133TrialBalance }>('trial-balance-tt133').trialBalance
  );
  t.ok(
    tt.rows.some((r) => r.isGroup),
    'TT133: group rows'
  );
  const leaf = tt.rows.find((r) => r.account.startsWith('1121 '))!;
  const group = tt.rows.find((r) => r.account.startsWith('112 '))!;
  t.equal(group.isGroup, true);
  t.ok(leaf.level > group.level, 'a sub-account is indented under its group');
  t.equal(tt.totals.debit, tt.totals.credit, 'TT133 totals balance');
  t.end();
});

test('views: each ledger closes at its trial-balance closing (a group: its leaves together)', (t) => {
  const tb = fx<{ trialBalance: PlainTrialBalance }>(
    'trial-balance-plain'
  ).trialBalance;
  const closingOf = (account: string) => {
    const row = tb.accounts.find((a) => a.account === account);
    return row
      ? (toUnits(row.closingDebit) ?? 0n) - (toUnits(row.closingCredit) ?? 0n)
      : 0n;
  };
  for (const name of [
    'ledger-131',
    'ledger-1121-01',
    'ledger-1122-01',
    'ledger-1111',
    'ledger-642',
  ]) {
    const l = ledgerOf(name);
    const closing = l.accounts.reduce((sum, a) => sum + closingOf(a), 0n);
    t.equal(
      l.closingBalance,
      unitsToString(closing),
      `${name}: closing ${l.closingBalance}`
    );
    t.deepEqual(
      ledgerProblems(l),
      [],
      `${name}: running balance, totals and closing add up`
    );
  }
  const group = ledgerOf('ledger-642');
  t.equal(group.isGroup, true, '642 is a group');
  t.ok(
    group.lines.every((x) => group.accounts.includes(x.account)),
    '642: each line names its leaf account'
  );
  t.deepEqual(groupOwnAccounts(group), [], '642: no rows on the group itself');
  t.end();
});

test('views: a group ledger keeps the rows posted on the group itself', (t) => {
  // Real capture: 711-01 was posted to (JV-1008), then became a group with
  // the leaf 711-01-01 (JV-1009), as older books can have it. The trial
  // balance closes 711-01 at 3000000 Cr.
  const l = ledgerOf('ledger-711-01');
  t.deepEqual(
    [l.isGroup, l.accounts, l.count, l.closingBalance],
    [true, ['711-01-01 - Thu nhập khác A1'], 2, '-3000000.00'],
    'the leaf listed, both rows counted'
  );
  t.deepEqual(
    l.lines.map((x) => [x.account, x.credit, x.balance]),
    [
      ['711-01 - Thu nhập khác A', '1000000.00', '-1000000.00'],
      ['711-01-01 - Thu nhập khác A1', '2000000.00', '-3000000.00'],
    ],
    'the row on the group is a line like any other'
  );
  t.deepEqual(
    groupOwnAccounts(l),
    ['711-01 - Thu nhập khác A'],
    'and is named in the group note'
  );
  t.deepEqual(ledgerProblems(l), [], 'it adds up with the row included');
  t.deepEqual(
    groupOwnAccounts({ ...l, isGroup: false }),
    [],
    'not a group: nothing to name'
  );
  t.end();
});

test('views: a ledger that does not add up is flagged, never smoothed over', (t) => {
  const l = ledgerOf('ledger-131');
  t.ok(l.lines.length > 2);
  const badLine = {
    ...l,
    lines: l.lines.map((x, i) => (i === 1 ? { ...x, balance: '1.00' } : x)),
  };
  t.deepEqual(
    ledgerProblems(badLine).map((p) => p.key),
    ['ledger.problemRunning'],
    'a wrong running balance (the next lines still follow from what it states)'
  );
  t.deepEqual(
    ledgerProblems({
      ...l,
      totals: { debit: '1.00', credit: l.totals.credit },
    }).map((p) => p.key),
    ['ledger.problemTotals']
  );
  t.deepEqual(
    ledgerProblems({ ...l, closingBalance: '0.00' }).map((p) => p.key),
    ['ledger.problemClosing']
  );
  const usd = ledgerOf('ledger-1122-01');
  t.equal(usd.foreignCurrency, 'USD', 'foreign account');
  t.equal(usd.lines[0].foreignDebit, '1200.00', 'with its foreign amount');
  t.equal(usd.foreignClosingBalance, '1200.00');
  t.deepEqual(
    ledgerProblems({ ...usd, foreignClosingBalance: '1000.00' }).map(
      (p) => p.key
    ),
    ['ledger.problemClosingForeign'],
    'the foreign balance is checked too'
  );
  t.deepEqual(
    ledgerProblems({
      ...usd,
      lines: usd.lines.map((x) => ({ ...x, foreignBalance: '1.00' })),
    }).map((p) => p.key),
    ['ledger.problemRunningForeign'],
    'a wrong foreign running balance'
  );
  t.deepEqual(sided('-2479999.00'), { amount: '2479999.00', side: 'credit' });
  t.deepEqual(sided('30492000.00'), { amount: '30492000.00', side: 'debit' });
  t.deepEqual(sided('0.00'), { amount: '0', side: null });
  t.end();
});

test('views: bank accounts, the latest statement, the difference as stated', (t) => {
  const bank = fx<BankView>('bank');
  t.equal(bank.count, bank.accounts.length);
  t.deepEqual(
    bank.accounts.map((a) => bankState(a)),
    ['matches', 'differs', 'noStatement'],
    'reconciles (after its reconciling items) / differs / no statement'
  );
  t.equal(
    bank.accounts[1].latestStatement!.difference,
    '-50.00',
    'the USD statement: the difference as stated, in USD'
  );
  const [vnd] = bank.accounts;
  t.equal(vnd.unreconciledLines, 1, 'one statement line not matched yet');
  const st = vnd.latestStatement!;
  t.equal(
    bankState({
      ...vnd,
      latestStatement: { ...st, difference: '50.00', reconciled: false },
    }),
    'differs'
  );
  t.equal(
    bankState({ ...vnd, latestStatement: { ...st, reconciled: false } }),
    'differs',
    'reconciled:false is a difference too'
  );
  t.equal(
    bankState({
      ...vnd,
      latestStatement: {
        ...st,
        closingBalance: null,
        difference: null,
        reconciled: null,
      },
    }),
    'noBalances',
    'a statement imported without balances'
  );
  const usd = bank.accounts[1];
  t.equal(usd.foreign, true);
  t.equal(usd.ledgerBalance, '1200.00', 'in its own currency');
  t.equal(usd.baseLedgerBalance, '30492000.00', 'and in the company currency');

  const lines = fx<BankLinesView>('bank-lines-1121-01');
  t.equal(lines.total, 2);
  t.deepEqual(
    lineMatch(lines.lines[0]),
    { schemaName: 'JournalEntry', name: 'JV-1002' },
    'a matched line links to its document'
  );
  t.equal(lineMatch(lines.lines[1]), null, 'an unmatched line links nowhere');
  t.deepEqual(
    lineMatch({
      ...lines.lines[1],
      status: 'Drafted',
      match: { schemaName: 'Payment', name: 'PAY-1009' },
    }),
    { schemaName: 'Payment', name: 'PAY-1009' },
    'a drafted match links too'
  );

  // The match cell says one thing per line (verifier s06 r2 R1: a
  // Reconciled line also said "Not matched").
  const [reconciled, open] = lines.lines;
  t.equal(
    reconciled.status,
    'Reconciled',
    'the real capture has a Reconciled line'
  );
  t.deepEqual(
    [lineState(reconciled), Boolean(lineMatch(reconciled))],
    ['reconciled', true],
    'Reconciled: the link, and not "Not matched"'
  );
  t.deepEqual(
    [lineState(open), Boolean(lineMatch(open))],
    ['unmatched', false],
    'Unreconciled: "Not matched", no link'
  );
  const drafted = {
    ...open,
    status: 'Drafted',
    match: { schemaName: 'Payment', name: 'PAY-1009' },
  };
  t.deepEqual(
    [lineState(drafted), Boolean(lineMatch(drafted))],
    ['drafted', true],
    'Drafted: the link and "Drafted", not "Not matched"'
  );

  // WP7.8 (verifier s06 r3 note 1): the link follows the state too. An
  // Unreconciled line that still carries a document never links.
  t.deepEqual(lineCell(reconciled), {
    state: 'reconciled',
    match: { schemaName: 'JournalEntry', name: 'JV-1002' },
  });
  t.deepEqual(lineCell(drafted), {
    state: 'drafted',
    match: { schemaName: 'Payment', name: 'PAY-1009' },
  });
  t.deepEqual(
    lineCell({ ...open, match: { schemaName: 'Payment', name: 'PAY-1010' } }),
    { state: 'unmatched', match: null },
    'Unreconciled with a document attached: "Not matched", no link'
  );
  t.deepEqual(
    lineCell({ ...reconciled, match: null, payment: null, journalEntry: null }),
    { state: 'reconciled', match: null },
    'Reconciled with no document named: no link (the page says Reconciled)'
  );

  // WP7.6: the description comes whole from the API; the page wraps it.
  t.ok(
    lines.lines.every(
      (l) => l.description === null || l.description.length > 0
    ),
    'descriptions as captured'
  );

  // WP7.4: Home lists an account in use: a statement, lines or a balance.
  t.deepEqual(
    bank.accounts.map((a) => bankAccountInUse(a)),
    [true, true, false],
    'the capture: the two banks listed; 1123 (monetary gold, typed Bank by the chart, zero, no statement) left to the Bank page'
  );
  const idle = {
    ...bank.accounts[2],
    latestStatement: null,
    unreconciledLines: 0,
    ledgerBalance: '0.00',
    baseLedgerBalance: '0.00',
  };
  t.equal(
    bankAccountInUse(idle),
    false,
    'zero, no statement, no lines: hidden'
  );
  t.equal(
    bankAccountInUse({ ...idle, unreconciledLines: 1 }),
    true,
    'lines waiting: listed'
  );
  t.equal(
    bankAccountInUse({ ...idle, ledgerBalance: '0.01' }),
    true,
    'a balance: listed'
  );
  t.equal(
    bankAccountInUse({ ...idle, ledgerBalance: '0', baseLedgerBalance: '-3' }),
    true,
    'a base-currency balance alone: listed'
  );
  t.equal(
    bankAccountInUse({
      ...idle,
      latestStatement: bank.accounts[0].latestStatement,
    }),
    true,
    'a statement: listed'
  );
  t.equal(
    bankAccountInUse({ ...idle, ledgerBalance: 'n/a' }),
    true,
    'a balance that is not a number: listed, never hidden'
  );
  t.end();
});

test('views: a document renders with the approval renderer; reversed rows are marked', (t) => {
  const d = docOf('document-JournalEntry-JV-1004');
  const v = documentView(d.document, 'VND');
  t.equal(v.balanced, true);
  t.equal(v.lines[0].currency, 'USD', 'foreign line: currency');
  t.equal(v.lines[0].rate, '25410', 'foreign line: rate');
  t.equal(d.batches[0].id, 'APB-0001', 'the batch it was approved in');
  t.equal(d.batches[0].postedFromBatch, true);
  t.equal(documentState(d.document.status), 'posted');

  const c = docOf('document-JournalEntry-JV-1007');
  t.equal(documentState(c.document.status), 'cancelled');
  t.ok(
    c.document.ledgerEntries!.every((e) => e.reverted),
    'a cancelled document: every row reverted'
  );
  t.deepEqual(c.approvals.map((a) => a.action).sort(), ['cancel', 'submit']);
  t.equal(
    c.approvals.find((a) => a.action === 'cancel')!.decision!.approverKind,
    'delegate',
    'the cancel was decided by a delegate'
  );

  const draft = docOf('document-JournalEntry-JV-1005');
  t.equal(documentState(draft.document.status), 'draft');
  t.deepEqual(draft.document.ledgerEntries ?? [], [], 'a draft posts nothing');

  const inv = docOf('document-SalesInvoice-SINV-1001');
  t.equal(inv.document.status, 'Paid', 'an invoice states its payment status');
  t.equal(documentState(inv.document.status), 'posted');
  const iv = documentView(inv.document, 'VND');
  t.ok(
    iv.fields.some(
      ([k, val]) => k === 'field.outstandingAmount' && val === '0.00'
    ),
    'outstanding shown as stated'
  );
  t.ok(iv.items.length > 0, 'its items');

  const pay = docOf('document-Payment-PAY-1001');
  const pv = documentView(pay.document, 'VND');
  t.deepEqual(
    pv.fields.filter(
      ([k]) => k === 'field.cashAccount' || k === 'field.partyAccount'
    ),
    [
      ['field.cashAccount', '1121-01 - Ngân hàng Mẫu (VND)'],
      ['field.partyAccount', '131 - Phải thu của khách hàng'],
    ],
    'a payment names its cash and party accounts'
  );
  t.equal(pay.document.ledgerEntries!.length, 2, 'and what it posted');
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

  const company = fx('company').company;
  // tools r147 (verifier-2 r146b S4 1): the fiscal year that holds today,
  // not the one stored at setup (the fixture's is 2026).
  t.deepEqual(
    [
      company.fiscalYearStart,
      defaultPeriod(company, '2027-03-01'),
      defaultPeriod(company, '2026-12-31'),
      defaultPeriod(
        {
          ...company,
          fiscalYearStart: '2025-07-01',
          fiscalYearEnd: '2026-06-30',
        },
        '2027-06-30'
      ),
      defaultPeriod(
        {
          ...company,
          fiscalYearStart: '2025-07-01',
          fiscalYearEnd: '2026-06-30',
        },
        '2027-07-01'
      ),
    ],
    [
      '2026-01-01',
      { from: '2027-01-01', to: '2027-12-31' },
      { from: '2026-01-01', to: '2026-12-31' },
      { from: '2026-07-01', to: '2027-06-30' },
      { from: '2027-07-01', to: '2028-06-30' },
    ],
    'the fiscal year that holds today, by the stored month and day'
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
    unwrapView({ success: true, format: 'plain', trialBalance: { a: 1 } }),
    { format: 'plain', trialBalance: { a: 1 } },
    'the route payload, without success'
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
      JSON.stringify({ success: true, ledger: { ok: true } }),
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
    { ledger: { ok: true } }
  );
  t.equal(
    seen[0].url,
    'api/view/ledger?account=131+-+Ph%E1%BA%A3i+thu&from=2026-01-01',
    'empty params dropped, values encoded'
  );
  t.equal(seen[0].auth, 'Bearer tk-approver', 'the approver token as Bearer');
  t.equal(seen[0].method, 'GET', 'GET only');
});

test('r162 (#69): a redeeming sales invoice lists its loyalty line and balances; nothing invented elsewhere', (t) => {
  // The bookkeeper's v0.4.2 case, synthetic: 131 Dr against 5111 and 33311
  // Cr, and the redemption's 6421 Dr (50,000: points × the program's value).
  const sale = (extra: Record<string, unknown> = {}) => ({
    schemaName: 'SalesInvoice',
    name: 'SINV-162',
    party: 'Khách hàng mẫu',
    date: '2026-10-05',
    account: '131',
    currency: 'VND',
    exchangeRate: '1',
    items: [
      {
        item: 'Dịch vụ mẫu',
        account: '5111',
        quantity: '1',
        rate: '1000000.00',
        amount: '1000000.00',
      },
    ],
    taxes: [{ account: '33311', rate: '10', amount: '100000.00' }],
    netTotal: '1000000.00',
    grandTotal: '1050000.00',
    baseGrandTotal: '1050000.00',
    loyaltyProgram: 'Chương trình mẫu',
    redeemLoyaltyPoints: true,
    loyaltyPoints: '500',
    loyaltyExpenseAccount: '6421',
    ...extra,
  });
  const rows = (v: ReturnType<typeof documentView>) =>
    v.lines.map((l) => [l.account, l.debit, l.credit]);
  const v = documentView(sale(), 'VND');
  t.deepEqual(
    [rows(v), v.totals, v.balanced, v.partial],
    [
      [
        ['131', '1050000.00', '0.00'],
        ['5111', '0.00', '1000000.00'],
        ['33311', '0.00', '100000.00'],
        ['6421', '50000.00', '0.00'],
      ],
      { debit: '1100000.00', credit: '1100000.00' },
      true,
      null,
    ],
    'the loyalty line on its signed account; balanced, no warning'
  );
  const c = documentView({ action: 'cancel', document: sale() }, 'VND');
  t.deepEqual(
    [c.cancel, rows(c), c.balanced],
    [true, rows(v), true],
    'its cancel: the same lines, balanced'
  );
  t.deepEqual(
    [
      rows(documentView(sale({ redeemLoyaltyPoints: false }), 'VND')).length,
      documentView(sale({ redeemLoyaltyPoints: false }), 'VND').balanced,
    ],
    [3, false],
    'no redemption: no line made up, a short total still unbalanced'
  );
  const d = documentView(sale({ discountAmount: '10000.00' }), 'VND');
  t.deepEqual(
    [rows(d).length, d.partial],
    [3, 'partial.discount'],
    'with a discount: no loyalty line guessed, partial as before'
  );
  t.equal(
    rows(documentView(sale({ isReturn: true }), 'VND')).length,
    3,
    'a return (never redeems): no loyalty line'
  );
  t.equal(
    rows(
      documentView(
        sale({ grandTotal: '1200000.00', baseGrandTotal: '1200000.00' }),
        'VND'
      )
    ).length,
    3,
    'a total over the lines: no line, the imbalance shows'
  );
  // lead r164 (Product/UX S4): the line names why it's there.
  const loyal = v.lines[3];
  t.deepEqual(
    [loyal.note, loyal.noteParams],
    ['line.loyaltyPoints', { count: '500' }],
    'the loyalty line says how many points were redeemed'
  );
  t.deepEqual(
    v.lines.slice(0, 3).map((l) => l.note),
    [null, null, null],
    'the other lines carry no note'
  );
  // verifier-2 r115 note 2: the foreign guard (the core never redeems on a
  // foreign invoice; nothing is guessed if such content arrived).
  const f = documentView(
    sale({ currency: 'USD', exchangeRate: '25000' }),
    'VND'
  );
  t.deepEqual(
    [f.lines.some((l) => l.account === '6421'), f.partial],
    [false, 'partial.foreign'],
    'a foreign redeeming content: no loyalty line, partial.foreign'
  );
  t.end();
});

test('en1: a journal entry shows its English copy on an en page, the record elsewhere', (t) => {
  const je = (more: Record<string, unknown>) => ({
    schemaName: 'JournalEntry',
    name: 'JV-EN1',
    date: '2026-06-30',
    userRemark: 'Cấn trừ SINV-1 bằng số dư trên tài khoản của Khách A',
    accounts: [
      { account: 'Cash', debit: '1200000.00', credit: '0.00' },
      {
        account: 'Debtors',
        debit: '0.00',
        credit: '1200000.00',
        party: 'Khách A',
      },
    ],
    ...more,
  });
  const copy = {
    remarkEn: "Settles SINV-1 from the amount on Khách A's account",
  };
  const remark = (snapshot: Record<string, unknown>, lang?: string) =>
    documentView(snapshot, 'VND', lang).fields.find(
      ([key]) => key === 'field.remark'
    )?.[1];
  t.equal(remark(je(copy), 'en'), copy.remarkEn, 'en page: the copy');
  t.equal(remark(je(copy), 'vi'), je({}).userRemark, 'vi page: the record');
  t.equal(remark(je(copy), 'pl'), je({}).userRemark, 'pl page: the record');
  t.equal(remark(je(copy)), je({}).userRemark, 'no language given: the record');
  t.equal(
    remark(je({}), 'en'),
    je({}).userRemark,
    'en page, no copy: the record'
  );
  t.equal(
    remark({ action: 'cancel', document: je(copy) }, 'en'),
    copy.remarkEn,
    'a cancel approval: the copy too'
  );
  t.equal(
    documentSummary(je(copy), 'VND', 'en').what,
    copy.remarkEn,
    'batch row, en'
  );
  t.equal(
    documentSummary(je(copy), 'VND', 'vi').what,
    je({}).userRemark,
    'batch row, vi'
  );
  t.equal(
    documentSummary(je({ userRemark: null, ...copy }), 'VND', 'vi').needsReason,
    true,
    'needsReason still reads the record'
  );
  t.end();
});
