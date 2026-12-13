/**
 * #52 (lead core-task r45 3 / r46): a company outside India has no export
 * tables (`ShippingBill`, `ExportLut`) and no `gstExport`. Nothing that
 * reaches them may query them there: each asks `hasIndiaExports` first.
 *
 * - The core: `exportLutsOf` [], `defaultGstExportFor` null,
 *   `assertExportPostable` and `assertNoShippingBill` do nothing, and the GST
 *   register, GSTR-1 and the 3B figures run (they are India's, but called
 *   for another company they must not fail on a missing table).
 * - The tools: a sale and its credit note are drafted, approved and posted
 *   (request_approval runs the export pre-check); a cancelled sale deletes;
 *   get_gstr1 and get_gst_register refuse in words (BUSINESS_RULE_VIOLATION,
 *   on region), as does set_shipping_bill; gstExport and exportLuts are
 *   refused as India's; an invoice serializes without gstExport.
 *
 * A synthetic US company, party and figures (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import {
  assertExportPostable,
  assertNoShippingBill,
  defaultGstExportFor,
  exportLutsOf,
  hasIndiaExports,
} from 'models/regionalModels/in/exports';
import { getGstRegister } from 'reports/in/gstRegister';
import { getGstr1, getGstr3bFigures } from 'reports/in/gstReturns';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-elsewhere-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `els-${tool}-${++seq}`,
      agentId: 'els-agent',
      reason: 'elsewhere test',
      ...input,
    })
  ).result as Any;
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (e) {
    return e as Any;
  }
  throw new Error(`${tool} did not fail`);
}
async function post(schemaName: string, name: string, action = 'submit') {
  const req = await write('request_approval', {
    schemaName,
    name,
    ...(action === 'cancel' ? { action } : {}),
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  await write(action === 'cancel' ? 'cancel_document' : 'submit_document', {
    schemaName,
    name,
  });
}

const BUYER = 'Lakeside Supply Co';
const SI = 'SalesInvoice';
const N: Record<string, string> = {};

test('setup: a US company, a customer abroad (in Canada), an item', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Elsewhere Synthetic Inc',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_party', { name: BUYER, role: 'Customer' });
  await write('set_party_contact', {
    party: BUYER,
    address: {
      addressLine1: '3 Example Lane',
      city: 'Toronto',
      country: 'Canada',
    },
  });
  await write('create_item', {
    name: 'Els Widget',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    rate: '100.00',
    tax: null,
  });
  t.deepEqual(
    [
      hasIndiaExports(fyo),
      Boolean(fyo.schemaMap.ShippingBill),
      Boolean(fyo.schemaMap.ExportLut),
    ],
    [false, false, false],
    'no export tables in this company'
  );
});

test('the tools: a sale to a customer abroad and its credit note post; a cancelled sale deletes', async (t) => {
  const sale = await write('create_draft_sales_invoice', {
    party: BUYER,
    date: '2026-06-10',
    items: [{ item: 'Els Widget', quantity: 2, rate: '100.00', tax: null }],
  });
  N.sale = sale.name;
  t.notOk('gstExport' in sale, 'no gstExport on the invoice (not India)');
  await post(SI, N.sale);

  const note = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: SI,
    invoice: N.sale,
    date: '2026-06-12',
    lines: [{ item: 'Els Widget', quantity: 1 }],
  });
  N.note = note.name;
  // request_approval runs the export pre-check on the note: it must not
  // read its invoice's gstExport, a column this company doesn't have.
  await post(SI, N.note);
  const raw = (await fyo.db.getAllRaw(SI, {
    fields: ['name', 'submitted'],
    filters: { name: ['in', [N.sale, N.note]] },
  })) as Any[];
  t.deepEqual(
    raw.map((r) => Boolean(r.submitted)),
    [true, true],
    'both posted'
  );

  const gone = await write('create_draft_sales_invoice', {
    party: BUYER,
    date: '2026-06-15',
    items: [{ item: 'Els Widget', quantity: 1, rate: '100.00', tax: null }],
  });
  await post(SI, gone.name);
  await post(SI, gone.name, 'cancel');
  await (await fyo.doc.getDoc(SI, gone.name)).delete();
  t.notOk(
    await fyo.db.exists(SI, gone.name),
    'cancelled, then deleted: no shipping-bill check queried'
  );
});

test('the core: the export helpers answer without a query; the GST reports run', async (t) => {
  const note = await fyo.doc.getDoc(SI, N.note);
  const sale = await fyo.doc.getDoc(SI, N.sale);
  t.deepEqual(await exportLutsOf(fyo), [], 'exportLutsOf: none');
  t.equal(await defaultGstExportFor(fyo, BUYER), null, 'no default export');
  await assertExportPostable(note);
  await assertExportPostable(sale);
  await assertNoShippingBill(sale);
  t.pass('assertExportPostable and assertNoShippingBill: nothing to refuse');

  const reg = await getGstRegister(fyo, {
    kind: 'sales',
    fromDate: '2026-06-01',
    toDate: '2026-06-30',
  });
  t.ok(Array.isArray(reg.rows), `the register runs (${reg.rows.length} rows)`);
  const g = await getGstr1(fyo, '2026-06-01', '2026-06-30');
  t.deepEqual(g.exp, [], 'GSTR-1 runs; no 6A rows');
  const f = await getGstr3bFigures(fyo, '2026-06-01', '2026-06-30');
  t.ok(f.outward.zeroRated, 'the 3B figures run');
});

test('the tools refuse in words: the GST tools, set_shipping_bill, gstExport, exportLuts', async (t) => {
  for (const tool of ['get_gstr1', 'get_gst_register']) {
    const r = (await invokeAgentTool(fyo, tool, {
      fromDate: '2026-06-01',
      toDate: '2026-06-30',
      ...(tool === 'get_gst_register' ? { kind: 'sales' } : {}),
    }).catch((e) => e)) as Any;
    t.deepEqual(
      [r.code, r.details?.field],
      ['BUSINESS_RULE_VIOLATION', 'region'],
      `${tool}: ${r.message}`
    );
  }
  const bill = await fails('set_shipping_bill', {
    salesInvoice: N.sale,
    portCode: 'INXYZ1',
    billNumber: 'SB-1',
    billDate: '2026-06-11',
  });
  t.deepEqual(
    [bill.code, bill.details?.field],
    ['BUSINESS_RULE_VIOLATION', 'salesInvoice'],
    `set_shipping_bill: ${bill.message}`
  );
  const marked = await fails('create_draft_sales_invoice', {
    party: BUYER,
    date: '2026-06-16',
    gstExport: 'WPAY',
    items: [{ item: 'Els Widget', quantity: 1, rate: '100.00', tax: null }],
  });
  t.equal(marked.code, 'VALIDATION_ERROR', `gstExport: ${marked.message}`);
  const luts = await fails('update_accounting_settings', {
    exportLuts: [
      { arn: 'AD000000000001X', fromDate: '2026-04-01', toDate: '2027-03-31' },
    ],
  });
  t.ok(luts.code, `exportLuts: ${String(luts.code)} ${luts.message}`);
});

test('close', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
});
