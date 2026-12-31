/**
 * Issue 258: Vietnam's 8 % VAT rate ends with 31/12/2026. Every way a sale
 * is drafted, on both sides of that midnight; bills kept as issued; recurring
 * documents that stay due; and the note on an approval, single and batch.
 * Synthetic company; every name and figure is made up (shared rule 9).
 */
import { bodyFromDocument } from '../recurring/recurring';
import { invoiceAsDrafted } from '../tools/invoices';
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { companyToday } from 'models/companyTimeZone';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval, documentHash } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-vat-cut-258-01';
const LAST = '2026-12-31';
const NEXT = '2027-01-01';
const CUSTOMER = 'Khách Mẫu';
const SUPPLIER = 'Nhà Cung Cấp Mẫu';
const EINVOICE = '1C26TAA_0000005.xml';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `vat-cut-${tool}-${++seq}`,
    agentId: 'tro-ly',
    reason: 'thử thuế suất 8%',
    ...input,
  });
const fails = async (tool: string, input: Record<string, unknown>) => {
  try {
    await write(tool, input);
  } catch (e) {
    return e as Any;
  }
  throw new Error(`${tool} was not refused`);
};
const count = async (schemaName: string) =>
  (await fyo.db.getAllRaw(schemaName, { fields: ['name'] })).length;
const line = (more: Record<string, unknown> = {}) => ({
  item: 'Bàn 8',
  quantity: 1,
  rate: '1000000',
  tax: 'VAT-8-OUT',
  ...more,
});
const sale = (date: string, more: Record<string, unknown> = {}) => ({
  party: CUSTOMER,
  date,
  items: [line()],
  ...more,
});
const bill = (date: string, more: Record<string, unknown> = {}) => ({
  party: SUPPLIER,
  date,
  items: [line({ tax: 'VAT-8-IN' })],
  ...more,
});
/** Refused for the ended rate, on `field`, and nothing kept. */
async function ended(
  t: test.Test,
  tool: string,
  input: Record<string, unknown>,
  field: string,
  what: string
) {
  const before = await count('SalesInvoice');
  const e = await fails(tool, input);
  t.deepEqual(
    [e.code, e.details?.reason, e.details?.issues?.map((i: Any) => i.field)],
    ['VALIDATION_ERROR', 'VAT_CUT_ENDED', [field]],
    `${what}: refused on ${field}`
  );
  t.equal(await count('SalesInvoice'), before, `${what}: nothing kept`);
  return e;
}
async function approve(id: string) {
  await decideApproval(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'đã kiểm tra',
    },
    TOKEN
  );
}
async function post(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await approve(req.approval.id);
  return write('submit_document', { schemaName, name });
}

test('setup: parties, a stocked item, services', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: CUSTOMER, role: 'Customer' });
  await write('create_party', { name: SUPPLIER, role: 'Supplier' });
  await write('create_location', { name: 'Kho Mẫu' });
  await write('create_item', {
    name: 'Bàn 8',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    rate: '1000000',
    tax: 'VAT-8-OUT',
  });
  await write('create_item', {
    name: 'Tủ',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    rate: '1000000',
    tax: 'VAT-10-OUT',
  });
  await write('create_item', {
    name: 'Kệ 8',
    for: 'Both',
    itemType: 'Product',
    trackItem: true,
    incomeAccount: accountName('5111'),
    rate: '1000000',
    tax: 'VAT-8-OUT',
  });
  t.end();
});

test('a typed sale: as before to 31/12, refused from 1/1', async (t) => {
  const ok = await write('create_draft_sales_invoice', sale(LAST));
  t.equal(ok.grandTotal, '1080000.00', '31/12/2026 at 8 %');
  t.notOk('vatCut' in ok, 'and nothing new is said');
  t.equal(ok.items[0].tax, 'VAT-8-OUT', 'on the template given');

  const e = await ended(
    t,
    'create_draft_sales_invoice',
    sale(NEXT),
    'items[0].tax',
    '1/1/2027'
  );
  t.match(e.message, /2026-12-31/, 'the last day is named');
  t.match(e.message, /Bàn 8/, 'the item is named');
  t.match(e.message, /VAT-10-OUT/, 'the way out is named');
  t.match(e.message, /174\/2025/, 'the legal basis is named');

  const ten = await write(
    'create_draft_sales_invoice',
    sale(NEXT, { items: [line({ tax: 'VAT-10-OUT' })] })
  );
  t.equal(ten.grandTotal, '1100000.00', '10 % is drafted');
  t.end();
});

test('two lines: both named, a 10 % line left alone', async (t) => {
  const e = await fails(
    'create_draft_sales_invoice',
    sale(NEXT, {
      items: [
        line(),
        line({ item: 'Tủ', tax: 'VAT-10-OUT' }),
        line({ item: 'Kệ 8' }),
      ],
    })
  );
  t.deepEqual(
    e.details.issues.map((i: Any) => i.field),
    ['items[0].tax', 'items[2].tax']
  );
  t.end();
});

test('a stated delivery day: kept in the line, signed, and checked', async (t) => {
  const ok = await write(
    'create_draft_sales_invoice',
    sale('2027-01-05', { deliveredOn: LAST })
  );
  t.equal(ok.grandTotal, '1080000.00', '8 % kept');
  t.match(ok.items[0].description, /31\/12\/2026/, 'said on the line');
  t.deepEqual(
    [
      ok.vatCut.ended,
      ok.vatCut.lines[0].of,
      ok.vatCut.lines[0].day,
      ok.vatCut.lines[0].ended,
    ],
    [false, 'stated', LAST, false],
    'the answer says who gave the day'
  );
  await ended(
    t,
    'create_draft_sales_invoice',
    sale('2027-01-05', { deliveredOn: NEXT }),
    'items[0].tax',
    'delivered on 1/1'
  );
  for (const [deliveredOn, why] of [
    ['2027-01-06', 'after the invoice'],
    ['2025-06-30', 'before the cut began'],
  ]) {
    const e = await fails(
      'create_draft_sales_invoice',
      sale('2027-01-05', { deliveredOn })
    );
    t.deepEqual(
      [e.code, e.details.issues.map((i: Any) => i.field)],
      ['VALIDATION_ERROR', ['deliveredOn']],
      `${why}: refused`
    );
  }

  // Changed after the request: the approval no longer covers it.
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: ok.name,
  });
  const moved = await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: ok.name,
    ...sale('2027-01-05', { deliveredOn: '2026-12-30' }),
  });
  t.ok(moved.changed, 'another day is another content');
  t.deepEqual(
    moved.approvalsInvalidated,
    [req.approval.id],
    'and the approval is stale'
  );
  // Left out on an update, even with the words copied into the line: asked
  // again, never kept.
  const e = await fails('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: ok.name,
    ...sale('2027-01-05', {
      items: [line({ description: moved.items[0].description })],
    }),
  });
  t.equal(e.details.reason, 'VAT_CUT_ENDED', 'left out: refused');
  t.match(e.message, /draft is unchanged/, 'and says the draft stays');
  const now = await fyo.doc.getDoc('SalesInvoice', ok.name, {
    skipDocumentCache: true,
  });
  t.equal(documentHash(now), moved.contentHash, 'the draft is unchanged');
  t.end();
});

test("moving a 2026 draft's date into January is refused", async (t) => {
  const d = await write('create_draft_sales_invoice', sale('2026-12-20'));
  const e = await fails('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: d.name,
    ...sale(NEXT),
  });
  t.equal(e.details.reason, 'VAT_CUT_ENDED');
  const now = await fyo.doc.getDoc('SalesInvoice', d.name, {
    skipDocumentCache: true,
  });
  t.equal(documentHash(now), d.contentHash, 'the draft is unchanged');
  t.end();
});

test('the cash forecast still previews an 8 % sale in 2027', async (t) => {
  const doc = await invoiceAsDrafted(fyo, 'SalesInvoice', sale('2027-02-01'));
  t.equal((doc.grandTotal as Any).float, 1080000, 'not refused');
  t.end();
});

test('a quote of 2026 invoiced in January', async (t) => {
  const q = await write('create_draft_quote', sale('2026-12-15'));
  await ended(
    t,
    'convert_quote_to_invoice',
    { quote: q.name, date: NEXT },
    'lineTaxes',
    'the quote'
  );
  const ten = await write('convert_quote_to_invoice', {
    quote: q.name,
    date: NEXT,
    lineTaxes: [{ line: 1, tax: 'VAT-10-OUT' }],
  });
  t.equal(ten.invoice.grandTotal, '1100000.00', 'another tax for the line');
  for (const [lineTaxes, field] of [
    [[{ line: 2, tax: 'VAT-10-OUT' }], 'lineTaxes[0].line'],
    [[{ line: 1, tax: 'Không có' }], 'lineTaxes[0].tax'],
    [[{ line: 1, tax: null }], 'lineTaxes[0].tax'],
  ] as const) {
    const e = await fails('convert_quote_to_invoice', {
      quote: q.name,
      date: NEXT,
      allowAnother: true,
      lineTaxes,
    });
    t.deepEqual(
      e.details.issues.map((i: Any) => i.field),
      [field],
      `refused on ${field}`
    );
  }
  t.end();
});

/** An order of `quantity` racks, confirmed; its line. */
async function order(quantity: number) {
  const so = await write('create_draft_sales_order', {
    party: CUSTOMER,
    date: '2026-12-20',
    items: [line({ item: 'Kệ 8', quantity })],
  });
  await write('confirm_order', { order: so.name, reason: 'đồng ý' });
  return {
    name: so.name as string,
    orderItem: so.progress.lines[0].orderItem as string,
  };
}
async function ship(
  o: { name: string },
  date: string,
  quantity: number,
  orderItem: string
) {
  const s = await write('draft_shipment_from_order', {
    order: o.name,
    date,
    location: 'Kho Mẫu',
    lines: [{ orderItem, quantity }],
  });
  await post('Shipment', s.draft.name);
  return s.draft.name as string;
}

test('stock to ship', async (t) => {
  const r = await write('create_draft_purchase_receipt', {
    party: SUPPLIER,
    date: '2026-12-01',
    items: [
      { item: 'Kệ 8', quantity: 100, rate: '600000', location: 'Kho Mẫu' },
    ],
  });
  await post('PurchaseReceipt', r.name);
  t.end();
});

test("an order's goods: the shipment's day decides, line by line", async (t) => {
  // Nothing shipped: refused, and 10 % or a stated day is the way out.
  const none = await order(1);
  await ended(
    t,
    'draft_invoice_from_order',
    { order: none.name, date: NEXT },
    'lineTaxes',
    'an order not shipped'
  );
  const ten = await write('draft_invoice_from_order', {
    order: none.name,
    date: NEXT,
    lineTaxes: [{ line: 1, tax: 'VAT-10-OUT' }],
  });
  t.notOk(ten.vatCut, '10 %: nothing to say');

  // Shipped on 30/12: 8 % without being asked.
  const all = await order(2);
  await ship(all, '2026-12-30', 2, all.orderItem);
  const shipped = await write('draft_invoice_from_order', {
    order: all.name,
    date: '2027-01-05',
  });
  t.deepEqual(
    [
      shipped.vatCut.ended,
      shipped.vatCut.lines[0].of,
      shipped.vatCut.lines[0].day,
    ],
    [false, 'shipment', '2026-12-30'],
    "8 % kept, by the shipment's own date"
  );

  // 6 on 30/12 and 4 on 3/1: the 6 at 8 %, all 10 on one line refused.
  const part = await order(10);
  await ship(part, '2026-12-30', 6, part.orderItem);
  await ship(part, '2027-01-03', 4, part.orderItem);
  const e = await ended(
    t,
    'draft_invoice_from_order',
    { order: part.name, date: '2027-01-05' },
    'lineTaxes',
    'part shipped after'
  );
  t.match(
    e.message,
    /the last of its goods were shipped on 2027-01-03\. Nobody has said yet how this business pays VAT: .+ If part of the line left by 2026-12-31, invoice that quantity first, on its own invoice, at 8%; then the rest with VAT-10-OUT/,
    'says the last day, and to invoice the part that left in time first'
  );
  const six = await write('draft_invoice_from_order', {
    order: part.name,
    date: '2027-01-05',
    lines: [{ orderItem: part.orderItem, quantity: 6 }],
  });
  t.equal(six.vatCut.lines[0].day, '2026-12-30', 'the first 6 at 8 %');
  await ended(
    t,
    'draft_invoice_from_order',
    { order: part.name, date: '2027-01-05' },
    'lineTaxes',
    'the last 4'
  );
  const four = await write('draft_invoice_from_order', {
    order: part.name,
    date: '2027-01-05',
    lineTaxes: [{ line: 1, tax: 'VAT-10-OUT' }],
  });
  const taxed = async (name: string) => {
    const doc = (await fyo.doc.getDoc('SalesInvoice', name)) as Any;
    return [doc.items[0].quantity, doc.items[0].tax];
  };
  t.deepEqual(
    [await taxed(six.draft.name), await taxed(four.draft.name)],
    [
      [6, 'VAT-8-OUT'],
      [4, 'VAT-10-OUT'],
    ],
    'the advice followed: 6 at 8 %, then 4 at 10 %'
  );

  // A shipment not posted yet shows no delivery.
  const planned = await order(1);
  await write('draft_shipment_from_order', {
    order: planned.name,
    date: '2026-12-30',
    location: 'Kho Mẫu',
    lines: [{ orderItem: planned.orderItem, quantity: 1 }],
  });
  await ended(
    t,
    'draft_invoice_from_order',
    { order: planned.name, date: '2027-01-05' },
    'lineTaxes',
    'a draft shipment'
  );

  // 5 left on 30/12, 2 came back and 2 left again on 4/1: not all in time.
  const back = await order(5);
  const first = (await fyo.doc.getDoc(
    'Shipment',
    await ship(back, '2026-12-30', 5, back.orderItem)
  )) as Any;
  const returned = await first.getReturnDoc();
  await returned.set('date', new Date(2027, 0, 3));
  await returned.items[0].set('quantity', -2);
  await returned.sync();
  await post('Shipment', returned.name);
  await ship(back, '2027-01-04', 2, back.orderItem);
  await ended(
    t,
    'draft_invoice_from_order',
    { order: back.name, date: '2027-01-05' },
    'lineTaxes',
    'goods that came back and left again'
  );

  // 10 left on 20/12 and were billed; 2 came back, were credited and left
  // again on 28/12; 5 more left on 3/1. The 2 are billed on 5/1.
  const again = await order(15);
  const sent = (await fyo.doc.getDoc(
    'Shipment',
    await ship(again, '2026-12-20', 10, again.orderItem)
  )) as Any;
  const ten10 = await write('draft_invoice_from_order', {
    order: again.name,
    date: '2026-12-20',
    lines: [{ orderItem: again.orderItem, quantity: 10 }],
  });
  await post('SalesInvoice', ten10.draft.name);
  const sentBack = await sent.getReturnDoc();
  await sentBack.set('date', new Date(2026, 11, 23));
  await sentBack.items[0].set('quantity', -2);
  await sentBack.sync();
  await post('Shipment', sentBack.name);
  const posted10 = (await fyo.doc.getDoc(
    'SalesInvoice',
    ten10.draft.name
  )) as Any;
  const credit = await posted10.getReturnDoc();
  await credit.set('date', new Date(2026, 11, 23));
  await credit.set('returnReason', 'trả lại hàng');
  await credit.items[0].set('quantity', -2);
  await credit.sync();
  await ship(again, '2026-12-28', 2, again.orderItem);
  await ship(again, '2027-01-03', 5, again.orderItem);
  const theTwo = {
    order: again.name,
    date: '2027-01-05',
    lines: [{ orderItem: again.orderItem, quantity: 2 }],
  };
  await ended(
    t,
    'draft_invoice_from_order',
    theTwo,
    'lineTaxes',
    'a credit note still a draft takes nothing off'
  );
  await post('SalesInvoice', credit.name);
  const two = await write('draft_invoice_from_order', theTwo);
  t.deepEqual(
    [two.vatCut.lines[0].day, two.vatCut.lines[0].ended],
    ['2026-12-28', false],
    'goods sent back and credited use up the first shipment once'
  );

  // A stated day against the shipment's.
  const other = await order(1);
  await ship(other, '2027-01-04', 1, other.orderItem);
  const stated = await fails('draft_invoice_from_order', {
    order: other.name,
    date: '2027-01-05',
    deliveredOn: '2026-12-30',
  });
  t.deepEqual(
    stated.details.issues.map((i: Any) => i.field),
    ['deliveredOn'],
    "a day that isn't the shipment's is refused"
  );
  t.end();
});

test('a December shipment invoiced after its item moved to 10 % says so', async (t) => {
  const ship1 = async (date: string) => {
    const d = await write('create_draft_shipment', {
      party: CUSTOMER,
      date,
      items: [
        { item: 'Kệ 8', quantity: 1, rate: '1000000', location: 'Kho Mẫu' },
      ],
    });
    await post('Shipment', d.name);
    return d.name as string;
  };
  const [december, january] = [
    await ship1('2026-12-29'),
    await ship1('2027-01-04'),
  ];
  await write('update_item', { name: 'Kệ 8', tax: 'VAT-10-OUT' });
  const from = (shipment: string, more: Record<string, unknown> = {}) =>
    write('draft_invoice_from_shipment', {
      shipment,
      date: '2027-01-05',
      ...more,
    });
  const late = await from(january);
  t.notOk('vatCutShipped' in late, 'left in January: nothing said');
  const first = await from(december);
  t.equal(first.items[0].tax, 'VAT-10-OUT', "the item's tax now");
  t.deepEqual(
    [first.vatCutShipped.shippedOn, first.vatCutShipped.lines],
    ['2026-12-29', [1]]
  );
  t.match(
    first.vatCutShipped.message,
    /line 1, Kệ 8: the goods left on 2026-12-29.*discard this draft.*lineTaxes \[\{ line: 1, tax: "VAT-8-OUT" \}\]/
  );
  await write('discard_draft', {
    schemaName: 'SalesInvoice',
    name: first.name,
  });
  const right = await from(december, {
    lineTaxes: [{ line: 1, tax: 'VAT-8-OUT' }],
  });
  t.deepEqual(
    [right.items[0].tax, right.vatCut.ended, 'vatCutShipped' in right],
    ['VAT-8-OUT', false, false],
    'the advice followed: 8 %, and no more to say'
  );
  await write('discard_draft', {
    schemaName: 'SalesInvoice',
    name: right.name,
  });
  const ten = await from(december, {
    lineTaxes: [{ line: 1, tax: 'VAT-10-OUT' }],
  });
  t.notOk('vatCutShipped' in ten, '10 % stated: nothing said');
  await write('update_item', { name: 'Kệ 8', tax: 'VAT-8-OUT' });
  t.end();
});

test('an invoice of 31/12 stays at 8 % whatever is shipped later', async (t) => {
  const o = await order(1);
  await ship(o, '2027-01-04', 1, o.orderItem);
  const out = await write('draft_invoice_from_order', {
    order: o.name,
    date: LAST,
  });
  // From 1 January on, the draft names the later shipment
  // (testVatCutJanuary258); up to then nothing is said.
  t.deepEqual(
    out.vatCut?.lines.map((l: Any) => [l.of, l.day]),
    (await companyToday(fyo)) > LAST ? [['shipment', '2027-01-04']] : undefined,
    'drafted as before'
  );
  t.end();
});

test('an invoice made from a shipment', async (t) => {
  for (const [day, kept] of [
    [LAST, true],
    [NEXT, false],
  ] as const) {
    const s = await write('create_draft_shipment', {
      party: CUSTOMER,
      date: day,
      items: [
        { item: 'Kệ 8', quantity: 1, rate: '1000000', location: 'Kho Mẫu' },
      ],
    });
    await post('Shipment', s.name);
    if (kept) {
      const inv = await write('draft_invoice_from_shipment', {
        shipment: s.name,
        date: '2027-01-05',
      });
      t.deepEqual(
        [inv.items[0].tax, inv.vatCut.lines[0].of, inv.vatCut.lines[0].day],
        ['VAT-8-OUT', 'shipment', day],
        `shipped ${day}: 8 %`
      );
    } else {
      await ended(
        t,
        'draft_invoice_from_shipment',
        { shipment: s.name, date: '2027-01-05' },
        'lineTaxes',
        `shipped ${day}`
      ).then((e) =>
        t.match(
          e.message,
          /and its goods were shipped on 2027-01-01\. Nobody has said yet how .+ If it uses the deduction method, use VAT-10-OUT/,
          'one shipment, one day'
        )
      );
      const inv = await write('draft_invoice_from_shipment', {
        shipment: s.name,
        date: '2027-01-05',
        lineTaxes: [{ line: 1, tax: 'VAT-10-OUT' }],
      });
      t.equal(inv.items[0].tax, 'VAT-10-OUT', 'another tax for the line');
    }
  }
  t.end();
});

test("a supplier's bill is kept as issued, with what to check", async (t) => {
  const old = await write('create_draft_purchase_invoice', bill(LAST));
  t.notOk('vatCut' in old, '31/12: nothing said');

  const typed = await write(
    'create_draft_purchase_invoice',
    bill('2027-01-05')
  );
  t.equal(typed.items[0].tax, 'VAT-8-IN', 'kept');
  t.match(
    typed.vatCut.message,
    /Check the date printed/,
    'without its own date: asks for it, claims nothing'
  );
  const late = await write(
    'create_draft_purchase_invoice',
    bill('2027-01-05', { invoiceDate: '2026-12-28' })
  );
  t.notOk('vatCut' in late, 'a December invoice entered in January is right');
  t.equal(late.invoiceDate, '2026-12-28', 'and shows its date');
  t.equal(
    late.contentHash.length,
    typed.contentHash.length,
    'its content is hashed as before'
  );
  const wrong = await write(
    'create_draft_purchase_invoice',
    bill('2027-01-05', { invoiceDate: '2027-01-04' })
  );
  t.match(wrong.vatCut.message, /supplier’s invoice is dated 04\/01\/2027/);
  const e = await fails(
    'create_draft_sales_invoice',
    sale(LAST, { deliveredOn: undefined, invoiceDate: LAST })
  );
  t.equal(e.code, 'VALIDATION_ERROR', "a sale takes no supplier's date");
  t.end();
});

test('a credit note in January of a December sale keeps 8 %', async (t) => {
  const d = await write('create_draft_sales_invoice', sale('2026-12-10'));
  await post('SalesInvoice', d.name);
  const note = await write('create_draft_credit_note', {
    invoiceType: 'SalesInvoice',
    invoice: d.name,
    date: '2027-01-10',
    returnReason: 'trả lại hàng',
  });
  t.equal(note.items[0].tax, 'VAT-8-OUT', "the original's rate");
  t.notOk('vatCut' in note, 'and nothing said');
  t.end();
});

test('the approval names the 8 % lines and stays approvable', async (t) => {
  const d = await write(
    'create_draft_sales_invoice',
    sale('2027-01-05', { deliveredOn: '2026-12-29' })
  );
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: d.name,
  });
  const cut = req.approval.vatCut;
  t.deepEqual(
    [cut.lines.length, cut.lines[0].day, cut.lines[0].of, cut.ended],
    [1, '2026-12-29', 'stated', false]
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.match(cut.lines[0].words[lang], /29\/12\/2026/, `${lang}: the day`);
  t.equal(req.approval.contentHash, d.contentHash, 'the hash is the draft’s');

  // A draft made before this release, on 8 % in 2027 with no day: stored as
  // it would be, then named as after the rate's end.
  const old = await write('create_draft_sales_invoice', sale('2026-12-31'));
  const doc = await fyo.doc.getDoc('SalesInvoice', old.name, {
    skipDocumentCache: true,
  });
  await doc.set('date', new Date(2027, 0, 5));
  await doc.sync();
  const b = await write('request_batch_approval', {
    documents: [
      { schemaName: 'SalesInvoice', name: old.name },
      { schemaName: 'SalesInvoice', name: d.name },
    ].slice(0, 1),
  });
  const notes = b.batch.vatCuts;
  t.deepEqual(
    [notes?.length, notes?.[0].name, notes?.[0].ended, notes?.[0].lines[0].of],
    [1, old.name, true, 'invoice'],
    'the batch names it'
  );
  await decideBatch(
    fyo,
    b.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'đồng ý',
    },
    TOKEN
  );
  const posted = await write('submit_batch', { batchId: b.batch.id });
  t.ok(posted.complete, 'the person can still approve, and it posts');

  const range = { fromDate: '2027-01-01', toDate: '2027-03-31' };
  const list = await read('get_vat_invoice_list', { kind: 'sales', ...range });
  t.deepEqual(
    list.vatCut.invoices.map((i: Any) => [i.name, i.invoiceDate, i.ended]),
    [[old.name, '2027-01-05', true]],
    'the VAT list names it'
  );
  const ret = await read('get_vat_return', { period: '2027-Q1' });
  t.deepEqual(
    [ret.vatCut.invoices.map((i: Any) => i.name), ret.reducedRate.vat],
    [[old.name], '80000.00'],
    'so does the return, with the VAT as posted'
  );
  const q4 = await read('get_vat_invoice_list', {
    kind: 'sales',
    fromDate: '2026-10-01',
    toDate: '2026-12-31',
  });
  t.notOk('vatCut' in q4, 'nothing on the quarter before');
  t.end();
});

test('a recurring sale stays due; its other periods go on', async (t) => {
  const make = (name: string, documentType: string, body: unknown) =>
    write('create_recurring_template', {
      name,
      documentType,
      body,
      frequency: 'monthly',
      dayOfMonth: 1,
      startDate: '2026-12-01',
    });
  const body = { party: CUSTOMER, items: [line()] };
  for (const [bad, field] of [
    [{ ...body, deliveredOn: '2026-12-20' }, 'body.deliveredOn'],
  ] as const) {
    const e = await fails('create_recurring_template', {
      name: 'Không được',
      documentType: 'SalesInvoice',
      body: bad,
      frequency: 'monthly',
      dayOfMonth: 1,
      startDate: '2026-12-01',
    });
    t.deepEqual(
      e.details.issues.map((i: Any) => i.field),
      [field],
      'no standing delivery day'
    );
  }
  await make('Thuê bàn', 'SalesInvoice', body);
  const run = (asOf: string) =>
    write('draft_due_recurring', { asOf, templates: ['Thuê bàn'] });
  const first = await run('2027-02-01');
  t.deepEqual(
    [
      first.drafted.map((d: Any) => d.period),
      first.skipped.map((d: Any) => [d.period, d.code]),
      first.more,
    ],
    [
      ['2026-12-01'],
      [
        ['2027-01-01', 'VAT_CUT_ENDED'],
        ['2027-02-01', 'VAT_CUT_ENDED'],
      ],
      [],
    ],
    'December drafted, 2027 skipped'
  );
  t.match(first.skipped[0].message, /update_recurring_template/, 'way out');
  t.match(
    first.skipped[0].message,
    /delivered by 2026-12-31, draft it by hand .* "Entered another way" .* discard only the second/,
    'and what to do when the Human says it was delivered in time'
  );
  const view = async () =>
    (
      await read('get_recurring_template', {
        name: 'Thuê bàn',
        asOf: '2027-02-15',
      })
    ).template;
  const v = await view();
  t.deepEqual(
    [v.nextDue, v.dueAsOf, v.ended],
    ['2027-01-01', ['2027-01-01', '2027-02-01'], false],
    'both still due and visible'
  );
  const again = await run('2027-02-15');
  t.deepEqual(
    again.skipped.map((d: Any) => d.period),
    ['2027-01-01', '2027-02-01'],
    'tried again'
  );
  t.equal((await view()).runs.length, 3, 'one row a period');
  await write('update_recurring_template', {
    name: 'Thuê bàn',
    body: { ...body, items: [line({ tax: 'VAT-10-OUT' })] },
  });
  const third = await run('2027-03-01');
  t.deepEqual(
    [third.drafted.map((d: Any) => d.period), third.skipped],
    [['2027-01-01', '2027-02-01', '2027-03-01'], []],
    'at 10 % none is lost, and none twice'
  );
  t.deepEqual((await run('2027-03-01')).drafted, [], 'and then done');
  await write('discard_draft', {
    schemaName: 'SalesInvoice',
    name: third.drafted[0].name,
  });
  t.deepEqual(
    [(await run('2027-03-01')).drafted, (await view()).dueAsOf],
    [[], []],
    'discarding a second draft closes its period, as the refusal says'
  );

  await make('Mua dịch vụ', 'PurchaseInvoice', {
    party: SUPPLIER,
    items: [line({ tax: 'VAT-8-IN' })],
  });
  const bills = await write('draft_due_recurring', {
    asOf: NEXT,
    templates: ['Mua dịch vụ'],
  });
  t.deepEqual(
    bills.drafted.map((d: Any) => [d.period, Boolean(d.warning)]),
    [
      ['2026-12-01', false],
      ['2027-01-01', true],
    ],
    'a bill is drafted, with the warning'
  );

  const from = await write(
    'create_draft_sales_invoice',
    sale('2027-01-05', { deliveredOn: LAST })
  );
  const copied = await bodyFromDocument(fyo, 'SalesInvoice', from.name);
  t.doesNotMatch(
    JSON.stringify(copied),
    /Đã giao/,
    'a template from a document leaves its delivery day behind'
  );
  t.end();
});

test('the same call again after the last day gives the same draft', async (t) => {
  const input = {
    idempotencyKey: 'vat-cut-resumed-258-abcdef',
    ...sale(LAST),
  };
  const first = await write('create_draft_sales_invoice', input);
  const n = await count('SalesInvoice');
  const again = await write('create_draft_sales_invoice', input);
  t.deepEqual([again.name, await count('SalesInvoice')], [first.name, n]);
  t.end();
});

test('imported: a CSV sale is refused, an issued VAT invoice is kept', async (t) => {
  await write('set_csv_mapping', {
    name: 'Sổ cũ',
    documentType: 'SalesInvoice',
    dateFormat: 'YYYY-MM-DD',
    fields: ['invoice', 'party', 'date', 'item', 'quantity', 'rate', 'tax'].map(
      (field) => ({ field, column: field })
    ),
  });
  const csv = (...rows: string[]) => ({
    mapping: 'Sổ cũ',
    content: [
      'invoice,party,date,item,quantity,rate,tax',
      ...rows.map((r) => `${r},Bàn 8,1,1000000,VAT-8-OUT`),
    ].join('\n'),
  });
  const last = `A-1,${CUSTOMER},${LAST}`;
  const n = await count('SalesInvoice');
  const refused = await fails(
    'import_csv',
    csv(last, `A-2,${CUSTOMER},${NEXT}`)
  );
  t.match(refused.message, /1 of 2 .*8% VAT rate ended on 2026-12-31/);
  t.equal(await count('SalesInvoice'), n, 'nothing imported');
  t.equal((await write('import_csv', csv(last))).totals.created, 1, '31/12');

  const list = (no: string, date: string) =>
    `1,1,C27AAA,${no},${date},9900000102,Công ty Mẫu Phần mềm,TP HCM,Bản quyền,1234500,0.08,98760,0,0,1333260,VND,Hóa đơn mới,Đã nhận`;
  const head = [
    '[02] Người nộp thuế: CÔNG TY TNHH MẪU THỬ',
    ',,,,,,,,,,,Đơn vị tiền: Đồng Việt Nam (VND)',
    'STT,"Hoá đơn, chứng từ mua vào",,,,Mã số thuế người bán,Tên người bán,Địa chỉ,Mặt hàng,Giá trị HHDV mua vào chưa có thuế,Thuế suất,Thuế GTGT,Tổng tiền chiết khấu thương mại,Tổng tiền phí,Tổng tiền thanh toán,Đơn vị tiền tệ,Trạng thái hóa đơn,Kết quả kiểm tra hóa đơn',
    ',Mẫu,Ký hiệu HĐ,Số HĐ,Ngày',
  ];
  const bills = await write('import_purchase_invoices', {
    layout: 'vat-list',
    account: '64227',
    content: [...head, list('1', LAST), list('2', '2027-01-08')].join('\n'),
  });
  t.equal(bills.created, 2, 'both bills are drafted');
  const by = (no: string) => bills.documents.find((d: Any) => d.number === no);
  t.notOk('vatCut' in by('1'), 'dated 31/12: nothing said');
  t.match(
    by('2').vatCut.message,
    /kept it as issued\. 8% can still be right if/,
    'dated 8/1: kept, with what to check'
  );

  const xml = fs
    .readFileSync(
      path.join(__dirname, 'fixtures', 'einvoice', EINVOICE),
      'utf8'
    )
    .replace(/<NLap>[^<]*/, '<NLap>2027-01-08')
    .replace(/<SHDon>[^<]*/, '<SHDon>909')
    .replace(/<TSuat>10%/g, '<TSuat>8%')
    .replace(/<TThue>5772</, '<TThue>4618<')
    .replace(/<TgTThue>5772</, '<TgTThue>4618<')
    .replace(/<TgTTTBSo>63493</, '<TgTTTBSo>62339<');
  const sales = await write('import_sales_invoices', {
    layout: 'einvoice-xml',
    files: [{ name: 'mau.xml', content: xml }],
    sellerTaxId: '9900000999',
    account: '5113-05',
  });
  t.deepEqual([sales.created, sales.refused], [1, []], 'the sale is drafted');
  const issued = sales.documents[0];
  const kept = (await fyo.doc.getDoc('SalesInvoice', issued.name)) as Any;
  t.equal(kept.items[0].tax, 'VAT-8-OUT', 'at the rate it was issued with');
  t.match(issued.vatCut.message, /already issued to the customer/);
  t.doesNotMatch(issued.vatCut.message, /don’t approve it/);
  t.end();
});

closeTestFyo(fyo, __filename);
