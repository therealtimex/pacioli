/**
 * Foreign-currency entries on one account in one approval batch (Spike 08
 * r2, item 2). A synthetic VND company (TT133) with a USD bank account.
 *
 * 1. How a USD outflow's VND amount is computed: the bank line at the
 *    account's book rate (moving average of its live rows up to the
 *    entry's date), the counter line at the given rate, and the difference
 *    on a generated 515 / 635 line (models/baseModels/JournalEntry/
 *    foreignCurrency.ts). The given rate prices only what an outflow takes
 *    beyond the balance.
 * 2. A batch of three USD entries on the account (outflow, inflow, outflow)
 *    is approved once and posts once: request_batch_approval computes each
 *    entry's content as it will post after the entries before it in the
 *    batch. Before this, the second outflow's book rate changed once the
 *    inflow posted, and the batch stopped as stale.
 * 3. A change outside the batch (another USD entry posted on the account)
 *    still makes it stale.
 *
 * All names and figures are made up (shared rule 9).
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-fxorder-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const who = { agentId: 'fx-agent', reason: 'fx batch order test' };
let seq = 0;
const k = (label: string) => `fxorder-${label}-${++seq}`;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, { idempotencyKey: k(tool), ...who, ...input });

let usd = '';
const name = (code: string) => (code === '1122-07' ? usd : accountName(code));

async function draft(date: string, ref: string, lines: Any[]) {
  return (
    await write('create_draft_journal_entry', {
      date,
      referenceNumber: ref,
      userRemark: `synthetic ${ref}`,
      lines,
    })
  ).name as string;
}
/** money in: USD at a rate, against 3388-05 */
const inflow = (date: string, ref: string, usdAmount: string, rate: string) =>
  draft(date, ref, [
    { account: '1122-07', foreignDebit: usdAmount, exchangeRate: rate },
    {
      account: '3388-05',
      credit: String(Math.round(Number(usdAmount) * Number(rate))),
    },
  ]);
/** money out: USD at a rate, to the 64227 expense */
const outflow = (date: string, ref: string, usdAmount: string, rate: string) =>
  draft(date, ref, [
    {
      account: '64227',
      debit: String(Math.round(Number(usdAmount) * Number(rate))),
    },
    { account: '1122-07', foreignCredit: usdAmount, exchangeRate: rate },
  ]);

async function approveBatch(names: string[]) {
  const req = await write('request_batch_approval', {
    documents: names.map((n) => ({ schemaName: 'JournalEntry', name: n })),
  });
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
  return req.batch.id as string;
}

async function lines(je: string) {
  return (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: je, reverted: false },
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  ).map(
    (r) =>
      `${String(r.account).split(' ')[0]} ${
        Number(r.debit) ? `Dr ${Number(r.debit)}` : `Cr ${Number(r.credit)}`
      }`
  );
}

async function usdBalance() {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit', 'foreignDebit', 'foreignCredit'],
    filters: { account: usd, reverted: false },
  })) as Any[];
  const sum = (f: string) => rows.reduce((a, r) => a + Number(r[f] ?? 0), 0);
  return {
    usd: sum('foreignDebit') - sum('foreignCredit'),
    vnd: sum('debit') - sum('credit'),
  };
}

test('setup: a USD bank account, the exchange accounts, an opening', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  usd = (
    await createSubAccount(fyo, {
      parent: '1122',
      code: '1122-07',
      name: 'Ngân hàng D (USD)',
      currency: 'USD',
    })
  ).name;
  await write('update_accounting_settings', {
    exchangeGainAccount: '515-05',
    exchangeLossAccount: '635-05',
  });
  const open = await inflow('2026-10-01', 'OPEN-USD', '100', '25410');
  await write('submit_batch', { batchId: await approveBatch([open]) });
  t.deepEqual(
    await usdBalance(),
    { usd: 100, vnd: 2541000 },
    '100 USD at 25,410'
  );
});

test('a USD outflow: the bank side at the book rate, the expense at the given rate, the difference to 635', async (t) => {
  const out = await outflow('2026-10-05', 'OUT-1', '40', '25345.67');
  const batch = await approveBatch([out]);
  await write('submit_batch', { batchId: batch });
  t.deepEqual(
    await lines(out),
    [
      `${name('64227').split(' ')[0]} Dr 1013827`,
      `${usd.split(' ')[0]} Cr 1016400`,
      `${name('635-05').split(' ')[0]} Dr 2573`,
    ],
    '40 USD: expense 40 × 25,345.67 = 1,013,827; bank 40 × 25,410 (book) = 1,016,400; loss 2,573'
  );
  t.deepEqual(
    await usdBalance(),
    { usd: 60, vnd: 1524600 },
    'the balance keeps its book rate: 60 USD, 1,524,600 (25,410)'
  );
});

let o1 = '';
let i1 = '';
let o2 = '';
test('three USD entries on one account in one batch: approved once, posted once', async (t) => {
  o1 = await outflow('2026-10-10', 'OUT-2', '50', '25300');
  i1 = await inflow('2026-10-12', 'IN-2', '1000', '25500');
  o2 = await outflow('2026-10-15', 'OUT-3', '200', '25450');
  const req = await write('request_batch_approval', {
    documents: [o1, i1, o2].map((n) => ({
      schemaName: 'JournalEntry',
      name: n,
    })),
  });
  const shown = await read('get_batch_approval', {
    id: req.batch.id,
    checkCurrent: true,
  });
  t.equal(
    shown.effectiveStatus,
    'pending',
    'every item current before the decision'
  );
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
  const out = await write('submit_batch', { batchId: req.batch.id });
  t.deepEqual(
    [out.posted, out.complete, out.stoppedAt ?? null],
    [3, true, null],
    'all three posted from the one approval'
  );

  // The second outflow took from the balance the inflow left:
  // 10 USD at 25,410 + 1,000 at 25,500 = 1,010 USD for 25,754,100.
  const avg = (254100 + 25500000) / 1010;
  t.deepEqual(
    await lines(o2),
    [
      `${name('64227').split(' ')[0]} Dr 5090000`,
      `${usd.split(' ')[0]} Cr ${Math.round(200 * avg)}`,
      `${name('635-05').split(' ')[0]} Dr ${Math.round(200 * avg) - 5090000}`,
    ],
    `the second outflow at the book rate after the inflow (${avg.toFixed(4)})`
  );
  const bal = await usdBalance();
  t.equal(bal.usd, 810, '810 USD left');
});

test('a change outside the batch still makes it stale', async (t) => {
  const a = await outflow('2026-10-20', 'OUT-4', '10', '25500');
  const b = await outflow('2026-10-21', 'OUT-5', '10', '25500');
  const req = await write('request_batch_approval', {
    documents: [a, b].map((n) => ({ schemaName: 'JournalEntry', name: n })),
  });

  // Outside the batch: a USD inflow at another rate posts first, on its own
  // approval, and moves the book rate the batch's outflows take at. (An
  // outflow would not: it leaves at the average and keeps it.)
  const other = await inflow('2026-10-20', 'IN-X', '300', '26000');
  const single = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: other,
  });
  await decideApproval(
    fyo,
    single.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  await write('submit_document', { schemaName: 'JournalEntry', name: other });

  const shown = await read('get_batch_approval', {
    id: req.batch.id,
    checkCurrent: true,
  });
  t.equal(shown.effectiveStatus, 'stale', 'the batch shows stale');
  // Spike 08 r3: the approvals list (its quick check) shows it stale too:
  // the drafts' rows are untouched, the ledger moved.
  const list = await handleApprovalsRequest(
    {
      method: 'GET',
      query: { kind: 'batch', status: 'pending' },
      body: undefined,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  const listed = (list.payload as Any).batches.find(
    (b: Any) => b.id === req.batch.id
  );
  t.deepEqual(
    [listed?.effectiveStatus, listed?.notCurrent?.length > 0],
    ['stale', true],
    'the approvals list flags it stale (quick check skips foreign entries)'
  );
  let code = 'decided';
  try {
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
  } catch (e) {
    code = e instanceof AgentToolError ? e.code : String(e);
  }
  t.equal(code, 'APPROVAL_STALE', 'and cannot be approved');
});

test('a change outside an approved batch stops its posting', async (t) => {
  const a = await outflow('2026-10-22', 'OUT-6', '10', '25500');
  const b = await outflow('2026-10-23', 'OUT-7', '10', '25500');
  const batch = await approveBatch([a, b]);
  const other = await inflow('2026-10-22', 'IN-Y', '20', '26100');
  const single = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: other,
  });
  await decideApproval(
    fyo,
    single.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  await write('submit_document', { schemaName: 'JournalEntry', name: other });
  const out = await write('submit_batch', { batchId: batch });
  t.deepEqual(
    [out.posted, out.stoppedAt?.code],
    [0, 'APPROVAL_STALE'],
    'the first item no longer matches: nothing posted'
  );
});

closeTestFyo(fyo, __filename);
