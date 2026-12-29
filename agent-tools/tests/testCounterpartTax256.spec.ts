/**
 * Issue 256: the invoice drafted from a receipt or a shipment, for goods
 * both bought and sold. An item has one tax template; when it is the other
 * side's, both tools refused and took no tax to use instead. Now the one
 * template of the right side with the same rate and kind is used, and said;
 * otherwise the refusal lists what fits, and a tax can be given per line.
 * Synthetic Vietnamese shop.
 */
import * as wrongSide from 'models/baseModels/Tax/wrongSide';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval, getApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { AGENT_TOOL_CALL } from '../store';
import { withTaxChosen } from '../taxChosen';

const APPROVER_TOKEN = 'test-approver-token-counterpart-256';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
let location = '';
let tokenBefore: string | undefined;

const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `counterpart-256-${++seq}`,
      agentId: 'counterpart-agent',
      reason: 'issue 256 test',
      ...input,
    })
  ).result as Any;

/** The answer, or the refusal as { refused, message, details }. */
async function attempt(tool: string, input: Record<string, unknown>) {
  try {
    return await write(tool, input);
  } catch (err) {
    if (!(err instanceof AgentToolError)) throw err;
    return { refused: err.code, message: err.message, details: err.details };
  }
}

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

async function received(item: string, date = '2026-07-01', party = 'NCC Mẫu') {
  const doc = await write('create_draft_purchase_receipt', {
    party,
    date,
    items: [{ item, quantity: 10, location, rate: '100000' }],
  });
  await post('PurchaseReceipt', doc.name);
  return doc.name as string;
}

async function shipped(item: string, date = '2026-07-02') {
  const doc = await write('create_draft_shipment', {
    party: 'KH Mẫu',
    date,
    items: [{ item, quantity: 2, location, rate: '150000' }],
  });
  await post('Shipment', doc.name);
  return doc.name as string;
}

/** Each line's tax, or why it was refused. */
const taxes = (r: Any) =>
  r.refused ? `refused: ${String(r.message)}` : r.items.map((l: Any) => l.tax);

test('256: setup', async (t) => {
  tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Cửa hàng Mẫu 256',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  location = fyo.singles.InventorySettings!.defaultLocation as string;
  const [income] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountNumber: '5111' },
  })) as { name: string }[];
  await write('create_party', { name: 'NCC Mẫu', role: 'Supplier' });
  await write('create_party', { name: 'KH Mẫu', role: 'Customer' });
  for (const [name, tax] of [
    ['Hàng bán 10', 'VAT-10-OUT'],
    ['Hàng mua 10', 'VAT-10-IN'],
    ['Hàng xuất khẩu', 'VAT-0-OUT'],
    ['Hàng mua 8', 'VAT-8-IN'],
    ['Hàng bán 8', 'VAT-8-OUT'],
  ])
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      incomeAccount: income.name,
      tax,
      trackItem: true,
    });
  t.ok(location, 'a shop with goods both bought and sold');
});

test('256: one item both ways, neither touching the item', async (t) => {
  for (const item of ['Hàng bán 10', 'Hàng mua 10']) {
    const bill = await attempt('draft_invoice_from_receipt', {
      receipt: await received(item),
    });
    t.deepEqual(
      taxes(bill),
      ['VAT-10-IN'],
      `${item}: the bill is on VAT-10-IN`
    );
    const sale = await attempt('draft_invoice_from_shipment', {
      shipment: await shipped(item),
    });
    t.deepEqual(
      taxes(sale),
      ['VAT-10-OUT'],
      `${item}: the sale is on VAT-10-OUT`
    );
  }
});

test('256: a tax stated for the line is used', async (t) => {
  const bill = await attempt('draft_invoice_from_receipt', {
    receipt: await received('Hàng bán 10'),
    lineTaxes: [{ line: 1, tax: 'VAT-8-IN' }],
  });
  t.deepEqual(taxes(bill), ['VAT-8-IN'], 'as stated, not the counterpart');
});

test('256: a refusal lists the templates that fit', async (t) => {
  const bill = await attempt('draft_invoice_from_receipt', {
    receipt: await received('Hàng xuất khẩu'),
  });
  t.equal(bill.refused, 'BUSINESS_RULE_VIOLATION', 'a 0% export item: refused');
  t.deepEqual(
    [...(bill.details?.lines?.[0]?.fits ?? [])].sort(),
    [
      'VAT-0-IN',
      'VAT-10-IN',
      'VAT-5-IN',
      'VAT-8-IN',
      'VAT-KCT-IN',
      'VAT-KKKNT-IN',
    ],
    "the purchase side's templates, for the agent to choose from"
  );
});

/** A bill drafted from a receipt of an order whose line is on `tax`. */
async function billFromOrder(item: string, tax: string, date?: string) {
  const po = await write('create_draft_purchase_order', {
    party: 'NCC Mẫu',
    date: '2026-07-01',
    items: [{ item, quantity: 5, rate: '100000', tax }],
  });
  await write('confirm_order', { order: po.name });
  const receipt = (
    await write('draft_receipt_from_order', {
      order: po.name,
      location,
      date: '2026-07-02',
    })
  ).draft.name as string;
  await post('PurchaseReceipt', receipt);
  return {
    order: po.name as string,
    bill: await attempt('draft_invoice_from_receipt', { receipt, date }),
  };
}

test('256: a line that came from an order starts from the order', async (t) => {
  const own = await billFromOrder('Hàng bán 10', 'VAT-8-IN');
  t.deepEqual(taxes(own.bill), ['VAT-8-IN'], "the order's own purchase tax");
  t.equal(
    own.bill.taxChosen?.[0]?.note,
    `Line 1, Hàng bán 10: VAT-8-IN, as on order ${own.order}. The item's own tax, VAT-10-OUT, is for sales.`,
    'said, with the order'
  );
  // An order from before issue 261 refused such a tax.
  const { assertTaxSides } = wrongSide;
  Object.assign(wrongSide, { assertTaxSides: () => Promise.resolve() });
  const other = await billFromOrder('Hàng bán 10', 'VAT-8-OUT').finally(() =>
    Object.assign(wrongSide, { assertTaxSides })
  );
  t.deepEqual(
    [taxes(other.bill), other.bill.taxChosen?.[0]?.from],
    [['VAT-8-IN'], 'orderCounterpart'],
    "the order's sales tax: its counterpart, not the item's"
  );
  const late = await billFromOrder('Hàng bán 10', 'VAT-8-IN', '2027-01-05');
  t.deepEqual(
    [taxes(late.bill), Boolean(late.bill.vatCut)],
    [['VAT-8-IN'], true],
    "issue 261: goods received in the cut, billed after it: the order's 8%, with issue 258's warning"
  );
  const right = await billFromOrder('Hàng mua 10', 'VAT-8-IN');
  t.deepEqual(
    [taxes(right.bill), right.bill.taxChosen?.[0]?.from],
    [['VAT-8-IN'], 'orderDiffers'],
    "issue 261: an item already on the right side: the order's too, and said"
  );
});

test("256: the year's end, by the shipment for a sale", async (t) => {
  await received('Hàng mua 8', '2026-12-01');
  const shipment = await shipped('Hàng mua 8', '2026-12-30');
  const sale = await attempt('draft_invoice_from_shipment', {
    shipment,
    date: '2027-01-05',
  });
  t.deepEqual(taxes(sale), ['VAT-8-OUT'], 'shipped 30/12, invoiced 05/01: 8%');
  const bill = await attempt('draft_invoice_from_receipt', {
    receipt: await received('Hàng bán 8', '2026-12-30'),
    date: '2027-01-05',
  });
  t.equal(
    bill.details?.lines?.[0]?.reason,
    'CUT_DATE_UNKNOWN',
    "a bill dated 05/01: the supplier's date decides"
  );
});

test('256: a supplier in another currency, through the draft itself', async (t) => {
  await write('create_party', {
    name: 'NCC USD',
    role: 'Supplier',
    currency: 'USD',
  });
  // The core asks for the account first; this supplier has none by default.
  const supplier = await fyo.doc.getDoc('Party', 'NCC USD');
  await supplier.setAndSync(
    'defaultAccount',
    await fyo.getValue('Party', 'NCC Mẫu', 'defaultAccount')
  );
  const bill = await attempt('draft_invoice_from_receipt', {
    receipt: await received('Hàng bán 10', '2026-07-01', 'NCC USD'),
    exchangeRate: '25340',
  });
  t.equal(
    bill.details?.lines?.[0]?.reason,
    'PARTY_ABROAD',
    "the invoice has the party's currency by the time the rule reads it"
  );
});

test('256: what is refused, on its field; nothing is saved', async (t) => {
  const receipt = await received('Hàng bán 10');
  const count = async () =>
    (await fyo.db.getAllRaw('PurchaseInvoice', { fields: ['name'] })).length;
  const before = await count();
  for (const [lineTaxes, field, what] of [
    [[{ line: 2, tax: 'VAT-8-IN' }], 'lineTaxes[0].line', 'no such line'],
    [
      [
        { line: 1, tax: 'VAT-8-IN' },
        { line: 1, tax: 'VAT-10-IN' },
      ],
      'lineTaxes[1].line',
      'a line named twice',
    ],
    [[{ line: 1, tax: 'VAT-7-IN' }], 'lineTaxes[0].tax', 'no such template'],
    [[{ line: 1, tax: null }], 'lineTaxes[0].tax', "none, over the item's"],
    [[{ line: 1, tax: 'VAT-8-OUT' }], 'lineTaxes[0].tax', 'the other side'],
  ] as const) {
    const r = await attempt('draft_invoice_from_receipt', {
      receipt,
      lineTaxes,
    });
    t.equal(r.details?.field, field, `${what}: ${field}`);
  }
  t.equal(await count(), before, 'no draft was left');
  const none = await attempt('draft_invoice_from_receipt', {
    receipt,
    lineTaxes: [{ line: 1, tax: null }],
  });
  t.ok(
    /is for sales; for this purchase, pass tax: "VAT-10-IN"/.test(none.message),
    'no tax: the refusal names the purchase template, not the sales one'
  );
  const typed = await attempt('create_draft_sales_invoice', {
    party: 'KH Mẫu',
    date: '2026-07-01',
    items: [{ item: 'Hàng mua 10', quantity: 1, rate: '1', tax: null }],
  });
  const issue = typed.details?.issues?.find(
    (i: Any) => i.field === 'items[0].tax'
  );
  t.deepEqual(
    [issue?.code, issue?.params?.takes],
    ['ITEM_DEFAULT_TAX_SALE', 'VAT-10-OUT'],
    'a typed sale: likewise, for the page to word'
  );
});

test('256 with 258: an 8% Pacioli chose takes its delivery day', async (t) => {
  const sale = await attempt('draft_invoice_from_shipment', {
    shipment: await shipped('Hàng mua 8', '2026-12-30'),
    date: '2027-01-05',
    deliveredOn: '2026-12-30',
  });
  t.deepEqual(taxes(sale), ['VAT-8-OUT'], 'chosen by the shipment');
  t.equal(sale.taxChosen?.length, 1, 'said');
  const doc = await fyo.doc.getDoc('SalesInvoice', sale.name as string);
  t.ok(
    String((doc.items as Any[])[0].description).endsWith(
      '(Đã giao, hoàn thành ngày 30/12/2026)'
    ),
    'the day is stated after the tax is chosen'
  );
  const usual = await attempt('draft_invoice_from_shipment', {
    shipment: await shipped('Hàng mua 10', '2026-12-30'),
    date: '2027-01-05',
  });
  t.deepEqual(taxes(usual), ['VAT-10-OUT'], 'a 10% item: its counterpart');
  t.ok(
    String(usual.vatCutShipped?.message).includes(
      'but take VAT-10-OUT now. If they were at 8% then'
    ),
    "issue 258's question, without calling it the item's tax"
  );
});

test('256 with 258: an extension the owner recorded counts', async (t) => {
  const bill = async () =>
    attempt('draft_invoice_from_receipt', {
      receipt: await received('Hàng bán 8', '2027-02-01'),
    });
  const before = await bill();
  t.ok(
    before.details?.lines?.[0]?.why.startsWith(
      'Pacioli knows the 8% cut only for 2025-07-01 to 2026-12-31, and the invoice is dated 2027-02-01'
    ),
    before.details?.lines?.[0]?.why
  );
  await fyo.doc
    .getNewDoc('TaxFilingChoice', {
      choice: 'vatCutEnd',
      approverId: 'Chủ',
      value: JSON.stringify([
        { from: '2027-01-15', through: '2027-06-30', basis: 'NĐ 1/2027 (mẫu)' },
      ]),
    })
    .sync();
  t.deepEqual(taxes(await bill()), ['VAT-8-IN'], 'in it: chosen');
  const gap = await attempt('draft_invoice_from_receipt', {
    receipt: await received('Hàng bán 8', '2027-01-10'),
  });
  t.ok(
    gap.details?.lines?.[0]?.why.startsWith(
      'Pacioli knows the 8% cut only for 2025-07-01 to 2026-12-31 and 2027-01-15 to 2027-06-30, and the invoice is dated 2027-01-10'
    ),
    gap.details?.lines?.[0]?.why
  );
});

test('256: what the approver reads', async (t) => {
  const key = `counterpart-256-replayed`;
  const receipt = await received('Hàng bán 10');
  const input = { receipt, idempotencyKey: key };
  const bill = await write('draft_invoice_from_receipt', input);
  const note =
    "Line 1, Hàng bán 10: VAT-10-IN. The item's own tax, VAT-10-OUT, is for sales, so Pacioli used the purchase template of the same rate and kind. Check it against the supplier's invoice.";
  t.equal(bill.taxChosen?.[0]?.note, note, "in the tool's answer");
  t.deepEqual(
    (await write('draft_invoice_from_receipt', input)).taxChosen,
    bill.taxChosen,
    'the same when the call is repeated'
  );
  const on = { schemaName: 'PurchaseInvoice', name: bill.name as string };
  const { approval } = await write('request_approval', on);
  t.equal(approval.taxChosen?.[0]?.note, note, 'on the approval');
  const stored = await getApproval(fyo, approval.id);
  t.notOk(
    JSON.stringify(stored?.snapshot).includes('taxChosen'),
    'not part of what is signed'
  );
  t.deepEqual(
    await withTaxChosen(fyo, { ...on, action: 'cancel' }),
    {},
    'not on a cancellation'
  );

  // A call interrupted after its draft was saved: the note was saved with it.
  const row = (
    await fyo.db.getAllRaw(AGENT_TOOL_CALL, {
      fields: ['response'],
      filters: { name: key },
    })
  )[0] as { response: string };
  const keep = (response: string | null, status = 'completed') =>
    fyo.db.update(AGENT_TOOL_CALL, {
      name: key,
      status,
      bootId: 'an-earlier-boot',
      response,
    });
  const { taxChosen } = JSON.parse(row.response) as Any;
  await keep(JSON.stringify({ checkpoint: { taxChosen } }), 'pending');
  t.equal(
    (await withTaxChosen(fyo, on)).taxChosen?.[0]?.note,
    note,
    'an interrupted call: still on the approval'
  );
  const resumed = await write('draft_invoice_from_receipt', input);
  t.deepEqual(
    [resumed.name, resumed.taxChosen],
    [bill.name, bill.taxChosen],
    'and in the answer when it is resumed'
  );
  // The lead: a record that is missing or can't be read shows no note.
  for (const broken of [null, '{"taxChosen": [', '{"taxChosen": [null, 3]}']) {
    await keep(broken);
    t.deepEqual(await withTaxChosen(fyo, on), {}, `${String(broken)}: no note`);
  }
  await keep(row.response);
  t.ok((await withTaxChosen(fyo, on)).taxChosen, 'whole again: the note');

  // The agent sends the lines again with the same tax: its choice now.
  await write('update_draft_invoice', {
    ...on,
    party: 'NCC Mẫu',
    date: '2026-07-01',
    items: [
      { item: 'Hàng bán 10', quantity: 10, rate: '100000', tax: 'VAT-10-IN' },
    ],
  });
  t.deepEqual(await withTaxChosen(fyo, on), {}, 'the lines sent again: gone');

  const stated = await write('draft_invoice_from_receipt', {
    receipt: await received('Hàng bán 10'),
    lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
  });
  t.equal(stated.taxChosen, undefined, 'a stated tax has no note');
  const items = (await fyo.db.getAllRaw('Item', {
    fields: ['name', 'tax'],
    filters: { name: ['in', ['Hàng bán 10', 'Hàng mua 10']] },
  })) as { name: string; tax: string }[];
  t.deepEqual(
    items.map((i) => i.tax).sort(),
    ['VAT-10-IN', 'VAT-10-OUT'],
    'and the items keep their own tax'
  );
});

test('256: cleanup', async (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  await fyo.close();
  t.end();
});
