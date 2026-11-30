/**
 * Approval summaries of foreign-currency journal entries (Spike 05 r5): the
 * summary shows every line the entry posts, the generated exchange gain
 * (515) or loss (635) included, and says when it does not balance. A
 * foreign line given a company-currency amount but no exchangeRate loses its
 * generated line when the core re-applies the entry (see journalImbalance in
 * approvals.ts), so it is refused at request. All data is made up (shared
 * rule 9).
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import {
  ApprovalRecord,
  describeApproval,
  journalImbalance,
} from '../approvals';
import { BatchItem, decideBatch, summarizeBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-bsfx-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const who = { agentId: 'books-agent', reason: 'batch summary fx test' };
let seq = 0;
const k = (label: string) => `bsfx-${label}-${++seq}`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Row = { account: string; debit: string; credit: string };

async function run(tool: string, args: Record<string, unknown>): Promise<Any> {
  return (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: k(tool),
      ...who,
      ...args,
    })
  ).result;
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

async function approve(batchId: string) {
  await decideBatch(
    fyo,
    batchId,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
}

const code = (account: string) => account.split(' ')[0];
const byCode = (rows: Row[]) =>
  Object.fromEntries(rows.map((r) => [code(r.account), [r.debit, r.credit]]));

async function batchCount() {
  return (await fyo.db.getAllRaw('AgentApprovalBatch', { fields: ['name'] }))
    .length;
}

test('setup: a USD account holding 300 USD at 25013', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  // core-dev-2 (lead r9 item 1): the fixture gives 515 and 635 a
  // sub-account each, so they are groups, which nothing posts into: the
  // exchange accounts are the sub-accounts, as a company sets them then.
  await fyo.singles.AccountingSettings!.setAndSync({
    exchangeGainAccount: accountName('515-05'),
    exchangeLossAccount: accountName('635-05'),
  });
  await createSubAccount(fyo, {
    parent: '1122',
    code: '1122-01',
    name: 'Ngân hàng A (USD)',
    currency: 'USD',
  });
  const open = await run('create_draft_journal_entry', {
    date: '2026-01-02',
    lines: [
      { account: '1122-01', foreignDebit: '300', exchangeRate: '25013' },
      { account: '4111', credit: '7503900' },
    ],
  });
  const req = await run('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: open.name }],
  });
  await approve(req.batch.id);
  const out = await run('submit_batch', { batchId: req.batch.id });
  t.equal(out.posted, 1, 'opening posted');
});

test('a gain and a loss: the summary shows 515 and 635, and balances', async (t) => {
  // 1 USD fee at 25387, above the book rate 25013: a gain of 374.
  const gain = await run('create_draft_journal_entry', {
    date: '2026-01-10',
    referenceNumber: 'FEE-GAIN',
    lines: [
      { account: '64227', debit: '25387' },
      { account: '1122-01', foreignCredit: '1', exchangeRate: '25387' },
    ],
  });
  // 2 USD paid at 24619, below the book rate: a loss of 788.
  const loss = await run('create_draft_journal_entry', {
    date: '2026-01-11',
    referenceNumber: 'FEE-LOSS',
    lines: [
      { account: '64227', debit: '49238' },
      { account: '1122-01', foreignCredit: '2', exchangeRate: '24619' },
    ],
  });
  const req = await run('request_batch_approval', {
    documents: [
      { schemaName: 'JournalEntry', name: gain.name },
      { schemaName: 'JournalEntry', name: loss.name },
    ],
  });
  const sm = req.batch.summary;
  t.deepEqual(
    byCode(sm.accounts),
    {
      '1122-01': ['0.00', '75039.00'],
      '515-05': ['0.00', '374.00'],
      '635-05': ['788.00', '0.00'],
      '64227': ['74625.00', '0.00'],
    },
    'every line, the generated 515 and 635 included'
  );
  t.deepEqual(
    sm.totals,
    { debit: '75413.00', credit: '75413.00' },
    'totals balance'
  );
  t.equal(sm.balanced, true, 'balanced: true');
  t.deepEqual(sm.unbalanced, [], 'no unbalanced entry');

  const shown = (
    await invokeAgentTool(fyo, 'get_batch_approval', { id: req.batch.id })
  ).result as Any;
  const again = shown.batch?.summary ?? shown.summary;
  t.deepEqual(
    [
      again.balanced,
      byCode(again.accounts)['515-05'],
      byCode(again.accounts)['635-05'],
    ],
    [true, ['0.00', '374.00'], ['788.00', '0.00']],
    'shown again (get_batch_approval): the same'
  );

  await approve(req.batch.id);
  const out = await run('submit_batch', { batchId: req.batch.id });
  t.equal(out.posted, 2, 'both posted');
  const ledger = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: ['in', [gain.name, loss.name]], reverted: false },
  })) as { account: string; debit: unknown; credit: unknown }[];
  const posted = (c: string) =>
    ledger
      .filter((r) => code(r.account) === c)
      .map((r) => [Number(r.debit), Number(r.credit)]);
  t.deepEqual(
    [posted('515-05'), posted('635-05')],
    [[[0, 374]], [[788, 0]]],
    'the ledger has what the summary showed'
  );
});

test('a foreign line with no exchangeRate is refused at request, batch and single', async (t) => {
  // The core saves it right (Cr 1122-01 at the book rate + Cr 515), but drops
  // the 515 line when it re-applies the entry before posting.
  const draft = await run('create_draft_journal_entry', {
    date: '2026-01-12',
    referenceNumber: 'FEE-NORATE',
    lines: [
      { account: '64227', debit: '25387' },
      { account: '1122-01', foreignCredit: '1', credit: '25387' },
    ],
  });
  // Until core's fix (core-task r3) the request is refused; after it the
  // entry balances with its 515 row. Either holds; an unbalanced batch never.
  const before = await batchCount();
  let batch: AgentToolError | null = null;
  let req: Any = null;
  try {
    req = await run('request_batch_approval', {
      documents: [{ schemaName: 'JournalEntry', name: draft.name }],
    });
  } catch (e) {
    if (!(e instanceof AgentToolError)) throw e;
    batch = e;
  }
  if (batch) {
    t.equal(batch.code, 'VALIDATION_ERROR', 'batch: VALIDATION_ERROR');
    t.equal(batch.details?.field, 'documents', 'on documents');
    const issue = (
      batch.details?.issues as { field: string; message: string }[]
    )[0];
    t.equal(issue.field, 'documents[0].name', 'naming the document');
    t.ok(
      issue.message.includes(draft.name) &&
        issue.message.includes(
          'does not balance as it would post (debit 25387.00, credit 25013.00)'
        ) &&
        /no exchangeRate/.test(issue.message),
      `with the totals and the cause: ${issue.message}`
    );
    t.equal(await batchCount(), before, 'no batch created');
    const single = await refused('request_approval', {
      schemaName: 'JournalEntry',
      name: draft.name,
    });
    t.deepEqual(
      [single.code, single.details?.field, single.details?.debit],
      ['VALIDATION_ERROR', 'name', '25387.00'],
      'single approval: refused on name'
    );
    t.ok(/no exchangeRate/.test(single.message), 'with the cause');
  } else {
    const sm = req.batch.summary;
    t.ok(
      sm.balanced && byCode(sm.accounts)['515-05']?.[1] === '374.00',
      'after core fix: requested, balanced, with the 515 row'
    );
  }

  // The same entry with the rate goes through and balances.
  const fixed = await run('create_draft_journal_entry', {
    date: '2026-01-12',
    referenceNumber: 'FEE-RATE',
    lines: [
      { account: '64227', debit: '25387' },
      { account: '1122-01', foreignCredit: '1', exchangeRate: '25387' },
    ],
  });
  const ok = await run('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: fixed.name }],
  });
  t.equal(ok.batch.summary.balanced, true, 'with exchangeRate: requested');
});

test('a batch stored before this check: its summary says it does not balance', (t) => {
  // As a batch requested earlier holds it: the snapshot without the 515 line.
  const rateless = {
    account: '1122-01 - Ngân hàng A (USD)',
    debit: '0.00',
    credit: '25013.00',
    currency: 'USD',
    foreignDebit: '0',
    foreignCredit: '1',
    exchangeRate: '0',
    fxAdjustment: false,
    isExchangeDifference: false,
  };
  const fee = {
    account: '64227 - Dịch vụ mua ngoài',
    debit: '25387.00',
    credit: '0.00',
  };
  const snapshot = {
    schemaName: 'JournalEntry',
    name: 'JV-OLD',
    date: '2026-01-12',
    accounts: [fee, rateless],
  };
  const sm = summarizeBatch([
    {
      schemaName: 'JournalEntry',
      name: 'JV-OLD',
      snapshot,
    } as unknown as BatchItem,
  ]);
  t.equal(sm.balanced, false, 'balanced: false');
  t.deepEqual(
    sm.unbalanced.map((u) => [
      u.name,
      u.debit,
      u.credit,
      /no exchangeRate/.test(u.cause ?? ''),
    ]),
    [['JV-OLD', '25387.00', '25013.00', true]],
    'the entry is named, with its totals and the cause'
  );
  t.equal(
    journalImbalance({
      ...snapshot,
      accounts: [fee, { ...rateless, credit: '25387.00' }],
    }),
    null,
    'a balanced entry: null'
  );
  t.end();
});

test('a single approval stored before this check: shown with its imbalance', async (t) => {
  const snapshot = {
    schemaName: 'JournalEntry',
    name: 'JV-OLD',
    accounts: [
      { account: '64227', debit: '25387.00', credit: '0.00' },
      {
        account: '1122-01',
        debit: '0.00',
        credit: '25013.00',
        currency: 'USD',
        exchangeRate: '0',
      },
    ],
  };
  const shown = await describeApproval(fyo, {
    id: 'APR-OLD',
    schemaName: 'JournalEntry',
    name: 'JV-OLD',
    action: 'submit',
    status: 'pending',
    contentHash: 'x',
    snapshot,
  } as unknown as ApprovalRecord);
  t.deepEqual(
    [shown.imbalance?.debit, shown.imbalance?.credit, !!shown.imbalance?.cause],
    ['25387.00', '25013.00', true],
    'imbalance: the totals and the cause'
  );
  const posted = await describeApproval(fyo, {
    id: 'APR-OK',
    schemaName: 'JournalEntry',
    name: 'JV-OK',
    action: 'cancel',
    status: 'pending',
    contentHash: 'x',
    snapshot: { action: 'cancel', document: { ...snapshot, accounts: [] } },
  } as unknown as ApprovalRecord);
  t.equal(posted.imbalance, null, 'a balanced (cancel) content: null');
});

closeTestFyo(fyo, __filename);
