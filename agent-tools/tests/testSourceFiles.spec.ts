/**
 * Shape 4 (#36): the source files a posting document was recorded from
 * (`sourceFiles`, models/sourceFiles.ts) are part of the content an
 * approval signs, on invoices, journal entries and payments.
 *
 * tests/fixtures/approval-content-v3/approval-content-v3.books.db was made
 * at master 1d7ef9b6 (shape 3; see its generate.ts): a journal entry and
 * an invoice approved, a payment approved, a journal entry in a pending
 * batch, a cancel approval. Hashes pinned in hashes-at-1d7ef9b6.tsv.
 *
 * - Read now, each has `sourceFiles: []`; in its stored shape it hashes as
 *   at 1d7ef9b6, and every one verifies and posts (the cancel is carried
 *   out).
 * - A file added, removed or replaced on a draft after approval makes it
 *   stale: a journal entry, a payment, and an invoice in a batch.
 * - A posted document cannot gain or lose files (SOURCE_FILES_POSTED).
 * - The rows are signed sorted by sha256, so their order does not matter.
 *
 * All names and figures are made up (shared rule 9).
 */
import { DatabaseManager } from 'backend/database/manager';
import fs from 'fs';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { registerPostingGate } from 'models/posting/gate';
import {
  contentHashOf,
  moneyString,
  postingContent,
  postingContentHash,
  postingContentInShapeOf,
} from 'models/posting/postingContent';
import os from 'os';
import path from 'path';
import { initializeInstance } from 'setup/initialization';
import test from 'tape';
import { contentMatches, decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const DIR = path.join(__dirname, '../../tests/fixtures/approval-content-v3');
const APPROVER_TOKEN = 'fixture-approver-token-acv3-0123456789';
const PINNED = fs
  .readFileSync(path.join(DIR, 'hashes-at-1d7ef9b6.tsv'), 'utf8')
  .trim()
  .split('\n')
  .map((l) => l.split('\t') as [string, string, string]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let fyo: Fyo;
const who = { agentId: 'acv3-agent', reason: 'source files test' };
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, { idempotencyKey: `acv3-test-${tool}-${++seq}`, ...who, ...input });
const approve = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const load = (schemaName: string, name: string) =>
  fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true });
async function refusal(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    return e instanceof AgentToolError
      ? e.code
      : (e as { code?: string }).code ?? String(e);
  }
  return 'accepted';
}
async function approved(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(fyo, req.approval.id, approve, APPROVER_TOKEN);
  return req.approval;
}
const file = (n: number) => ({
  sha256: String(n).repeat(64).slice(0, 64),
  fileName: `scan-${n}.pdf`,
  mediaType: 'application/pdf',
  bytes: 1000 + n,
});
/** Sets a draft's source files through the model (as attach_source will). */
async function setFiles(schemaName: string, name: string, files: Any[]) {
  const doc = await load(schemaName, name);
  // Doc.set on a table appends; rows are removed one by one.
  while (((doc.sourceFiles as Any[]) ?? []).length) {
    await doc.remove('sourceFiles', 0);
  }
  for (const f of files) await doc.append('sourceFiles', f);
  await doc.sync();
  return doc;
}

test('setup: open a copy of the file made at 1d7ef9b6', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-acv3-'));
  const dbPath = path.join(dir, 'acv3.books.db');
  fs.copyFileSync(path.join(DIR, 'approval-content-v3.books.db'), dbPath);
  fyo = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  fyo.store.appVersion = '0.37.0';
  registerPostingGate(fyo, approvalsPostingGate);
  await initializeInstance(dbPath, false, '', fyo);
  t.equal(PINNED.length, 5, 'five documents pinned');
});

test('shape 4 now; in the stored shape, the hash of 1d7ef9b6', async (t) => {
  const snapshots: Record<string, Any> = {};
  for (const r of (await fyo.db.getAllRaw('AgentApproval', {
    fields: ['referenceName', 'snapshot', 'action'],
  })) as Any[]) {
    snapshots[`${r.referenceName}:${r.action}`] = JSON.parse(r.snapshot);
  }
  for (const r of (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
    fields: ['referenceName', 'snapshot'],
  })) as Any[]) {
    snapshots[`${r.referenceName}:submit`] = JSON.parse(r.snapshot);
  }
  for (const [schemaName, name, pinned] of PINNED) {
    const doc = await load(schemaName, name);
    const content = postingContent(doc);
    t.deepEqual(content.sourceFiles, [], `${name}: sourceFiles [] now`);
    t.notEqual(postingContentHash(doc), pinned, `${name}: the hash changed`);
    const snap = snapshots[`${name}:submit`] ?? snapshots[`${name}:cancel`]?.document;
    t.ok(snap && !('sourceFiles' in snap), `${name}: the stored snapshot is shape 3`);
    t.equal(
      contentHashOf(postingContentInShapeOf(content, snap)!),
      pinned,
      `${name}: in its stored shape, the hash of 1d7ef9b6`
    );
  }
});

test('#81: discarding a draft preserves an old posted and an old approved document', async (t) => {
  const before = await Promise.all([
    load('SalesInvoice', 'SINV-1003'),
    load('JournalEntry', 'JV-1001'),
  ]);
  t.deepEqual(
    before.map((d) => Boolean(d.submitted)),
    [true, false]
  );
  const hashes = before.map(postingContentHash);
  const approval = await read('get_approval', { id: 'APR-0001' });
  t.equal(approval.effectiveStatus, 'approved', 'old approval opens current');
  const names = await fyo.db.getAllRaw('JournalEntry', { fields: ['name'] });
  const draft = await write('create_draft_journal_entry', {
    date: '2026-10-15',
    lines: (before[1].accounts as Any[]).map((r) => ({
      account: r.account,
      debit: moneyString(r.debit),
      credit: moneyString(r.credit),
    })),
  });
  await write('discard_draft', {
    schemaName: 'JournalEntry',
    name: draft.name,
  });
  await read('get_number_series_history', {
    schemaName: 'JournalEntry',
    prefix: 'JV-',
    from: '2026-10-01',
    to: '2026-10-31',
  });
  const after = await Promise.all([
    load('SalesInvoice', 'SINV-1003'),
    load('JournalEntry', 'JV-1001'),
  ]);
  t.deepEqual(
    after.map(postingContentHash),
    hashes,
    'existing posted and approved content hashes are unchanged'
  );
  t.deepEqual(
    await fyo.db.getAllRaw('JournalEntry', { fields: ['name'] }),
    names,
    'old names were never rewritten'
  );
  const checked = await read('get_approval', { id: 'APR-0001' });
  t.deepEqual(
    [checked.contentHash, checked.effectiveStatus],
    [approval.contentHash, 'approved'],
    'the old signed approval remains current'
  );
});

test('approvals requested in shape 3 still verify and post', async (t) => {
  const posted = async (schemaName: string, name: string) =>
    (await write('submit_document', { schemaName, name })).status ?? 'posted';
  t.ok(await posted('JournalEntry', 'JV-1001'), 'JV-1001 posts on its approval');
  t.ok(await posted('SalesInvoice', 'SINV-1001'), 'SINV-1001 posts on its approval');
  t.ok(await posted('Payment', 'PAY-1001'), 'PAY-1001 posts on its approval');
  await decideBatch(fyo, 'APB-0001', approve, APPROVER_TOKEN);
  const batch = await write('submit_batch', { batchId: 'APB-0001' });
  t.equal(batch.posted, 1, 'the batch (JV-1002) posts');
  const cancel = await write('cancel_document', { schemaName: 'SalesInvoice', name: 'SINV-1003' });
  t.equal(cancel.status, 'Cancelled', 'the shape-3 cancel approval is carried out');
  for (const [schemaName, name] of [
    ['JournalEntry', 'JV-1001'],
    ['SalesInvoice', 'SINV-1001'],
    ['Payment', 'PAY-1001'],
  ]) {
    t.equal(await fyo.getValue(schemaName, name, 'submitted'), true, `${name}: submitted`);
  }
});

test('a journal entry: a file replaced after approval makes it stale', async (t) => {
  const je = await write('create_draft_journal_entry', {
    date: '2026-10-20',
    referenceNumber: 'SRC-1',
    lines: [
      { account: 'Office Rent', debit: '50.00' },
      { account: 'Cash', credit: '50.00' },
    ],
  });
  await setFiles('JournalEntry', je.name, [file(7), file(3)]);
  const first = await approved('JournalEntry', je.name);
  t.deepEqual(
    (first.snapshot.sourceFiles as Any[]).map((f) => f.fileName),
    ['scan-3.pdf', 'scan-7.pdf'],
    'the approval signs both files, sorted by sha256'
  );
  // The same files appended in the other order: the same content.
  await setFiles('JournalEntry', je.name, [file(3), file(7)]);
  t.ok(
    contentMatches(first, postingContent(await load('JournalEntry', je.name))),
    'the order of the rows does not matter'
  );
  // One file replaced by another.
  await setFiles('JournalEntry', je.name, [file(3), file(8)]);
  t.equal(
    await refusal(() => write('submit_document', { schemaName: 'JournalEntry', name: je.name })),
    'APPROVAL_STALE',
    'a file replaced after approval: stale'
  );
  await approved('JournalEntry', je.name);
  await write('submit_document', { schemaName: 'JournalEntry', name: je.name });
  t.equal(await fyo.getValue('JournalEntry', je.name, 'submitted'), true, 'approved again: posts');

  // Posted: no file may be added or removed.
  const add = await refusal(() => setFiles('JournalEntry', je.name, [file(3), file(8), file(9)]));
  const remove = await refusal(() => setFiles('JournalEntry', je.name, [file(3)]));
  t.deepEqual([add, remove], ['SOURCE_FILES_POSTED', 'SOURCE_FILES_POSTED'], 'posted: a file added or removed is refused');
  const kept = await load('JournalEntry', je.name);
  t.deepEqual(
    ((kept.sourceFiles as Any[]) ?? []).map((f) => f.fileName).sort(),
    ['scan-3.pdf', 'scan-8.pdf'],
    'and the posted entry keeps its two files'
  );
});

test('a payment: a file added after approval makes it stale', async (t) => {
  const si = await write('create_draft_sales_invoice', {
    party: 'Fixture Customer',
    date: '2026-10-21',
    receivableAccount: 'Debtors',
    items: [{ item: 'Fixture Service', quantity: 1, rate: '90.00', tax: null }],
  });
  await approved('SalesInvoice', si.name);
  await write('submit_document', { schemaName: 'SalesInvoice', name: si.name });
  const pay = await write('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: si.name,
    amount: '90.00',
    date: '2026-10-22',
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
  });
  const name = pay.payment.name as string;
  await approved('Payment', name);
  await setFiles('Payment', name, [file(4)]);
  t.equal(
    await refusal(() => write('submit_document', { schemaName: 'Payment', name })),
    'APPROVAL_STALE',
    'a receipt scan added after approval: stale'
  );
});

test('an invoice in a batch: a file removed after approval stops the batch', async (t) => {
  const si = await write('create_draft_sales_invoice', {
    party: 'Fixture Customer',
    date: '2026-10-23',
    receivableAccount: 'Debtors',
    items: [{ item: 'Fixture Service', quantity: 1, rate: '60.00', tax: null }],
  });
  await setFiles('SalesInvoice', si.name, [file(5)]);
  const req = await write('request_batch_approval', {
    documents: [{ schemaName: 'SalesInvoice', name: si.name }],
  });
  await decideBatch(fyo, req.batch.id, approve, APPROVER_TOKEN);
  await setFiles('SalesInvoice', si.name, []);
  const out = await write('submit_batch', { batchId: req.batch.id });
  t.deepEqual(
    [out.posted, out.stoppedAt?.code],
    [0, 'APPROVAL_STALE'],
    'the e-invoice file removed after approval: the batch stops, nothing posted'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
