/**
 * An invoice line's description is in the approved content (Spike 08 r2,
 * item 1), and approvals recorded before it stay valid.
 *
 * tests/fixtures/approval-content-v1/approval-content-v1.books.db was made
 * at master ddaa40e0 (see its generate.ts): e-invoice-shaped drafts, every
 * line the same generic item told apart only by its description, in a
 * pending batch, an approved batch, two approved single approvals and a
 * pending one. Their hashes at that commit are pinned below
 * (hashes-at-ddaa40e0.tsv).
 *
 * - The content now has `description` on each line, so the hash changed;
 *   the earlier shape (legacyPostingContent) hashes exactly as at ddaa40e0.
 * - Everything requested before verifies and posts: the pending batch is
 *   approved and posts, the approved batch and single approval post.
 * - An earlier approval still goes stale when the posting changes (a rate).
 * - New approvals carry the descriptions and go stale when one changes.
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
  legacyPostingContent,
  postingContent,
  postingContentHash,
} from 'models/posting/postingContent';
import os from 'os';
import path from 'path';
import { initializeInstance } from 'setup/initialization';
import test from 'tape';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const FIXTURE = path.join(
  __dirname,
  '../../tests/fixtures/approval-content-v1/approval-content-v1.books.db'
);
/** The token the fixture's decisions were signed with (generate.ts). */
const APPROVER_TOKEN = 'fixture-approver-token-acv1-0123456789';

/** Content hashes at master ddaa40e0 (hashes-at-ddaa40e0.tsv). */
const PINNED: [string, string, string][] = [
  [
    'SalesInvoice',
    'SINV-1001',
    'fe48d44db4f457581ef8910a647f06a122d3fa9e3d255c10282d58b7ac431f84',
  ],
  [
    'PurchaseInvoice',
    'PINV-1001',
    '8cf57511b9b4421a43ddb9ce6b67b167092d80df8479540ae4f89d19065e8440',
  ],
  [
    'SalesInvoice',
    'SINV-1002',
    'f60dde20cb5a89d6bdaf5b2565486ad23257fd21384837238adb7b534650f589',
  ],
  [
    'SalesInvoice',
    'SINV-1003',
    '4c6906fc2dd579cade7ccf1721bcf1f12d35f96be424cb4bbeecd50dd83d55e9',
  ],
  [
    'SalesInvoice',
    'SINV-1004',
    'e0bceca2176a27ddbc27145bba559c28774b556ff6ea18d0ea6416b174d83d07',
  ],
  [
    'SalesInvoice',
    'SINV-1005',
    '1ef722893e2f950b08277627b248a7f22e8cb3f97b443bd00455d9c62685eed4',
  ],
  [
    'SalesInvoice',
    'SINV-1006',
    'b152a92d8d29c1a6ec02146ae0b4e23e639c88dae4ab629aded92ecb618ea79a',
  ],
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let fyo: Fyo;
const who = { agentId: 'acv1-agent', reason: 'approval content test' };
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `acv1-test-${tool}-${++seq}`,
    ...who,
    ...input,
  });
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
    return e instanceof AgentToolError ? e.code : String(e);
  }
  return 'accepted';
}

test('setup: open a copy of the file made at ddaa40e0', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-acv1-'));
  const dbPath = path.join(dir, 'acv1.books.db');
  fs.copyFileSync(FIXTURE, dbPath);
  fyo = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  fyo.store.appVersion = '0.37.0';
  registerPostingGate(fyo, approvalsPostingGate);
  await initializeInstance(dbPath, false, '', fyo);
  t.equal(
    (await fyo.db.getAllRaw('AgentApproval', { fields: ['name'] })).length,
    3,
    'three approvals and two batches from before'
  );
});

test('the content carries each line description; the earlier shape hashes as at ddaa40e0', async (t) => {
  for (const [schemaName, name, pinned] of PINNED) {
    const doc = await load(schemaName, name);
    const content = postingContent(doc);
    const items = content.items as Any[];
    t.ok(
      items.every((i) => typeof i.description === 'string' && i.description),
      `${name}: descriptions ${items
        .map((i) => `"${String(i.description)}"`)
        .join(', ')}`
    );
    t.notEqual(postingContentHash(doc), pinned, `${name}: the hash changed`);
    t.equal(
      contentHashOf(legacyPostingContent(content)!),
      pinned,
      `${name}: without descriptions, the hash of ddaa40e0`
    );
  }
});

test('approvals and batches requested before still verify and post', async (t) => {
  const pendingBatch = await read('get_batch_approval', {
    id: 'APB-0001',
    checkCurrent: true,
  });
  const approvedBatch = await read('get_batch_approval', {
    id: 'APB-0002',
    checkCurrent: true,
  });
  t.deepEqual(
    [pendingBatch.effectiveStatus, approvedBatch.effectiveStatus],
    ['pending', 'approved'],
    'neither batch is stale'
  );
  const single = await read('get_approval', { id: 'APR-0001' });
  t.deepEqual(
    [single.effectiveStatus, single.current],
    ['approved', true],
    'the approved single approval is current'
  );

  await decideBatch(fyo, 'APB-0001', approve, APPROVER_TOKEN);
  for (const id of ['APB-0001', 'APB-0002']) {
    const out = await write('submit_batch', { batchId: id });
    t.deepEqual(
      [out.posted, out.complete],
      [2, true],
      `${id}: both documents posted`
    );
  }
  const posted = await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: 'SINV-1004',
  });
  t.equal(
    posted.status,
    'Unpaid',
    'SINV-1004 posted on its approval (APR-0001)'
  );

  // The pending single approval is approved after the change, and posts.
  await decideApproval(fyo, 'APR-0002', approve, APPROVER_TOKEN);
  const fifth = await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: 'SINV-1005',
  });
  t.equal(fifth.status, 'Unpaid', 'SINV-1005: approved now, posted');
});

test('an earlier approval still goes stale when the posting changes', async (t) => {
  const doc = await load('SalesInvoice', 'SINV-1006');
  await (doc.items as Any[])[0].set('rate', fyo.pesa(260000));
  await doc.sync();
  const shown = await read('get_approval', { id: 'APR-0003' });
  t.deepEqual(
    [shown.effectiveStatus, shown.current],
    ['stale', false],
    'the rate changed: stale'
  );
  t.equal(
    await refusal(() =>
      write('submit_document', {
        schemaName: 'SalesInvoice',
        name: 'SINV-1006',
      })
    ),
    'APPROVAL_STALE',
    'and it does not post'
  );
});

test('new approvals carry the descriptions, and go stale when one changes', async (t) => {
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: 'SINV-1006',
  });
  t.deepEqual(
    (req.approval.snapshot.items as Any[]).map((i) => i.description),
    ['Máy tính bỏ túi', 'Pin AA (vỉ 2)'],
    'the approver sees what each line is'
  );
  await decideApproval(fyo, req.approval.id, approve, APPROVER_TOKEN);

  const doc = await load('SalesInvoice', 'SINV-1006');
  await (doc.items as Any[])[1].set('description', 'Pin AAA (vỉ 2)');
  await doc.sync();
  const shown = await read('get_approval', { id: req.approval.id });
  t.equal(
    shown.effectiveStatus,
    'stale',
    'a description changed after approval: stale'
  );
  t.equal(
    await refusal(() =>
      write('submit_document', {
        schemaName: 'SalesInvoice',
        name: 'SINV-1006',
      })
    ),
    'APPROVAL_STALE',
    'and it does not post'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
