/**
 * Task gb1 (os1 follow-up 1, lead's decision 12-15): approving a batch is
 * refused when one of its documents doesn't balance as it would post, as
 * requesting it is (VALIDATION_ERROR, the request's words per document),
 * before anything is written. Rejecting it is still allowed.
 *
 * The case: a batch requested before the request-time check (or whose rows
 * were changed outside Pacioli and still pass the integrity check) holds an
 * entry whose stored content doesn't balance. Here the entry's line rows
 * are changed in the database after the request, and the batch item is
 * rewritten as such a batch holds it: the content now, its hash, no posting
 * preview, the batch hash recomputed. Before gb1 the route approved it.
 * The single approval's decide the same (lead's addition): the stored
 * content of one entry, refused at approve, reject still allowed.
 * Synthetic US company.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { approvalContent, contentHashOf, loadProjected } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import {
  AGENT_APPROVAL_BATCH,
  AGENT_APPROVAL_BATCH_ITEM,
  batchHashOf,
  decideBatch,
  getBatchItems,
} from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-batch-decide-unbalanced-01';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `batch-decide-unbalanced-${++seq}`,
    agentId: 'gb1-agent',
    reason: 'batch decide unbalanced test',
    ...input,
  });

const decision = (d: 'approve' | 'reject') => ({
  decision: d,
  approverId: 'Gb1 Approver (sample)',
  approverKind: 'human' as const,
  reason: d === 'approve' ? 'looks right (sample)' : 'no (sample)',
});

/** Decide through the page's route, as the page's buttons do. */
const viaRoute = async (id: string, d: 'approve' | 'reject') =>
  (await handleApprovalsRequest(
    {
      method: 'POST',
      id,
      action: 'decide',
      body: decision(d),
      headers: { authorization: `Bearer ${TOKEN}` },
    } as Any,
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };

const batchRow = async (id: string) => {
  fyo.doc.removeFromCache(AGENT_APPROVAL_BATCH, id);
  return (await fyo.db.get(AGENT_APPROVAL_BATCH, id)) as Any;
};

/** A balanced journal entry draft, 100.00 each side. */
const entry = async (ref: string) =>
  (
    await write('create_draft_journal_entry', {
      date: '2026-03-05',
      entryType: 'Journal Entry',
      referenceNumber: ref,
      lines: [
        { account: 'Cost of Goods Sold', debit: '100.00' },
        { account: 'Cash', credit: '100.00' },
      ],
    })
  ).name as string;

const requestBatch = async (names: string[]) =>
  (
    await write('request_batch_approval', {
      documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
    })
  ).batch.id as string;

/** The entry's credit line now credits `credit` (changed outside Pacioli). */
const unbalance = async (name: string, credit: string) => {
  const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['name', 'credit'],
    filters: { parent: name },
  })) as { name: string; credit: string }[];
  const row = rows.find((r) => Number(r.credit) > 0)!;
  await fyo.db.update('JournalEntryAccount', {
    name: row.name,
    credit: credit,
  } as never);
  fyo.doc.removeFromCache('JournalEntry', name);
};

/**
 * Rewrite the batch's items as a batch requested before the request-time
 * check holds them: each item's content as the draft stands now, its hash,
 * no posting preview; the batch hash to match. Integrity still holds.
 */
const storeAsBefore = async (id: string) => {
  const items = await getBatchItems(fyo, id);
  const hashed = [];
  for (const i of items) {
    const doc = await loadProjected(fyo, i.schemaName, i.name);
    const snapshot = approvalContent(doc, 'submit');
    const contentHash = contentHashOf(snapshot);
    await fyo.db.update(AGENT_APPROVAL_BATCH_ITEM, {
      name: i.id,
      snapshot: JSON.stringify(snapshot),
      contentHash,
      posting: null,
    } as never);
    hashed.push({ schemaName: i.schemaName, name: i.name, contentHash });
  }
  await fyo.db.update(AGENT_APPROVAL_BATCH, {
    name: id,
    batchHash: batchHashOf(hashed),
  } as never);
  fyo.doc.removeFromCache(AGENT_APPROVAL_BATCH, id);
};

/** Task w1216 (gb1 S4-2): every approver-action row, so none is written. */
const actionRows = async () =>
  (
    (await fyo.db.getAllRaw('ApproverAction', {
      fields: ['name'],
      orderBy: 'name',
    })) as { name: string }[]
  ).map((r) => r.name);

const notDecided = async (t: test.Test, id: string, label: string) => {
  const row = await batchRow(id);
  t.deepEqual(
    [row.status, row.approverId ?? null, row.signature ?? null],
    ['pending', null, null],
    `${label}: nothing decided, nothing signed`
  );
};

test('setup: a US company', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Batch Decide Unbalanced Co (sample)',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  t.pass('ready');
});

test('a batch holding an entry that does not balance: approve refused by the route, nothing decided', async (t) => {
  const name = await entry('GB1-ONE');
  const id = await requestBatch([name]);
  await unbalance(name, '90.00');
  await storeAsBefore(id);
  const actionsBefore = await actionRows();

  const r = await viaRoute(id, 'approve');
  t.deepEqual(
    [r.status, r.payload?.code, r.payload?.details?.reason ?? null],
    [400, 'VALIDATION_ERROR', 'UNBALANCED'],
    'refused: 400 VALIDATION_ERROR, reason UNBALANCED'
  );
  t.equal(
    r.payload?.message ?? r.payload?.error,
    `Approval batch ${id} can't be approved: JournalEntry ${name} does not balance as it would post (debit 100.00, credit 90.00). Nothing was approved; reject the batch, and the agent corrects the entry and requests a new batch.`,
    'the words: the entry and its totals, as at request, and the way out'
  );
  t.deepEqual(
    (r.payload?.details?.issues ?? []).map((i: Any) => [
      i.schemaName,
      i.name,
      i.debit,
      i.credit,
    ]),
    [['JournalEntry', name, '100.00', '90.00']],
    'details: the entry, its debit and credit'
  );
  await notDecided(t, id, 'route');

  // The agent-tools function itself refuses it too.
  try {
    await decideBatch(fyo, id, decision('approve'), TOKEN);
    t.fail('decideBatch approved it');
  } catch (e) {
    t.ok(e instanceof AgentToolError, 'decideBatch: an AgentToolError');
    t.deepEqual(
      [(e as AgentToolError).code, (e as AgentToolError).details?.reason],
      ['VALIDATION_ERROR', 'UNBALANCED'],
      'decideBatch: VALIDATION_ERROR, UNBALANCED'
    );
  }
  await notDecided(t, id, 'decideBatch');
  t.deepEqual(
    await actionRows(),
    actionsBefore,
    'no approver-action row written (route and decideBatch)'
  );

  // An owner can always say no.
  const no = await viaRoute(id, 'reject');
  t.equal(no.status, 200, 'reject: 200');
  t.equal((await batchRow(id)).status, 'rejected', 'reject: rejected');
  t.end();
});

test('two entries, one unbalanced: only that one is named', async (t) => {
  const good = await entry('GB1-GOOD');
  const bad = await entry('GB1-BAD');
  const id = await requestBatch([good, bad]);
  await unbalance(bad, '75.50');
  await storeAsBefore(id);

  const r = await viaRoute(id, 'approve');
  t.equal(r.status, 400, '400');
  t.ok(
    String(r.payload?.message ?? r.payload?.error).includes(
      `1 of 2 documents cannot be posted: JournalEntry ${bad} does not balance as it would post (debit 100.00, credit 75.50)`
    ),
    'names the unbalanced entry, 1 of 2'
  );
  t.notOk(
    String(r.payload?.message ?? r.payload?.error).includes(good),
    'not the balanced one'
  );
  await notDecided(t, id, 'two entries');
  t.end();
});

test('integrity first: an unbalanced batch changed outside Pacioli still says APPROVAL_INVALID', async (t) => {
  const name = await entry('GB1-BOTH');
  const id = await requestBatch([name]);
  await unbalance(name, '80.00');
  await storeAsBefore(id);
  await fyo.db.update(AGENT_APPROVAL_BATCH, {
    name: id,
    batchHash: '0'.repeat(64),
  } as never);
  fyo.doc.removeFromCache(AGENT_APPROVAL_BATCH, id);
  const r = await viaRoute(id, 'approve');
  t.deepEqual(
    [r.status, r.payload?.code],
    [403, 'APPROVAL_INVALID'],
    'APPROVAL_INVALID, as before'
  );
  await notDecided(t, id, 'integrity');
  t.end();
});

test('a balanced batch approves as before, also stored as before the check', async (t) => {
  const a = await entry('GB1-OK-A');
  const ida = await requestBatch([a]);
  const ra = await viaRoute(ida, 'approve');
  t.equal(ra.status, 200, 'as requested: 200');
  t.equal((await batchRow(ida)).status, 'approved', 'as requested: approved');

  const b = await entry('GB1-OK-B');
  const idb = await requestBatch([b]);
  await storeAsBefore(idb);
  const rb = await viaRoute(idb, 'approve');
  t.equal(rb.status, 200, 'stored as before the check: 200');
  t.equal(
    (await batchRow(idb)).status,
    'approved',
    'stored as before the check: approved'
  );
  t.end();
});

/** A single approval of `name`, stored as before the request-time check. */
const singleAsBefore = async (name: string, credit: string | null) => {
  const id = (
    await write('request_approval', { schemaName: 'JournalEntry', name })
  ).approval.id as string;
  if (credit !== null) await unbalance(name, credit);
  const snapshot = approvalContent(
    await loadProjected(fyo, 'JournalEntry', name),
    'submit'
  );
  await fyo.db.update('AgentApproval', {
    name: id,
    snapshot: JSON.stringify(snapshot),
    contentHash: contentHashOf(snapshot),
    posting: null,
  } as never);
  fyo.doc.removeFromCache('AgentApproval', id);
  return id;
};
const singleRow = async (id: string) => {
  fyo.doc.removeFromCache('AgentApproval', id);
  return (await fyo.db.get('AgentApproval', id)) as Any;
};

test('a single approval of an entry that does not balance: approve refused, nothing decided; reject works', async (t) => {
  const name = await entry('GB1-SINGLE');
  const id = await singleAsBefore(name, '90.00');
  const actionsBefore = await actionRows();

  const r = await viaRoute(id, 'approve');
  t.deepEqual(
    [r.status, r.payload?.code, r.payload?.details?.reason ?? null],
    [400, 'VALIDATION_ERROR', 'UNBALANCED'],
    'refused: 400 VALIDATION_ERROR, reason UNBALANCED'
  );
  t.equal(
    r.payload?.message ?? r.payload?.error,
    `Approval ${id} can't be approved: JournalEntry ${name} does not balance as it would post (debit 100.00, credit 90.00). Nothing was approved; reject it, and the agent corrects the entry and requests a new approval.`,
    'the words: the entry and its totals, and the way out'
  );
  const row = await singleRow(id);
  t.deepEqual(
    [row.status, row.approverId ?? null, row.signature ?? null],
    ['pending', null, null],
    'nothing decided, nothing signed'
  );
  t.deepEqual(
    await actionRows(),
    actionsBefore,
    'no approver-action row written'
  );

  const no = await viaRoute(id, 'reject');
  t.equal(no.status, 200, 'reject: 200');
  t.equal((await singleRow(id)).status, 'rejected', 'reject: rejected');
  t.end();
});

test('a single approval of a balanced entry, stored as before the check, approves as before', async (t) => {
  const name = await entry('GB1-SINGLE-OK');
  const id = await singleAsBefore(name, null);
  const r = await viaRoute(id, 'approve');
  t.equal(r.status, 200, '200');
  t.equal((await singleRow(id)).status, 'approved', 'approved');
  t.end();
});

test('unbalanced and changed since: the imbalance is said first, before stale', async (t) => {
  const name = await entry('GB1-STALE');
  const id = await requestBatch([name]);
  await unbalance(name, '90.00');
  await storeAsBefore(id);
  await unbalance(name, '95.00');
  const r = await viaRoute(id, 'approve');
  t.deepEqual(
    [r.status, r.payload?.code, r.payload?.details?.reason ?? null],
    [400, 'VALIDATION_ERROR', 'UNBALANCED'],
    'batch: UNBALANCED, not APPROVAL_STALE'
  );
  t.ok(
    String(r.payload?.message ?? r.payload?.error).includes(
      '(debit 100.00, credit 90.00)'
    ),
    'batch: the totals as requested'
  );
  await notDecided(t, id, 'batch, changed since');

  const single = await entry('GB1-STALE-SINGLE');
  const sid = await singleAsBefore(single, '90.00');
  await unbalance(single, '95.00');
  const rs = await viaRoute(sid, 'approve');
  t.deepEqual(
    [rs.status, rs.payload?.code, rs.payload?.details?.reason ?? null],
    [400, 'VALIDATION_ERROR', 'UNBALANCED'],
    'single: UNBALANCED, not APPROVAL_STALE'
  );
  t.equal(
    (await singleRow(sid)).status,
    'pending',
    'single, changed since: nothing decided'
  );
  t.end();
});

test('cleanup: the approver token as before; the company closed', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
});
