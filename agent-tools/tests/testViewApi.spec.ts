/**
 * The read-only view API (Spike 06 WP4) over HTTP on the headless server:
 * the auth matrix on every route, an empty company, the ledger against the
 * trial balance, reverted rows left out, foreign accounts, the document,
 * bank and VAT views, paged agent actions, and nothing written by any
 * route. A synthetic Vietnamese company (shared rule 9: no real data).
 */
import { paydayOf } from '../payroll/paymentDay';
import fs from 'fs';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import { getFyo } from 'server/core';
import test from 'tape';
import { createHash } from 'crypto';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { VN_SUB_ACCOUNTS } from './vnFixture';

const APPROVER_TOKEN = 'view-test-approver-token-0123456789ab';
const AGENT_TOKEN = 'view-test-agent-token-0123456789abcd';
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-view-'));
const dbPath = path.join(tmpDir, 'view.books.db');
let server: RunningServer;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const who = { agentId: 'view-test-agent', reason: 'view api test' };
let seq = 0;
const k = (label: string) => `view-${label}-${++seq}`;
const names: Record<string, string> = {};

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(getFyo(), tool, input)).result;
}
const write = (tool: string, input: Record<string, unknown>) =>
  run(tool, { idempotencyKey: k(tool), ...who, ...input });

/**
 * #72 (S2-8): a statement view without the drill-down queries it adds (each
 * column's `ledger`, a section's `totalAccount`, the balance sheet's
 * `equity.profitAndLoss`, a cash flow account row's `moved`): what is left
 * is the tool's answer as it is.
 * testStatementDrillDown checks the queries themselves.
 */
function drillDownOff(view: Any): Any {
  const off = (v: Any): Any => {
    if (Array.isArray(v)) return v.map(off);
    if (!v || typeof v !== 'object') return v;
    return Object.fromEntries(
      Object.entries(v)
        .filter(
          ([key]) =>
            !['ledger', 'totalAccount', 'profitAndLoss', 'moved'].includes(key)
        )
        .map(([key, x]) => [key, off(x)])
    );
  };
  return off(view);
}

async function api(
  route: string,
  token: string | null = APPROVER_TOKEN,
  method = 'GET'
): Promise<{ status: number; body: Any }> {
  const res = await fetch(`${server.url}${route}`, {
    method,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  const text = await res.text();
  let body: Any = text;
  try {
    body = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, body };
}

/** r183: a view that reads with a JSON body (pit-return). */
async function apiPost(
  route: string,
  body: unknown,
  token: string | null = APPROVER_TOKEN
): Promise<{ status: number; body: Any }> {
  const res = await fetch(`${server.url}${route}`, {
    method: 'POST',
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      'content-type': 'application/json',
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let out: Any = text;
  try {
    out = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, body: out };
}

/** r183: n employees a month, three months of Q3 (synthetic codes). */
const pitRuns = (n: number) =>
  ['2026-07', '2026-08', '2026-09'].map((period) => ({
    period,
    payrollDate: paydayOf(period, { day: 31, of: 'same' }),
    region: 'I',
    employees: Array.from({ length: n }, (_, i) => ({
      code: `NV${String(i + 1).padStart(3, '0')}`,
      grossPay: String(20000000 + i * 100000),
      dependants: i % 3,
    })),
  }));

async function postAll(documents: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents });
  await decideBatch(
    getFyo(),
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== documents.length) throw new Error('not all posted');
  return req.batch.id as string;
}

async function je(date: string, ref: string, lines: Record<string, unknown>[]) {
  const d = await write('create_draft_journal_entry', {
    date,
    referenceNumber: ref,
    userRemark: `remark ${ref}`,
    lines,
  });
  return d.name as string;
}

/** Every table's rows, hashed: a write of any kind changes it. */
async function dbHash() {
  const fyo = getFyo();
  const h = createHash('sha256');
  for (const schema of Object.values(fyo.schemaMap).sort((a, b) =>
    a!.name.localeCompare(b!.name)
  )) {
    if (!schema || schema.isSingle || schema.isAbstract) continue;
    const rows = await fyo.db.getAllRaw(schema.name, {
      fields: ['*'],
      orderBy: 'name',
      order: 'asc',
    });
    h.update(`${schema.name}:${JSON.stringify(rows)}\n`);
  }
  h.update(
    JSON.stringify(
      await fyo.db.getAllRaw('SingleValue', { fields: ['*'], orderBy: 'name' })
    )
  );
  return h.digest('hex');
}

const ROUTES = [
  '/api/view/company',
  '/api/view/trial-balance?from=2026-01-01&to=2026-12-31',
  '/api/view/trial-balance?from=2026-01-01&to=2026-12-31&format=tt133',
  '/api/view/ledger?account=1121-02&from=2026-01-01&to=2026-12-31',
  '/api/view/document/JournalEntry/JV-9999',
  '/api/view/vat-invoices?kind=sales&from=2026-01-01&to=2026-12-31',
  // #109 (lead r182 addendum): the VAT, PIT and CIT pages.
  '/api/view/vat-return?period=2026-Q3',
  // pit-return reads with POST (r183): pinned in its own test.
  '/api/view/cit-quarters?year=2026&annualEstimate=0',
  '/api/view/cit-return?year=2026',
  '/api/view/bank',
  '/api/view/bank/lines',
  '/api/view/agent-actions',
  '/api/view/agent-actions?referenceType=JournalEntry&referenceName=JV-9999',
  '/api/view/profit-and-loss?from=2026-01-01&to=2026-12-31',
  '/api/view/balance-sheet?date=2026-12-31',
  '/api/view/general-ledger?from=2026-01-01&to=2026-12-31',
  '/api/view/period-close?from=2026-01-01&to=2026-12-31',
  '/api/view/statutory-forms',
  '/api/view/statutory-form?form=VN-B01a-DNN&asOf=2026-12-31',
  '/api/view/statutory-form?form=VN-B02-DNN&from=2026-01-01&to=2026-12-31&format=csv',
  '/api/view/cash-flow?from=2026-01-01&to=2026-12-31',
  '/api/view/changes-in-equity?from=2026-01-01&to=2026-12-31',
  '/api/view/accounts',
  '/api/view/accounts?account=1121&includeDisabled=false',
  '/api/view/number-series',
  '/api/view/number-series?schemaName=JournalEntry',
  '/api/view/number-series-history?schemaName=JournalEntry&prefix=JV-&from=2026-01-01&to=2026-12-31',
  '/api/view/contacts',
  '/api/view/tax-templates',
  '/api/view/print/SalesInvoice/SINV-9999',
  '/api/view/sources/SalesInvoice/SINV-9999',
  `/api/view/source-file/${'0'.repeat(64)}`,
];

test('setup: a synthetic VND company on the headless server', async (t) => {
  // Set here, not at import: tape loads all spec files before running any.
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  server = await startServer({
    port: 0,
    dbPath,
    newCompany: {
      companyName: 'Công ty TNHH Xem Thử',
      country: 'Vietnam',
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    },
  });
  const fyo = getFyo();
  // #81: the history auth check must exercise a successful registered view.
  t.ok(
    await fyo.db.exists('NumberSeries', 'JV-'),
    'history auth matrix uses an existing series'
  );
  for (const [code, parent, name] of [
    ...VN_SUB_ACCOUNTS,
    ['1122-01', '1122', 'Ngân hàng C (USD)'],
  ]) {
    const out = await createSubAccount(fyo, {
      parent,
      code,
      name,
      ...(code === '1122-01' ? { currency: 'USD' } : {}),
    });
    names[code] = out.name;
  }
  t.ok(server.url, 'server up');
});

test('the auth matrix, on every route', async (t) => {
  for (const route of ROUTES) {
    const none = await api(route, null);
    const wrong = await api(route, 'not-the-approver-token-0123456789');
    const agent = await api(route, AGENT_TOKEN);
    const ok = await api(route);
    const post = await api(route, APPROVER_TOKEN, 'POST');
    t.deepEqual(
      [
        none.status,
        none.body.code,
        wrong.status,
        wrong.body.code,
        agent.status,
        agent.body.code,
      ],
      [401, 'UNAUTHORIZED', 401, 'UNAUTHORIZED', 403, 'FORBIDDEN'],
      `${route}: none 401, wrong 401, agent 403`
    );
    t.ok(
      ok.status === 200 ||
        ((route.includes('/document/') ||
          route.includes('/print/') ||
          route.includes('/source')) &&
          ok.status === 404),
      `${route}: the approver token is accepted (${ok.status})`
    );
    t.equal(post.status, 405, `${route}: POST is not allowed`);
  }
  const loop = await fetch(`${server.url}/api/view/company`, {
    headers: { host: 'localhost', 'x-forwarded-for': '127.0.0.1' },
  });
  t.equal(loop.status, 401, 'no loopback exemption');
});

test('an empty company: every view answers, with nothing in it', async (t) => {
  const company = await api('/api/view/company');
  t.deepEqual(
    [company.status, company.body.success, company.body.company.currency],
    [200, true, 'VND'],
    'company'
  );
  t.deepEqual(
    company.body.company,
    await run('get_company_context', {}),
    'company = get_company_context'
  );
  const tb = await api(ROUTES[1]);
  t.deepEqual(
    [tb.body.format, tb.body.trialBalance.accounts.length],
    ['plain', 0],
    'trial balance: no accounts'
  );
  const ledger = await api(ROUTES[3]);
  t.deepEqual(
    [
      ledger.body.ledger.account,
      ledger.body.ledger.openingBalance,
      ledger.body.ledger.count,
      ledger.body.ledger.closingBalance,
    ],
    [names['1121-02'], '0.00', 0, '0.00'],
    'ledger: opening 0, no lines, closing 0'
  );
  const doc = await api(ROUTES[4]);
  t.deepEqual(
    [doc.status, doc.body.code],
    [404, 'NOT_FOUND'],
    'a missing document: 404'
  );
  const vat = await api(ROUTES[5]);
  t.deepEqual(
    vat.body.vatInvoices,
    await run('get_vat_invoice_list', {
      kind: 'sales',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    }),
    'VAT list = get_vat_invoice_list (empty)'
  );
  const bank = await api('/api/view/bank');
  t.ok(
    bank.body.accounts.every(
      (a: Any) =>
        a.ledgerBalance === '0.00' &&
        a.latestStatement === null &&
        a.unreconciledLines === 0
    ) && bank.body.accounts.some((a: Any) => a.account === names['1121-02']),
    'bank: every account at 0, no statement'
  );
  const lines = await api('/api/view/bank/lines');
  t.deepEqual([lines.body.count, lines.body.total], [0, 0], 'bank lines: none');
  const actions = await api('/api/view/agent-actions');
  t.deepEqual(
    [actions.body.count, actions.body.nextBefore],
    [0, null],
    'agent actions: none'
  );
});

let jeOpen: string;
let jeFee: string;
let jeCancelled: string;
let jeUsd: string;
let jeGain: string;
let feeBatch: string;

test('setup: posted entries, a cancelled one, USD, invoices and a statement', async (t) => {
  await write('update_accounting_settings', {
    exchangeGainAccount: '515-05',
    exchangeLossAccount: '635-05',
  });
  jeOpen = await je('2026-01-05', 'OPEN-1', [
    { account: '1121-02', debit: '50003117' },
    { account: '4111', credit: '50003117' },
  ]);
  jeUsd = await je('2026-01-06', 'OPEN-USD', [
    { account: '1122-01', foreignDebit: '300', exchangeRate: '25013' },
    { account: '4111', credit: '7503900' },
  ]);
  await postAll([
    { schemaName: 'JournalEntry', name: jeOpen },
    { schemaName: 'JournalEntry', name: jeUsd },
  ]);
  jeFee = await je('2026-02-10', 'FEE-1', [
    { account: '64227', debit: '1234567' },
    { account: '1121-02', credit: '1234567' },
  ]);
  jeCancelled = await je('2026-02-15', 'FEE-X', [
    { account: '64227', debit: '77713' },
    { account: '1121-02', credit: '77713' },
  ]);
  feeBatch = await postAll([
    { schemaName: 'JournalEntry', name: jeFee },
    { schemaName: 'JournalEntry', name: jeCancelled },
  ]);
  const creq = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: jeCancelled,
    action: 'cancel',
  });
  await decideApproval(
    getFyo(),
    creq.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'duplicate',
    },
    APPROVER_TOKEN
  );
  await write('cancel_document', {
    schemaName: 'JournalEntry',
    name: jeCancelled,
  });
  jeGain = await je('2026-03-02', 'FEE-USD', [
    { account: '64227', debit: '25387' },
    { account: '1122-01', foreignCredit: '1', exchangeRate: '25387' },
  ]);
  await postAll([{ schemaName: 'JournalEntry', name: jeGain }]);

  const fix = path.join(__dirname, 'fixtures');
  const p = await write('import_purchase_invoices', {
    layout: 'vat-list',
    content: fs.readFileSync(
      path.join(fix, 'vat-purchase-list-synthetic.csv'),
      'utf8'
    ),
    account: '64227',
    accounts: [{ taxId: '9900000102', account: '242-05' }],
  });
  const xmlDir = path.join(fix, 'einvoice');
  const s = await write('import_sales_invoices', {
    layout: 'einvoice-xml',
    files: fs
      .readdirSync(xmlDir)
      .sort()
      .map((name) => ({
        name,
        content: fs.readFileSync(path.join(xmlDir, name), 'utf8'),
      })),
    series: ['1C26TXX'],
    account: '5113-05',
    sellerTaxId: '9900000999',
  });
  await postAll([...p.drafts, ...s.drafts]);

  const st = await write('import_bank_statement', {
    account: '1121-02',
    content:
      'Date,Amount,Description\n2026-02-10,-1234567,phi dich vu\n2026-02-20,9871,lai tien gui\n',
    mapping: { date: 'Date', amount: 'Amount', description: 'Description' },
  });
  const unrec = await run('list_unreconciled_bank_lines', {
    account: '1121-02',
  });
  const feeLine = unrec.lines.find((l: Any) => l.date === '2026-02-10');
  await write('reconcile_bank_line', {
    line: feeLine.name,
    journalEntry: jeFee,
  });
  t.ok(st.statement, 'statement imported, one line reconciled');
});

test('the ledger agrees with the trial balance, account by account', async (t) => {
  const from = '2026-02-01';
  const to = '2026-09-30';
  const tb = (await api(`/api/view/trial-balance?from=${from}&to=${to}`)).body
    .trialBalance;
  t.ok(
    tb.accounts.length > 5,
    `${tb.accounts.length} accounts in the trial balance`
  );
  const net = (d: string, c: string) => (Number(d) - Number(c)).toFixed(2);
  const off: string[] = [];
  for (const row of tb.accounts) {
    const l = (
      await api(
        `/api/view/ledger?account=${encodeURIComponent(
          row.account
        )}&from=${from}&to=${to}`
      )
    ).body.ledger;
    if (
      l.openingBalance !== net(row.openingDebit, row.openingCredit) ||
      l.closingBalance !== net(row.closingDebit, row.closingCredit) ||
      l.totals.debit !== row.debit ||
      l.totals.credit !== row.credit ||
      (l.lines.length &&
        l.lines[l.lines.length - 1].balance !== l.closingBalance)
    )
      off.push(row.account);
  }
  t.deepEqual(
    off,
    [],
    'opening, period totals, closing and the last running balance match'
  );

  const group = (
    await api(`/api/view/ledger?account=1121&from=${from}&to=${to}`)
  ).body.ledger;
  const leaf = (
    await api(`/api/view/ledger?account=1121-02&from=${from}&to=${to}`)
  ).body.ledger;
  t.ok(
    group.isGroup && group.accounts.includes(names['1121-02']),
    'a group by code takes its leaf accounts'
  );
  t.equal(
    group.closingBalance,
    leaf.closingBalance,
    'and sums them (1121-02 is its only one with movements)'
  );
});

test('the ledger: running balance, remarks, reverted rows left out', async (t) => {
  const l = (
    await api('/api/view/ledger?account=1121-02&from=2026-02-01&to=2026-02-28')
  ).body.ledger;
  t.equal(l.openingBalance, '50003117.00', 'opening: January');
  t.deepEqual(
    l.lines.map((x: Any) => [
      x.date,
      x.referenceName,
      x.debit,
      x.credit,
      x.balance,
      x.remark,
    ]),
    [
      [
        '2026-02-10',
        jeFee,
        '0.00',
        '1234567.00',
        '48768550.00',
        'remark FEE-1',
      ],
    ],
    'one line: the cancelled entry and its reversal are left out'
  );
  t.equal(l.closingBalance, '48768550.00', 'closing');
  t.equal(l.foreignCurrency, null, 'a VND account: no foreign columns');
  t.notOk('foreignBalance' in l.lines[0], 'no foreign fields');
});

test('the ledger of a foreign account gives its foreign amounts', async (t) => {
  const l = (
    await api('/api/view/ledger?account=1122-01&from=2026-01-01&to=2026-03-31')
  ).body.ledger;
  t.deepEqual(
    [
      l.foreignCurrency,
      l.foreignOpeningBalance,
      l.foreignClosingBalance,
      l.closingBalance,
    ],
    ['USD', '0.00', '299.00', '7478887.00'],
    'USD 300 in, 1 out at the book rate'
  );
  t.deepEqual(
    l.lines.map((x: Any) => [
      x.foreignDebit,
      x.foreignCredit,
      x.foreignBalance,
      x.balance,
    ]),
    [
      ['300.00', '0.00', '300.00', '7503900.00'],
      ['0.00', '1.00', '299.00', '7478887.00'],
    ],
    'foreign and company-currency running balances'
  );
});

test('the document view: fields, lines, ledger, approvals and batches', async (t) => {
  const gain = (await api(`/api/view/document/JournalEntry/${jeGain}`)).body;
  t.equal(gain.document.status, 'Submitted', 'status');
  t.ok(
    gain.document.accounts.some(
      (a: Any) => a.isExchangeDifference && a.credit === '374.00'
    ),
    'the generated exchange gain line'
  );
  t.equal(gain.document.ledgerEntries.length, 3, 'its ledger entries');
  t.deepEqual(
    gain.batches.map((b: Any) => [
      b.status,
      b.postedFromBatch,
      b.decision.approverKind,
    ]),
    [['approved', true, 'human']],
    'the batch it was posted from'
  );
  const cancelled = (
    await api(`/api/view/document/JournalEntry/${jeCancelled}`)
  ).body;
  t.equal(cancelled.document.status, 'Cancelled', 'a cancelled entry');
  t.ok(
    cancelled.document.ledgerEntries.length === 4 &&
      cancelled.document.ledgerEntries.every((e: Any) => e.reverted),
    'its rows and their reversal, all reverted'
  );
  t.deepEqual(
    cancelled.approvals.map((a: Any) => [a.action, a.status, !!a.posted]),
    [['cancel', 'approved', true]],
    'the cancel approval it went through'
  );
  t.deepEqual(
    cancelled.batches.map((b: Any) => b.id),
    [feeBatch],
    'and the batch it was posted in'
  );
  const bad = await api('/api/view/document/Item/X');
  t.deepEqual(
    [bad.status, bad.body.details.field],
    [400, 'schemaName'],
    'only posting documents'
  );
  const purchases = await run('get_vat_invoice_list', {
    kind: 'purchase',
    fromDate: '2026-07-01',
    toDate: '2026-09-30',
  });
  const invoice = purchases.rows[0].invoice as string;
  const pi = (await api(`/api/view/document/PurchaseInvoice/${invoice}`)).body;
  t.deepEqual(
    [
      pi.document.schemaName,
      pi.document.name,
      pi.document.status !== 'Draft',
      pi.document.ledgerEntries.length > 0,
      pi.batches.length,
    ],
    ['PurchaseInvoice', invoice, true, true, 1],
    'an invoice: posted, its ledger entries and its batch'
  );
});

test('views that are the agent tools: the same answers', async (t) => {
  const q = { fromDate: '2026-07-01', toDate: '2026-09-30' };
  for (const kind of ['sales', 'purchase']) {
    t.deepEqual(
      (
        await api(
          `/api/view/vat-invoices?kind=${kind}&from=${q.fromDate}&to=${q.toDate}`
        )
      ).body.vatInvoices,
      await run('get_vat_invoice_list', { kind, ...q }),
      `vat-invoices ${kind} = get_vat_invoice_list`
    );
  }
  t.deepEqual(
    (
      await api(
        `/api/view/trial-balance?from=${q.fromDate}&to=${q.toDate}&format=tt133`
      )
    ).body.trialBalance,
    await run('get_trial_balance_tt133', q),
    'tt133 = get_trial_balance_tt133'
  );
  t.deepEqual(
    (await api(`/api/view/trial-balance?from=${q.fromDate}&to=${q.toDate}`))
      .body.trialBalance,
    await run('get_trial_balance', q),
    'plain = get_trial_balance'
  );

  // Spike 08: the financial statements.
  t.deepEqual(
    drillDownOff(
      (
        await api(
          `/api/view/profit-and-loss?from=2026-01-01&to=2026-12-31&periodicity=quarterly`
        )
      ).body.profitAndLoss
    ),
    await run('get_profit_and_loss', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      periodicity: 'quarterly',
    }),
    'profit-and-loss = get_profit_and_loss'
  );
  t.deepEqual(
    drillDownOff(
      (await api(`/api/view/profit-and-loss?from=${q.fromDate}&to=${q.toDate}`))
        .body.profitAndLoss
    ),
    await run('get_profit_and_loss', q),
    'profit-and-loss, monthly by default'
  );
  const bs = await api(`/api/view/balance-sheet?date=2026-03-15`);
  t.deepEqual(
    drillDownOff(bs.body.balanceSheet),
    await run('get_balance_sheet', { date: '2026-03-15' }),
    'balance-sheet = get_balance_sheet'
  );
  t.ok(bs.body.balanceSheet.balanced, 'it balances');
  t.deepEqual(
    (
      await api(
        `/api/view/balance-sheet?date=2026-12-31&periodStart=2026-03-01&format=csv`
      )
    ).body.balanceSheet,
    await run('get_balance_sheet', {
      date: '2026-12-31',
      periodStart: '2026-03-01',
      format: 'csv',
    }),
    'balance-sheet with periodStart and csv'
  );
  t.deepEqual(
    (
      await api(
        `/api/view/general-ledger?from=2026-01-01&to=2026-12-31&account=1121&limit=2&offset=1`
      )
    ).body.generalLedger,
    await run('get_general_ledger', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      account: '1121',
      limit: 2,
      offset: 1,
    }),
    'general-ledger = get_general_ledger (a group by code, paged)'
  );
  const gl = await api(
    `/api/view/general-ledger?from=2026-01-01&to=2026-12-31&referenceType=JournalEntry&referenceName=${jeFee}&format=csv`
  );
  t.deepEqual(
    gl.body.generalLedger,
    await run('get_general_ledger', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      referenceType: 'JournalEntry',
      referenceName: jeFee,
      format: 'csv',
    }),
    'general-ledger by document, as csv'
  );
  t.equal(gl.body.generalLedger.count, 2, 'the fee entry: two lines');

  // #32/#27: the statutory forms.
  t.deepEqual(
    (await api('/api/view/statutory-forms')).body.statutoryForms,
    await run('list_statutory_forms', {}),
    'statutory-forms = list_statutory_forms'
  );
  t.deepEqual(
    (await api('/api/view/statutory-form?form=VN-B01a-DNN&asOf=2026-06-30'))
      .body.statutoryForm,
    await run('get_statutory_form', {
      form: 'VN-B01a-DNN',
      asOf: '2026-06-30',
    }),
    'statutory-form (B01a) = get_statutory_form'
  );
  t.deepEqual(
    (
      await api(
        '/api/view/statutory-form?form=VN-B02-DNN&from=2026-01-01&to=2026-06-30&format=csv'
      )
    ).body.statutoryForm,
    await run('get_statutory_form', {
      form: 'VN-B02-DNN',
      fromDate: '2026-01-01',
      toDate: '2026-06-30',
      format: 'csv',
    }),
    'statutory-form (B02, csv) = get_statutory_form'
  );

  // Spike 08 r3 (#35): the pre-close check and the P&L's closing entries.
  t.deepEqual(
    (await api('/api/view/period-close?from=2026-01-01&to=2026-12-31')).body
      .periodClose,
    await run('get_period_close_check', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    }),
    'period-close = get_period_close_check'
  );
  t.deepEqual(
    drillDownOff(
      (
        await api(
          '/api/view/profit-and-loss?from=2026-01-01&to=2026-12-31&includeClosingEntries=true'
        )
      ).body.profitAndLoss
    ),
    await run('get_profit_and_loss', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      includeClosingEntries: true,
    }),
    'profit-and-loss with includeClosingEntries'
  );

  // Comparative columns (#2, #3).
  t.deepEqual(
    (
      await api(
        `/api/view/profit-and-loss?from=2026-03-01&to=2026-03-31&compare=previousPeriod&format=csv`
      )
    ).body.profitAndLoss,
    await run('get_profit_and_loss', {
      fromDate: '2026-03-01',
      toDate: '2026-03-31',
      compare: 'previousPeriod',
      format: 'csv',
    }),
    'profit-and-loss with compare'
  );
  const cmp = await api(
    `/api/view/balance-sheet?date=2026-03-31&compare=previousPeriodEnd`
  );
  t.deepEqual(
    drillDownOff(cmp.body.balanceSheet),
    await run('get_balance_sheet', {
      date: '2026-03-31',
      compare: 'previousPeriodEnd',
    }),
    'balance-sheet with compare'
  );
  t.deepEqual(
    [
      cmp.body.balanceSheet.comparative.date,
      cmp.body.balanceSheet.comparative.totalAsset,
    ],
    ['2025-12-31', '0.00'],
    'compared with the end of 2025: nothing then'
  );
  t.deepEqual(
    drillDownOff(
      (
        await api(
          `/api/view/balance-sheet?date=2026-03-31&compareDate=2026-02-28`
        )
      ).body.balanceSheet
    ),
    await run('get_balance_sheet', {
      date: '2026-03-31',
      compareDate: '2026-02-28',
    }),
    'balance-sheet with compareDate'
  );

  // The cash flow statement (#28) and changes in equity (#29).
  const cf = await api(
    `/api/view/cash-flow?from=2026-01-01&to=2026-12-31&periodicity=quarterly`
  );
  t.deepEqual(
    drillDownOff(cf.body.cashFlow),
    await run('get_cash_flow_statement', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      periodicity: 'quarterly',
    }),
    'cash-flow = get_cash_flow_statement'
  );
  t.ok(cf.body.cashFlow.reconciles, 'it reconciles');
  t.deepEqual(
    (
      await api(
        `/api/view/cash-flow?from=2026-03-01&to=2026-03-31&compare=previousPeriod&format=csv`
      )
    ).body.cashFlow,
    await run('get_cash_flow_statement', {
      fromDate: '2026-03-01',
      toDate: '2026-03-31',
      compare: 'previousPeriod',
      format: 'csv',
    }),
    'cash-flow with compare, as csv'
  );
  t.deepEqual(
    (await api(`/api/view/changes-in-equity?from=2026-01-01&to=2026-12-31`))
      .body.changesInEquity,
    await run('get_changes_in_equity', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    }),
    'changes-in-equity = get_changes_in_equity'
  );
  t.deepEqual(
    (
      await api(
        `/api/view/changes-in-equity?from=2026-03-01&to=2026-03-31&compare=previousYear&format=csv`
      )
    ).body.changesInEquity,
    await run('get_changes_in_equity', {
      fromDate: '2026-03-01',
      toDate: '2026-03-31',
      compare: 'previousYear',
      format: 'csv',
    }),
    'changes-in-equity with compare, as csv'
  );
});

test('#109 (r182 addendum): vat-return, pit-return and cit-quarters are the tools', async (t) => {
  const vat = await api(
    '/api/view/vat-return?period=2026-Q3&carriedForwardIn=1000000&refundRequested=0'
  );
  t.equal(vat.status, 200);
  t.deepEqual(
    vat.body.vatReturn,
    await run('get_vat_return', {
      period: '2026-Q3',
      carriedForwardIn: '1000000',
      refundRequested: '0',
    }),
    'vat-return = get_vat_return, stated inputs passed'
  );
  const runs = [
    {
      period: '2026-08',
      payrollDate: '2026-08-31',
      region: 'I',
      employees: [
        { code: 'NV001', grossPay: '40000000', dependants: 0 },
        {
          code: 'NN01',
          grossPay: '30000000',
          insuranceSalary: '0',
          dependants: 0,
          resident: false,
        },
      ],
    },
  ];
  const pit = await apiPost('/api/view/pit-return', {
    period: '2026-Q3',
    runs,
  });
  t.equal(pit.status, 200);
  t.deepEqual(
    pit.body.pitReturn,
    await run('get_pit_return', { period: '2026-Q3', runs }),
    'pit-return = get_pit_return'
  );
  const cit = await api(
    '/api/view/cit-quarters?year=2026&annualEstimate=50000000&annualFinalised=40000000'
  );
  t.equal(cit.status, 200);
  t.deepEqual(
    cit.body.citQuarters,
    await run('get_cit_quarters', {
      year: 2026,
      annualEstimate: '50000000',
      annualFinalised: '40000000',
    }),
    'cit-quarters = get_cit_quarters'
  );
  // r183: priorYearInQ1 passes through; no deadline date.
  const citPrior = await api(
    '/api/view/cit-quarters?year=2026&annualEstimate=50000000&priorYearInQ1=0'
  );
  t.deepEqual(
    citPrior.body.citQuarters,
    await run('get_cit_quarters', {
      year: 2026,
      annualEstimate: '50000000',
      priorYearInQ1: '0',
    }),
    'cit-quarters with priorYearInQ1 = the tool'
  );
  // agent r186: annualEstimate is optional.
  const citBare = await api('/api/view/cit-quarters?year=2026');
  t.equal(citBare.status, 200, 'no annualEstimate: 200');
  t.deepEqual(
    citBare.body.citQuarters,
    await run('get_cit_quarters', { year: 2026 }),
    'cit-quarters without an estimate = the tool'
  );
  // agent r186: fctPayments comma-separated; "none" says none.
  const citNone = await api(
    '/api/view/cit-quarters?year=2026&fctPayments=none'
  );
  t.deepEqual(
    citNone.body.citQuarters,
    await run('get_cit_quarters', { year: 2026, fctPayments: [] }),
    'fctPayments=none is an empty list'
  );
  const citBad = await api(
    '/api/view/cit-quarters?year=2026&fctPayments=JV-none,%20JV-other'
  );
  t.deepEqual(
    [citBad.status, citBad.body.details?.field],
    [400, 'fctPayments[0]'],
    'names are split and checked'
  );
  t.equal(
    citPrior.body.citQuarters.deadline.confirmed,
    true,
    'the deadline, read in the decree'
  );

  // Refusals: the tool's envelope, with details.reason.
  const early = await api('/api/view/vat-return?period=2026-06');
  t.deepEqual(
    [
      early.status,
      early.body.success,
      early.body.code,
      early.body.details.reason,
    ],
    [422, false, 'BUSINESS_RULE_VIOLATION', 'VAT_RETURN_FORM_NOT_VERIFIED'],
    'vat-return before 2026-07: the envelope and its reason'
  );
  t.ok(early.body.details.preview, 'with the preview sentence');
  const month = await apiPost('/api/view/pit-return', {
    period: '2026-08',
    runs,
  });
  t.equal(
    month.body.details.reason,
    'PIT_RETURN_QUARTERLY_ONLY',
    'pit-return for a month'
  );
  // #109 part 3 (r184): cit-return = get_cit_return; the list split.
  const ret = await api(
    '/api/view/cit-return?year=2026&rate=17&nonDeductibleAccounts=811,%20642'
  );
  t.equal(ret.status, 200);
  t.deepEqual(
    ret.body.citReturn,
    await run('get_cit_return', {
      year: 2026,
      rate: '17',
      nonDeductibleAccounts: ['811', '642'],
    }),
    'cit-return = get_cit_return, the accounts split on commas'
  );
  // #130 (task set2, verifier v1 S3-1): an empty rate is the general 20%
  // for this view, as get_cit_return takes it.
  const retGeneral = await api('/api/view/cit-return?year=2026&rate=');
  t.equal(retGeneral.status, 200, 'cit-return: an empty rate is read');
  t.deepEqual(
    retGeneral.body.citReturn,
    await run('get_cit_return', { year: 2026, rate: '' }),
    'cit-return: an empty rate = get_cit_return with rate ""'
  );
  const retNone = await api(
    '/api/view/cit-return?year=2026&nonDeductibleAccounts=&interestAccounts='
  );
  t.deepEqual(
    [
      retNone.status,
      retNone.body.citReturn?.choices?.nonDeductibleAccounts,
      retNone.body.citReturn?.choices?.interestAccounts,
    ],
    [200, { value: [], from: 'argument' }, { value: [], from: 'argument' }],
    'cit-return: a list named empty is "none" for this view (passed as [])'
  );
  const retEarly = await api('/api/view/cit-return?year=2025');
  t.deepEqual(
    [retEarly.status, retEarly.body.details.reason],
    [422, 'CIT_RETURN_FORM_NOT_VERIFIED'],
    'cit-return before 2026: refused with its reason'
  );
  t.equal(
    (await api('/api/view/cit-return?year=26')).body.details.field,
    'year',
    'cit-return: a year that is not YYYY'
  );
  const badYear = await api('/api/view/cit-quarters?year=26&annualEstimate=0');
  t.equal(badYear.body.details.field, 'year', 'a year that is not YYYY');
});

test('#109 part 4 (task 109q): pit-finalisation and fct-return are the tools, read with POST', async (t) => {
  const runs = pitRuns(2);
  const fin = await apiPost('/api/view/pit-finalisation', {
    year: 2026,
    runs,
  });
  t.equal(fin.status, 200);
  t.deepEqual(
    fin.body.pitFinalisation,
    await run('get_pit_finalisation', { year: 2026, runs }),
    'pit-finalisation = get_pit_finalisation'
  );
  const early = await apiPost('/api/view/pit-finalisation', {
    year: 2025,
    runs: [{ ...runs[0], period: '2025-08' }],
  });
  t.deepEqual(
    [early.status, early.body.details.reason],
    [422, 'PIT_FINALISATION_FORM_NOT_VERIFIED'],
    'before 2026: refused with its reason'
  );

  const fct = await apiPost('/api/view/fct-return', {
    period: '2026-08',
    contractors: [{ party: 'Nobody here (synthetic)' }],
  });
  t.deepEqual(
    [fct.status, fct.body.details.field],
    [400, 'contractors[0].party'],
    'fct-return: the tool’s own refusal, by field'
  );
  const quarter = await apiPost('/api/view/fct-return', {
    period: '2026-Q3',
    contractors: [{ party: 'Nobody here (synthetic)' }],
  });
  t.equal(
    quarter.body.details.reason,
    'FCT_RETURN_MONTHLY_ONLY',
    'a quarter: monthly only'
  );

  for (const route of ['pit-finalisation', 'fct-return']) {
    const get = await api(`/api/view/${route}`);
    t.deepEqual(
      [get.status, get.body.details.reason],
      [405, 'USE_POST'],
      `GET ${route}: 405 USE_POST`
    );
    const agent = await apiPost(`/api/view/${route}`, {}, AGENT_TOKEN);
    t.equal(agent.status, 403, `${route}: agent key 403`);
    const notObject = await apiPost(`/api/view/${route}`, '[1,2]');
    t.deepEqual(
      [notObject.status, notObject.body.details.field],
      [400, 'body'],
      `${route}: a JSON array, field body`
    );
  }
});

test('r183: pit-return reads with POST, at the same door, and GET says so', async (t) => {
  // S3-4: 40 employees over three months was 414 as a GET query.
  const big = pitRuns(40);
  t.ok(
    encodeURIComponent(JSON.stringify(big)).length > 8192,
    'as a query it would pass the 8192-character URL limit'
  );
  const owner = await apiPost('/api/view/pit-return', {
    period: '2026-Q3',
    runs: big,
  });
  t.equal(owner.status, 200, '40 employees: 200');
  t.deepEqual(
    owner.body.pitReturn,
    await run('get_pit_return', { period: '2026-Q3', runs: big }),
    'the tool’s answer'
  );
  t.equal(
    owner.body.pitReturn.indicators.find((i: Any) => i.id === '15').value,
    40,
    '[15] 40 people'
  );
  const hundred = await apiPost('/api/view/pit-return', {
    period: '2026-Q3',
    runs: pitRuns(100),
  });
  t.equal(hundred.status, 200, '100 employees: 200');

  // The door: as the GET views.
  const body = { period: '2026-Q3', runs: pitRuns(1) };
  const agent = await apiPost('/api/view/pit-return', body, AGENT_TOKEN);
  const none = await apiPost('/api/view/pit-return', body, null);
  const wrong = await apiPost(
    '/api/view/pit-return',
    body,
    'not-the-approver-token-0123456789'
  );
  t.deepEqual(
    [agent.status, agent.body.code, none.status, wrong.status],
    [403, 'FORBIDDEN', 401, 401],
    'agent key 403, no key 401, a wrong key 401'
  );

  // GET: refused, saying to use POST (after the door: no key is 401).
  const get = await api('/api/view/pit-return?period=2026-Q3');
  t.deepEqual(
    [get.status, get.body.code, get.body.details.reason],
    [405, 'METHOD_NOT_ALLOWED', 'USE_POST'],
    'GET: 405 USE_POST'
  );
  t.ok(/POST/.test(get.body.error), 'the words say POST');
  t.equal(
    (await api('/api/view/pit-return', null)).status,
    401,
    'GET, no key: 401'
  );
  t.equal(
    (await api('/api/view/pit-return', AGENT_TOKEN)).status,
    403,
    'GET, agent key: 403'
  );

  // A body that isn't an object; runs missing.
  const notObject = await apiPost('/api/view/pit-return', '[1,2]');
  t.deepEqual(
    [notObject.status, notObject.body.details.field],
    [400, 'body'],
    'a JSON array: field body'
  );
  const noRuns = await apiPost('/api/view/pit-return', { period: '2026-Q3' });
  t.deepEqual(
    [noRuns.status, noRuns.body.details.field],
    [400, 'runs'],
    'runs missing: field runs'
  );

  // Other views stay GET only.
  t.equal(
    (await apiPost('/api/view/vat-return?period=2026-Q3', {})).status,
    405,
    'POST to vat-return: 405'
  );
});

test('the bank view and its lines', async (t) => {
  const bank = (await api('/api/view/bank')).body.accounts;
  const vnd = bank.find((a: Any) => a.account === names['1121-02']);
  t.deepEqual(
    [
      vnd.currency,
      vnd.ledgerBalance,
      vnd.latestStatement.date,
      vnd.unreconciledLines,
    ],
    ['VND', '48768550.00', '2026-02-20', 1],
    'VND account: ledger balance, latest statement, one line unreconciled'
  );
  const usd = bank.find((a: Any) => a.account === names['1122-01']);
  t.deepEqual(
    [
      usd.currency,
      usd.foreign,
      usd.ledgerBalance,
      usd.baseLedgerBalance,
      usd.latestStatement,
    ],
    ['USD', true, '299.00', '7478887.00', null],
    'USD account: foreign and VND balances, no statement'
  );

  const all = (await api('/api/view/bank/lines?account=1121-02')).body;
  t.deepEqual(
    all.lines.map((l: Any) => [
      l.date,
      l.status,
      l.match?.schemaName ?? null,
      l.match?.name ?? null,
    ]),
    [
      ['2026-02-10', 'Reconciled', 'JournalEntry', jeFee],
      ['2026-02-20', 'Unreconciled', null, null],
    ],
    'all lines, each with its match'
  );
  const rec = (await api('/api/view/bank/lines?status=reconciled')).body;
  const unrec = (
    await api(
      '/api/view/bank/lines?status=unreconciled&from=2026-02-11&to=2026-02-28'
    )
  ).body;
  t.deepEqual(
    [rec.count, unrec.count, unrec.lines[0].amount],
    [1, 1, '9871.00'],
    'filtered by status and date'
  );
  const notBank = await api('/api/view/bank/lines?account=64227');
  t.deepEqual(
    [notBank.status, notBank.body.details.bankCode],
    [400, 'BANK_ACCOUNT_INVALID'],
    'not a bank account'
  );
});

test('agent actions are paged, newest first, ties neither skipped nor repeated', async (t) => {
  const fyo = getFyo();
  // Three calls in one millisecond, as a fast import can make them.
  const rows = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['name', 'created'],
    orderBy: 'created',
    order: 'desc',
  })) as { name: string; created: string }[];
  for (const r of rows.slice(3, 6)) {
    await fyo.db.update('AgentToolCall', {
      name: r.name,
      created: rows[3].created,
    });
  }
  // And four more in that millisecond whose keys sort differently by
  // locale (a < B < b < Z) and by code unit, as SQLite compares them
  // (B < Z < a < b): an agent's keys may mix case.
  const [model] = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['*'],
    filters: { name: rows[3].name },
  })) as Record<string, unknown>[];
  for (const name of ['Zt1', 'at1', 'Bt2', 'bt2']) {
    await fyo.db.insert('AgentToolCall', { ...model, name });
  }
  const full = (await api('/api/view/agent-actions?limit=1000')).body;
  t.equal(full.nextBefore, null, 'one page: no cursor');
  const exact = (
    await api(`/api/view/agent-actions?limit=${full.count as number}`)
  ).body;
  t.deepEqual(
    [exact.count, exact.nextBefore],
    [full.count, null],
    'a page holding exactly the rest has no cursor'
  );
  t.ok(
    ['Zt1', 'at1', 'Bt2', 'bt2'].every((n) =>
      full.actions.some((a: Any) => a.idempotencyKey === n)
    ),
    'the mixed-case ties are listed'
  );
  for (const size of [1, 2, 3]) {
    const paged: string[] = [];
    let before: string | null = null;
    let pages = 0;
    let empty = 0;
    do {
      const page: Any = (
        await api(
          `/api/view/agent-actions?limit=${size}${
            before ? `&before=${encodeURIComponent(before)}` : ''
          }`
        )
      ).body;
      paged.push(...page.actions.map((a: Any) => a.idempotencyKey));
      if (!page.actions.length) empty++;
      before = page.nextBefore;
      pages++;
    } while (before && pages < 200);
    t.deepEqual(
      paged,
      full.actions.map((a: Any) => a.idempotencyKey),
      `pages of ${size} = one page of all, in order`
    );
    t.equal(
      new Set(paged).size,
      paged.length,
      `pages of ${size}: no call twice`
    );
    t.deepEqual(
      [pages, empty],
      [Math.ceil(paged.length / size), 0],
      `pages of ${size}: no empty last page`
    );
  }
  t.notOk('request' in full.actions[0], 'payloads are not included');
  const bad = await api('/api/view/agent-actions?before=nonsense');
  t.deepEqual(
    [bad.status, bad.body.details.field],
    [400, 'before'],
    'a bad cursor: 400'
  );
});

test('agent actions filtered by document: only its calls, paged', async (t) => {
  const full: Any[] = (await api('/api/view/agent-actions?limit=1000')).body
    .actions;
  const keyOf = (a: Any) =>
    `${String(a.referenceType)}:${String(a.referenceName)}`;
  const counts = new Map<string, number>();
  for (const a of full) {
    if (a.referenceName) counts.set(keyOf(a), (counts.get(keyOf(a)) ?? 0) + 1);
  }
  // A journal entry, as the approval UI asks for one (drafted, then posted).
  const [ref] = [...counts.entries()]
    .filter(([key, n]) => key.startsWith('JournalEntry:') && n >= 2)
    .map(([key]) => key);
  t.ok(ref, `a journal entry with two or more calls (${ref})`);
  const [type, name] = ref.split(':');
  const mine = full.filter((a) => keyOf(a) === ref);
  const q = `referenceType=${type}&referenceName=${encodeURIComponent(name)}`;

  const one = (await api(`/api/view/agent-actions?${q}`)).body;
  t.deepEqual(
    [one.count, one.nextBefore],
    [mine.length, null],
    "the filter: all of the document's calls, on one page"
  );
  t.deepEqual(
    one.actions.map((a: Any) => a.idempotencyKey),
    mine.map((a) => a.idempotencyKey),
    'the same calls as the unfiltered list, in its order'
  );
  t.ok(
    one.actions.every(
      (a: Any) => a.referenceType === type && a.referenceName === name
    ),
    "every call is the document's"
  );
  t.notOk('request' in one.actions[0], 'payloads are not included');

  const byName = (
    await api(
      `/api/view/agent-actions?referenceName=${encodeURIComponent(name)}`
    )
  ).body;
  t.deepEqual(
    byName.actions.map((a: Any) => a.idempotencyKey),
    full.filter((a) => a.referenceName === name).map((a) => a.idempotencyKey),
    'referenceName alone: every call naming it'
  );

  const paged: string[] = [];
  let before: string | null = null;
  let pages = 0;
  do {
    const page: Any = (
      await api(
        `/api/view/agent-actions?${q}&limit=1${
          before ? `&before=${encodeURIComponent(before)}` : ''
        }`
      )
    ).body;
    t.ok(
      page.actions.every((a: Any) => keyOf(a) === ref),
      `page ${pages + 1}: only the document's calls`
    );
    paged.push(...page.actions.map((a: Any) => a.idempotencyKey));
    before = page.nextBefore;
    pages++;
  } while (before && pages < 50);
  t.deepEqual(
    [paged, pages],
    [mine.map((a) => a.idempotencyKey), mine.length],
    'pages of 1 under the filter: every call once, in order, no empty last page'
  );

  for (const query of [
    'referenceType=JournalEntry&referenceName=JV-NO-SUCH',
    'referenceName=NO-SUCH-DOC',
    `referenceType=${
      type === 'Payment' ? 'JournalEntry' : 'Payment'
    }&referenceName=${encodeURIComponent(name)}`,
  ]) {
    const none = await api(`/api/view/agent-actions?${query}`);
    t.deepEqual(
      [none.status, none.body.count, none.body.actions, none.body.nextBefore],
      [200, 0, [], null],
      `${query}: an empty list, not an error`
    );
  }

  for (const [token, status] of [
    [null, 401],
    [AGENT_TOKEN, 403],
  ] as const) {
    t.equal(
      (await api(`/api/view/agent-actions?${q}`, token)).status,
      status,
      `filtered, with ${token ? 'the agent token' : 'no token'}: ${status}`
    );
  }
});

test("a group's ledger includes rows posted on the group itself", async (t) => {
  // Older books can have rows on an account that later became a group
  // (createSubAccount refuses that now, so it is made by hand here).
  const fyo = getFyo();
  const mid = await createSubAccount(fyo, {
    parent: '711',
    code: '711-01',
    name: 'Thu nhập khác A',
  });
  await postAll([
    {
      schemaName: 'JournalEntry',
      name: await je('2026-03-05', 'GRP-1', [
        { account: '811', debit: '1000' },
        { account: '711-01', credit: '1000' },
      ]),
    },
  ]);
  await fyo.db.update('Account', { name: mid.name, isGroup: true });
  const leaf = await createSubAccount(fyo, {
    parent: '711-01',
    code: '711-01-01',
    name: 'Thu nhập khác A1',
  });
  await postAll([
    {
      schemaName: 'JournalEntry',
      name: await je('2026-03-06', 'GRP-2', [
        { account: '811', debit: '2000' },
        { account: '711-01-01', credit: '2000' },
      ]),
    },
  ]);

  const q = 'from=2026-03-01&to=2026-03-31';
  for (const code of ['711-01', '711']) {
    const l = (await api(`/api/view/ledger?account=${code}&${q}`)).body.ledger;
    t.deepEqual(
      [l.isGroup, l.accounts, l.count, l.closingBalance],
      [true, [leaf.name], 2, '-3000.00'],
      `${code}: its leaf, and the row on ${mid.name} itself`
    );
    t.deepEqual(
      l.lines.map((x: Any) => [x.account, x.credit, x.balance]),
      [
        [mid.name, '1000.00', '-1000.00'],
        [leaf.name, '2000.00', '-3000.00'],
      ],
      `${code}: both lines, with the running balance`
    );
  }
  const tb = (await api(`/api/view/trial-balance?${q}`)).body.trialBalance;
  const credit = tb.accounts
    .filter((r: Any) => [mid.name, leaf.name].includes(r.account))
    .reduce((s: number, r: Any) => s + Number(r.credit), 0);
  t.equal(credit, 3000, 'the trial balance counts both rows');
});

test('wrong input is refused with the field', async (t) => {
  for (const [route, field] of [
    ['/api/view/trial-balance?from=2026-03-01', 'to'],
    ['/api/view/trial-balance?from=2026-03-01&to=2026-02-01', 'to'],
    [
      '/api/view/trial-balance?from=2026-01-01&to=2026-02-01&format=xml',
      'format',
    ],
    ['/api/view/ledger?from=2026-01-01&to=2026-02-01', 'account'],
    ['/api/view/vat-invoices?kind=both&from=2026-01-01&to=2026-02-01', 'kind'],
    ['/api/view/bank/lines?status=open', 'status'],
    ['/api/view/bank/lines?limit=0', 'limit'],
    ['/api/view/company?x=1', 'x'],
    // #72: without `to`, today; a `from` after it is refused.
    ['/api/view/profit-and-loss?from=2999-01-01', 'to'],
    [
      '/api/view/profit-and-loss?from=2026-01-01&to=2026-12-31&periodicity=weekly',
      'periodicity',
    ],
    ['/api/view/profit-and-loss?from=2000-01-01&to=2026-12-31', 'periodicity'],
    ['/api/view/balance-sheet?date=2026-02-30', 'date'],
    ['/api/view/period-close?from=2026-02-01&to=2026-01-01', 'to'],
    ['/api/view/statutory-form?asOf=2026-12-31', 'form'],
    ['/api/view/statutory-form?form=VN-B01a-DNN', 'asOf'],
    ['/api/view/statutory-form?form=VN-B02-DNN&asOf=2026-12-31', 'asOf'],
    [
      '/api/view/statutory-form?form=VN-B02-DNN&from=2026-02-01&to=2026-01-01',
      'to',
    ],
    [
      '/api/view/profit-and-loss?from=2026-01-01&to=2026-12-31&includeClosingEntries=yes',
      'includeClosingEntries',
    ],
    ['/api/view/cash-flow?from=2999-01-01', 'to'],
    // The cash flow has its own query: no includeClosingEntries (merge r4).
    [
      '/api/view/cash-flow?from=2026-01-01&to=2026-12-31&includeClosingEntries=true',
      'includeClosingEntries',
    ],
    ['/api/view/cash-flow?from=2026-02-01&to=2026-01-01', 'to'],
    [
      '/api/view/cash-flow?from=2026-01-01&to=2026-12-31&periodicity=weekly',
      'periodicity',
    ],
    [
      '/api/view/cash-flow?from=2025-01-01&to=2026-12-31&compare=previousYear',
      'compare',
    ],
    ['/api/view/changes-in-equity?to=2026-12-31', 'from'],
    [
      '/api/view/changes-in-equity?from=2026-01-01&to=2026-12-31&periodicity=monthly',
      'periodicity',
    ],
    [
      '/api/view/changes-in-equity?from=2026-01-01&to=2026-12-31&format=xml',
      'format',
    ],
    [
      '/api/view/profit-and-loss?from=2026-01-01&to=2026-12-31&compare=lastYear',
      'compare',
    ],
    [
      '/api/view/profit-and-loss?from=2025-01-01&to=2026-12-31&compare=previousYear',
      'compare',
    ],
    [
      '/api/view/balance-sheet?date=2026-03-31&compare=previousPeriodEnd&compareDate=2026-01-31',
      'compareDate',
    ],
    [
      '/api/view/balance-sheet?date=2026-03-31&compareDate=2026-04-01',
      'compareDate',
    ],
    ['/api/view/balance-sheet?date=2026-01-01&periodStart=2026-02-01', 'date'],
    ['/api/view/balance-sheet?date=2026-01-01&from=2026-01-01', 'from'],
    ['/api/view/general-ledger?from=2026-02-01&to=2026-01-01', 'to'],
    ['/api/view/general-ledger?from=2026-01-01&to=2026-02-01&limit=0', 'limit'],
    [
      '/api/view/general-ledger?from=2026-01-01&to=2026-02-01&referenceType=Quote',
      'referenceType',
    ],
  ]) {
    const r = await api(route);
    t.deepEqual(
      [r.status, r.body.code, r.body.details?.field],
      [400, 'VALIDATION_ERROR', field],
      route
    );
  }
  const unknown = await api(
    '/api/view/ledger?account=9999-99&from=2026-01-01&to=2026-02-01'
  );
  t.deepEqual(
    [unknown.status, unknown.body.code],
    [404, 'NOT_FOUND'],
    'an unknown account: 404'
  );
  for (const route of [
    '/api/view/general-ledger?from=2026-01-01&to=2026-02-01&account=9999-99',
    '/api/view/general-ledger?from=2026-01-01&to=2026-02-01&party=Nobody',
    '/api/view/statutory-form?form=XX-1&asOf=2026-12-31',
  ]) {
    const r = await api(route);
    t.deepEqual([r.status, r.body.code], [404, 'NOT_FOUND'], `${route}: 404`);
  }
});

test('#81: HTTP series history explains a discard without a document or ledger entry', async (t) => {
  const name = await je('2026-03-31', 'SERIES-DISCARD', [
    { account: '64227', debit: '10' },
    { account: '1121-02', credit: '10' },
  ]);
  const before = await getFyo().db.count('AccountingLedgerEntry');
  await write('discard_draft', { schemaName: 'JournalEntry', name });
  const response = await api(
    '/api/view/number-series-history?schemaName=JournalEntry&prefix=JV-&from=2026-03-31&to=2026-03-31'
  );
  t.equal(response.status, 200, 'the history route is registered');
  const gone = response.body.numberSeriesHistory.numbers.find(
    (r: Any) => r.name === name
  );
  t.deepEqual(
    [gone.status, gone.discarded.by, gone.discarded.reason],
    ['discarded', who.agentId, who.reason]
  );
  t.equal(
    (await api(`/api/view/document/JournalEntry/${name}`)).status,
    404,
    'the discarded number is not a document'
  );
  t.equal(
    await getFyo().db.count('AccountingLedgerEntry'),
    before,
    'no ledger rows were posted'
  );
  const next = await je('2026-03-31', 'SERIES-NEXT', [
    { account: '64227', debit: '10' },
    { account: '1121-02', credit: '10' },
  ]);
  t.equal(
    Number(next.slice(3)),
    Number(name.slice(3)) + 1,
    'the next document takes the following number'
  );
});

test('no route writes anything', async (t) => {
  const before = await dbHash();
  const calls = [
    ...ROUTES,
    `/api/view/document/JournalEntry/${jeGain}`,
    `/api/view/document/JournalEntry/${jeCancelled}`,
    '/api/view/ledger?account=1121&from=2026-01-01&to=2026-12-31',
    '/api/view/bank/lines?status=reconciled',
    '/api/view/agent-actions?limit=2',
    '/api/view/trial-balance?from=2026-03-01&to=2026-02-01',
    '/api/view/profit-and-loss?from=2026-01-01&to=2026-12-31&format=csv',
    '/api/view/balance-sheet?date=2026-06-30&format=csv',
    '/api/view/balance-sheet?date=2026-06-30&compare=sameDateLastYear',
    '/api/view/profit-and-loss?from=2026-01-01&to=2026-06-30&compare=previousYear',
    '/api/view/general-ledger?from=2026-01-01&to=2026-12-31&account=1121&format=csv',
    '/api/view/cash-flow?from=2026-01-01&to=2026-12-31&compare=previousYear&format=csv',
    '/api/view/changes-in-equity?from=2026-01-01&to=2026-12-31&compare=previousPeriod&format=csv',
  ];
  for (const route of calls) {
    await api(route);
    await api(route, AGENT_TOKEN);
    await api(route, null);
    await api(route, APPROVER_TOKEN, 'POST');
  }
  // r183: pit-return reads with POST and writes nothing either.
  for (const token of [APPROVER_TOKEN, AGENT_TOKEN, null])
    await apiPost(
      '/api/view/pit-return',
      { period: '2026-Q3', runs: pitRuns(3) },
      token
    );
  await api('/api/view/pit-return?period=2026-Q3');
  // #109 part 4: and so do pit-finalisation and fct-return.
  for (const token of [APPROVER_TOKEN, AGENT_TOKEN, null]) {
    await apiPost(
      '/api/view/pit-finalisation',
      { year: 2026, runs: pitRuns(2) },
      token
    );
    await apiPost(
      '/api/view/fct-return',
      {
        period: '2026-08',
        contractors: [{ party: 'Nobody here (synthetic)' }],
      },
      token
    );
  }
  t.equal(await dbHash(), before, 'every table is as it was');
});

test('issue 231: the document view reads related records both ways', async (t) => {
  const [sale] = (await getFyo().db.getAllRaw('SalesInvoice', {
    fields: ['name'],
    filters: { submitted: true, cancelled: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  const je = await write('create_draft_journal_entry', {
    date: '2026-06-30',
    userRemark: 'Điều chỉnh 231',
    lines: [
      { account: '64227', debit: '5' },
      { account: '1121-02', credit: '5' },
    ],
    links: [{ schemaName: 'SalesInvoice', name: sale.name }],
  });
  const entry = (await api(`/api/view/document/JournalEntry/${je.name}`)).body
    .document;
  t.deepEqual(
    [
      entry.links,
      entry.related.map((r: Any) => [r.how, r.schemaName, r.name, r.status]),
    ],
    [
      [{ schemaName: 'SalesInvoice', name: sale.name }],
      [['linked', 'SalesInvoice', sale.name, 'posted']],
    ],
    'the entry: its links, and the record as related'
  );
  const invoice = (await api(`/api/view/document/SalesInvoice/${sale.name}`))
    .body.document;
  t.deepEqual(
    invoice.related.map((r: Any) => [r.how, r.name, r.status]),
    [['linkedHere', je.name, 'draft']],
    'the invoice: the draft entry linking it, as a draft'
  );
});

test('teardown: view server', async (t) => {
  await server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  t.pass('closed');
});
