/**
 * #21, lead r46 (ui-dev r33's findings): a trial shop set up through the
 * tools only, on a synthetic Vietnamese company (TT133, VND).
 * - create_party: a customer gets 131 and a supplier 331 (the company's one
 *   Receivable / Payable account: a TT133 chart has no "Debtors"); Both gets
 *   none. update_party_account sets one; a group, a disabled account, the
 *   wrong type and another currency are refused.
 * - create_item / update_item: a barcode, unique.
 * - set_till_settings: a "Main till" (default customer, location), the
 *   weight barcode, the bank method's account, the over/short accounts;
 *   refused while the unnamed till has a session open; each bad value
 *   refused with nothing saved.
 * - the price answer's parts add up exactly (a pricing rule, a coupon and
 *   loyalty together): lines = net; net − discount + tax − loyalty = total.
 * - selling by weight: 1.25 kg of bananas, posted, the stock 1.25 less.
 */
import test from 'tape';
import { companyToday } from 'models/companyTimeZone';
import { aYearFromToday, getTestFyo, testToday } from 'tests/helpers';
import { toCalendarDate } from 'utils/dates';
import { decideBatch } from '../batches';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleTillRequest } from '../till/tillHttp';
import { handleViewRequest } from '../viewHttp';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-till-trial-0001';
/**
 * #57 (lead r37): a day `n` days before today, as the core reads today (the
 * local calendar date). The till sells today, so its stock and earlier sales
 * are dated just before it, whatever today is (a fixed November date was in
 * the future under a pinned clock before November).
 */
const daysAgo = (n: number): string => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return toCalendarDate(d) as string;
};
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
let seq = 0;
const auth = { authorization: `Bearer ${TOKEN}` };
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `till-trial-${tool}-${++seq}`,
    agentId: 'ke-toan',
    reason: 'cửa hàng thử',
    ...input,
  });
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}
const till = (parts: string[], body: Record<string, unknown>) =>
  handleTillRequest(
    { method: 'POST', parts, body, headers: auth },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
const key = () => `till-trial-key-${++seq}`;
async function postAll(documents: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'chu-cua-hang',
      approverKind: 'human',
      reason: 'ok',
    },
    TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
}
const n: Record<string, string> = {};

/**
 * lead r59: a weight barcode split as the till page splits it (ui-dev's
 * parseScan / scanQuantity in ui/src/lib/till.ts, pinned in their suite):
 * prefix, item code, weight in grams; a kg item's quantity is grams / 1000.
 * Not imported: that module loads the UI's session state into the shared
 * test process, which breaks testApprovalUi's reload test when this spec
 * runs first (the farm's full run).
 */
function splitWeightBarcode(
  code: string,
  w: { prefix: string; itemCodeDigits: number; weightDigits: number }
) {
  if (
    !/^\d+$/.test(code) ||
    code.length !== w.prefix.length + w.itemCodeDigits + w.weightDigits ||
    !code.startsWith(w.prefix)
  )
    return { code, weight: null as string | null };
  const from = w.prefix.length;
  return {
    code: code.slice(from, from + w.itemCodeDigits),
    weight: String(BigInt(code.slice(from + w.itemCodeDigits))),
  };
}
const kgOf = (grams: string) => String(Number(grams) / 1000);

test('parties: 131 for a customer, 331 for a supplier, none for Both; update_party_account', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const c = await write('create_party', {
    name: 'Khách Thử',
    role: 'Customer',
  });
  const s = await write('create_party', { name: 'NCC Thử', role: 'Supplier' });
  const b = await write('create_party', { name: 'Hai Chiều', role: 'Both' });
  t.deepEqual(
    [c.defaultAccount, s.defaultAccount, b.defaultAccount],
    [accountName('131'), accountName('331'), null],
    "a customer 131, a supplier 331 (the company's own), Both none"
  );
  const group = await fails('update_party_account', {
    party: 'Hai Chiều',
    account: accountName('112'),
  });
  const wrong = await fails('update_party_account', {
    party: 'Khách Thử',
    account: accountName('331'),
  });
  t.ok(/group/.test(group.message), `a group refused (${group.message})`);
  t.ok(
    /Payable account; a customer's account is Receivable/.test(wrong.message),
    `the wrong type refused (${wrong.message})`
  );
  const set = await write('update_party_account', {
    party: 'Hai Chiều',
    account: accountName('131'),
  });
  t.deepEqual(
    [set.defaultAccount, set.changed, Boolean(set.auditRecord)],
    [accountName('131'), true, true],
    'Both: 131 set, audited'
  );
  const explicit = await write('create_party', {
    name: 'Khách Hai',
    role: 'Customer',
    defaultAccount: '131',
  });
  t.equal(
    explicit.defaultAccount,
    accountName('131'),
    'create_party with defaultAccount by code'
  );
});

test('items with barcodes (unique); stock received', async (t) => {
  await write('create_location', { name: 'Quầy Thử' });
  await write('create_item', {
    name: 'Trà Thử',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: accountName('5111'),
    tax: null,
    trackItem: true,
    rate: '30000',
    barcode: '893000000001',
  });
  await write('create_item', {
    name: 'Chuối',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: accountName('5111'),
    tax: null,
    trackItem: true,
    rate: '25000',
    unit: 'Kg',
  });
  await write('create_item', {
    name: 'Bánh Thử',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('632'),
    tax: null,
    rate: '20000',
  });
  const dup = await fails('create_item', {
    name: 'Trà Khác',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('632'),
    tax: null,
    barcode: '893000000001',
  });
  t.deepEqual(
    [dup.code, dup.details?.item],
    ['CONFLICT', 'Trà Thử'],
    'a barcode another item has: refused'
  );
  const upd = await write('update_item', {
    name: 'Bánh Thử',
    barcode: '893000000002',
  });
  t.deepEqual(
    [upd.item.barcode, upd.before.barcode, upd.after.barcode],
    ['893000000002', null, '893000000002'],
    'update_item sets a barcode (audited)'
  );
  // lead r61: the core takes 8, 12, 13 or 14 digits; a wrong form is
  // refused on barcode, in the core's words.
  const ean13 = await write('update_item', {
    name: 'Trà Thử',
    barcode: '8930000000017',
  });
  t.equal(ean13.item.barcode, '8930000000017', 'an EAN-13 barcode: taken');
  await write('update_item', { name: 'Trà Thử', barcode: '893000000001' });
  for (const [what, tool, input] of [
    [
      'create_item, 11 digits',
      'create_item',
      {
        name: 'Mã Sai',
        for: 'Sales',
        itemType: 'Service',
        incomeAccount: accountName('5111'),
        expenseAccount: accountName('632'),
        tax: null,
        barcode: '89300000000',
      },
    ],
    [
      'update_item, letters',
      'update_item',
      { name: 'Chuối', barcode: 'ABC12345' },
    ],
  ] as [string, string, Record<string, unknown>][]) {
    const bad = await fails(tool, input);
    t.deepEqual(
      [bad.details?.field, /8, 12, 13 or 14 digits/.test(bad.message)],
      ['barcode', true],
      `${what}: refused on barcode (${bad.code}: ${bad.message})`
    );
  }
  // lead r55 (verifier-2 r64 note 3): update_item's uniqueness, pinned.
  const updDup = await fails('update_item', {
    name: 'Chuối',
    barcode: '893000000001',
  });
  t.deepEqual(
    [updDup.code, updDup.details?.item],
    ['CONFLICT', 'Trà Thử'],
    "update_item: another item's barcode refused"
  );
  const pr = await write('create_draft_purchase_receipt', {
    party: 'NCC Thử',
    date: daysAgo(5),
    items: [
      { item: 'Trà Thử', quantity: 10, location: 'Quầy Thử', rate: '12000' },
      { item: 'Chuối', quantity: 10, location: 'Quầy Thử', rate: '15000' },
    ],
  });
  await postAll([{ schemaName: 'PurchaseReceipt', name: pr.name }]);
  t.pass('10 tea and 10 kg of bananas received');
});

test('pricing, a coupon, loyalty with points earned', async (t) => {
  await write('update_accounting_settings', {
    enablePricingRule: true,
    enableCouponCode: true,
    enableDiscounting: true,
    discountAccount: accountName('6421'),
  });
  await write('create_pricing_rule', {
    title: 'Trà 10%',
    items: [{ item: 'Trà Thử' }],
    discount: { kind: 'percentage', value: '10' },
  });
  const rule = await write('create_pricing_rule', {
    title: 'Bánh 15.000',
    items: [{ item: 'Bánh Thử' }],
    discount: { kind: 'rate', value: '15000' },
    couponOnly: true,
  });
  await write('create_coupon_code', {
    code: 'THU15',
    name: 'Thử 15',
    pricingRule: rule.name,
    validFrom: '2026-01-01',
    // #57: running today (a till sale is dated today), whatever today is.
    validTo: aYearFromToday(),
    maximumUse: 5,
  });
  await write('create_loyalty_program', {
    name: 'Điểm Thử',
    fromDate: '2026-01-01',
    toDate: aYearFromToday(),
    tiers: [{ name: 'Bạc', pointsPerUnit: 0.01, minimumSpent: '0' }],
    pointValue: 1,
    expiryDays: 365,
    expenseAccount: accountName('6421'),
  });
  await write('set_customer_loyalty_program', {
    party: 'Khách Thử',
    program: 'Điểm Thử',
  });
  const inv = await write('create_draft_sales_invoice', {
    party: 'Khách Thử',
    date: daysAgo(4),
    items: [{ item: 'Bánh Thử', quantity: 5, rate: '20000', tax: null }],
  });
  await postAll([{ schemaName: 'SalesInvoice', name: inv.name }]);
  const loyal = await read('get_customer_loyalty', {
    party: 'Khách Thử',
    asOf: testToday(),
  });
  t.ok(loyal.redeemable >= 1000, `points to redeem: ${loyal.redeemable}`);
});

test('set_till_settings: refused while the unnamed till is open; each bad value refused, nothing saved; then set', async (t) => {
  const settings = {
    customer: 'Khách Thử',
    location: 'Quầy Thử',
    weightBarcode: { prefix: '21', itemCodeDigits: 5, weightDigits: 5 },
    paymentMethods: [{ method: 'Bank', account: '1121-02' }],
    cashSurplusAccount: '3381',
    cashShortageAccount: '1381',
  };
  const o = await till([], {
    idempotencyKey: key(),
    openedBy: 'Lan',
    openingCount: [{ denomination: '100000', count: 1 }],
  });
  const open = await fails('set_till_settings', settings);
  t.deepEqual(
    [open.code, open.details?.reason],
    ['CONFLICT', 'TILL_SESSION_OPEN'],
    'a "Main till" while the unnamed till is open: refused'
  );
  const closed = await till([o.payload.session.name, 'close'], {
    idempotencyKey: key(),
    closedBy: 'Lan',
    closingCount: [{ denomination: '100000', count: 1 }],
    cashOut: null,
  });
  t.equal(
    closed.payload.session?.status,
    'closed',
    'the unnamed till closed (empty)'
  );
  for (const [label, bad] of [
    [
      'a cash method',
      { paymentMethods: [{ method: 'Cash', account: '1111' }] },
    ],
    ['a customer without an account', { customer: 'NCC Thử' }],
    ['an unknown location', { location: 'Không có' }],
    ['a group account', { cashSurplusAccount: '338' }],
  ] as [string, Record<string, unknown>][]) {
    const e = await fails('set_till_settings', { ...settings, ...bad });
    t.equal(
      e.code,
      'VALIDATION_ERROR',
      `${label}: refused (${e.message.slice(0, 100)})`
    );
  }
  t.equal(
    (await fyo.db.getAllRaw('POSProfile', { fields: ['name'] })).length,
    0,
    'nothing saved'
  );
  const out = await write('set_till_settings', settings);
  t.deepEqual(
    [
      out.created,
      out.till.name,
      out.till.customer,
      out.till.location,
      out.till.weightBarcode,
      out.till.methods.find((m: Any) => m.name === 'Bank').account,
      Boolean(out.auditRecord),
    ],
    [
      true,
      'Main till',
      'Khách Thử',
      'Quầy Thử',
      { prefix: '21', itemCodeDigits: 5, weightDigits: 5 },
      accountName('1121-02'),
      true,
    ],
    'Main till: customer, location, weight barcode, the bank account; audited'
  );
  const view = (await handleViewRequest(
    {
      method: 'GET',
      route: 'tills',
      params: {},
      query: {},
      headers: auth,
    } as Any,
    { getFyo: () => fyo }
  )) as { payload: Any };
  t.deepEqual(
    view.payload.tills.map((x: Any) => x.name),
    ['Main till'],
    'the tills view shows the one till'
  );
});

test('the price answer adds up: a rule, a coupon and loyalty together', async (t) => {
  const o = await till([], {
    idempotencyKey: key(),
    till: 'Main till',
    openedBy: 'Lan',
    openingCount: [{ denomination: '100000', count: 5 }],
  });
  n.session = o.payload.session.name;
  t.equal(
    o.status,
    200,
    `opened on the Main till (${JSON.stringify(o.payload).slice(0, 160)})`
  );
  const priced = await till([n.session, 'price'], {
    customer: 'Khách Thử',
    lines: [
      { item: 'Trà Thử', quantity: 3 },
      { item: 'Bánh Thử', quantity: 2 },
    ],
    coupon: 'THU15',
    redeemLoyaltyPoints: 1000,
  });
  const p = priced.payload.priced;
  const m = (v: string) => fyo.pesa(v);
  const lines = p.lines.reduce((a: Any, l: Any) => a.add(m(l.amount)), m('0'));
  const parts = m(p.netTotal)
    .sub(m(p.discountTotal))
    .add(m(p.taxTotal))
    .sub(m(p.loyalty?.amount ?? '0'));
  t.deepEqual(
    [
      lines.eq(m(p.netTotal)),
      parts.eq(m(p.grandTotal)),
      p.discountTotal !== '0.00',
      p.loyalty?.amount,
    ],
    [true, true, true, '1000.00'],
    `lines = net; net − discount + tax − loyalty = total (${JSON.stringify(p)})`
  );
});

test("cash tendered: stored on the cash payment; a split tender's change comes from the cash part only", async (t) => {
  // 1 tea at 30.000 less 10% = 27.000: 20.000 cash (50.000 handed over) + 7.000 by card.
  const sale = await till([n.session, 'sales'], {
    idempotencyKey: key(),
    customer: 'Khách Thử',
    draftedBy: 'Lan',
    lines: [{ item: 'Trà Thử', quantity: 1 }],
    payments: [
      { method: 'Cash', amount: '20000' },
      { method: 'Bank', amount: '7000' },
    ],
    cashTendered: '50000',
    expectedGrandTotal: '27000',
  });
  t.deepEqual(
    [sale.status, sale.payload.sale?.change, sale.payload.sale?.cashChange],
    [200, '30000.00', '30000.00'],
    `the change, 50.000 − 20.000 cash = 30.000, and the same from the stored payments (${JSON.stringify(
      sale.payload
    ).slice(0, 200)})`
  );
  const stored = (await fyo.db.getAllRaw('Payment', {
    fields: ['paymentMethod', 'amount', 'cashTendered'],
    filters: {
      name: ['in', sale.payload.sale.payments.map((p: Any) => p.name)],
    },
  })) as Any[];
  t.deepEqual(
    stored
      .map((p) => [
        p.paymentMethod,
        fyo.pesa(p.amount).float,
        p.cashTendered ? fyo.pesa(p.cashTendered).float : null,
      ])
      .sort(),
    [
      ['Bank', 7000, 0],
      ['Cash', 20000, 50000],
    ],
    'stored: 50.000 tendered on the cash payment; the card payment none (0)'
  );
  const card = await till([n.session, 'sales'], {
    idempotencyKey: key(),
    customer: 'Khách Thử',
    draftedBy: 'Lan',
    lines: [{ item: 'Trà Thử', quantity: 1 }],
    payments: [{ method: 'Bank', amount: '27000' }],
    cashTendered: '50000',
  });
  const short = await till([n.session, 'sales'], {
    idempotencyKey: key(),
    customer: 'Khách Thử',
    draftedBy: 'Lan',
    lines: [{ item: 'Trà Thử', quantity: 1 }],
    payments: [{ method: 'Cash', amount: '27000' }],
    cashTendered: '20000',
  });
  t.deepEqual(
    [card.status, card.payload.code, short.status, short.payload.code],
    [400, 'CASH_TENDERED_NOT_CASH', 400, 'CASH_TENDERED_SHORT'],
    'card only with cash tendered, and cash tendered short: refused, mapped'
  );
});

test('selling by weight: 1.25 kg, posted, the stock 1.25 less', async (t) => {
  const qty = async () =>
    (
      // #57: as of the till sale's date; #84 (core2 r105): the company's
      // today, not the machine's (Ho Chi Minh's is ahead of UTC's at night).
      await read('get_stock_balance', {
        asOf: await companyToday(fyo),
        item: 'Chuối',
      })
    ).rows.reduce((x: number, r: Any) => x + Number(r.quantity), 0);
  const before = await qty();
  const sale = await till([n.session, 'sales'], {
    idempotencyKey: key(),
    customer: 'Khách Thử',
    draftedBy: 'Lan',
    lines: [{ item: 'Chuối', quantity: 1.25 }],
    payments: [{ method: 'Cash', amount: '31250' }],
    expectedGrandTotal: '31250',
  });
  t.equal(
    sale.status,
    200,
    `1.25 kg sold at 25.000/kg = 31.250 (${JSON.stringify(sale.payload).slice(
      0,
      220
    )})`
  );
  const closed = await till([n.session, 'close'], {
    idempotencyKey: key(),
    closedBy: 'Lan',
    cashOut: null,
    closingCount: [
      { denomination: '100000', count: 5 },
      { denomination: '20000', count: 2 },
      { denomination: '10000', count: 1 },
      { denomination: '1000', count: 1 },
      { denomination: '200', count: 1 },
    ],
  });
  t.equal(
    closed.status,
    200,
    `closed (${JSON.stringify(closed.payload).slice(0, 200)})`
  );
  const decided = await handleApprovalsRequest(
    {
      method: 'POST',
      id: closed.payload.batch.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'chu-cua-hang',
        approverKind: 'human',
        reason: 'ok',
      },
      headers: auth,
    },
    { getFyo: () => fyo }
  );
  const posted = await handleApprovalsRequest(
    {
      method: 'POST',
      id: closed.payload.batch.id,
      action: 'post',
      body: { postedBy: 'chu-cua-hang' },
      headers: auth,
    },
    { getFyo: () => fyo }
  );
  t.deepEqual(
    [decided.status, posted.status],
    [200, 200],
    'approved by a Human and posted'
  );
  const after = await qty();
  t.deepEqual([before, after], [10, 8.75], 'the stock 1.25 kg less: 10 → 8.75');
});

test('lead r59: itemCode set by the tools; a weight barcode scanned resolves to it, with its weight', async (t) => {
  const tillView = async (route: string, query: Record<string, string>) =>
    (
      (await handleViewRequest(
        { method: 'GET', route, params: {}, query, headers: auth } as Any,
        { getFyo: () => fyo }
      )) as { payload: Any }
    ).payload;
  const set = await write('update_item', { name: 'Chuối', itemCode: '12345' });
  t.deepEqual(
    [
      set.item.itemCode,
      set.before.itemCode,
      set.after.itemCode,
      Boolean(set.auditRecord),
    ],
    ['12345', null, '12345', true],
    'update_item sets the item code (ItemChanged, before and after)'
  );
  // Split as the page splits it, with the till's settings from the view.
  const weight = (await tillView('tills', {})).tills[0].weightBarcode;
  const scan = splitWeightBarcode('211234501250', weight);
  t.deepEqual(scan, { code: '12345', weight: '1250' }, '21 12345 01250 split');
  const found = (await tillView('till-items', { barcode: scan.code })).items;
  t.deepEqual(
    [
      found.map((i: Any) => i.item ?? i.name),
      found[0]?.unit === 'Kg' ? kgOf(scan.weight!) : null,
    ],
    [['Chuối'], '1.25'],
    'the scan finds Chuối, 1.25 kg'
  );

  const dup = await fails('create_item', {
    name: 'Táo Thử',
    for: 'Sales',
    itemType: 'Product',
    trackItem: true,
    incomeAccount: accountName('5111'),
    tax: null,
    itemCode: '12345',
  });
  t.deepEqual(
    [dup.code, dup.details?.item],
    ['CONFLICT', 'Chuối'],
    "create_item with another item's code: CONFLICT naming it"
  );
  const updDup = await fails('update_item', {
    name: 'Trà Thử',
    itemCode: '12345',
  });
  t.deepEqual(
    [updDup.code, updDup.details?.item],
    ['CONFLICT', 'Chuối'],
    "update_item with another item's code: CONFLICT"
  );
  const short = await fails('update_item', {
    name: 'Trà Thử',
    itemCode: '123',
  });
  t.deepEqual(
    [short.code, short.details?.field, /itemCodeDigits/.test(short.message)],
    ['VALIDATION_ERROR', 'itemCode', true],
    `3 digits where the barcode reads 5: refused, naming the setting (${String(
      short.message
    )})`
  );
  const letters = await fails('update_item', {
    name: 'Trà Thử',
    itemCode: '12a45',
  });
  t.deepEqual(
    [
      letters.code,
      letters.details?.issues?.[0]?.field ?? letters.details?.field,
    ],
    ['VALIDATION_ERROR', 'itemCode'],
    'not digits: refused'
  );
  const made = await write('create_item', {
    name: 'Táo Thử',
    for: 'Sales',
    itemType: 'Product',
    trackItem: true,
    incomeAccount: accountName('5111'),
    tax: null,
    unit: 'Kg',
    rate: '40000',
    itemCode: '54321',
  });
  t.equal(made.itemCode, '54321', 'create_item takes an item code');

  const cleared = await write('update_item', { name: 'Chuối', itemCode: null });
  t.deepEqual(
    [cleared.item.itemCode, cleared.before.itemCode, cleared.after.itemCode],
    [null, '12345', null],
    'null clears it (audited)'
  );
  t.deepEqual(
    (await tillView('till-items', { barcode: '12345' })).items,
    [],
    'the scan finds nothing then'
  );
  await write('update_item', { name: 'Chuối', itemCode: '12345' });
});

test('lead r63 (verifier-2 r67 notes 1-3): own codes re-sent; one scan, one item; settings that would strand item codes are refused', async (t) => {
  const own = await write('update_item', { name: 'Chuối', itemCode: '12345' });
  t.equal(
    own.item.itemCode,
    '12345',
    "re-sending an item's own itemCode: no conflict"
  );
  const ownBarcode = await write('update_item', {
    name: 'Trà Thử',
    barcode: '893000000001',
  });
  t.equal(ownBarcode.item.barcode, '893000000001', 'and its own barcode');

  const codeIsBarcode = await fails('create_item', {
    name: 'Mã Trùng',
    for: 'Sales',
    itemType: 'Product',
    trackItem: true,
    incomeAccount: accountName('5111'),
    tax: null,
    itemCode: '893000000001',
  });
  t.deepEqual(
    [
      codeIsBarcode.code,
      codeIsBarcode.details?.field,
      codeIsBarcode.details?.item,
      codeIsBarcode.details?.as,
    ],
    ['CONFLICT', 'itemCode', 'Trà Thử', 'barcode'],
    "an itemCode that is another item's barcode: CONFLICT naming it"
  );
  const barcodeIsCode = await fails('update_item', {
    name: 'Trà Thử',
    barcode: '54321',
  });
  t.deepEqual(
    [
      barcodeIsCode.code,
      barcodeIsCode.details?.field,
      barcodeIsCode.details?.item,
      barcodeIsCode.details?.as,
    ],
    ['CONFLICT', 'barcode', 'Táo Thử', 'itemCode'],
    "a barcode that is another item's itemCode: CONFLICT naming it"
  );

  const tillsView = async () =>
    (
      (await handleViewRequest(
        {
          method: 'GET',
          route: 'tills',
          params: {},
          query: {},
          headers: auth,
        } as Any,
        { getFyo: () => fyo }
      )) as { payload: Any }
    ).payload.tills[0].weightBarcode;
  const six = await fails('set_till_settings', {
    till: 'Main till',
    weightBarcode: { prefix: '21', itemCodeDigits: 6, weightDigits: 5 },
  });
  const issue = (six.details?.issues ?? []).find(
    (i: Any) => i.field === 'weightBarcode.itemCodeDigits'
  );
  t.ok(
    six.code === 'VALIDATION_ERROR' &&
      /Chuối \(12345\)/.test(issue?.message ?? '') &&
      /Táo Thử \(54321\)/.test(issue?.message ?? '') &&
      /update_item/.test(issue?.message ?? ''),
    `6-digit item codes while two items have 5: refused, naming them (${String(
      issue?.message
    )})`
  );
  t.deepEqual(
    await tillsView(),
    { prefix: '21', itemCodeDigits: 5, weightDigits: 5 },
    'nothing saved'
  );
  const same = await write('set_till_settings', {
    till: 'Main till',
    weightBarcode: { prefix: '21', itemCodeDigits: 5, weightDigits: 5 },
  });
  t.ok(same, 'the same 5 digits: accepted');
});

test('lead r69 (verifier-2 r72 notes 1-2): a barcode the till reads as a weight barcode is refused; settings that would swallow one, or strand a longer item code, too', async (t) => {
  // The till reads 21 + 5 + 5: any 12-digit code starting 21.
  const swallowed = await fails('update_item', {
    name: 'Trà Thử',
    barcode: '211234567890',
  });
  t.deepEqual(
    [
      swallowed.code,
      swallowed.details?.field,
      swallowed.details?.reason,
      /weight barcode \(prefix 21/.test(swallowed.message),
    ],
    ['CONFLICT', 'barcode', 'WEIGHT_BARCODE', true],
    `update_item: a 12-digit 21… barcode refused (${swallowed.message})`
  );
  const created = await fails('create_item', {
    name: 'Mã 21',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('632'),
    tax: null,
    barcode: '219876543210',
  });
  t.equal(created.details?.reason, 'WEIGHT_BARCODE', 'create_item too');
  const other = await write('update_item', {
    name: 'Trà Thử',
    barcode: '201234567890',
  });
  t.equal(
    other.item.barcode,
    '201234567890',
    'prefix 20 with the till on 21: taken'
  );

  const prefix20 = await fails('set_till_settings', {
    till: 'Main till',
    weightBarcode: { prefix: '20', itemCodeDigits: 5, weightDigits: 5 },
  });
  const issue = (prefix20.details?.issues ?? []).find(
    (i: Any) => i.field === 'weightBarcode'
  );
  t.ok(
    /Trà Thử \(201234567890\)/.test(issue?.message ?? ''),
    `a prefix that would swallow Trà Thử's barcode: refused, naming it (${String(
      issue?.message
    )})`
  );
  const four = await fails('set_till_settings', {
    till: 'Main till',
    weightBarcode: { prefix: '21', itemCodeDigits: 4, weightDigits: 5 },
  });
  const longer = (four.details?.issues ?? []).find(
    (i: Any) => i.field === 'weightBarcode.itemCodeDigits'
  );
  t.ok(
    /Chuối \(12345\)/.test(longer?.message ?? ''),
    `4-digit item codes while Chuối's is 5 (longer): refused (verifier-2 r72 note 1) (${String(
      longer?.message
    )})`
  );
  // verifier-2 r78 note 1: a new weightDigits is checked under the new
  // rule. 13 digits starting 21: not a weight barcode at 21/5/5, one at
  // 21/5/6.
  const thirteen = await write('update_item', {
    name: 'Trà Thử',
    barcode: '2112345012501',
  });
  t.equal(
    thirteen.item.barcode,
    '2112345012501',
    '13 digits starting 21 with the till on 21/5/5: taken'
  );
  const six = await fails('set_till_settings', {
    till: 'Main till',
    weightBarcode: { prefix: '21', itemCodeDigits: 5, weightDigits: 6 },
  });
  const sixIssue = (six.details?.issues ?? []).find(
    (i: Any) => i.field === 'weightBarcode'
  );
  t.ok(
    /Trà Thử \(2112345012501\)/.test(sixIssue?.message ?? ''),
    `6 weight digits would swallow it: refused, naming it (${String(
      sixIssue?.message
    )})`
  );
  const view = (
    (await handleViewRequest(
      {
        method: 'GET',
        route: 'tills',
        params: {},
        query: {},
        headers: auth,
      } as Any,
      { getFyo: () => fyo }
    )) as { payload: Any }
  ).payload.tills[0].weightBarcode;
  t.deepEqual(
    view,
    { prefix: '21', itemCodeDigits: 5, weightDigits: 5 },
    'nothing saved'
  );
  await write('update_item', { name: 'Trà Thử', barcode: '893000000001' });
});

test('lead r55: an open naming no till takes the only profile, and is refused with several', async (t) => {
  const o = await till([], {
    idempotencyKey: key(),
    openedBy: 'Lan',
    openingCount: [],
  });
  t.equal(o.status, 200, JSON.stringify(o.payload).slice(0, 200));
  const row = (await fyo.db.get('TillSession', o.payload.session.name, [
    'till',
    'location',
  ])) as Any;
  t.deepEqual(
    [row.till, row.location],
    ['Main till', 'Quầy Thử'],
    'no till named, one profile: opened on the Main till, with its location'
  );
  await write('set_till_settings', {
    till: 'Quầy Hai',
    customer: 'Khách Thử',
    location: 'Quầy Thử',
  });
  const two = await till([], {
    idempotencyKey: key(),
    openedBy: 'Lan',
    openingCount: [],
  });
  t.deepEqual(
    [two.status, two.payload.code, two.payload.details?.tills],
    [400, 'VALIDATION_ERROR', ['Main till', 'Quầy Hai']],
    `two profiles, none named: refused, listing them (${String(
      two.payload.error
    )})`
  );
});

test('lead r55: create_party with several receivable accounts and none named is refused, listing them', async (t) => {
  const parent = (
    (await fyo.db.get('Account', accountName('131'), ['parentAccount'])) as Any
  ).parentAccount as string;
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Phải thu khác (thử)',
      parentAccount: parent,
      rootType: 'Asset',
      accountType: 'Receivable',
      isGroup: false,
    })
    .sync();
  const err = await fails('create_party', {
    name: 'Khách Ba',
    role: 'Customer',
  });
  t.deepEqual(
    [err.code, err.details?.field, [...(err.details?.accounts ?? [])].sort()],
    [
      'VALIDATION_ERROR',
      'defaultAccount',
      [accountName('131'), 'Phải thu khác (thử)'].sort(),
    ],
    `refused (${String(err.message)})`
  );
  t.notOk(await fyo.db.exists('Party', 'Khách Ba'), 'nothing saved');
  const named = await write('create_party', {
    name: 'Khách Ba',
    role: 'Customer',
    defaultAccount: 'Phải thu khác (thử)',
  });
  t.equal(named.defaultAccount, 'Phải thu khác (thử)', 'named: created');
  const supplier = await write('create_party', {
    name: 'NCC Ba',
    role: 'Supplier',
  });
  t.equal(
    supplier.defaultAccount,
    accountName('331'),
    'a supplier still gets the one payable'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
