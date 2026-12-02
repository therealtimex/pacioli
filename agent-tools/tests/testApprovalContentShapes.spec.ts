/**
 * Invoice posting content, shape 3 (#50, #51, #15, #16): each line's unit as
 * entered and pricing rule, the invoice's addresses as posted, coupons and
 * loyalty redemption are in the approved content; approvals recorded in
 * shape 2 (and shape 1: testApprovalContentDescription.spec.ts) stay valid.
 *
 * tests/fixtures/approval-content-v2/approval-content-v2.books.db was made
 * at master c4911cea (see its generate.ts): the drafts, batches and
 * approvals of approval-content-v1, with addresses on the customer, the
 * supplier and the company. Their hashes at that commit are pinned below
 * (hashes-at-c4911cea.tsv).
 *
 * - Read now, each draft's content has the shape-3 fields, the addresses
 *   with values; in the shape of its stored snapshot
 *   (postingContentInShapeOf) it hashes exactly as at c4911cea.
 * - Everything requested before verifies and posts; an earlier approval
 *   still goes stale when the posting changes.
 * - #50: a posted invoice keeps the addresses it was posted with; a draft
 *   follows the live ones; an address changed after approval makes the
 *   approval stale.
 * - Every shape-3 field, changed after a shape-3 approval, no longer
 *   matches it; nothing in a shape-3 snapshot is dropped.
 *
 * All names, addresses and figures are made up (shared rule 9).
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
  SHAPED_INVOICE_FIELDS,
  SHAPED_LINE_FIELDS,
} from 'models/posting/postingContent';
import os from 'os';
import path from 'path';
import { initializeInstance } from 'setup/initialization';
import test from 'tape';
import { assertBooksSound } from 'tests/booksSound';
import { contentMatches, decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { serializeInvoice } from '../helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const FIXTURE = path.join(
  __dirname,
  '../../tests/fixtures/approval-content-v2/approval-content-v2.books.db'
);
/** The token the fixture's decisions were signed with (generate.ts). */
const APPROVER_TOKEN = 'fixture-approver-token-acv2-0123456789';

/** Content hashes at master c4911cea (hashes-at-c4911cea.tsv). */
const PINNED = Object.fromEntries(
  fs
    .readFileSync(
      path.join(
        __dirname,
        '../../tests/fixtures/approval-content-v2/hashes-at-c4911cea.tsv'
      ),
      'utf8'
    )
    .trim()
    .split('\n')
    .map((l) => l.split('\t'))
    .map(([, name, hash]) => [name, hash])
) as Record<string, string>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let fyo: Fyo;
const who = { agentId: 'acv2-agent', reason: 'approval content test' };
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `acv2-test-${tool}-${++seq}`,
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
/** Stored snapshots by document name (approvals and batch items). */
async function storedSnapshots(): Promise<Record<string, Any>> {
  const out: Record<string, Any> = {};
  for (const table of ['AgentApproval', 'AgentApprovalBatchItem']) {
    for (const r of (await fyo.db.getAllRaw(table, {
      fields: ['referenceName', 'snapshot'],
    })) as Any[]) {
      out[r.referenceName] = JSON.parse(r.snapshot);
    }
  }
  return out;
}

test('setup: open a copy of the file made at c4911cea', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-acv2-'));
  const dbPath = path.join(dir, 'acv2.books.db');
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
  t.equal(Object.keys(PINNED).length, 7, 'seven drafts pinned');
});

test('shape 3 now; in the stored shape, the hash of c4911cea', async (t) => {
  const snapshots = await storedSnapshots();
  for (const [name, pinned] of Object.entries(PINNED)) {
    const schemaName = name.startsWith('PINV') ? 'PurchaseInvoice' : 'SalesInvoice';
    // A draft read now is saved once, as any edit or submit would: its
    // address fields fill from the live addresses.
    const doc = await load(schemaName, name);
    await doc.sync();
    const content = postingContent(doc);
    const items = content.items as Any[];
    t.ok(
      SHAPED_INVOICE_FIELDS.every((f) => f in content) &&
        items.every((i) => SHAPED_LINE_FIELDS.every((f) => f in i)),
      `${name}: every shape-3 field present`
    );
    t.ok(
      typeof content.partyAddress === 'string' &&
        typeof content.companyAddress === 'string',
      `${name}: the addresses hold values`
    );
    t.notEqual(postingContentHash(doc), pinned, `${name}: the hash changed`);
    const snapshot = snapshots[name];
    t.ok(snapshot, `${name}: a stored snapshot`);
    const shaped = postingContentInShapeOf(content, snapshot)!;
    t.ok(
      (shaped.items as Any[]).every((i) => typeof i.description === 'string'),
      `${name}: in shape 2, the descriptions are kept`
    );
    t.equal(contentHashOf(shaped), pinned, `${name}: in shape 2, the hash of c4911cea`);
    t.equal(contentHashOf(snapshot), pinned, `${name}: the snapshot is unchanged`);
  }
});

test('approvals and batches requested in shape 2 still verify and post', async (t) => {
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
    t.deepEqual([out.posted, out.complete], [2, true], `${id}: both posted`);
  }
  const posted = await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: 'SINV-1004',
  });
  t.equal(posted.status, 'Unpaid', 'SINV-1004 posted on its approval');
  await decideApproval(fyo, 'APR-0002', approve, APPROVER_TOKEN);
  const fifth = await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: 'SINV-1005',
  });
  t.equal(fifth.status, 'Unpaid', 'SINV-1005: approved now, posted');
});

test('shape 2 pinned directly: a batch item and a cancel approval', async (t) => {
  // A batch item recorded at c4911cea (APB-0002 posted above).
  const [item] = (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
    fields: ['referenceName', 'snapshot', 'contentHash'],
    filters: { referenceName: 'SINV-1002' },
  })) as Any[];
  const itemSnapshot = JSON.parse(item.snapshot);
  t.ok(
    'description' in itemSnapshot.items[0] &&
      !('transferUnit' in itemSnapshot.items[0]) &&
      !('partyAddress' in itemSnapshot),
    'the batch item snapshot is shape 2'
  );
  t.equal(contentHashOf(itemSnapshot), item.contentHash, 'and hashes to its stored hash');

  // A cancel approval recorded at c4911cea for SINV-1007 (posted there).
  const cancel = await read('get_approval', { id: 'APR-0005' });
  const doc = cancel.snapshot.document as Any;
  t.deepEqual(
    [cancel.action, cancel.snapshot.action, 'description' in doc.items[0], 'partyAddress' in doc],
    ['cancel', 'cancel', true, false],
    'the cancel approval snapshot is shape 2, wrapped in {action, document}'
  );
  t.deepEqual(
    [cancel.effectiveStatus, cancel.current],
    ['approved', true],
    'it is current: the posted invoice in its shape matches'
  );
  const out = await write('cancel_document', { schemaName: 'SalesInvoice', name: 'SINV-1007' });
  t.equal(out.status, 'Cancelled', 'and the cancel is carried out on it');
});

test('#50: a posted invoice keeps its addresses; a draft follows the live ones', async (t) => {
  const before = (await serializeInvoice(fyo, await load('SalesInvoice', 'SINV-1004'))) as Any;
  t.deepEqual(
    [before.addresses.source, before.addresses.party.addressLine1, before.addresses.company.addressLine1],
    ['posted', '12 Đường Thử Nghiệm', '56 Đại Lộ Giả Định'],
    'posted: the addresses it was posted with'
  );
  await write('set_party_contact', {
    party: 'KH Mẫu A',
    address: { addressLine1: '78 Đường Mới', city: 'Hải Phòng', country: 'Vietnam' },
  });
  await write('set_company_contact', {
    address: { addressLine1: '90 Phố Chuyển Đến', city: 'Cần Thơ', country: 'Vietnam' },
  });
  const after = (await serializeInvoice(fyo, await load('SalesInvoice', 'SINV-1004'))) as Any;
  t.deepEqual(
    [after.addresses.source, after.addresses.party.addressLine1, after.addresses.company.addressLine1],
    ['posted', '12 Đường Thử Nghiệm', '56 Đại Lộ Giả Định'],
    'after both addresses changed: still the posted ones'
  );
  t.ok(
    after.addresses.party.formatted.includes('Hà Nội'),
    `as printed: ${String(after.addresses.party.formatted)}`
  );
  const draft = (await serializeInvoice(fyo, await load('SalesInvoice', 'SINV-1006'))) as Any;
  t.deepEqual(
    [draft.addresses.source, draft.addresses.party.addressLine1, draft.addresses.company.addressLine1],
    ['live', '78 Đường Mới', '90 Phố Chuyển Đến'],
    'a draft: the live addresses'
  );
  // Posting re-reads them: the invoice posted now carries the new ones.
  const doc = await load('SalesInvoice', 'SINV-1004');
  t.equal(
    JSON.parse(doc.partyAddressSnapshot as string).addressLine1,
    '12 Đường Thử Nghiệm',
    'stored on the posted invoice, unchanged'
  );
});

test('a shape-2 approval still goes stale when the posting changes', async (t) => {
  const doc = await load('SalesInvoice', 'SINV-1006');
  await (doc.items as Any[])[0].set('rate', fyo.pesa(260000));
  await doc.sync();
  const shown = await read('get_approval', { id: 'APR-0003' });
  t.deepEqual([shown.effectiveStatus, shown.current], ['stale', false], 'the rate changed: stale');
});

test('shape 3: an address changed after approval makes it stale (#50)', async (t) => {
  for (const which of ['party', 'company'] as const) {
    const req = await write('request_approval', { schemaName: 'SalesInvoice', name: 'SINV-1006' });
    t.equal(
      JSON.parse(req.approval.snapshot[`${which}Address`]).addressLine1,
      which === 'party' ? '78 Đường Mới' : '90 Phố Chuyển Đến',
      `the approval signs the ${which} address`
    );
    await decideApproval(fyo, req.approval.id, approve, APPROVER_TOKEN);
    const address = {
      addressLine1: which === 'party' ? '11 Ngõ Khác' : '22 Hẻm Khác',
      city: 'Huế',
      country: 'Vietnam',
    };
    if (which === 'party') {
      await write('set_party_contact', { party: 'KH Mẫu A', address });
    } else {
      await write('set_company_contact', { address });
    }
    t.equal(
      await refusal(() =>
        write('submit_document', { schemaName: 'SalesInvoice', name: 'SINV-1006' })
      ),
      'APPROVAL_STALE',
      `the ${which} address changed after approval: posting re-reads it, stale`
    );
  }
  const req = await write('request_approval', { schemaName: 'SalesInvoice', name: 'SINV-1006' });
  await decideApproval(fyo, req.approval.id, approve, APPROVER_TOKEN);
  const out = await write('submit_document', { schemaName: 'SalesInvoice', name: 'SINV-1006' });
  t.equal(out.status, 'Unpaid', 'approved again with the current addresses: posts');
  t.deepEqual(
    [out.addresses.source, out.addresses.party.addressLine1, out.addresses.company.addressLine1],
    ['posted', '11 Ngõ Khác', '22 Hẻm Khác'],
    'and keeps them'
  );
});

test('#51: a line entered as 2 Hộp is signed as entered', async (t) => {
  await write('create_unit', { name: 'Hộp', whole: true });
  const item = 'Hàng hóa, dịch vụ bán ra';
  await write('set_item_units', { item, conversions: [{ unit: 'Hộp', factor: 12 }] });
  const line = (unit: string | null, quantity: number, rate: string) => ({
    item,
    quantity,
    rate,
    tax: null,
    ...(unit ? { unit } : {}),
  });
  const [r131] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountNumber: '131' },
  })) as Any[];
  const receivableAccount = r131.name as string;
  const draft = async () =>
    write('create_draft_sales_invoice', {
      party: 'KH Mẫu A',
      receivableAccount,
      date: '2026-10-20',
      items: [line('Hộp', 2, '120000')],
    });

  // Approved and posted as entered.
  const a = await draft();
  const reqA = await write('request_approval', { schemaName: 'SalesInvoice', name: a.name });
  const signed = reqA.approval.snapshot.items[0];
  t.deepEqual(
    [signed.transferUnit, signed.transferQuantity, signed.unitConversionFactor, signed.quantity, signed.amount],
    ['Hộp', '2', '12', '24', '240000.00'],
    'the snapshot: 2 Hộp (factor 12), 24 in the stock unit, 240000'
  );
  await decideApproval(fyo, reqA.approval.id, approve, APPROVER_TOKEN);
  const postedA = await write('submit_document', { schemaName: 'SalesInvoice', name: a.name });
  t.equal(postedA.status, 'Unpaid', 'posts on its approval');

  // Approved, then the same 24 entered in the stock unit: the stock
  // quantity, rate and amount are the same; only the unit as entered
  // changed, and the approval no longer covers it.
  const b = await draft();
  const reqB = await write('request_approval', { schemaName: 'SalesInvoice', name: b.name });
  await decideApproval(fyo, reqB.approval.id, approve, APPROVER_TOKEN);
  const stockUnit = (await fyo.getValue('Item', item, 'unit')) as string;
  const changed = await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: b.name,
    party: 'KH Mẫu A',
    account: receivableAccount,
    date: '2026-10-20',
    items: [line(stockUnit, 24, '10000')],
  });
  const row = (await load('SalesInvoice', b.name)).items as Any[];
  t.deepEqual(
    [row[0].quantity, moneyString(row[0].amount), row[0].transferUnit],
    [24, '240000.00', stockUnit],
    `now 24 ${stockUnit}: the same stock quantity and amount`
  );
  t.deepEqual(changed.approvalsInvalidated, [reqB.approval.id], 'reported as invalidated');
  t.equal(
    await refusal(() => write('submit_document', { schemaName: 'SalesInvoice', name: b.name })),
    'APPROVAL_STALE',
    'the unit changed after approval: stale'
  );
});

test('shape 3: every new field, changed after approval, no longer matches', async (t) => {
  const doc = await load('SalesInvoice', 'SINV-1006');
  const content = postingContent(doc);
  const stored = { contentHash: contentHashOf(content), snapshot: content };
  t.ok(contentMatches(stored, content), 'unchanged: matches');
  t.equal(
    postingContentInShapeOf(content, content),
    null,
    'a shape-3 snapshot: nothing is dropped'
  );
  const changed: [string, (c: Any) => void][] = [
    ['partyAddress', (c) => (c.partyAddress = '{"name":"X"}')],
    ['companyAddress', (c) => (c.companyAddress = null)],
    ['coupons', (c) => (c.coupons = ['GIAM10'])],
    ['loyaltyProgram', (c) => (c.loyaltyProgram = 'Thẻ Thành Viên')],
    ['redeemLoyaltyPoints', (c) => (c.redeemLoyaltyPoints = true)],
    ['loyaltyPoints', (c) => (c.loyaltyPoints = '50')],
    ['description', (c) => (c.items[0].description = 'Khác')],
    ['transferUnit', (c) => (c.items[0].transferUnit = 'Box')],
    ['transferQuantity', (c) => (c.items[0].transferQuantity = '2')],
    ['unitConversionFactor', (c) => (c.items[0].unitConversionFactor = '12')],
    ['pricingRule', (c) => (c.items[0].pricingRule = 'PRLE-1001')],
    ['discountAccount', (c) => (c.discountAccount = 'Chiết khấu khác')],
    ['loyaltyExpenseAccount', (c) => (c.loyaltyExpenseAccount = 'Chi phí khác')],
  ];
  t.deepEqual(
    changed.map(([f]) => f).sort(),
    [...SHAPED_INVOICE_FIELDS, ...SHAPED_LINE_FIELDS].sort(),
    'every listed field is tried'
  );
  for (const [field, change] of changed) {
    const current = JSON.parse(JSON.stringify(content));
    change(current);
    t.notOk(contentMatches(stored, current), `${field} changed: no match`);
  }
  // A shape-2 snapshot of the same content: a change to a field it never
  // had is not seen (that approval did not sign it), any other change is.
  const shape2: Any = { ...content };
  for (const f of SHAPED_INVOICE_FIELDS) delete shape2[f];
  shape2.items = (content.items as Any[]).map((i) => {
    const row = { ...i };
    for (const f of SHAPED_LINE_FIELDS) if (f !== 'description') delete row[f];
    return row;
  });
  const old = { contentHash: contentHashOf(shape2), snapshot: shape2 };
  t.ok(contentMatches(old, content), 'shape 2: matches the current content');
  const unit = JSON.parse(JSON.stringify(content));
  unit.items[0].transferUnit = 'Box';
  t.ok(contentMatches(old, unit), 'shape 2: a unit it never signed is not seen');
  const desc = JSON.parse(JSON.stringify(content));
  desc.items[0].description = 'Khác';
  t.notOk(contentMatches(old, desc), 'shape 2: a description it signed is');
  const stated = JSON.parse(JSON.stringify(content));
  stated.taxes = [{ account: 'x', rate: '10', amount: '1.00', statedAmount: '1.00' }];
  t.notOk(contentMatches(old, stated), 'a field outside the lists is never dropped');
});

test('cleanup', async () => {
  // #54 (lead r40): its own Fyo, so the hook in getTestFyo doesn't reach
  // it; the books are checked here by hand.
  try {
    await assertBooksSound(fyo, 'testApprovalContentShapes.spec.ts');
  } finally {
    await fyo.close();
  }
});
