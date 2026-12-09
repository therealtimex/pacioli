/**
 * Pacioli (#42 P4, lead r113/r114): the approval preview shows each line's
 * and each P&L row's cost centre and project. The tools don't set them yet
 * (P4 commit 3); here the core does, as P2 lets it.
 *
 * - `posting` (what an approval signs it posts) keeps a row apart per cost
 *   centre and project, each only when set: Dr 6422 1,000 on A and 500 on
 *   B are two rows. A document without them: rows and hash as before.
 * - An approval stored before (no dimension key in its posting) is
 *   compared with the rows summed back: it still holds, and a swap of A and
 *   B after it is stale by its content.
 * - postingDifference names the dimension; the batch summary has
 *   `byDimension`; each document read shows its lines' dimensions, and the
 *   ledger rows theirs once posted.
 *
 * A synthetic VND company; all names and figures are made up (rule 9).
 */
import { createHmac } from 'crypto';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval, getApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  PostingLine,
  postingDifference,
  postingHashOf,
  postsDifferentlyError,
  withoutDimensions,
} from '../postingPreview';
import { canonical } from '../store';
import { handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-dimension-preview-01';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const code = new Map<string, string>();
const acc = (c: string) => code.get(c)!;
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `dim-preview-${tool}-${++seq}`,
    agentId: 'dim-preview-agent',
    reason: 'dimension preview test',
    ...input,
  });
const refused = async (tool: string, input: Record<string, unknown>) => {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} was not refused`);
};
const HUMAN = { approverId: 'human-1', approverKind: 'human' as const, reason: 'checked' };
const approve = (id: string) => decideApproval(fyo, id, { decision: 'approve', ...HUMAN }, APPROVER_TOKEN);
const view = async (schemaName: string, name: string) =>
  (
    (await handleViewRequest(
      {
        method: 'GET',
        route: 'document',
        params: { schemaName, name },
        query: {},
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    )) as { payload: Any }
  ).payload;

/** A journal entry Dr 6422 `a` on A, `b` on B; Cr 1111; dimensions set by the core. */
async function splitEntry(a: string, b: string, project?: string) {
  const je = await write('create_draft_journal_entry', {
    date: '2026-06-10',
    lines: [
      { account: acc('6422'), debit: a },
      { account: acc('6422'), debit: b },
      { account: acc('1111'), credit: String(Number(a) + Number(b)) },
    ],
  });
  await setDimensions(je.name, [
    { costCenter: 'CC Bắc', project: project ?? null },
    { costCenter: 'CC Nam', project: null },
  ]);
  return je.name as string;
}

/** The core sets each line's dimensions (row i of the entry). */
async function setDimensions(name: string, dims: { costCenter: string | null; project: string | null }[]) {
  const doc = await fyo.doc.getDoc('JournalEntry', name, { skipDocumentCache: true });
  for (const [i, d] of dims.entries()) {
    const row = (doc.accounts as Any[])[i];
    await row.set('costCenter', d.costCenter);
    await row.set('project', d.project);
  }
  await doc.sync();
}

test('setup: a VND company, two cost centres, a project', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Công ty TNHH Xem Trước Chiều',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', { fields: ['name', 'accountNumber'] })) as Any[])
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  for (const name of ['CC Bắc', 'CC Nam']) await fyo.doc.getNewDoc('CostCenter', { name }).sync();
  await fyo.doc.getNewDoc('Project', { name: 'DA Thử', status: 'open' }).sync();
  t.pass('ready');
});

let split = '';
let splitApproval = '';
test('posting: a row per cost centre and project on the P&L rows; the cash row as before', async (t) => {
  split = await splitEntry('1000000', '500000', 'DA Thử');
  const req = await write('request_approval', { schemaName: 'JournalEntry', name: split });
  splitApproval = req.approval.id;
  t.deepEqual(
    req.approval.posting,
    [
      { account: acc('1111'), party: null, debit: '0.00', credit: '1500000.00' },
      { account: acc('6422'), party: null, debit: '1000000.00', credit: '0.00', costCenter: 'CC Bắc', project: 'DA Thử' },
      { account: acc('6422'), party: null, debit: '500000.00', credit: '0.00', costCenter: 'CC Nam' },
    ],
    'two 6422 rows, each with its dimensions; 1111 has none'
  );
  t.deepEqual(
    (await read('get_approval', { id: splitApproval })).posting,
    req.approval.posting,
    'get_approval shows the same'
  );
  const doc = await view('JournalEntry', split);
  t.deepEqual(
    doc.document.accounts.map((l: Any) => [l.debit, l.costCenter ?? null, l.project ?? null]),
    [
      ['1000000.00', 'CC Bắc', 'DA Thử'],
      ['500000.00', 'CC Nam', null],
      ['0.00', null, null],
    ],
    "the document read shows each line's dimensions, only when set"
  );
  t.ok(!('costCenter' in doc.document.accounts[2]), 'a line without one has no key');
});

test('a document without dimensions: posting rows and hash as before', async (t) => {
  const je = await write('create_draft_journal_entry', {
    date: '2026-06-10',
    lines: [
      { account: acc('6422'), debit: '700000' },
      { account: acc('1111'), credit: '700000' },
    ],
  });
  const req = await write('request_approval', { schemaName: 'JournalEntry', name: je.name });
  const before: PostingLine[] = [
    { account: acc('1111'), party: null, debit: '0.00', credit: '700000.00' },
    { account: acc('6422'), party: null, debit: '700000.00', credit: '0.00' },
  ];
  t.deepEqual(req.approval.posting, before, 'the same rows, no dimension key');
  t.equal(postingHashOf(req.approval.posting), postingHashOf(before), 'and the same hash');
});

test('postingDifference: by dimension; an old-shape posting is compared summed back', async (t) => {
  const approved: PostingLine[] = [
    { account: '1111', party: null, debit: '0.00', credit: '1500.00' },
    { account: '6422', party: null, debit: '1000.00', credit: '0.00', costCenter: 'A' },
    { account: '6422', party: null, debit: '500.00', credit: '0.00', costCenter: 'B' },
  ];
  const swapped: PostingLine[] = [
    { account: '1111', party: null, debit: '0.00', credit: '1500.00' },
    { account: '6422', party: null, debit: '500.00', credit: '0.00', costCenter: 'A' },
    { account: '6422', party: null, debit: '1000.00', credit: '0.00', costCenter: 'B' },
  ];
  const d = postingDifference(approved, swapped);
  t.deepEqual(
    [d?.account, d?.costCenter, d?.approved, d?.now],
    ['6422', 'A', 'Dr 1000.00', 'Dr 500.00'],
    'a swap of A and B differs, at cost centre A'
  );
  t.ok(
    postsDifferentlyError({ schemaName: 'JournalEntry', name: 'JV-X', approvalId: 'APR-X', difference: d! }).message.includes(
      '6422 (cost centre A) Dr 1000.00 approved, Dr 500.00 now'
    ),
    'the stale message names the dimension'
  );
  const old = withoutDimensions(approved);
  t.deepEqual(
    old,
    [
      { account: '1111', party: null, debit: '0.00', credit: '1500.00' },
      { account: '6422', party: null, debit: '1500.00', credit: '0.00' },
    ],
    'summed back: the shape stored before'
  );
  t.equal(postingDifference(old, swapped), null, 'an old-shape posting compares summed back: no difference');
  t.ok(postingDifference(old, [...swapped.slice(0, 2)]), 'but a changed total still differs');
});

/** Rewrite an approval as stored before #42 P4: its posting summed back, re-signed (v4). */
async function asOldShape(id: string) {
  const a = (await getApproval(fyo, id))!;
  const posting = withoutDimensions(a.posting!);
  const payload = canonical({
    v: 4,
    decisionReason: a.decisionReason,
    id: a.id,
    schemaName: a.schemaName,
    name: a.name,
    contentHash: a.contentHash,
    status: a.status,
    approverId: a.approverId,
    approverKind: a.approverKind,
    decidedAt: a.decidedAt,
    postingHash: postingHashOf(posting),
  });
  await fyo.db.update('AgentApproval', {
    name: id,
    posting: JSON.stringify(posting),
    signature: createHmac('sha256', APPROVER_TOKEN).update(payload).digest('hex'),
  });
}

test('an approval in the old posting shape: still holds; A and B swapped after it is stale by its content', async (t) => {
  await approve(splitApproval);
  await asOldShape(splitApproval);
  const got = await read('get_approval', { id: splitApproval });
  t.deepEqual(
    [got.effectiveStatus, got.current, got.postsDifferently, got.posting.length],
    ['approved', true, null, 2],
    'the old-shape approval verifies, is current, and posts as approved'
  );
  const other = await splitEntry('1000000', '500000');
  const req = await write('request_approval', { schemaName: 'JournalEntry', name: other });
  await approve(req.approval.id);
  await asOldShape(req.approval.id);
  await setDimensions(other, [
    { costCenter: 'CC Nam', project: null },
    { costCenter: 'CC Bắc', project: null },
  ]);
  const stale = await refused('submit_document', { schemaName: 'JournalEntry', name: other });
  t.equal(stale.code, 'APPROVAL_STALE', 'the swap is stale: its content hash covers each line');
  const posted = await write('submit_document', { schemaName: 'JournalEntry', name: split });
  t.ok(posted, 'the unchanged one posts under its old-shape approval');
  const doc = await view('JournalEntry', split);
  t.deepEqual(
    doc.document.ledgerEntries
      .filter((e: Any) => e.account === acc('6422'))
      .map((e: Any) => [e.debit, e.costCenter ?? null, e.project ?? null])
      // In a fixed order: rows of one posting share their `created`.
      .sort((x: Any[], y: Any[]) => String(x[1]).localeCompare(String(y[1]))),
    [
      ['1000000.00', 'CC Bắc', 'DA Thử'],
      ['500000.00', 'CC Nam', null],
    ],
    'its ledger rows carry their dimensions'
  );
});

test('the batch summary: byDimension beside accounts', async (t) => {
  const a = await splitEntry('300000', '200000');
  const plain = await write('create_draft_journal_entry', {
    date: '2026-06-11',
    lines: [
      { account: acc('6422'), debit: '100000' },
      { account: acc('1111'), credit: '100000' },
    ],
  });
  const batch = await write('request_batch_approval', {
    documents: [
      { schemaName: 'JournalEntry', name: a },
      { schemaName: 'JournalEntry', name: plain.name },
    ],
  });
  const summary = batch.batch.summary;
  t.deepEqual(
    summary.accounts.find((x: Any) => x.account === acc('6422')),
    { account: acc('6422'), debit: '600000.00', credit: '0.00' },
    'accounts: per account, as before'
  );
  t.deepEqual(
    summary.byDimension,
    [
      { account: acc('6422'), costCenter: 'CC Bắc', project: null, donorRestriction: null, debit: '300000.00', credit: '0.00' },
      { account: acc('6422'), costCenter: 'CC Nam', project: null, donorRestriction: null, debit: '200000.00', credit: '0.00' },
    ],
    'byDimension: the rows with a cost centre or project'
  );
  await decideBatch(fyo, batch.batch.id, { decision: 'reject', ...HUMAN }, APPROVER_TOKEN);
  const none = await write('request_batch_approval', { documents: [{ schemaName: 'JournalEntry', name: plain.name }] });
  t.ok(!('byDimension' in none.batch.summary), 'a batch without dimensions: no byDimension');
});

closeTestFyo(fyo, __filename);
