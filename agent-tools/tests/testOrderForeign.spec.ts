/**
 * Pacioli (#61 part 1, core-dev-2): documents made from a foreign-currency
 * order take the day's rate from the caller, required, never the order's
 * own (which is for information only, as the #47 plan says).
 *
 * - draftInvoiceFromOrder: a USD sales order's invoice is refused without a
 *   rate (EXCHANGE_RATE_REQUIRED), and made at the rate given (not the
 *   order's 24000); a rate on a VND order is refused.
 * - draftStockTransferFromOrder: a USD purchase order's receipt is refused
 *   without a rate, and its lines are in VND at the rate given.
 * - The invoice settled later at another rate: the exchange difference as
 *   for any foreign invoice (#5), through create_draft_payment.
 * - Lead r60: an order whose currency isn't its party's is refused at save
 *   (CURRENCY_MISMATCH); one saved before is untouched, and its invoice is
 *   refused (verifier-2 r67); create_draft_sales_order, get_order and
 *   list_orders as before.
 *
 * A synthetic VND company (TT133); all names and figures are made up
 * (shared rule 9).
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { confirmOrder } from 'models/baseModels/Order/orderActions';
import {
  draftInvoiceFromOrder,
  draftStockTransferFromOrder,
} from 'models/baseModels/Order/orderDocuments';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-order-foreign-01';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const code = new Map<string, string>();
const acc = (c: string) => code.get(c)!;
let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `order-fx-${tool}-${++seq}`,
      agentId: 'order-fx-agent',
      reason: 'order fx test',
      ...input,
    })
  ).result as Any;
const refusal = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (e) {
    return `${String((e as Any).code ?? '')} ${(e as Error).message}`;
  }
  return 'not refused';
};
const who = { by: 'order-fx-agent', reason: 'thử nghiệm' };
async function order(
  schemaName: ModelNameEnum.SalesOrder | ModelNameEnum.PurchaseOrder,
  party: string,
  item: string,
  quantity: number,
  rate: number,
  extra: Record<string, unknown> = {}
) {
  const o = fyo.doc.getNewDoc(schemaName, {
    party,
    date: '2026-04-01',
    ...extra,
  });
  await o.append('items', {
    item,
    transferQuantity: quantity,
    rate: fyo.pesa(rate),
  });
  await o.sync();
  await confirmOrder(fyo, { schemaName, name: o.name!, ...who });
  return o.name!;
}
/**
 * An order saved before lead r60's refusal at save: made in its party's
 * currency, confirmed, then given `currency` (and `exchangeRate`) in the
 * stored row, as such an order was saved.
 */
async function oldOrder(
  party: string,
  currency: string,
  exchangeRate: number,
  confirm = true
) {
  const own =
    ((await fyo.getValue('Party', party, 'currency')) as string) || 'VND';
  const o = fyo.doc.getNewDoc(ModelNameEnum.SalesOrder, {
    party,
    date: '2026-04-01',
    currency: own,
    exchangeRate: own === 'VND' ? 1 : 24000,
  });
  await o.append('items', {
    item: 'Thùng Hàng',
    transferQuantity: 10,
    rate: fyo.pesa(120.5),
  });
  await o.sync();
  if (confirm) {
    await confirmOrder(fyo, {
      schemaName: ModelNameEnum.SalesOrder,
      name: o.name!,
      ...who,
    });
  }
  await fyo.db.update(ModelNameEnum.SalesOrder, {
    name: o.name!,
    currency,
    exchangeRate,
  });
  fyo.doc.removeFromCache(ModelNameEnum.SalesOrder, o.name!);
  return o.name!;
}
const getDoc = async (schema: string, name: string) =>
  (await fyo.doc.getDoc(schema, name, { skipDocumentCache: true })) as Any;
async function post(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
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
  return write('submit_document', { schemaName, name });
}
const rowsOf = async (referenceName: string) => {
  const out: Record<string, number> = {};
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName, reverted: false },
  })) as Any[]) {
    out[r.account] = (out[r.account] ?? 0) + Number(r.debit) - Number(r.credit);
  }
  return out;
};

test('setup: a VND company, a USD customer and supplier, a VND customer, a stocked item', async () => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Công ty TNHH Đơn Hàng Ngoại Tệ',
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
  for (const [c, parent, name] of [
    ['1121-02', '1121', 'Ngân hàng B (VND)'],
    ['515-05', '515', 'Lãi tỷ giá (thử nghiệm)'],
    ['635-05', '635', 'Lỗ tỷ giá (thử nghiệm)'],
  ] as const) {
    code.set(c, (await createSubAccount(fyo, { parent, code: c, name })).name);
  }
  await write('update_accounting_settings', {
    exchangeGainAccount: acc('515-05'),
    exchangeLossAccount: acc('635-05'),
    enablePartialPayment: true,
  });
  // A USD party posting to the VND receivable / payable (as #5's invoices
  // do): through the core, as the tool asks a default account in the
  // party's currency.
  for (const [name, role, account] of [
    ['Harbor Orders LLC', 'Customer', '131'],
    ['Pacific Supply Inc', 'Supplier', '331'],
  ] as const) {
    await fyo.doc
      .getNewDoc('Party', {
        name,
        role,
        currency: 'USD',
        defaultAccount: acc(account),
      })
      .sync();
  }
  await write('create_party', {
    name: 'Khách Nội Địa',
    role: 'Customer',
    defaultAccount: acc('131'),
  });
  await write('create_item', {
    name: 'Thùng Hàng',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: acc('5111'),
    tax: null,
    trackItem: true,
  });
});

let invoiceName = '';
test("a USD sales order's invoice: refused without a rate; made at the rate given, not the order's own", async (t) => {
  const so = await order(
    ModelNameEnum.SalesOrder,
    'Harbor Orders LLC',
    'Thùng Hàng',
    10,
    120.5,
    { currency: 'USD', exchangeRate: 24000 }
  );
  const ref = { schemaName: ModelNameEnum.SalesOrder as const, name: so };
  const none = await refusal(() =>
    draftInvoiceFromOrder(fyo, { ...ref, date: '2026-04-05' })
  );
  t.ok(
    none.startsWith('EXCHANGE_RATE_REQUIRED') &&
      none.includes('in USD') &&
      none.includes("the order's own rate is for information only"),
    `no rate: refused (${none.slice(0, 90)})`
  );
  const made = await draftInvoiceFromOrder(fyo, {
    ...ref,
    date: '2026-04-05',
    exchangeRate: 25000,
  });
  invoiceName = made.name;
  const inv = await getDoc(ModelNameEnum.SalesInvoice, made.name);
  t.deepEqual(
    [
      inv.currency,
      Number(inv.exchangeRate),
      inv.grandTotal.float,
      inv.baseGrandTotal.float,
    ],
    ['USD', 25000, 1205, 30125000],
    'USD 1205 (10 × 120.50, as ordered) at 25000 = VND 30,125,000; not 24000'
  );
});

test('a VND order: a rate is refused; without one the invoice is made', async (t) => {
  const so = await order(
    ModelNameEnum.SalesOrder,
    'Khách Nội Địa',
    'Thùng Hàng',
    2,
    500000
  );
  const ref = { schemaName: ModelNameEnum.SalesOrder as const, name: so };
  const withRate = await refusal(() =>
    draftInvoiceFromOrder(fyo, { ...ref, exchangeRate: 25000 })
  );
  t.ok(
    withRate.startsWith('VALIDATION_ERROR') &&
      withRate.includes("in the company's currency"),
    `a rate on a VND order: refused (${withRate.slice(0, 80)})`
  );
  const made = await draftInvoiceFromOrder(fyo, ref);
  const inv = await getDoc(ModelNameEnum.SalesInvoice, made.name);
  t.deepEqual(
    [inv.currency, Number(inv.exchangeRate)],
    ['VND', 1],
    'without one: VND at 1'
  );
});

test("verifier-2 r67: an order whose currency isn't its party's: its invoice is refused, naming both, and nothing is drafted", async (t) => {
  const invoices = async () =>
    (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, { fields: ['name'] }))
      .length;
  const before = await invoices();
  // Orders saved before lead r60 (a new one is refused at save, below).
  // a: a USD order for a VND customer.
  const usdForVnd = await oldOrder('Khách Nội Địa', 'USD', 24000);
  const a = await refusal(() =>
    draftInvoiceFromOrder(fyo, {
      schemaName: ModelNameEnum.SalesOrder,
      name: usdForVnd,
      exchangeRate: 25000,
    })
  );
  t.ok(
    a.startsWith('CURRENCY_MISMATCH') &&
      a.includes(`${usdForVnd} is in USD`) &&
      a.includes('Khách Nội Địa is invoiced in VND'),
    `a: a USD order for a VND customer, at 25000: refused, naming both (${a.slice(
      0,
      90
    )})`
  );
  // c: an order for the USD customer left in the company's currency.
  const vndForUsd = await oldOrder('Harbor Orders LLC', 'VND', 1);
  for (const exchangeRate of [undefined, 25000]) {
    const c = await refusal(() =>
      draftInvoiceFromOrder(fyo, {
        schemaName: ModelNameEnum.SalesOrder,
        name: vndForUsd,
        ...(exchangeRate ? { exchangeRate } : {}),
      })
    );
    t.ok(
      c.startsWith('CURRENCY_MISMATCH') &&
        c.includes(`${vndForUsd} is in VND`) &&
        c.includes('Harbor Orders LLC is invoiced in USD'),
      `c: a VND order for a USD customer, ${
        exchangeRate ? 'at 25000' : 'no rate'
      }: refused, naming both (${c.slice(0, 80)})`
    );
  }
  t.equal(await invoices(), before, 'no invoice drafted');
});

test("lead r60: an order in a currency other than its party's is refused at save; one saved before is untouched; create_order and the order views as before", async (t) => {
  const count = async (schemaName: string) =>
    (await fyo.db.getAllRaw(schemaName, { fields: ['name'] })).length;
  const before = {
    so: await count(ModelNameEnum.SalesOrder),
    po: await count(ModelNameEnum.PurchaseOrder),
  };
  const saved = (
    schemaName: ModelNameEnum.SalesOrder | ModelNameEnum.PurchaseOrder,
    party: string,
    extra: Record<string, unknown> = {}
  ) =>
    refusal(async () => {
      const o = fyo.doc.getNewDoc(schemaName, {
        party,
        date: '2026-04-02',
        ...extra,
      });
      await o.append('items', {
        item: 'Thùng Hàng',
        transferQuantity: 1,
        rate: fyo.pesa(100),
      });
      await o.sync();
    });
  const a = await saved(ModelNameEnum.SalesOrder, 'Khách Nội Địa', {
    currency: 'USD',
    exchangeRate: 24000,
  });
  t.ok(
    a.startsWith('CURRENCY_MISMATCH') &&
      a.includes('is in USD') &&
      a.includes('Khách Nội Địa is invoiced in VND') &&
      a.includes('Nothing was saved'),
    `a USD sales order for a VND customer: refused at save (${a.slice(0, 90)})`
  );
  const b = await saved(ModelNameEnum.SalesOrder, 'Harbor Orders LLC');
  t.ok(
    b.startsWith('CURRENCY_MISMATCH') &&
      b.includes('is in VND') &&
      b.includes('Harbor Orders LLC is invoiced in USD'),
    `a sales order for a USD customer left in VND: refused (${b.slice(0, 80)})`
  );
  const c = await saved(ModelNameEnum.PurchaseOrder, 'Pacific Supply Inc', {
    currency: 'VND',
  });
  t.ok(
    c.startsWith('CURRENCY_MISMATCH') &&
      c.includes('Pacific Supply Inc is invoiced in USD'),
    `a purchase order for a USD supplier in VND: refused (${c.slice(0, 80)})`
  );
  t.deepEqual(
    {
      so: await count(ModelNameEnum.SalesOrder),
      po: await count(ModelNameEnum.PurchaseOrder),
    },
    before,
    'nothing saved'
  );

  // A draft saved in USD for the USD customer, its currency then changed.
  const draft = fyo.doc.getNewDoc(ModelNameEnum.SalesOrder, {
    party: 'Harbor Orders LLC',
    date: '2026-04-02',
    currency: 'USD',
    exchangeRate: 24000,
  });
  await draft.append('items', {
    item: 'Thùng Hàng',
    transferQuantity: 1,
    rate: fyo.pesa(100),
  });
  await draft.sync();
  t.pass(`a USD draft for the USD customer: saved (${draft.name!})`);
  await draft.set('currency', 'VND');
  const d = await refusal(() => draft.sync());
  t.ok(
    d.startsWith('CURRENCY_MISMATCH'),
    `its currency changed to VND: refused (${d.slice(0, 60)})`
  );
  t.equal(
    (
      (await fyo.db.get(ModelNameEnum.SalesOrder, draft.name!, [
        'currency',
      ])) as Any
    ).currency,
    'USD',
    'the stored draft is still USD'
  );

  // An order saved before: a re-save that keeps its party and currency,
  // and confirming it, go through.
  const old = await oldOrder('Harbor Orders LLC', 'VND', 1, false);
  const oldDoc = await getDoc(ModelNameEnum.SalesOrder, old);
  await oldDoc.set('terms', 'Giao trong tuần');
  const e = await refusal(() => oldDoc.sync());
  t.equal(e, 'not refused', 'an order saved before, re-saved as it is: saved');
  await confirmOrder(fyo, {
    schemaName: ModelNameEnum.SalesOrder,
    name: old,
    ...who,
  });
  t.equal(
    (
      (await fyo.db.get(ModelNameEnum.SalesOrder, old, [
        'status',
        'currency',
      ])) as Any
    ).status,
    'confirmed',
    'and confirmed'
  );

  // create_draft_sales_order sets the party's currency, as before.
  const usd = await write('create_draft_sales_order', {
    party: 'Harbor Orders LLC',
    date: '2026-04-02',
    exchangeRate: '24000',
    items: [{ item: 'Thùng Hàng', quantity: 2, rate: '100', tax: null }],
  });
  const vnd = await write('create_draft_sales_order', {
    party: 'Khách Nội Địa',
    date: '2026-04-02',
    items: [{ item: 'Thùng Hàng', quantity: 2, rate: '2500000', tax: null }],
  });
  const usdRow = (await fyo.db.get(ModelNameEnum.SalesOrder, usd.name, [
    'currency',
  ])) as Any;
  const vndRow = (await fyo.db.get(ModelNameEnum.SalesOrder, vnd.name, [
    'currency',
  ])) as Any;
  t.deepEqual(
    [usdRow.currency, vndRow.currency],
    ['USD', 'VND'],
    `create_draft_sales_order: the USD customer's in USD, the VND customer's in VND (${String(
      usd.name
    )}, ${String(vnd.name)})`
  );

  // The order views (#47's pages read get_order and list_orders).
  const got = (await invokeAgentTool(fyo, 'get_order', { order: old }))
    .result as Any;
  t.equal(got.order.name, old, 'get_order reads the order saved before');
  const all = (await invokeAgentTool(fyo, 'list_orders', { filter: 'all' }))
    .result as Any;
  t.ok(
    [old, usd.name, vnd.name].every((n) =>
      all.orders.some((o: Any) => o.name === n)
    ),
    'list_orders lists it and both new ones'
  );
});

test("a USD purchase order's receipt: refused without a rate; its lines in VND at the rate given", async (t) => {
  const po = await order(
    ModelNameEnum.PurchaseOrder,
    'Pacific Supply Inc',
    'Thùng Hàng',
    8,
    80,
    { currency: 'USD', exchangeRate: 24000 }
  );
  const ref = { schemaName: ModelNameEnum.PurchaseOrder as const, name: po };
  const none = await refusal(() =>
    draftStockTransferFromOrder(fyo, {
      ...ref,
      date: '2026-04-03',
      location: 'Stores',
    })
  );
  t.ok(
    none.startsWith('EXCHANGE_RATE_REQUIRED') && none.includes('receipt'),
    `no rate: refused (${none.slice(0, 80)})`
  );
  const made = await draftStockTransferFromOrder(fyo, {
    ...ref,
    date: '2026-04-03',
    location: 'Stores',
    exchangeRate: 25500,
  });
  const pr = await getDoc(ModelNameEnum.PurchaseReceipt, made.name);
  t.equal(
    pr.items[0].rate.float,
    2040000,
    'USD 80 at 25500 = VND 2,040,000 a unit (not 24000)'
  );
});

test('the invoice settled at another rate: the exchange difference, as for any foreign invoice (#5)', async (t) => {
  await post(ModelNameEnum.SalesInvoice, invoiceName);
  const pay = await write('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: invoiceName,
    amount: '1205.00',
    exchangeRate: '25600',
    date: '2026-04-20',
    cashAccount: acc('1121-02'),
    paymentMethod: 'Cash',
  });
  t.equal(pay.payment, null, 'a settlement journal, not a Payment (#5)');
  await post(ModelNameEnum.JournalEntry, pay.journalEntry.name);
  // USD 1205 booked at 25000 (30,125,000), received at 25600 (30,848,000).
  t.deepEqual(
    await rowsOf(pay.journalEntry.name),
    {
      [acc('1121-02')]: 30848000,
      [acc('131')]: -30125000,
      [acc('515-05')]: -723000,
    },
    'bank 30,848,000; receivable 30,125,000 at book; gain 723,000 on 515'
  );
});

closeTestFyo(fyo, __filename);
