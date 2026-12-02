/**
 * Pacioli (#61, lead r97/r98): the order tools for a foreign-currency
 * order. The rule is the core's (#61 part 1, models/baseModels/Order/
 * orderDocuments.ts, pinned by testOrderForeign); these pins are the
 * tools' side:
 *
 * - draft_invoice_from_order, draft_shipment_from_order and
 *   draft_receipt_from_order no longer refuse a foreign-currency order:
 *   they take `exchangeRate`, the day's rate, and pass it to the core.
 * - Without it: VALIDATION_ERROR on `exchangeRate` (reason
 *   EXCHANGE_RATE_REQUIRED), nothing drafted.
 * - A rate on an order in the company's currency: VALIDATION_ERROR on
 *   `exchangeRate`, nothing drafted.
 * - An order whose currency isn't its party's (one saved before the core
 *   refused it at save): BUSINESS_RULE_VIOLATION on `order` (reason
 *   CURRENCY_MISMATCH), nothing drafted.
 *
 * A synthetic VND company (TT133); all names and figures are made up
 * (shared rule 9).
 */
import { confirmOrder } from 'models/baseModels/Order/orderActions';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-order-fx-tools-01';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const code = new Map<string, string>();
const acc = (c: string) => code.get(c)!;
let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `order-fx-tools-${tool}-${++seq}`,
      agentId: 'order-fx-tools-agent',
      reason: 'order fx tools test',
      ...input,
    })
  ).result as Any;
const refused = async (tool: string, input: Record<string, unknown>) => {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} was not refused`);
};
/** Documents drafted so far, by schema (a refusal must draft none). */
const drafted = async () => {
  const out: Record<string, number> = {};
  for (const schema of ['SalesInvoice', 'PurchaseInvoice', 'Shipment', 'PurchaseReceipt'])
    out[schema] = (await fyo.db.getAllRaw(schema, { fields: ['name'] })).length;
  return out;
};
const raw = async (schema: string, name: string, fields: string[]) =>
  (
    (await fyo.db.getAllRaw(schema, {
      fields,
      filters: { name },
    })) as Any[]
  )[0];
const lineRate = async (schema: string, name: string) =>
  Number(
    (
      (await fyo.db.getAllRaw(`${schema}Item`, {
        fields: ['rate'],
        filters: { parent: name },
      })) as Any[]
    )[0]?.rate
  );

async function order(side: 'sales' | 'purchase', party: string, rate: string, exchangeRate?: string) {
  const o = await write(`create_draft_${side}_order`, {
    party,
    date: '2026-04-01',
    items: [{ item: 'Thùng FX', quantity: 10, rate, tax: null }],
    ...(exchangeRate ? { exchangeRate } : {}),
  });
  await write('confirm_order', { order: o.name, reason: 'accepted' });
  return o.name as string;
}

test('setup: a VND company, a USD customer and supplier, a VND customer, a stocked item', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Công ty TNHH Công Cụ Ngoại Tệ',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[]) {
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  }
  // USD parties posting to the VND receivable / payable, as #5's invoices
  // do (through the core, as testOrderForeign does).
  for (const [name, role, account] of [
    ['Harbor FX LLC', 'Customer', '131'],
    ['Pacific FX Inc', 'Supplier', '331'],
  ] as const) {
    await fyo.doc
      .getNewDoc('Party', { name, role, currency: 'USD', defaultAccount: acc(account) })
      .sync();
  }
  await write('create_party', {
    name: 'Khách FX Nội Địa',
    role: 'Customer',
    defaultAccount: acc('131'),
  });
  await write('create_location', { name: 'Kho FX' });
  await write('create_item', {
    name: 'Thùng FX',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: acc('5111'),
    tax: null,
    trackItem: true,
  });
  t.pass('ready');
});

let usdSales = '';
test("a USD sales order's invoice: no rate refused on exchangeRate; made at the rate given", async (t) => {
  usdSales = await order('sales', 'Harbor FX LLC', '120.50', '24000');
  const before = await drafted();
  const none = await refused('draft_invoice_from_order', {
    order: usdSales,
    date: '2026-04-05',
  });
  t.deepEqual(
    [none.code, none.details?.field, none.details?.reason],
    ['VALIDATION_ERROR', 'exchangeRate', 'EXCHANGE_RATE_REQUIRED'],
    'no rate: VALIDATION_ERROR on exchangeRate (EXCHANGE_RATE_REQUIRED)'
  );
  t.ok(/in USD/.test(none.message), `in the core's words (${none.message.slice(0, 70)}…)`);
  t.deepEqual(await drafted(), before, 'nothing drafted');

  const made = await write('draft_invoice_from_order', {
    order: usdSales,
    date: '2026-04-05',
    exchangeRate: '25000',
  });
  t.equal(made.draft.schemaName, 'SalesInvoice', `drafted ${made.draft.name}`);
  const inv = await raw('SalesInvoice', made.draft.name, ['currency', 'exchangeRate', 'order']);
  t.deepEqual(
    [inv.currency, Number(inv.exchangeRate), inv.order],
    ['USD', 25000, usdSales],
    "in USD at the day's 25000, not the order's 24000; linked to the order"
  );
});

test("a USD sales order's shipment: no rate refused; its lines in VND at the rate given", async (t) => {
  const before = await drafted();
  const none = await refused('draft_shipment_from_order', {
    order: usdSales,
    date: '2026-04-06',
    location: 'Kho FX',
  });
  t.deepEqual(
    [none.code, none.details?.field, none.details?.reason],
    ['VALIDATION_ERROR', 'exchangeRate', 'EXCHANGE_RATE_REQUIRED'],
    'no rate: VALIDATION_ERROR on exchangeRate'
  );
  t.deepEqual(await drafted(), before, 'nothing drafted');
  const made = await write('draft_shipment_from_order', {
    order: usdSales,
    date: '2026-04-06',
    location: 'Kho FX',
    exchangeRate: '25000',
  });
  t.equal(made.draft.schemaName, 'Shipment', `drafted ${made.draft.name}`);
  t.equal(
    await lineRate('Shipment', made.draft.name),
    3012500,
    'its line: 120.50 × 25000 = 3,012,500 VND'
  );
});

test("a USD purchase order's receipt: at the rate given", async (t) => {
  const po = await order('purchase', 'Pacific FX Inc', '80.00', '24000');
  const made = await write('draft_receipt_from_order', {
    order: po,
    date: '2026-04-07',
    location: 'Kho FX',
    exchangeRate: '25500',
  });
  t.equal(made.draft.schemaName, 'PurchaseReceipt', `drafted ${made.draft.name}`);
  t.equal(
    await lineRate('PurchaseReceipt', made.draft.name),
    2040000,
    'its line: 80.00 × 25500 = 2,040,000 VND'
  );
});

test("a VND order: a rate refused on exchangeRate; none needed", async (t) => {
  const vnd = await order('sales', 'Khách FX Nội Địa', '150000');
  const before = await drafted();
  for (const tool of ['draft_invoice_from_order', 'draft_shipment_from_order']) {
    const err = await refused(tool, {
      order: vnd,
      date: '2026-04-05',
      exchangeRate: '25000',
      ...(tool === 'draft_shipment_from_order' ? { location: 'Kho FX' } : {}),
    });
    t.deepEqual(
      [err.code, err.details?.field],
      ['VALIDATION_ERROR', 'exchangeRate'],
      `${tool}: a rate on a VND order, VALIDATION_ERROR on exchangeRate`
    );
  }
  t.deepEqual(await drafted(), before, 'nothing drafted');
  const made = await write('draft_invoice_from_order', { order: vnd, date: '2026-04-05' });
  t.equal(made.draft.schemaName, 'SalesInvoice', 'without one: drafted, as before');
});

test("an order whose currency isn't its party's: refused on order (CURRENCY_MISMATCH), nothing drafted", async (t) => {
  // A USD order for the VND customer. The core refuses one at save since
  // #61 part 2 (lead r60), so this is an order saved before that: made in
  // VND and confirmed, then its stored row put in USD (as testOrderForeign's
  // oldOrder does).
  const o = fyo.doc.getNewDoc('SalesOrder', {
    party: 'Khách FX Nội Địa',
    date: '2026-04-01',
  });
  await o.append('items', { item: 'Thùng FX', transferQuantity: 2, rate: fyo.pesa(50) });
  await o.sync();
  await confirmOrder(fyo, {
    schemaName: 'SalesOrder' as Any,
    name: o.name!,
    by: 'order-fx-tools-agent',
    reason: 'thử nghiệm',
  });
  await fyo.db.update('SalesOrder', { name: o.name!, currency: 'USD', exchangeRate: 24000 });
  const before = await drafted();
  const err = await refused('draft_invoice_from_order', {
    order: o.name,
    date: '2026-04-05',
    exchangeRate: '25000',
  });
  t.deepEqual(
    [err.code, err.details?.field, err.details?.reason],
    ['BUSINESS_RULE_VIOLATION', 'order', 'CURRENCY_MISMATCH'],
    'BUSINESS_RULE_VIOLATION on order (CURRENCY_MISMATCH)'
  );
  t.ok(
    err.message.includes('USD') && err.message.includes('VND'),
    `naming both currencies (${err.message.slice(0, 80)}…)`
  );
  t.deepEqual(await drafted(), before, 'nothing drafted');
});

closeTestFyo(fyo, __filename);
