/**
 * Issue 238: the supplier's own bill number on purchase invoices
 * (`supplierReference`, "Supplier's bill number"), every country.
 *
 * - create_draft_purchase_invoice / update_draft_invoice take it, stored as
 *   typed (trimmed); reads return it; null or "" clears it; a sales invoice
 *   refuses it.
 * - Signed only when set: a bill without one has no key in its content (so
 *   every approval stored before hashes as before; the fixtures' pins hold
 *   that); setting, changing or clearing it after the request makes the
 *   approval stale, singly and in a batch.
 * - Never a refusal: the same number again is accepted.
 * - Compared normalised (lead, LEAD-OK-238.md Q1): letter and digit runs,
 *   leading zeros dropped, joined with "-"; the cases that meet and don't.
 * - A debit note made from the bill doesn't carry it; the CSV import maps a
 *   column to it (purchases only).
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { postingContent } from 'models/posting/postingContent';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { normalizeBillNumber, supplierBillKey } from '../billNumber';
import { AgentToolError } from '../errors';
import { buildRow, CSV_FIELDS, CsvMapping } from '../imports/csvImport';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-238-bill-number';
const HUMAN = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const PI = 'PurchaseInvoice';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `t238-${tool}-${++seq}`,
    agentId: 't238-agent',
    reason: '238 test',
    ...input,
  });
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} did not fail`);
}
const bill = (date: string, extra: Record<string, unknown> = {}) =>
  write('create_draft_purchase_invoice', {
    party: 'BN Supplier',
    date,
    items: [{ item: 'BN Service', quantity: 1, rate: '120.00', tax: null }],
    ...extra,
  });
const stored = async (name: string) =>
  ((await fyo.db.get(PI, name, ['supplierReference'])) as Any)
    .supplierReference ?? null;

test('setup: a US company, a supplier, a customer, a service', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Bill Number Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_party', { name: 'BN Supplier', role: 'Supplier' });
  await write('create_party', { name: 'BN Customer', role: 'Customer' });
  await write('create_item', {
    name: 'BN Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  t.pass('ready');
});

test('drafted with "INV-00457": stored and read back as typed; update changes or clears it; a sale refuses it', async (t) => {
  const b = await bill('2026-03-02', { supplierReference: '  INV-00457 ' });
  t.equal(await stored(b.name), 'INV-00457', 'stored as typed (trimmed)');
  t.equal(
    b.supplierReference,
    'INV-00457',
    'the draft tool’s answer (the invoice read) returns it'
  );
  const base = {
    schemaName: PI,
    name: b.name,
    party: 'BN Supplier',
    date: '2026-03-02',
    items: [{ item: 'BN Service', quantity: 1, rate: '120.00', tax: null }],
  };
  await write('update_draft_invoice', { ...base });
  t.equal(await stored(b.name), 'INV-00457', 'an update without it keeps it');
  const upd = await write('update_draft_invoice', {
    ...base,
    supplierReference: 'B-77',
  });
  t.deepEqual(
    [await stored(b.name), upd.supplierReference],
    ['B-77', 'B-77'],
    'an update changes it, and its answer returns it'
  );
  await write('update_draft_invoice', { ...base, supplierReference: '' });
  t.equal(await stored(b.name), null, '"" clears it');
  await write('update_draft_invoice', { ...base, supplierReference: 'B-78' });
  await write('update_draft_invoice', { ...base, supplierReference: null });
  t.equal(await stored(b.name), null, 'null clears it');
  const sale = await fails('create_draft_sales_invoice', {
    party: 'BN Customer',
    date: '2026-03-02',
    items: [{ item: 'BN Service', quantity: 1, rate: '50.00', tax: null }],
    supplierReference: 'X-1',
  });
  t.deepEqual(
    [sale.code, sale.details?.field],
    ['VALIDATION_ERROR', 'supplierReference'],
    'a sales invoice: VALIDATION_ERROR on supplierReference'
  );
  const long = await fails('create_draft_purchase_invoice', {
    party: 'BN Supplier',
    date: '2026-03-02',
    items: [{ item: 'BN Service', quantity: 1, rate: '1.00', tax: null }],
    supplierReference: 'X'.repeat(141),
  });
  t.equal(long.code, 'VALIDATION_ERROR', 'over 140 characters: refused');
  t.end();
});

test('never a refusal: a second bill from the same supplier with "inv 457" is drafted, and its key is the first one’s', async (t) => {
  const a = await bill('2026-03-03', { supplierReference: 'INV-00457' });
  const b = await bill('2026-03-04', { supplierReference: 'inv 457' });
  t.ok(b.name, 'the same number again: drafted');
  const party = (await fyo.db.get('Party', 'BN Supplier', ['taxId'])) as Any;
  t.equal(
    supplierBillKey('BN Supplier', party.taxId, await stored(a.name)),
    supplierBillKey('BN Supplier', party.taxId, await stored(b.name)),
    'the same exact key (#237 reads it as an exact duplicate)'
  );
  t.end();
});

test('normalised comparison: the cases that meet and the ones that don’t (lead Q1)', (t) => {
  const meet: [string, string][] = [
    ['INV-00457', 'inv 457'],
    ['INV-00457', 'INV457'],
    ['A01', 'A-1'],
    [' inv/457 ', 'INV.457'],
    ['0042', '42'],
    // Full-width letters and digits, as some scans give them (NFKC).
    ['\uFF29\uFF2E\uFF36\uFF0D\uFF10\uFF10\uFF14\uFF15\uFF17', 'INV-457'],
  ];
  const apart: [string, string][] = [
    ['INV-457', 'INV-4570'],
    ['INV-1-2', 'INV-12'],
    ['A10', 'A1'],
    ['INV-457', 'INX-457'],
    ['457', '4-57'],
  ];
  for (const [x, y] of meet)
    t.equal(normalizeBillNumber(x), normalizeBillNumber(y), `${x} = ${y}`);
  for (const [x, y] of apart)
    t.notEqual(normalizeBillNumber(x), normalizeBillNumber(y), `${x} ≠ ${y}`);
  t.deepEqual(
    [
      normalizeBillNumber('INV-00457'),
      normalizeBillNumber('000'),
      normalizeBillNumber(' - / '),
      normalizeBillNumber(null),
    ],
    ['INV-457', '0', '', ''],
    'INV-457; all zeros one 0; no letter or digit: ""'
  );
  t.deepEqual(
    [
      supplierBillKey('P', ' 12-34 5678 ', 'inv 457'),
      supplierBillKey('P', '', 'inv 457'),
      supplierBillKey('P', '1', '  '),
    ],
    ['tax:12-345678|INV-457', 'party:P|INV-457', null],
    'the key: the tax id where there is one, else the party; none without a number'
  );
  t.end();
});

test('signed only when set: a bill without it has no key in its content; with it, the approver sees it', async (t) => {
  const none = await bill('2026-03-05');
  const doc = await fyo.doc.getDoc(PI, none.name);
  t.notOk(
    'supplierReference' in postingContent(doc),
    'no number: no key, so the content hashes as before'
  );
  const set = await bill('2026-03-05', { supplierReference: 'S-9' });
  const req = await write('request_approval', {
    schemaName: PI,
    name: set.name,
  });
  t.equal(
    req.approval.snapshot.supplierReference,
    'S-9',
    'the approver is shown the number'
  );
  t.end();
});

test('changing, setting or clearing it after approval makes the approval stale (single)', async (t) => {
  for (const [label, from, to] of [
    ['changed', 'C-1', 'C-2'],
    ['cleared', 'C-3', null],
    ['set', null, 'C-4'],
  ] as const) {
    const b = await bill('2026-03-06', from ? { supplierReference: from } : {});
    const req = await write('request_approval', {
      schemaName: PI,
      name: b.name,
    });
    await decideApproval(
      fyo,
      req.approval.id,
      { decision: 'approve', ...HUMAN },
      APPROVER_TOKEN
    );
    const doc = await fyo.doc.getDoc(PI, b.name);
    await doc.set('supplierReference', to);
    await doc.sync();
    const stale = await fails('submit_document', {
      schemaName: PI,
      name: b.name,
    });
    t.equal(stale.code, 'APPROVAL_STALE', `${label}: stale`);
  }
  const ok = await bill('2026-03-06', { supplierReference: 'C-5' });
  const req = await write('request_approval', {
    schemaName: PI,
    name: ok.name,
  });
  await decideApproval(
    fyo,
    req.approval.id,
    { decision: 'approve', ...HUMAN },
    APPROVER_TOKEN
  );
  await write('submit_document', { schemaName: PI, name: ok.name });
  t.equal(await stored(ok.name), 'C-5', 'unchanged: posts, the number kept');
  t.end();
});

test('in a batch: a changed number makes the batch’s approval stale for that bill', async (t) => {
  const a = await bill('2026-03-07', { supplierReference: 'D-1' });
  const b = await bill('2026-03-07');
  const req = await write('request_batch_approval', {
    documents: [
      { schemaName: PI, name: a.name },
      { schemaName: PI, name: b.name },
    ],
  });
  const id = (req.batch?.id ?? req.id) as string;
  await decideBatch(fyo, id, { decision: 'approve', ...HUMAN }, APPROVER_TOKEN);
  const doc = await fyo.doc.getDoc(PI, a.name);
  await doc.set('supplierReference', 'D-2');
  await doc.sync();
  const stale = await fails('submit_document', {
    schemaName: PI,
    name: a.name,
  });
  t.equal(stale.code, 'APPROVAL_STALE', 'the changed bill: stale');
  await write('submit_document', { schemaName: PI, name: b.name });
  t.pass('the other bill (no number) posts');
  t.end();
});

test('a debit note made from the bill doesn’t carry its number', async (t) => {
  const b = await bill('2026-03-08', { supplierReference: 'E-1' });
  const req = await write('request_approval', { schemaName: PI, name: b.name });
  await decideApproval(
    fyo,
    req.approval.id,
    { decision: 'approve', ...HUMAN },
    APPROVER_TOKEN
  );
  await write('submit_document', { schemaName: PI, name: b.name });
  const doc = await fyo.doc.getDoc(PI, b.name);
  const note = (await (doc as Any).getReturnDoc()) as Any;
  t.equal(note.supplierReference ?? null, null, 'none on the note');
  t.end();
});

test('the CSV import: a column maps to it on purchases, not on sales', (t) => {
  t.ok(CSV_FIELDS.PurchaseInvoice.supplierReference, 'a purchase field');
  t.notOk(CSV_FIELDS.SalesInvoice.supplierReference, 'not a sales field');
  const mapping: CsvMapping = {
    name: 'Bills',
    documentType: 'PurchaseInvoice',
    dateFormat: 'YYYY-MM-DD',
    delimiter: ',',
    decimalSeparator: '.',
    fields: [
      { field: 'party', column: 'supplier' },
      { field: 'supplierReference', column: 'bill no' },
    ],
  };
  const row = buildRow(mapping, {
    line: 2,
    cells: { supplier: 'BN Supplier', 'bill no': 'INV-00457' },
  });
  t.equal(
    row.input.supplierReference,
    'INV-00457',
    'the column’s value, as written'
  );
  t.end();
});

test('teardown', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
  t.end();
});
