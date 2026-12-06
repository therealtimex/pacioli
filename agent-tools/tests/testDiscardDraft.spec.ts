/**
 * discard_draft (Spike 06 WP8.2): a draft that no open approval covers can
 * be deleted, and the action log keeps what it was; nothing else can.
 */
import { DatabaseManager } from 'backend/database/manager';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-discard-0123456789';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const who = { agentId: 'discard-agent', reason: 'discard test' };
let seq = 0;
const k = (label: string) => `discard-${label}-${++seq}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}

async function fails(
  tool: string,
  input: Record<string, unknown>
): Promise<Any> {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}

async function decide(id: string, decision: 'approve' | 'reject') {
  const out = await handleApprovalsRequest(
    {
      method: 'POST',
      id,
      action: 'decide',
      body: {
        decision,
        approverId: 'human-1',
        approverKind: 'human',
        reason: `${decision} in test`,
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
}

let expense = '';
async function draftJE(date: string, amount: string, remark: string) {
  if (!expense) {
    const leaf = (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      limit: 1,
    })) as { name: string }[];
    expense = leaf[0].name;
  }
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date,
    userRemark: remark,
    accounts: [
      { account: expense, debit: fyo.pesa(amount), credit: fyo.pesa(0) },
      { account: 'Cash', debit: fyo.pesa(0), credit: fyo.pesa(amount) },
    ],
  });
  await je.sync();
  return je.name as string;
}

const discard = (name: string, schemaName = 'JournalEntry', key = k('d')) => ({
  idempotencyKey: key,
  ...who,
  schemaName,
  name,
});
const exists = (name: string, schemaName = 'JournalEntry') =>
  fyo.db.exists(schemaName, name);
const ledgerCount = () => fyo.db.count('AccountingLedgerEntry');

test('discard_draft: a free draft is deleted, and the log keeps what it was', async (t) => {
  const ledgerBefore = await ledgerCount();
  const name = await draftJE('2026-05-01', '12.34', 'wrong one');
  const key = k('d');
  const out = await run('discard_draft', discard(name, 'JournalEntry', key));
  t.deepEqual(out.discarded, { schemaName: 'JournalEntry', name }, 'names it');
  t.ok(/^[0-9a-f]{64}$/.test(out.contentHash), 'its content hash');
  t.ok(/^[0-9a-f]{64}$/.test(out.sourceHash), 'its stored rows hash');
  t.equal(
    out.snapshot.userRemark,
    'wrong one',
    'its content, as an approval shows it'
  );
  t.equal(out.snapshot.accounts.length, 2);
  t.notOk(await exists(name), 'the draft is gone');
  t.equal(
    await fyo.db.count('JournalEntryAccount', { filters: { parent: name } }),
    0,
    'with its lines'
  );
  t.equal(await ledgerCount(), ledgerBefore, 'no ledger row');
  const events = () =>
    fyo.db.getAllRaw('AuditRecord', {
      fields: ['name', 'after'],
      filters: {
        kind: 'NumberSeriesDiscarded',
        targetType: 'JournalEntry',
        targetName: name,
      },
    });
  t.equal((await events()).length, 1, '#81: one durable discard event');

  const call = await fyo.db.get('AgentToolCall', key);
  t.equal(call.status, 'completed');
  t.deepEqual(
    [call.referenceType, call.referenceName],
    ['JournalEntry', name],
    'the call names the document'
  );
  t.equal(
    JSON.parse(call.response as string).contentHash,
    out.contentHash,
    'the action log keeps the content hash'
  );

  const replay = await invokeAgentTool(
    fyo,
    'discard_draft',
    discard(name, 'JournalEntry', key)
  );
  t.deepEqual(
    [(replay as Any).idempotency?.replayed, (replay.result as Any).contentHash],
    [true, out.contentHash],
    'the same key replays the result'
  );
  const again = await fails('discard_draft', discard(name));
  t.equal(
    (await events()).length,
    1,
    '#81: replay and another key add no events'
  );
  t.deepEqual(
    [again.code, again.details?.field],
    ['NOT_FOUND', 'name'],
    'a new key: not found'
  );
});

test('discard_draft: an interrupted call answers from its checkpoint', async (t) => {
  const name = await draftJE('2026-05-02', '5.00', 'interrupted');
  const key = k('d');
  const out = await run('discard_draft', discard(name, 'JournalEntry', key));
  // As if the process stopped after the delete, before the call completed.
  await fyo.db.update('AgentToolCall', {
    name: key,
    status: 'pending',
    bootId: 'an-earlier-boot',
    response: JSON.stringify({ checkpoint: out }),
  });
  const resumed = await run(
    'discard_draft',
    discard(name, 'JournalEntry', key)
  );
  t.deepEqual(resumed, out, 'the resumed call gives the saved result');
  t.equal((await fyo.db.get('AgentToolCall', key)).status, 'completed');
});

test('discard_draft: a posted or cancelled document is refused', async (t) => {
  const name = await draftJE('2026-05-03', '7.00', 'posted');
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'JournalEntry',
    name,
  });
  await decide(req.approval.id, 'approve');
  await run('submit_document', {
    idempotencyKey: k('s'),
    ...who,
    schemaName: 'JournalEntry',
    name,
  });
  const posted = await fails('discard_draft', discard(name));
  t.deepEqual(
    [posted.code, posted.details?.draftCode, posted.details?.field],
    ['CONFLICT', 'DRAFT_SUBMITTED', 'name'],
    'posted: DRAFT_SUBMITTED'
  );

  const creq = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'JournalEntry',
    name,
    action: 'cancel',
  });
  await decide(creq.approval.id, 'approve');
  await run('cancel_document', {
    idempotencyKey: k('c'),
    ...who,
    schemaName: 'JournalEntry',
    name,
  });
  const cancelled = await fails('discard_draft', discard(name));
  t.deepEqual(
    [cancelled.code, cancelled.details?.draftCode],
    ['CONFLICT', 'DRAFT_CANCELLED'],
    'cancelled: DRAFT_CANCELLED'
  );
  t.ok(await exists(name), 'both kept');
});

test('discard_draft: an open single approval stops it; a rejected one does not', async (t) => {
  const name = await draftJE('2026-05-04', '8.00', 'single');
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'JournalEntry',
    name,
  });
  const id = req.approval.id as string;
  const pending = await fails('discard_draft', discard(name));
  t.deepEqual(
    [pending.code, pending.details?.draftCode, pending.details?.approvals],
    [
      'CONFLICT',
      'DRAFT_IN_APPROVAL',
      [{ id, action: 'submit', status: 'pending' }],
    ],
    'pending: refused, naming the approval'
  );
  t.ok(pending.message.includes(id));

  await decide(id, 'approve');
  const approved = await fails('discard_draft', discard(name));
  t.deepEqual(
    [approved.details?.draftCode, approved.details?.approvals[0].status],
    ['DRAFT_IN_APPROVAL', 'approved'],
    'approved and not used: refused'
  );
  t.ok(await exists(name));

  const other = await draftJE('2026-05-05', '9.00', 'rejected single');
  const req2 = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'JournalEntry',
    name: other,
  });
  await decide(req2.approval.id, 'reject');
  const out = await run('discard_draft', discard(other));
  t.equal(out.discarded.name, other, 'rejected: discarded');
  t.notOk(await exists(other));
});

test('discard_draft: a pending or approved batch stops it; a rejected one does not', async (t) => {
  const a = await draftJE('2026-05-06', '10.00', 'batch a');
  const b = await draftJE('2026-05-07', '11.00', 'batch b');
  const docs = [a, b].map((name) => ({ schemaName: 'JournalEntry', name }));
  const pendingBatch = await run('request_batch_approval', {
    idempotencyKey: k('rb'),
    ...who,
    documents: docs,
  });
  const pid = pendingBatch.batch.id as string;
  const pending = await fails('discard_draft', discard(a));
  t.deepEqual(
    [
      pending.details?.draftCode,
      pending.details?.batches.map((x: Any) => [x.id, x.status]),
    ],
    ['DRAFT_IN_APPROVAL', [[pid, 'pending']]],
    'pending batch: refused, naming it'
  );

  await decide(pid, 'approve');
  const approved = await fails('discard_draft', discard(b));
  t.deepEqual(
    [
      approved.details?.draftCode,
      approved.details?.batches.map((x: Any) => [x.id, x.status]),
    ],
    ['DRAFT_IN_APPROVAL', [[pid, 'approved']]],
    'approved, not yet posted: refused (the decision was to post it)'
  );
  // Lead's discard rule: the message says when it can be (lapse.ts).
  t.ok(
    approved.message.includes(
      'can be discarded only once a submit under it was refused'
    ),
    approved.message
  );
  const posted = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: pid,
  });
  t.equal(posted.posted, 2, 'the batch still posts both');

  // The RTA case: drafts held in a rejected batch.
  const c = await draftJE('2026-05-08', '12.00', 'rejected batch c');
  const d = await draftJE('2026-05-09', '13.00', 'rejected batch d');
  const rb = await run('request_batch_approval', {
    idempotencyKey: k('rb'),
    ...who,
    documents: [c, d].map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  await decide(rb.batch.id, 'reject');
  for (const name of [c, d]) {
    const out = await run('discard_draft', discard(name));
    t.equal(out.discarded.name, name, `${name} in a rejected batch: discarded`);
  }
  const shown = await run('get_batch_approval', { id: rb.batch.id });
  t.deepEqual(
    [shown.status, shown.integrity.ok, shown.summary.documents],
    ['rejected', true, 2],
    'the rejected batch still verifies and shows its stored summary'
  );
});

test('discard_draft: an invoice draft goes with its lines', async (t) => {
  await run('create_party', {
    idempotencyKey: k('p'),
    ...who,
    name: 'Discard Customer',
    role: 'Customer',
  });
  await run('create_item', {
    idempotencyKey: k('i'),
    ...who,
    name: 'Discard Widget',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: 'GST-18',
    rate: '100',
  });
  const inv = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party: 'Discard Customer',
    date: '2026-05-10',
    items: [
      { item: 'Discard Widget', quantity: 2, rate: '100', tax: 'GST-18' },
    ],
  });
  const out = await run('discard_draft', discard(inv.name, 'SalesInvoice'));
  t.equal(
    out.contentHash,
    inv.contentHash,
    'the hash is the one the draft reported'
  );
  t.notOk(await exists(inv.name, 'SalesInvoice'), 'gone');
  t.equal(
    await fyo.db.count('SalesInvoiceItem', { filters: { parent: inv.name } }),
    0,
    'with its lines'
  );
});

/** A bank line (one per call, 7.00 out) and the draft made from it. */
let bankSeq = 0;
async function bankLineDraft() {
  const [bank] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  const day = String(20 + ++bankSeq).padStart(2, '0');
  await run('import_bank_statement', {
    idempotencyKey: k('imp'),
    ...who,
    account: bank.name,
    content: `Date,Description,Reference,Amount\r\n2026-05-${day},Bank charges ${bankSeq},FEE-${bankSeq},-7.00`,
    mapping: {
      date: 'Date',
      description: 'Description',
      reference: 'Reference',
      amount: 'Amount',
    },
  });
  const [line] = (await fyo.db.getAllRaw('BankStatementLine', {
    fields: ['name'],
    filters: { status: 'Unreconciled' },
  })) as { name: string }[];
  await run('create_draft_from_bank_line', {
    idempotencyKey: k('fl'),
    ...who,
    line: line.name,
    type: 'JournalEntry',
    account: expense,
  });
  const name = (await fyo.db.get('BankStatementLine', line.name))
    .journalEntry as string;
  return { line: line.name, name, bank: bank.name };
}
const lineState = async (line: string) => {
  const row = await fyo.db.get('BankStatementLine', line);
  return [row.status, row.journalEntry ?? null, row.payment ?? null];
};

test('discard_draft: a draft made from a bank line releases the line (core r3)', async (t) => {
  const { line, name, bank } = await bankLineDraft();
  t.deepEqual(
    await lineState(line),
    ['Drafted', name, null],
    'the line points to its draft'
  );

  const key = k('d');
  const out = await run('discard_draft', discard(name, 'JournalEntry', key));
  t.deepEqual(
    out.releasedBankLine,
    {
      name: line,
      previousStatus: 'Drafted',
      previousLink: { schemaName: 'JournalEntry', name },
    },
    'the result names the line released and its previous link'
  );
  t.notOk(await exists(name), 'the draft is gone');
  t.deepEqual(
    await lineState(line),
    ['Unreconciled', null, null],
    'the line is Unreconciled, with no link'
  );
  t.deepEqual(
    JSON.parse((await fyo.db.get('AgentToolCall', key)).response as string)
      .releasedBankLine.name,
    line,
    'the action log keeps it (core writes no audit record)'
  );

  const open = (await run('list_unreconciled_bank_lines', {
    account: bank,
  })) as Any;
  t.ok(
    open.lines.some((l: Any) => l.name === line && l.status === 'Unreconciled'),
    'it is listed as unreconciled again'
  );
  const matches = (await run('suggest_matches', { line })) as Any;
  t.deepEqual(
    [matches.line.name, matches.line.status, Array.isArray(matches.candidates)],
    [line, 'Unreconciled', true],
    'suggest_matches takes it again, as an unreconciled line'
  );
  await run('create_draft_from_bank_line', {
    idempotencyKey: k('fl'),
    ...who,
    line,
    type: 'JournalEntry',
    account: expense,
  });
  const again = (await lineState(line)) as string[];
  t.ok(
    again[0] === 'Drafted' && again[1] && again[1] !== name,
    'and can be drafted again, to a new entry'
  );
});

test('discard_draft: a failed delete leaves the bank line Drafted', async (t) => {
  const { line, name } = await bankLineDraft();
  const key = k('d');
  const original = fyo.db.delete.bind(fyo.db);
  fyo.db.delete = async (schemaName: string, docName: string) => {
    if (docName === name) throw new Error('simulated: the delete fails');
    return original(schemaName, docName);
  };
  let e: Any;
  try {
    e = await fails('discard_draft', discard(name, 'JournalEntry', key));
  } finally {
    fyo.db.delete = original;
  }
  t.deepEqual(
    [e.code, e.details?.draftCode, e.details?.cause],
    ['EXECUTION_ERROR', 'DISCARD_FAILED', 'simulated: the delete fails'],
    'refused, with the cause'
  );
  t.ok(await exists(name), 'the draft stays');
  t.equal(
    await fyo.db.count('AuditRecord', {
      filters: { kind: 'NumberSeriesDiscarded', targetName: name },
    }),
    0,
    '#81: a refused delete rolls back its series event'
  );
  t.deepEqual(
    await lineState(line),
    ['Drafted', name, null],
    'the release was rolled back with the delete'
  );
  const call = await fyo.db.get('AgentToolCall', key);
  t.deepEqual(
    [call.status, call.response ?? null],
    ['failed', null],
    'and the call keeps no checkpoint'
  );
});

test('discard_draft: any other bank-line link still refuses (DRAFT_LINKED)', async (t) => {
  const { line, name } = await bankLineDraft();
  // A line that points to the draft but is not Drafted (as if reconciled).
  await fyo.db.update('BankStatementLine', {
    name: line,
    status: 'Reconciled',
  });
  const e = await fails('discard_draft', discard(name));
  t.deepEqual(
    [e.code, e.details?.draftCode, e.details?.bankLines],
    ['CONFLICT', 'DRAFT_LINKED', [{ name: line, status: 'Reconciled' }]],
    'a Reconciled line: refused, naming it'
  );
  t.ok(await exists(name), 'the draft stays');
  t.deepEqual(
    await lineState(line),
    ['Reconciled', name, null],
    'the line is untouched'
  );
});

test('discard_draft: the checkpoint is written before the delete, and cleared if the delete fails', async (t) => {
  const name = await draftJE('2026-05-12', '3.00', 'delete fails once');
  const key = k('d');
  const original = fyo.db.delete.bind(fyo.db);
  let stored: Any = null;
  fyo.db.delete = async (schemaName: string, docName: string) => {
    if (docName === name) {
      stored = JSON.parse(
        (await fyo.db.get('AgentToolCall', key)).response as string
      );
      throw new Error('simulated: FOREIGN KEY constraint failed');
    }
    return original(schemaName, docName);
  };
  let e: Any;
  try {
    e = await fails('discard_draft', discard(name, 'JournalEntry', key));
  } finally {
    fyo.db.delete = original;
  }
  t.deepEqual(
    [
      stored?.checkpoint?.discarded,
      /^[0-9a-f]{64}$/.test(stored?.checkpoint?.contentHash ?? ''),
      stored?.checkpoint?.snapshot?.userRemark,
    ],
    [{ schemaName: 'JournalEntry', name }, true, 'delete fails once'],
    'at the delete, the call already holds the hash and the snapshot'
  );
  t.deepEqual(
    [e.code, e.details?.draftCode],
    ['CONFLICT', 'DRAFT_LINKED'],
    'a failed delete: DRAFT_LINKED, not a 500'
  );
  t.ok(await exists(name), 'the draft stays');
  const call = await fyo.db.get('AgentToolCall', key);
  t.deepEqual(
    [call.status, call.response ?? null],
    ['failed', null],
    'and the checkpoint is cleared'
  );

  const retried = await run(
    'discard_draft',
    discard(name, 'JournalEntry', key)
  );
  t.equal(
    retried.discarded.name,
    name,
    'a retry with the same key then discards it'
  );
  t.notOk(await exists(name));
});

/** This file's database manager, to run SQL the models cannot (a trigger). */
async function knexOf(): Promise<Any> {
  const proto = DatabaseManager.prototype;
  const call = proto.call;
  let manager: Any;
  proto.call = function (this: Any, ...args: Any[]) {
    manager = this;
    return (call as Any).apply(this, args);
  };
  try {
    await fyo.db.exists('JournalEntry', 'none');
  } finally {
    proto.call = call;
  }
  return manager.db.knex;
}

test('discard_draft: the database refusing the delete for another reason is DISCARD_FAILED', async (t) => {
  // The verifier's r14 probe: a trigger aborts the delete itself.
  const knex = await knexOf();
  const { line, name } = await bankLineDraft();
  await knex.raw(
    `CREATE TRIGGER zz_block_discard BEFORE DELETE ON JournalEntry
     WHEN old.name = '${name}'
     BEGIN SELECT RAISE(ABORT, 'discard blocked by a test trigger'); END`
  );
  const key = k('d');
  let e: Any;
  try {
    e = await fails('discard_draft', discard(name, 'JournalEntry', key));
  } finally {
    await knex.raw('DROP TRIGGER zz_block_discard');
  }
  t.deepEqual(
    [e.code, e.details?.draftCode, e.details?.cause, e.details?.causeCode],
    [
      'EXECUTION_ERROR',
      'DISCARD_FAILED',
      'discard blocked by a test trigger',
      'SQLITE_CONSTRAINT_TRIGGER',
    ],
    "not DRAFT_LINKED: nothing links to it; the database's message is given"
  );
  t.notOk(
    /delete from|JournalEntry`/i.test(JSON.stringify([e.message, e.details])),
    'without the SQL statement'
  );
  t.ok(await exists(name), 'the draft stays');
  t.deepEqual(
    await lineState(line),
    ['Drafted', name, null],
    'the bank line stays Drafted and linked'
  );
  const call = await fyo.db.get('AgentToolCall', key);
  t.deepEqual(
    [call.status, call.response ?? null],
    ['failed', null],
    'the call keeps no checkpoint'
  );
  const retried = await run(
    'discard_draft',
    discard(name, 'JournalEntry', key)
  );
  t.deepEqual(
    [retried.discarded.name, retried.releasedBankLine?.name],
    [name, line],
    'with the trigger gone, a retry with the same key discards and releases'
  );
});

test('#81: a refused series event leaves the draft and its bank line intact', async (t) => {
  const knex = await knexOf();
  const { line, name } = await bankLineDraft();
  const key = k('event-refusal');
  await knex.raw(`CREATE TRIGGER zz_block_series_event BEFORE INSERT ON AuditRecord
    WHEN new.kind = 'NumberSeriesDiscarded'
    BEGIN SELECT RAISE(ABORT, 'series event refused'); END`);
  let error: Any;
  try {
    error = await fails('discard_draft', discard(name, 'JournalEntry', key));
  } finally {
    await knex.raw('DROP TRIGGER zz_block_series_event');
  }
  t.equal(error.details?.draftCode, 'DISCARD_FAILED');
  t.ok(await exists(name), 'draft stays when no event can be kept');
  t.deepEqual(
    await lineState(line),
    ['Drafted', name, null],
    'bank link rolls back too'
  );
  await run('discard_draft', discard(name, 'JournalEntry', key));
  t.equal(
    await fyo.db.count('AuditRecord', {
      filters: { kind: 'NumberSeriesDiscarded', targetName: name },
    }),
    1,
    'retry records exactly one event'
  );
});

test('discard_draft: a foreign key the database finds at the delete is DRAFT_LINKED', async (t) => {
  const knex = await knexOf();
  const name = await draftJE('2026-05-13', '4.00', 'a foreign key');
  await knex.raw(
    'CREATE TABLE zz_points_to_je (je TEXT REFERENCES JournalEntry(name))'
  );
  await knex.raw('INSERT INTO zz_points_to_je (je) VALUES (?)', [name]);
  const key = k('d');
  let e: Any;
  try {
    e = await fails('discard_draft', discard(name, 'JournalEntry', key));
  } finally {
    await knex.raw('DROP TABLE zz_points_to_je');
  }
  t.deepEqual(
    [e.code, e.details?.draftCode, e.details?.causeCode],
    ['CONFLICT', 'DRAFT_LINKED', 'SQLITE_CONSTRAINT_FOREIGNKEY'],
    'refused as linked'
  );
  t.notOk(
    /delete from|JournalEntry`/i.test(JSON.stringify([e.message, e.details])),
    'without the SQL statement'
  );
  t.ok(await exists(name), 'the draft stays');
  const call = await fyo.db.get('AgentToolCall', key);
  t.deepEqual(
    [call.status, call.response ?? null],
    ['failed', null],
    'the call keeps no checkpoint'
  );
});

test('discard_draft: input is checked', async (t) => {
  const name = await draftJE('2026-05-11', '1.00', 'input');
  const noKey = await fails('discard_draft', {
    ...who,
    schemaName: 'JournalEntry',
    name,
  });
  t.equal(noKey.code, 'VALIDATION_ERROR', 'an idempotency key is required');
  const noReason = await fails('discard_draft', {
    idempotencyKey: k('d'),
    agentId: 'a',
    schemaName: 'JournalEntry',
    name,
  });
  t.equal(noReason.code, 'VALIDATION_ERROR', 'a reason is required');
  const item = await fails('discard_draft', discard('Discard Widget', 'Item'));
  t.deepEqual(
    [item.code, item.details?.field],
    ['VALIDATION_ERROR', 'schemaName'],
    'posting types only'
  );
  t.ok(await exists(name), 'nothing deleted');
});

closeTestFyo(fyo, __filename);
