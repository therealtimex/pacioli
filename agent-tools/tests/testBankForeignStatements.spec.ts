/**
 * Foreign-currency bank statements through the agent tools (Spike 05 /
 * WP2.3, over core's WP1.1; the shape of invariant 20). A USD statement
 * (CSV) and a EUR statement (.xls as VCB DigiBiz exports it) are imported in
 * their currency and fully reconciled:
 *
 * - one line of each against a journal entry booked earlier from a dryRun
 *   (as in Spike 04), which creates nothing new;
 * - the rest drafted with create_draft_from_bank_line at the rate on the bank
 *   advice, approved, posted and reconciled;
 * - each account's foreign balance equals the statement's closing balance,
 *   and its VND (baseLedgerBalance) equals the trial balance;
 * - a re-import creates nothing.
 *
 * All data is made up (shared rule 9).
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { getForeignBalance } from 'models/baseModels/JournalEntry/foreignCurrency';
import path from 'path';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-bankfx-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const VCB = path.join(__dirname, 'fixtures', 'vcb');
const CONVERTER = path.join(__dirname, '..', 'xlsx-csv.mjs');
const USD_CSV = fs.readFileSync(
  path.join(VCB, 'vcb-digibiz-usd-synthetic.csv'),
  'utf8'
);
/** The EUR statement as exported (.xls), converted as an agent would. */
const EUR_XLS = () =>
  execFileSync(
    'node',
    [CONVERTER, path.join(VCB, 'vcb-digibiz-eur-synthetic.xls')],
    { encoding: 'utf8' }
  );

const who = { agentId: 'bank-agent', reason: 'foreign statement test' };
let seq = 0;
const k = (label: string) => `bankfx-${label}-${++seq}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function run(tool: string, args: Record<string, unknown>): Promise<Any> {
  return (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: k(tool),
      ...who,
      ...args,
    })
  ).result;
}

async function read(tool: string, args: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, args)).result;
}

async function refused(
  tool: string,
  args: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await run(tool, args);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`expected ${tool} to be refused`);
}

async function post(documents: { schemaName: string; name: string }[]) {
  const req = await run('request_batch_approval', { documents });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await run('submit_batch', { batchId: req.batch.id });
  if (out.posted !== documents.length) {
    throw new Error(
      `posted ${String(out.posted)} of ${documents.length}: ${JSON.stringify(
        out
      )}`
    );
  }
}

// Journal entry documents in any state (not ledger rows): "no document was
// created" counts drafts and cancelled ones too.
async function journalCount() {
  return (await fyo.db.getAllRaw('JournalEntry', { fields: ['name'] })).length;
}

/** Closing net (debit − credit) of an account in the trial balance, VND. */
async function trialBalanceNet(code: string, toDate: string) {
  const tb = await read('get_trial_balance', {
    fromDate: '2026-01-01',
    toDate,
  });
  const row = tb.accounts.find(
    (a: { account: string }) => a.account === nameOf(code)
  );
  return row ? Number(row.closingDebit) - Number(row.closingCredit) : 0;
}

const accounts: Record<string, string> = {};
/** An account name by code: this file's foreign accounts, or the fixture's. */
const nameOf = (code: string) =>
  code === '1122-07'
    ? accounts.usd
    : code === '1122-08'
    ? accounts.eur
    : accountName(code);
const statements: Record<string, string> = {};
/** Bank lines by statement line number, per currency. */
const lines: Record<string, Any[]> = {};
const earlier: Record<string, string> = {};

test('setup: USD and EUR accounts, a customer, the exchange accounts', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  accounts.usd = (
    await createSubAccount(fyo, {
      parent: '1122',
      code: '1122-07',
      name: 'Ngân hàng D (USD)',
      currency: 'USD',
    })
  ).name;
  accounts.eur = (
    await createSubAccount(fyo, {
      parent: '1122',
      code: '1122-08',
      name: 'Ngân hàng D (EUR)',
      currency: 'EUR',
    })
  ).name;
  await fyo.doc
    .getNewDoc('Party', { name: 'KH Mau Ngoai Te', role: 'Customer' })
    .sync();
  await run('update_accounting_settings', {
    exchangeGainAccount: '515-05',
    exchangeLossAccount: '635-05',
  });

  // The USD account's opening: 1,000.00 USD on 30 June.
  const opening = await run('create_draft_journal_entry', {
    date: '2026-06-30',
    referenceNumber: 'OPEN-USD',
    userRemark: 'USD opening (synthetic)',
    lines: [
      { account: '1122-07', foreignDebit: '1000', exchangeRate: '25013' },
      { account: '3388-05', credit: '25013000' },
    ],
  });
  await post([{ schemaName: 'JournalEntry', name: opening.name }]);
  t.ok(accounts.usd && accounts.eur, 'accounts set up');
});

test('Spike 04 practice: a line read with dryRun and booked as a journal entry', async (t) => {
  const usd = await run('import_bank_statement', {
    account: '1122-07',
    content: USD_CSV,
    layout: 'vcb',
    dryRun: true,
  });
  t.deepEqual(
    [usd.currency, usd.openingBalance, usd.closingBalance, usd.linesInFile],
    ['USD', '1000.00', '2833.17', 4],
    'USD statement read in USD'
  );
  const eur = await run('import_bank_statement', {
    account: '1122-08',
    content: EUR_XLS(),
    layout: 'vcb',
    dryRun: true,
  });
  t.deepEqual(
    [eur.currency, eur.closingBalance, eur.linesInFile],
    ['EUR', '1226.67', 2],
    'EUR statement (.xls) read in EUR'
  );

  // The first line of each, booked from the dryRun at the advice's rate.
  for (const [cur, code, line, rate, other] of [
    ['USD', '1122-07', usd.lines[0], '25400', '3388-05'],
    ['EUR', '1122-08', eur.lines[0], '27000', '3388-05'],
  ] as const) {
    const je = await run('create_draft_journal_entry', {
      date: line.date,
      referenceNumber: line.reference,
      userRemark: `${cur} receipt booked from the statement read (synthetic)`,
      lines: [
        { account: code, foreignDebit: line.amount, exchangeRate: rate },
        {
          account: other,
          credit: String(Math.round(Number(line.amount) * Number(rate))),
        },
      ],
    });
    await post([{ schemaName: 'JournalEntry', name: je.name }]);
    earlier[cur] = je.name;
  }
  t.ok(earlier.USD && earlier.EUR, 'booked and posted');
});

test('import: lines in the account currency; the earlier entry matches and creates nothing', async (t) => {
  const before = await journalCount();
  for (const [cur, code, content, count] of [
    ['USD', '1122-07', USD_CSV, 4],
    ['EUR', '1122-08', EUR_XLS(), 2],
  ] as const) {
    const out = await run('import_bank_statement', {
      account: code,
      content,
      layout: 'vcb',
      source: `synthetic ${cur}`,
    });
    t.deepEqual(
      [out.currency, out.created, out.duplicates],
      [cur, count, 0],
      `${cur}: ${count} lines imported`
    );
    statements[cur] = out.statement;
    const listed = await read('list_unreconciled_bank_lines', {
      statement: out.statement,
    });
    lines[cur] = listed.lines;
    t.ok(
      listed.lines.every(
        (l: Any) => l.currency === cur && l.amount === '0.00' && l.foreignAmount
      ),
      `${cur}: each line has its ${cur} amount; amount is 0`
    );
  }
  t.deepEqual(
    lines.USD.map((l: Any) => [l.foreignAmount, l.direction]),
    [
      ['2345.67', 'in'],
      ['-12.50', 'out'],
      ['500.00', 'in'],
      ['-1000.00', 'out'],
    ]
  );
  const all = await read('list_unreconciled_bank_lines', {});
  t.deepEqual(
    all.netByCurrency,
    { EUR: '1226.67', USD: '1833.17' },
    'net per currency, in each currency'
  );

  for (const cur of ['USD', 'EUR']) {
    const s = await read('suggest_matches', { line: lines[cur][0].name });
    t.deepEqual(
      s.candidates.map((c: Any) => [
        c.name,
        c.foreignAmount,
        c.referenceMatches,
      ]),
      [[earlier[cur], lines[cur][0].foreignAmount, true]],
      `${cur}: the entry booked earlier is suggested, by its ${cur} amount`
    );
    const r = await run('reconcile_bank_line', {
      line: lines[cur][0].name,
      journalEntry: earlier[cur],
    });
    t.equal(r.line.status, 'Reconciled', `${cur}: reconciled to it`);
  }
  t.equal(await journalCount(), before, 'matching created no document');

  const fee = await read('suggest_matches', { line: lines.USD[1].name });
  t.deepEqual(fee.candidates, [], 'nothing matches the USD fee yet');
});

test('create_draft_from_bank_line on a foreign line: refusals create nothing', async (t) => {
  const before = await journalCount();
  const line = lines.USD[1].name;
  const cases: [string, Record<string, unknown>, string, string, string][] = [
    [
      'a payment',
      { type: 'Payment', party: 'KH Mau Ngoai Te' },
      'BUSINESS_RULE_VIOLATION',
      'BANK_FOREIGN_LINE_NEEDS_JOURNAL',
      'type',
    ],
    [
      'no rate',
      { type: 'JournalEntry', account: '64227' },
      'VALIDATION_ERROR',
      'BANK_EXCHANGE_RATE_REQUIRED',
      'exchangeRate',
    ],
    [
      'rate 0',
      { type: 'JournalEntry', account: '64227', exchangeRate: '0' },
      'VALIDATION_ERROR',
      'BANK_EXCHANGE_RATE_INVALID',
      'exchangeRate',
    ],
    [
      'a foreign counter account',
      { type: 'JournalEntry', account: '1122-08', exchangeRate: '25410' },
      'BUSINESS_RULE_VIOLATION',
      'BANK_COUNTER_ACCOUNT_FOREIGN',
      'account',
    ],
  ];
  for (const [label, args, code, bankCode, field] of cases) {
    const account = args.account as string | undefined;
    const e = await refused('create_draft_from_bank_line', {
      line,
      ...args,
      ...(account ? { account: nameOf(account) } : {}),
    });
    t.deepEqual(
      [e.code, e.details?.bankCode, e.details?.field],
      [code, bankCode, field],
      `${label}: ${bankCode}`
    );
  }
  const rate = await refused('create_draft_from_bank_line', {
    line,
    type: 'Payment',
    party: 'KH Mau Ngoai Te',
    exchangeRate: '25410',
  });
  t.equal(
    rate.details?.field,
    'exchangeRate',
    'exchangeRate is for journal entries'
  );
  t.equal(await journalCount(), before, 'nothing created');
  const still = await read('list_unreconciled_bank_lines', {
    statement: statements.USD,
  });
  t.equal(
    still.lines.find((l: Any) => l.name === line).status,
    'Unreconciled',
    'the line is still Unreconciled'
  );
});

test('the other lines drafted at the advice rate, approved, posted, reconciled', async (t) => {
  const plan: [string, number, Record<string, unknown>][] = [
    ['USD', 1, { account: accountName('64227'), exchangeRate: '25410' }],
    [
      'USD',
      2,
      {
        account: accountName('131'),
        party: 'KH Mau Ngoai Te',
        exchangeRate: '25420',
      },
    ],
    ['USD', 3, { account: accountName('1121-02'), exchangeRate: '25450' }],
    ['EUR', 1, { account: accountName('64227'), exchangeRate: '27100' }],
  ];
  const drafts: { cur: string; line: string; name: string; draft: Any }[] = [];
  for (const [cur, i, args] of plan) {
    const out = await run('create_draft_from_bank_line', {
      line: lines[cur][i].name,
      type: 'JournalEntry',
      ...args,
    });
    t.equal(out.created, true, `${cur} line ${i + 1}: drafted`);
    drafts.push({
      cur,
      line: lines[cur][i].name,
      name: out.draft.name,
      draft: out.draft,
    });
  }

  // The fee: 12.50 USD out at 25410 = 317,625 VND on 64227.
  const fee = drafts[0].draft;
  const expense = fee.accounts.find((a: Any) => a.account === nameOf('64227'));
  t.equal(Number(expense.debit), 317625, 'the fee: 12.50 × 25410 on 64227');

  // One at a time, in date order: a line that takes from a foreign balance
  // posts at the book rate of the ledger as it stands, so an approval given
  // before an earlier outflow posted would be stale (APPROVAL_STALE).
  for (const d of drafts) {
    await post([{ schemaName: 'JournalEntry', name: d.name }]);
  }
  for (const d of drafts) {
    const r = await run('reconcile_bank_line', {
      line: d.line,
      journalEntry: d.name,
    });
    t.equal(r.line.status, 'Reconciled', `${d.cur} ${d.line}: reconciled`);
  }

  const left = await read('list_unreconciled_bank_lines', {});
  t.equal(left.count, 0, 'no line left unreconciled');
});

test('get_bank_reconciliation: foreign balance = closing; VND = the ledger', async (t) => {
  for (const [cur, code, closing] of [
    ['USD', '1122-07', '2833.17'],
    ['EUR', '1122-08', '1226.67'],
  ] as const) {
    const r = await read('get_bank_reconciliation', {
      statement: statements[cur],
    });
    t.deepEqual(
      [
        r.currency,
        r.foreign,
        r.ledgerBalance,
        r.statementBalance,
        r.difference,
        r.reconciled,
        r.unreconciledLines.length,
        r.unclearedDocuments.length,
      ],
      [cur, true, closing, closing, '0.00', true, 0, 0],
      `${cur}: reconciled, ${closing} ${cur}`
    );
    const balance = await getForeignBalance(fyo, nameOf(code), r.date);
    t.equal(
      balance.foreign.float,
      Number(closing),
      `${cur}: the ledger's foreign balance is the statement's closing`
    );
    t.equal(
      Number(r.baseLedgerBalance),
      await trialBalanceNet(code, r.date),
      `${cur}: baseLedgerBalance (${r.baseLedgerBalance} VND) equals the trial balance`
    );
    t.equal(
      Number(r.baseLedgerBalance),
      balance.base.float,
      `${cur}: and the ledger's VND book value`
    );
  }
});

test('re-import creates nothing', async (t) => {
  const before = await journalCount();
  for (const [cur, code, content, count] of [
    ['USD', '1122-07', USD_CSV, 4],
    ['EUR', '1122-08', EUR_XLS(), 2],
  ] as const) {
    const out = await run('import_bank_statement', {
      account: code,
      content,
      layout: 'vcb',
    });
    t.deepEqual(
      [out.statement, out.created, out.duplicates],
      [null, 0, count],
      `${cur}: all duplicates`
    );
  }
  t.equal(await journalCount(), before, 'no document either');
});

test('a VND line takes no exchange rate', async (t) => {
  const out = await run('import_bank_statement', {
    account: '1121-02',
    content: 'Date,Amount,Description\n2026-07-09,-22000,Phi (mau)\n',
    mapping: { date: 'Date', amount: 'Amount', description: 'Description' },
  });
  const listed = await read('list_unreconciled_bank_lines', {
    statement: out.statement,
  });
  t.deepEqual(
    [
      listed.lines[0].currency,
      listed.lines[0].foreignAmount,
      listed.netByCurrency,
    ],
    ['VND', null, { VND: '-22000.00' }],
    'a VND line: currency VND, no foreignAmount'
  );
  const e = await refused('create_draft_from_bank_line', {
    line: listed.lines[0].name,
    type: 'JournalEntry',
    account: accountName('64227'),
    exchangeRate: '1',
  });
  t.deepEqual(
    [e.code, e.details?.bankCode],
    ['VALIDATION_ERROR', 'BANK_EXCHANGE_RATE_NOT_ALLOWED']
  );
});

closeTestFyo(fyo, __filename);
