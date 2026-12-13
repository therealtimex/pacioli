/**
 * #52 step 5 (lead core-task r43 B / r44): the export tools.
 *
 * - update_accounting_settings: exportLuts (replaced as a list, checked) and
 *   defaultExportType (null deletes the stored value), audited.
 * - create_draft_sales_invoice / update_draft_invoice: gstExport WPAY,
 *   WOPAY, none, or omitted (the party's default: the company's type for a
 *   billing address abroad); refused on a purchase invoice. A change of
 *   gstExport after approval makes the approval stale.
 * - request_approval refuses an export the core would refuse at submit
 *   (BUSINESS_RULE_VIOLATION on name, details.coreCode, fix gstExport), creating no
 *   approval; request_batch_approval refuses it too (the issue on
 *   documents[i].name, with its coreCode), making no batch.
 * - set_shipping_bill: adds (ShippingBillAdded), corrects (ShippingBillChanged,
 *   before and after), no change, a repeated key; the bill records the
 *   agent; the invoice's content hash is unchanged; refusals on the field.
 * - get_gstr1 csv `exp` and `cdnur` (UR Type), get_gst_register's export
 *   columns.
 *
 * A synthetic company, parties, GSTIN, ARNs and figures (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { gstinCheckCharacter } from 'models/regionalModels/in/gstin';
import { decideApproval, documentHash } from '../approvals';
import { decideBatch } from '../batches';
import { serializeInvoice } from '../helpers';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-exp-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const call = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  call(tool, {
    idempotencyKey: `exp-${tool}-${++seq}`,
    agentId: 'exp-agent',
    reason: 'export test',
    ...input,
  });
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (e) {
    return e as Any;
  }
  throw new Error(`${tool} did not fail`);
}
async function post(docs: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents: docs });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== docs.length)
    throw new Error(JSON.stringify(out.stoppedAt ?? out));
}
const gstin = (state: string, pan: string) => {
  const first = `${state}${pan}1Z`;
  return `${first}${gstinCheckCharacter(first)}`;
};
const ABROAD = 'Harbour Imports LLC';
const LOCAL = 'Lotus Traders';
const SI = 'SalesInvoice';
const sale = (
  party: string,
  date: string,
  lines: [string, number, string, string][],
  extra: Record<string, unknown> = {}
) =>
  write('create_draft_sales_invoice', {
    party,
    date,
    items: lines.map(([item, quantity, rate, tax]) => ({
      item,
      quantity,
      rate,
      tax,
    })),
    ...extra,
  });
const audits = async (targetType: string) =>
  (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['kind', 'targetName', 'before', 'after', 'note'],
    filters: { targetType },
    orderBy: 'created',
    order: 'asc',
  })) as Any[];

const N: Record<string, string> = {};

test('setup: an India company, a customer abroad and one in Karnataka, items', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'India',
    companyName: 'Export Synthetic Pvt Ltd',
    fiscalYearStart: '2026-04-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('update_accounting_settings', {
    gstin: gstin('29', 'AAACE0001A'),
  });
  await write('create_party', { name: ABROAD, role: 'Customer' });
  await write('set_party_contact', {
    party: ABROAD,
    address: {
      addressLine1: '1 Example Street',
      city: 'Springfield',
      country: 'United States',
    },
  });
  await write('create_party', { name: LOCAL, role: 'Customer' });
  await write('set_party_contact', {
    party: LOCAL,
    address: {
      addressLine1: '2 Example Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560001',
      country: 'India',
    },
  });
  for (const [name, tax, hsnCode] of [
    ['Exp Widget', 'IGST-18', '8471'],
    ['Exp Advice', 'IGST-18', '998313'],
  ]) {
    await write('create_item', {
      name,
      for: 'Both',
      itemType: name === 'Exp Advice' ? 'Service' : 'Product',
      incomeAccount: 'Sales',
      expenseAccount: 'Cost of Goods Sold',
      rate: '1000.00',
      tax,
      hsnCode,
    });
  }
  t.pass('company, parties, items');
});

test('update_accounting_settings: exportLuts and defaultExportType', async (t) => {
  const bad = await fails('update_accounting_settings', {
    exportLuts: [
      { arn: 'AD290000000001X', fromDate: '2026-04-01', toDate: '2026-03-31' },
      { arn: 'ad290000000001x', fromDate: '2027-04-01', toDate: '2028-03-31' },
    ],
  });
  t.deepEqual(
    [bad.code, bad.details.issues.map((i: Any) => i.field)],
    ['VALIDATION_ERROR', ['exportLuts[0].toDate', 'exportLuts[1].arn']],
    'a LUT ending before it starts, and an ARN given twice (any case): refused'
  );

  const one = await write('update_accounting_settings', {
    exportLuts: [
      { arn: 'ad290000000001x', fromDate: '2026-04-01', toDate: '2027-03-31' },
    ],
    defaultExportType: 'WOPAY',
  });
  t.deepEqual(
    [one.before.exportLuts, one.after.exportLuts, one.after.defaultExportType],
    [
      [],
      [
        {
          arn: 'AD290000000001X',
          fromDate: '2026-04-01',
          toDate: '2027-03-31',
        },
      ],
      'WOPAY',
    ],
    'one LUT (ARN in capitals) and the default; before and after'
  );
  t.ok(one.auditRecord, 'audited (SettingChanged)');

  const two = await write('update_accounting_settings', {
    exportLuts: [
      { arn: 'AD290000000001X', fromDate: '2026-04-01', toDate: '2027-03-31' },
      { arn: 'AD290000000002Y', fromDate: '2027-04-01', toDate: '2028-03-31' },
    ],
  });
  t.deepEqual(
    two.after.exportLuts.map((l: Any) => l.arn),
    ['AD290000000001X', 'AD290000000002Y'],
    'the list is replaced (given whole), not appended to'
  );
  const rows = (await fyo.db.getAllRaw('ExportLut', {
    fields: ['arn'],
    filters: { parent: 'AccountingSettings' },
  })) as Any[];
  t.equal(rows.length, 2, 'two LUT rows stored, no duplicates');

  const same = await write('update_accounting_settings', {
    exportLuts: two.after.exportLuts,
  });
  t.equal(same.auditRecord, null, 'the same list again: no change, no audit');

  const cleared = await write('update_accounting_settings', {
    defaultExportType: null,
  });
  t.equal(cleared.after.defaultExportType, null, 'null clears the default');
  t.deepEqual(
    await fyo.db.getAllRaw('SingleValue', {
      fields: ['value'],
      filters: { parent: 'AccountingSettings', fieldname: 'defaultExportType' },
    }),
    [],
    'and no stored value is left'
  );
  await write('update_accounting_settings', { defaultExportType: 'WOPAY' });
});

test('the invoice tools: gstExport given, none, or the party default', async (t) => {
  const def = await sale(ABROAD, '2026-06-10', [
    ['Exp Widget', 2, '1000.00', 'IGST-0'],
  ]);
  t.deepEqual(
    [def.gstExport, def.shippingBill],
    ['WOPAY', null],
    'omitted, to a customer abroad: the company default WOPAY; no bill yet'
  );
  N.A = def.name;
  const none = await sale(
    ABROAD,
    '2026-06-10',
    [['Exp Widget', 1, '1000.00', 'IGST-18']],
    { gstExport: 'none' }
  );
  t.equal(none.gstExport, null, '"none": not an export');
  N.G = none.name;
  const local = await sale(LOCAL, '2026-06-10', [
    ['Exp Widget', 1, '1000.00', 'GST-18'],
  ]);
  t.equal(local.gstExport, null, 'omitted, to a customer in India: none');
  N.L = local.name;
  const wpay = await sale(
    ABROAD,
    '2026-06-11',
    [['Exp Widget', 1, '1000.00', 'IGST-18']],
    { gstExport: 'WPAY' }
  );
  t.equal(wpay.gstExport, 'WPAY', 'WPAY given');
  N.B = wpay.name;

  const purchase = await fails('create_draft_purchase_invoice', {
    party: LOCAL,
    date: '2026-06-10',
    items: [{ item: 'Exp Widget', quantity: 1, rate: '10.00', tax: 'GST-18' }],
    gstExport: 'WPAY',
  });
  t.equal(
    purchase.code,
    'VALIDATION_ERROR',
    'gstExport on a purchase invoice: refused (the input has no such field)'
  );

  // update_draft_invoice: omitted re-takes the default; "none" clears it.
  const upd = await write('update_draft_invoice', {
    schemaName: SI,
    name: N.G,
    party: ABROAD,
    date: '2026-06-10',
    items: [
      { item: 'Exp Widget', quantity: 1, rate: '1000.00', tax: 'IGST-18' },
    ],
    gstExport: 'none',
  });
  t.deepEqual(
    [upd.gstExport, upd.changed],
    [null, false],
    'update with "none": unchanged'
  );
});

test('request_approval refuses what the core would refuse at submit; a change of gstExport makes an approval stale', async (t) => {
  const wrongTax = await sale(
    ABROAD,
    '2026-06-12',
    [['Exp Widget', 1, '1000.00', 'IGST-18']],
    { gstExport: 'WOPAY' }
  );
  const r1 = await fails('request_approval', {
    schemaName: SI,
    name: wrongTax.name,
  });
  t.deepEqual(
    [r1.code, r1.details.coreCode, r1.details.field, r1.details.fix],
    ['BUSINESS_RULE_VIOLATION', 'EXPORT_TAX_MISMATCH', 'name', 'gstExport'],
    `WOPAY with IGST 18%, on name (lead r51), the field to fix named: ${r1.message}`
  );
  const noLut = await sale(
    ABROAD,
    '2028-04-02',
    [['Exp Widget', 1, '1000.00', 'IGST-0']],
    { gstExport: 'WOPAY' }
  );
  const r2 = await fails('request_approval', {
    schemaName: SI,
    name: noLut.name,
  });
  t.deepEqual(
    [
      r2.details.coreCode,
      r2.message.includes('AD290000000002Y 2027-04-01..2028-03-31'),
    ],
    ['EXPORT_LUT_MISSING', true],
    'WOPAY dated after the last LUT: EXPORT_LUT_MISSING, naming the LUTs'
  );
  const indian = await sale(
    LOCAL,
    '2026-06-12',
    [['Exp Widget', 1, '1000.00', 'IGST-18']],
    { gstExport: 'WPAY' }
  );
  const r3 = await fails('request_approval', {
    schemaName: SI,
    name: indian.name,
  });
  t.equal(
    r3.details.coreCode,
    'EXPORT_ADDRESS_NOT_FOREIGN',
    'an export to a customer in India'
  );
  const stored = (await fyo.db.getAllRaw('AgentApproval', {
    fields: ['name'],
    filters: {
      referenceName: ['in', [wrongTax.name, noLut.name, indian.name]],
    },
  })) as Any[];
  t.deepEqual(stored, [], 'no approval was created for any of them');

  // An approved draft whose gstExport changes: the approval is stale.
  const other = await sale(
    ABROAD,
    '2026-06-11',
    [['Exp Widget', 1, '1000.00', 'IGST-18']],
    { gstExport: 'WPAY' }
  );
  const req = await write('request_approval', {
    schemaName: SI,
    name: other.name,
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  const moved = await write('update_draft_invoice', {
    schemaName: SI,
    name: other.name,
    party: ABROAD,
    date: '2026-06-11',
    items: [
      { item: 'Exp Widget', quantity: 1, rate: '1000.00', tax: 'IGST-18' },
    ],
    gstExport: 'none',
  });
  t.deepEqual(
    [moved.changed, moved.approvalsInvalidated],
    [true, [req.approval.id]],
    'WPAY → none after approval: the content moves, the approval is stale'
  );

  await post([
    { schemaName: SI, name: N.A },
    { schemaName: SI, name: N.B },
  ]);
  t.pass('A (WOPAY) and B (WPAY) posted');
});

test('request_batch_approval refuses an export the core would refuse, naming the draft and the code; no batch is made', async (t) => {
  const good = await sale(
    ABROAD,
    '2026-06-13',
    [['Exp Widget', 1, '1000.00', 'IGST-18']],
    { gstExport: 'WPAY' }
  );
  const bad = await sale(
    ABROAD,
    '2026-06-13',
    [['Exp Widget', 1, '1000.00', 'IGST-18']],
    { gstExport: 'WOPAY' }
  );
  const batches = async () =>
    (await fyo.db.getAllRaw('AgentApprovalBatch', { fields: ['name'] })).length;
  const before = await batches();
  const r = await fails('request_batch_approval', {
    documents: [
      { schemaName: SI, name: good.name },
      { schemaName: SI, name: bad.name },
    ],
  });
  t.deepEqual(
    [
      r.code,
      r.details.issues.map((i: Any) => [i.field, i.coreCode]),
      r.details.issues[0].message.includes(bad.name),
    ],
    [
      'BUSINESS_RULE_VIOLATION',
      [['documents[1].name', 'EXPORT_TAX_MISMATCH']],
      true,
    ],
    `WOPAY with IGST 18% in a batch: ${r.message}`
  );
  t.equal(await batches(), before, 'no batch was made, for either draft');
  const alone = await write('request_batch_approval', {
    documents: [{ schemaName: SI, name: good.name }],
  });
  t.ok(alone.batch.id, 'the valid export alone is requested');
});

test('set_shipping_bill: added, corrected, unchanged, repeated; the invoice does not move', async (t) => {
  const hashOf = async (name: string) =>
    documentHash(await fyo.doc.getDoc(SI, name));
  const hashBefore = await hashOf(N.A);

  const added = await write('set_shipping_bill', {
    salesInvoice: N.A,
    portCode: ' inxyz1 ',
    billNumber: 'SB-0001',
    billDate: '2026-06-12',
    customsRate: '1',
  });
  t.deepEqual(
    [
      added.changed,
      added.before,
      added.after.portCode,
      added.after.enteredBy,
      added.after.agentId,
    ],
    [true, null, 'INXYZ1', 'Agent', 'exp-agent'],
    'added: the port code in capitals, entered by the agent'
  );
  t.equal(
    await hashOf(N.A),
    hashBefore,
    "the invoice's content hash is unchanged"
  );
  const inv = await serializeInvoice(fyo, await fyo.doc.getDoc(SI, N.A));
  t.deepEqual(
    [(inv as Any).gstExport, (inv as Any).shippingBill?.billNumber],
    ['WOPAY', 'SB-0001'],
    'the invoice shows its export type and bill'
  );

  const unchanged = await write('set_shipping_bill', {
    salesInvoice: N.A,
    portCode: 'INXYZ1',
    billNumber: 'SB-0001',
    billDate: '2026-06-12',
    customsRate: '1',
  });
  t.deepEqual(
    [unchanged.changed, unchanged.auditRecord],
    [false, null],
    'the same values: no change, no audit'
  );

  const fixed = await write('set_shipping_bill', {
    salesInvoice: N.A,
    portCode: 'INXYZ1',
    billNumber: 'SB-0002',
    billDate: '2026-06-13',
  });
  t.deepEqual(
    [
      fixed.changed,
      fixed.before.billNumber,
      fixed.after.billNumber,
      fixed.after.customsRate,
      fixed.bill.name,
    ],
    [true, 'SB-0001', 'SB-0002', null, added.bill.name],
    'corrected: the same bill, before and after; an omitted customsRate is cleared'
  );
  const kinds = (await audits('ShippingBill')).map((a) => [
    a.kind,
    a.targetName,
  ]);
  t.deepEqual(
    kinds,
    [
      ['ShippingBillAdded', added.bill.name],
      ['ShippingBillChanged', added.bill.name],
    ],
    'audited: added, then changed'
  );

  const again = {
    idempotencyKey: 'exp-ship-repeat-0001',
    agentId: 'exp-agent',
    reason: 'repeat',
    salesInvoice: N.B,
    portCode: 'INABC4',
    billNumber: 'SB-0003',
    billDate: '2026-06-14',
  };
  const first = await call('set_shipping_bill', again);
  const second = await call('set_shipping_bill', again);
  t.deepEqual(
    [
      second.bill.name,
      second.auditRecord,
      (await audits('ShippingBill')).length,
    ],
    [first.bill.name, first.auditRecord, 3],
    'the same key and input again: the original result, nothing written twice'
  );
});

/** The name of each invoice's shipping bill. */
const billName: Record<string, string> = {};

test('set_shipping_bill refusals, on the field', async (t) => {
  billName[N.A] = (
    (await fyo.db.getAllRaw('ShippingBill', {
      fields: ['name'],
      filters: { salesInvoice: N.A },
    })) as Any[]
  )[0].name;
  const local = await fails('set_shipping_bill', {
    salesInvoice: N.L,
    portCode: 'INXYZ1',
    billNumber: 'SB-9',
    billDate: '2026-06-12',
  });
  t.deepEqual(
    [local.code, local.details.coreCode, local.details.field],
    [
      'BUSINESS_RULE_VIOLATION',
      'SHIPPING_BILL_INVOICE_INVALID',
      'salesInvoice',
    ],
    'not an export'
  );
  const port = await fails('set_shipping_bill', {
    salesInvoice: N.A,
    portCode: 'IN-XY1',
    billNumber: 'SB-9',
    billDate: '2026-06-12',
  });
  t.deepEqual(
    [port.details.coreCode, port.details.field],
    ['SHIPPING_BILL_PORT_CODE_INVALID', 'portCode'],
    'a bad port code'
  );
  const missing = await fails('set_shipping_bill', {
    salesInvoice: 'SINV-9999',
    portCode: 'INXYZ1',
    billNumber: 'SB-9',
    billDate: '2026-06-12',
  });
  t.equal(missing.code, 'NOT_FOUND', 'an invoice that does not exist');
  const bill = (await fyo.db.getAllRaw('ShippingBill', {
    fields: ['billNumber'],
    filters: { salesInvoice: N.A },
  })) as Any[];
  t.deepEqual(
    bill,
    [{ billNumber: 'SB-0002' }],
    "A's bill is as corrected, untouched by the refusal"
  );

  // Lead r51 (agent-dev's reading): the tool reads the stored bill, never
  // fyo's cached instance. A refused sync already empties the cache (its
  // transaction's rollback), so the case that bites is an instance someone
  // else in the process changed and didn't save: here, by hand.
  const cached = await fyo.doc.getDoc('ShippingBill', billName[N.A]);
  cached.billNumber = 'SB-UNSAVED';
  cached.portCode = 'INZZZ9';
  const stored = {
    salesInvoice: N.A,
    portCode: 'INXYZ1',
    billNumber: 'SB-0002',
    billDate: '2026-06-13',
  };
  const same = await write('set_shipping_bill', stored);
  t.deepEqual(
    [same.changed, same.auditRecord, same.before.portCode],
    [false, null, 'INXYZ1'],
    'the stored values again, the cached bill changed unsaved: no change, no audit'
  );
  const next = await write('set_shipping_bill', {
    ...stored,
    billNumber: 'SB-0004',
  });
  const audit = (await audits('ShippingBill')).find(
    (r) => r.kind === 'ShippingBillChanged' && r.before.includes('SB-0002')
  );
  t.deepEqual(
    [
      next.before.billNumber,
      next.before.portCode,
      audit ? JSON.parse(audit.before).portCode : null,
      audit ? JSON.parse(audit.after).billNumber : null,
    ],
    ['SB-0002', 'INXYZ1', 'INXYZ1', 'SB-0004'],
    'a correction: before is the stored bill, in the result and in its AuditRecord'
  );
  await write('set_shipping_bill', stored);
});

test('get_gstr1 csv: exp and cdnur (UR Type); get_gst_register export columns', async (t) => {
  // A credit note on A.
  const note = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: SI,
    invoice: N.A,
    date: '2026-06-20',
    lines: [{ item: 'Exp Widget', quantity: 1 }],
  });
  t.equal(note.gstExport, 'WOPAY', "the note takes its invoice's gstExport");
  await post([{ schemaName: SI, name: note.name }]);

  const period = { fromDate: '2026-06-01', toDate: '2026-06-30' };
  const exp = await call('get_gstr1', {
    ...period,
    format: 'csv',
    table: 'exp',
  });
  const lines = exp.csv.trim().split('\n');
  t.deepEqual(
    lines,
    [
      'Export Type,Invoice Number,Invoice date,Invoice Value,Port Code,Shipping Bill Number,Shipping Bill Date,Rate,Taxable Value,Integrated Tax Amount,Central Tax Amount,State/UT Tax Amount,Cess Amount',
      `WOPAY,${N.A},2026-06-10,2000.00,INXYZ1,SB-0002,2026-06-13,0,2000.00,0.00,0.00,0.00,0.00`,
      `WPAY,${N.B},2026-06-11,1180.00,INABC4,SB-0003,2026-06-14,18,1000.00,180.00,0.00,0.00,0.00`,
    ],
    'exp: the header pinned, A and B with their bills'
  );
  const cdnur = await call('get_gstr1', {
    ...period,
    format: 'csv',
    table: 'cdnur',
  });
  const c = cdnur.csv.trim().split('\n');
  t.equal(c[0].split(',')[0], 'UR Type', 'cdnur: UR Type first');
  t.deepEqual(
    c.slice(1).map((l: string) => l.split(',').slice(0, 2)),
    [['EXPWOP', note.name]],
    "cdnur: A's note, EXPWOP"
  );
  const reg = await call('get_gst_register', {
    kind: 'sales',
    ...period,
    format: 'csv',
  });
  const header = reg.csv.split('\n')[0].split(',');
  t.deepEqual(
    header.slice(-4),
    ['Export type', 'Port code', 'Shipping bill number', 'Shipping bill date'],
    'the register CSV ends with the export columns'
  );
  const json = await call('get_gstr1', period);
  t.deepEqual(
    json.exp.map((r: Any) => r.invoice),
    [N.A, N.B],
    'json: exp lists A and B'
  );
});

test("a non-export error from the export checks is rethrown as it is: a database error's bound values never reach the answer (verifier-2 r36 note 1, lead r53/r56)", async (t) => {
  // A database-shaped error carrying a marker, as knex's carry their bound
  // values (#31 r71). Rethrown, toAgentToolError masks it; wrapped into a
  // refusal, its text would be returned.
  const MARKER = 'SECRET-BINDING-53';
  const dbError = () =>
    new Error(
      `select * from \`SalesInvoice\` where \`name\` = '${MARKER}' - SQLITE_ERROR: no such column`
    );
  // The module objects the code calls through (CommonJS, live bindings).
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const exportsModule = require('models/regionalModels/in/exports');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const billModule = require('models/regionalModels/in/ShippingBill');
  const realCheck = exportsModule.assertExportPostable;
  const realValidate = billModule.ShippingBill.prototype.validate;
  const draft = await sale(
    ABROAD,
    '2026-06-15',
    [['Exp Widget', 1, '1000.00', 'IGST-18']],
    { gstExport: 'WPAY' }
  );
  let request: Any = null;
  let bill: Any = null;
  try {
    exportsModule.assertExportPostable = () => Promise.reject(dbError());
    request = await fails('request_approval', {
      schemaName: SI,
      name: draft.name,
    });
    billModule.ShippingBill.prototype.validate = () =>
      Promise.reject(dbError());
    bill = await fails('set_shipping_bill', {
      salesInvoice: N.A,
      portCode: 'INXYZ1',
      billNumber: 'SB-0005',
      billDate: '2026-06-13',
    });
  } finally {
    exportsModule.assertExportPostable = realCheck;
    billModule.ShippingBill.prototype.validate = realValidate;
  }
  for (const [label, r] of [
    ['request_approval', request],
    ['set_shipping_bill', bill],
  ] as const) {
    t.deepEqual(
      [r?.code, JSON.stringify(r).includes(MARKER)],
      ['EXECUTION_ERROR', false],
      `${label}: the database error is masked (${String(r?.message)})`
    );
  }
});

test('close', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
  t.pass('closed');
});
