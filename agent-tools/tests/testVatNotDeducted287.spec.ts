/**
 * Issue 287 (task wo1), part 1: a draft that puts VAT on 133 in a company
 * that can't deduct it says so, with the way out that works for that draft.
 *
 * - Every maker of a bill, and each way out run to the end: nothing left on
 *   133 or 3389, the whole price in the cost, the stock tying.
 * - Who: tax groups 1 and 2, households, landlords. Not groups 3 and 4, a
 *   micro-enterprise with no group on the day, or a company on Circular 133.
 * - The day is the invoice's own, when it has one.
 * - Display only: what the approval signs and what posts are as without it.
 *
 * Synthetic: names, tax codes and figures are made up (shared rule 9).
 */
import test from 'tape';
import type { Test } from 'tape';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { MICRO_GROUPS } from 'regional/vnMicro';
import { resolveSetupWizardOptions } from 'server/core';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { postingOf } from '../postingPreview';
import { vatNotDeductedNote } from '../vatNotDeducted';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-vat-not-deducted-0123456789';
const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
const PI = 'PurchaseInvoice';
const JE = 'JournalEntry';
let seq = 0;
const opened: Fyo[] = [];

async function make(organizationType: string | null, settings?: Any) {
  const micro = organizationType === 'micro';
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  opened.push(fyo);
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: `Mẫu ${++seq}`,
      bankName: 'Ngân hàng Mẫu',
      currency: 'VND',
      fiscalYearStart: micro ? '2026-07-01' : '2026-01-01',
      fiscalYearEnd: micro ? '2027-06-30' : '2026-12-31',
      ...(organizationType ? { organizationType } : {}),
    } as Any),
    fyo
  );
  const set = async (body: Any) => {
    const r = (await handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: {
          ...body,
          approverId: 'Chủ',
          approverKind: 'human',
          reason: 'test',
        },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => fyo } as Any
    )) as Any;
    if (r.status !== 200) throw new Error(JSON.stringify(r));
  };
  if (settings) await set(settings);
  const read = async (tool: string, input: Any = {}) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Any) =>
    read(tool, {
      idempotencyKey: `vat-not-deducted-${++seq}`,
      agentId: 'agent',
      reason: 'test',
      ...input,
    });
  const post = async (schemaName: string, name: string, action?: string) => {
    const asked = await write('request_approval', {
      schemaName,
      name,
      ...(action ? { action } : {}),
    });
    await decideApproval(
      fyo,
      asked.approval.id,
      {
        decision: 'approve',
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'ok',
      },
      TOKEN
    );
    await write(action ? 'cancel_document' : 'submit_document', {
      schemaName,
      name,
    });
    return asked.approval;
  };
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as { name: string; accountNumber: string }[];
  const acc = (code: string) =>
    accounts.find((a) => a.accountNumber === code)!.name;
  /** Balances by account number, each with everything under it. */
  const balances = async (...codes: string[]) => {
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
    })) as { account: string; debit: string; credit: string }[];
    const number = new Map(accounts.map((a) => [a.name, a.accountNumber]));
    return Object.fromEntries(
      codes.map((code) => [
        code,
        rows
          .filter((r) => (number.get(r.account) ?? '').startsWith(code))
          .reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0),
      ])
    );
  };
  const doc = (schemaName: string, name: string) =>
    fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true });
  const note = async (schemaName: string, name: string) =>
    vatNotDeductedNote(await doc(schemaName, name));
  const discard = (name: string) =>
    write('discard_draft', { schemaName: PI, name });
  await write('create_party', {
    name: 'NCC',
    role: 'Supplier',
    taxId: '0109990009',
  });
  await write('create_party', { name: 'KH', role: 'Customer' });
  await write('create_item', {
    name: 'Dịch vụ',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: acc('5113'),
    expenseAccount: acc('6422'),
    tax: null,
  });
  await write('create_item', {
    name: 'Hàng',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: acc('5111'),
    tax: null,
    trackItem: true,
  });
  const location = fyo.singles.InventorySettings!.defaultLocation as string;
  const bill = (more: Any = {}) =>
    write('create_draft_purchase_invoice', {
      party: 'NCC',
      date: '2026-08-05',
      items: [LINE],
      ...more,
    });
  return {
    fyo,
    set,
    read,
    write,
    post,
    acc,
    balances,
    doc,
    note,
    discard,
    bill,
    location,
  };
}
type Company = Awaited<ReturnType<typeof make>>;

const LINE = {
  item: 'Dịch vụ',
  quantity: 1,
  rate: '1000000',
  tax: 'VAT-10-IN',
};
const GROSS = { ...LINE, rate: '1100000', tax: null };
const group = (n: number, effectiveFrom = '2026-07-01') => ({
  microTaxGroup: {
    vat: MICRO_GROUPS[n - 1].vat,
    cit: MICRO_GROUPS[n - 1].cit,
    effectiveFrom,
  },
});
const status = (value: string) => ({
  householdTaxStatus: { status: value, effectiveFrom: '2026-01-01' },
});
const facts = (n: Any) =>
  n && [n.who, n.group, n.amount, n.incomeTax, n.way, n.goods, n.receipts];
const LIST = (number: string, net: string, vat: string) =>
  [
    ',,,,,BẢNG KÊ HOÁ ĐƠN CHỨNG TỪ HÀNG HOÁ DỊCH VỤ MUA VÀO',
    ',,,,,[01b] Kỳ tính thuế: Quý 03 năm 2026',
    '[02] Người nộp thuế: CÔNG TY MẪU',
    '[03] Mã số thuế: 9900000999',
    ',,,,,,,,,,,Đơn vị tiền: Đồng Việt Nam (VND)',
    '"STT\n(No.)","Hoá đơn, chứng từ mua vào",,,,"Mã số thuế\nngười bán",Tên người bán,Địa chỉ,Mặt hàng,Giá trị HHDV mua vào chưa có thuế,Thuế suất,Thuế GTGT,Tổng tiền chiết khấu thương mại,Tổng tiền phí,Tổng tiền thanh toán,Đơn vị tiền tệ,Trạng thái hóa đơn,Kết quả kiểm tra hóa đơn',
    ',Mẫu,Ký hiệu HĐ,Số HĐ,Ngày',
    '(1),(2),(3),(4),(5),(6),(7),(8),(9),(10),(11),A1,A2,A3,A4,(12),(13),(14)',
    ',,"1. Hàng hoá, dịch vụ dùng riêng cho SXKD chịu thuế GTGT"',
    `1,1,C26AAA,${number},2026-08-05,0109990009,NCC,Hà Nội,Hàng mẫu,${net},0.1,${vat},0,0,${
      Number(net) + Number(vat)
    },VND,Hóa đơn mới,Đã cấp mã`,
  ].join('\n');

let two: Company;

test('#287: who it speaks to, and what it says', async (t) => {
  two = await make('micro', group(2));
  const cases: [string, Company, Any][] = [
    ['group 2', two, ['micro', 2, true]],
    ['group 1', await make('micro', group(1)), ['micro', 1, false]],
    ['group 3', await make('micro', group(3)), null],
    ['group 4', await make('micro', group(4)), null],
    ['no group set', await make('micro'), null],
    [
      'household on income',
      await make('household', status('taxableIncome')),
      ['household', null, true],
    ],
    [
      'household on revenue',
      await make('household', status('revenuePercent')),
      ['household', null, false],
    ],
    [
      'household, status not recorded',
      await make('household'),
      ['household', null, false],
    ],
    ['landlord', await make('landlord'), ['landlord', null, false]],
    ['Circular 133', await make(null), null],
  ];
  for (const [label, c, expected] of cases) {
    const d = await c.bill();
    const n = d.vatNotDeducted;
    t.deepEqual(n ? [n.who, n.group, n.incomeTax] : null, expected, label);
    if (n) t.equal(n.amount, '100000.00', `${label}: the VAT on 133`);
  }
});

test('#287: the day is when the VAT arose: the invoice’s own date', async (t) => {
  const c = await make('micro', group(3));
  await c.set(group(2, '2026-10-01'));
  const at = async (date: string, invoiceDate?: string) =>
    (await c.bill({ date, ...(invoiceDate ? { invoiceDate } : {}) }))
      .vatNotDeducted?.date ?? null;
  t.equal(await at('2026-09-30'), null, 'while it deducts');
  t.equal(await at('2026-10-01'), '2026-10-01', 'from the day it stops');
  t.equal(
    await at('2026-10-05', '2026-09-28'),
    null,
    'an invoice of before, recorded after'
  );
});

test('#287: a typed bill is changed', async (t) => {
  const d = await two.bill({ invoiceSeries: '1C26TXX', invoiceNumber: '5' });
  t.deepEqual(facts(d.vatNotDeducted), [
    'micro',
    2,
    '100000.00',
    true,
    'change',
    false,
    [],
  ]);
  const before = await two.balances('133', '642', '331');
  const u = await two.write('update_draft_invoice', {
    schemaName: PI,
    name: d.name,
    party: 'NCC',
    date: '2026-08-05',
    items: [GROSS],
  });
  t.notOk(u.vatNotDeducted, 'nothing more to say');
  t.equal(u.invoiceNumber, '5', 'the invoice number stays');
  await two.post(PI, d.name);
  t.deepEqual(await moved(two, before), {
    133: 0,
    642: 1100000,
    331: -1100000,
  });

  const own = await two.bill({ items: [{ ...GROSS, tax: 'VAT-KKKNT-IN' }] });
  t.notOk(own.vatNotDeducted, 'VAT-KKKNT-IN puts nothing on 133');
});

/** What changed since `before`. */
async function moved(c: Company, before: Record<string, number>) {
  const now = await c.balances(...Object.keys(before));
  return Object.fromEntries(
    Object.entries(now).map(([k, v]) => [k, v - before[k]])
  );
}

test('#287: an imported list: discarded, and made again by hand', async (t) => {
  const c = await make('micro', group(2));
  const input = {
    layout: 'vat-list',
    content: LIST('77', '1000000', '100000'),
    account: '6422',
  };
  const out = await c.write('import_purchase_invoices', input);
  const { name, vatNotDeducted } = out.documents[0];
  t.equal(vatNotDeducted?.way, 'again', 'the import’s own answer says it');
  try {
    await c.write('update_draft_invoice', {
      schemaName: PI,
      name,
      party: 'NCC',
      date: '2026-08-05',
      items: [GROSS],
    });
    t.fail('changing it must be refused, or the advice is out of date');
  } catch (err) {
    t.equal((err as Any).details?.coreCode, 'STATED_VAT_NO_ROW');
    t.ok(
      (err as Error).message.includes(vatNotDeducted.message),
      'and the refusal gives the way that works'
    );
  }
  await c.discard(name);
  const d = await c.bill({
    items: [GROSS],
    invoiceSeries: 'C26AAA',
    invoiceNumber: '77',
    invoiceDate: '2026-08-05',
  });
  t.notOk(d.vatNotDeducted);
  t.notOk(d.controlFindings, 'no control finding names it');
  await c.post(PI, d.name);
  t.deepEqual(await c.balances('133', '642', '331'), {
    133: 0,
    642: 1100000,
    331: -1100000,
  });
  const again = await c.write('import_purchase_invoices', input);
  t.deepEqual(
    [again.created, again.conflicts.map((x: Any) => x.document)],
    [0, [d.name]],
    'the list again drafts nothing and names it'
  );
});

test('#287: a fixed asset, and another account no item posts to', async (t) => {
  for (const [code, way] of [
    ['2111', 'asset'],
    ['242', 'posting'],
  ]) {
    const c = await make('micro', group(2));
    const account = code;
    const out = await c.write('import_purchase_invoices', {
      layout: 'vat-list',
      content: LIST('78', '100000000', '10000000'),
      account,
    });
    const [d] = out.documents;
    t.equal(d.vatNotDeducted?.way, way, code);
    await c.discard(d.name);
    const j = await c.write('create_draft_journal_entry', {
      date: '2026-08-05',
      lines: [
        { account, debit: '110000000' },
        { account: '331', credit: '110000000', party: 'NCC' },
      ],
    });
    t.notOk(j.vatNotDeducted);
    await c.post(JE, j.name);
    t.deepEqual(await c.balances('133', code, '331'), {
      133: 0,
      [code]: 110000000,
      331: -110000000,
    });
  }
});

test('#287: an employee’s claim is filed again for the whole amount', async (t) => {
  const c = await make('household', status('taxableIncome'));
  await c.write('create_party', { name: 'Mai', role: 'Supplier' });
  const file = (more: Any) =>
    c.write('create_draft_expense_claim', {
      employee: 'Mai',
      date: '2026-08-15',
      reference: 'CP-1',
      receipts: [
        {
          date: '2026-08-01',
          description: 'khách sạn',
          expenseAccount: '6422',
          amount: '1100000',
          ...more,
        },
      ],
    });
  const claim = await file({
    vatInvoice: {
      sellerTaxId: '0109990009',
      series: '1C26TXX',
      number: '2',
      lines: [{ rate: '10', net: '1000000', vat: '100000' }],
    },
  });
  const [draft] = claim.drafts;
  const n = await c.note(PI, draft.name);
  t.equal(n?.way, 'claim');
  t.deepEqual(
    claim.warnings
      .filter((w: Any) => w.code === 'VAT_NOT_DEDUCTED')
      .map((w: Any) => [w.receipt, w.invoice.name, w.message]),
    [[0, draft.name, n?.message]],
    'the claim’s answer says it'
  );
  await c.discard(draft.name);
  const again = await file({});
  t.notOk(
    again.warnings.some((w: Any) => w.code === 'VAT_NOT_DEDUCTED'),
    'under the same reference'
  );
  await c.post(JE, again.drafts[0].name);
  t.deepEqual(await c.balances('133', '642', '338'), {
    133: 0,
    642: 1100000,
    338: -1100000,
  });
});

test('#287: a recurring template', async (t) => {
  const c = await make('micro', group(2));
  await c.write('create_recurring_template', {
    name: 'Tiền thuê',
    documentType: PI,
    body: { party: 'NCC', items: [LINE] },
    frequency: 'monthly',
    dayOfMonth: 5,
    startDate: '2026-08-05',
  });
  const [d] = (await c.write('draft_due_recurring', { asOf: '2026-08-05' }))
    .drafted;
  const n = await c.note(PI, d.name);
  t.deepEqual([n?.way, n?.template], ['change', 'Tiền thuê']);
  t.equal(d.warning, n?.message, 'the run’s answer says it');
});

test('#287: a bill from an order keeps its order', async (t) => {
  const c = await make('micro', group(2));
  const o = await c.write('create_draft_purchase_order', {
    party: 'NCC',
    date: '2026-08-01',
    items: [LINE],
  });
  await c.write('confirm_order', { order: o.name });
  const made = await c.write('draft_invoice_from_order', {
    order: o.name,
    date: '2026-08-05',
  });
  t.equal(made.vatNotDeducted?.way, 'change', 'its answer says it');
  await c.write('update_draft_invoice', {
    schemaName: PI,
    name: made.draft.name,
    party: 'NCC',
    date: '2026-08-05',
    items: [{ ...GROSS, orderItem: made.lines[0].orderItem }],
  });
  await c.post(PI, made.draft.name);
  t.deepEqual(await c.balances('133', '642'), { 133: 0, 642: 1100000 });
  const { order } = await c.read('get_order', { order: o.name });
  t.equal(order.progress.state, 'completed');
});

const goodsLine = (rate: string, tax: string | null) => ({
  item: 'Hàng',
  quantity: 10,
  rate,
  tax,
});
const receive = async (c: Company, rate: string, date = '2026-08-05') => {
  const r = await c.write('create_draft_purchase_receipt', {
    party: 'NCC',
    date,
    items: [{ item: 'Hàng', quantity: 10, location: c.location, rate }],
  });
  await c.post('PurchaseReceipt', r.name);
  return r.name as string;
};
const ship = async (c: Company) => {
  const s = await c.write('create_draft_shipment', {
    party: 'KH',
    date: '2026-08-10',
    items: [
      { item: 'Hàng', quantity: 4, location: c.location, rate: '2000000' },
    ],
  });
  await c.post('Shipment', s.name);
  return s.name as string;
};
const fromReceipt = (c: Company, receipt: string, tax: string) =>
  c.write('draft_invoice_from_receipt', {
    receipt,
    date: '2026-08-12',
    lineTaxes: [{ line: 1, tax }],
  });
const ties = async (t: Test, c: Company, value: string) => {
  const tie = await c.read('get_stock_value_tie', { asOf: '2026-12-31' });
  t.deepEqual([tie.stockValue, tie.ledger], [value, value], 'the stock ties');
};

test('#287: goods in stock without the VAT: receipt and bill again', async (t) => {
  const c = await make('micro', group(2));
  const receipt = await receive(c, '1200000');
  const shipment = await ship(c);
  const d = await fromReceipt(c, receipt, 'VAT-10-IN');
  t.deepEqual(facts(d.vatNotDeducted), [
    'micro',
    2,
    '1200000.00',
    true,
    'again',
    true,
    [receipt],
  ]);
  await c.discard(d.name);
  await c.post('Shipment', shipment, 'cancel');
  await c.post('PurchaseReceipt', receipt, 'cancel');
  const second = await receive(c, '1320000');
  await ship(c);
  // Billed with tax again by mistake: the receipt is right now.
  const wrong = await fromReceipt(c, second, 'VAT-10-IN');
  t.deepEqual(
    [wrong.vatNotDeducted?.goods, wrong.vatNotDeducted?.receipts],
    [true, [second]],
    'taxed on top of the price with VAT: the two still differ'
  );
  await c.discard(wrong.name);
  const last = await fromReceipt(c, second, 'VAT-KKKNT-IN');
  t.notOk(last.vatNotDeducted);
  await c.post(PI, last.name);
  t.deepEqual(await c.balances('133', '3389', '156', '632', '331'), {
    133: 0,
    3389: 0,
    156: 7920000,
    632: 5280000,
    331: -13200000,
  });
  await ties(t, c, '7920000.00');
});

test('#287: goods in stock at the price with VAT: only the bill changes', async (t) => {
  const c = await make('micro', group(2));
  const receipt = await receive(c, '1320000');
  // The supplier's invoice, as printed: 12,000,000 and 1,200,000 VAT.
  const d = await fromReceipt(c, receipt, 'VAT-10-IN');
  const items = [goodsLine('1200000', 'VAT-10-IN')];
  const printed = await c.write('update_draft_invoice', {
    schemaName: PI,
    name: d.name,
    party: 'NCC',
    date: '2026-08-12',
    items,
  });
  t.deepEqual(facts(printed.vatNotDeducted), [
    'micro',
    2,
    '1200000.00',
    true,
    'change',
    false,
    [],
  ]);
  await c.write('update_draft_invoice', {
    schemaName: PI,
    name: d.name,
    party: 'NCC',
    date: '2026-08-12',
    items: [goodsLine('1320000', null)],
  });
  await c.post(PI, d.name);
  t.deepEqual(await c.balances('133', '3389', '156'), {
    133: 0,
    3389: 0,
    156: 13200000,
  });
  await ties(t, c, '13200000.00');
});

test('#287: goods whose receipt is still to come, or isn’t tied to the bill', async (t) => {
  const c = await make('micro', group(2));
  const first = await c.bill({ items: [goodsLine('1200000', 'VAT-10-IN')] });
  t.deepEqual(
    [
      first.vatNotDeducted?.way,
      first.vatNotDeducted?.goods,
      first.vatNotDeducted?.receipts,
    ],
    ['change', true, []],
    'no receipt yet'
  );
  await c.write('update_draft_invoice', {
    schemaName: PI,
    name: first.name,
    party: 'NCC',
    date: '2026-08-05',
    items: [goodsLine('1320000', null)],
  });
  await c.post(PI, first.name);
  const r = await c.write('draft_receipt_from_invoice', {
    invoice: first.name,
    date: '2026-08-06',
    location: c.location,
  });
  await c.post('PurchaseReceipt', r.name);
  t.deepEqual(await c.balances('133', '3389', '156'), {
    133: 0,
    3389: 0,
    156: 13200000,
  });
  await ties(t, c, '13200000.00');

  const loose = await receive(c, '1200000', '2026-08-07');
  const typed = await c.bill({
    date: '2026-08-08',
    items: [goodsLine('1200000', 'VAT-10-IN')],
  });
  t.deepEqual(
    typed.vatNotDeducted?.receipts,
    [loose],
    'the supplier’s unbilled receipt of the same goods at the same price'
  );
  const some = await c.bill({
    date: '2026-08-08',
    items: [{ ...goodsLine('1200000', 'VAT-10-IN'), quantity: 4 }],
  });
  t.deepEqual(
    [some.vatNotDeducted?.goods, some.vatNotDeducted?.receipts],
    [true, []],
    'another quantity: not named either'
  );
  const other = await c.bill({
    date: '2026-08-08',
    items: [goodsLine('1250000', 'VAT-10-IN')],
  });
  t.deepEqual(
    other.vatNotDeducted?.receipts,
    [],
    'another price: not named, the goods’ general words stay'
  );
  t.equal(typed.vatNotDeducted?.receiptsToCheck, false, 'only one fits');

  // A second receipt alike: which one brought these goods isn't known.
  const again = () =>
    c.bill({
      date: '2026-08-09',
      items: [goodsLine('1200000', 'VAT-10-IN')],
    });
  const twin = await receive(c, '1200000', '2026-08-08');
  const either = (await again()).vatNotDeducted;
  t.deepEqual(
    [either?.receipts, either?.receiptsToCheck],
    [[loose, twin].sort(), true]
  );
  t.ok(either?.message.includes('Ask the owner which ones'), 'not both');
  t.notOk(either?.message.includes(`cancel ${loose}`), 'nor by name');
  t.notOk(
    typed.vatNotDeducted?.message.includes('Ask the owner which one'),
    'one receipt: no question'
  );
  await fromReceipt(c, twin, 'VAT-10-IN');
  t.deepEqual(
    (await again()).vatNotDeducted?.receipts,
    [loose],
    'one that has a bill isn’t named for another bill'
  );
  await c.post('PurchaseReceipt', loose, 'cancel');
  const left = (await again()).vatNotDeducted;
  t.deepEqual([left?.receipts, left?.goods], [[], true], 'nor a cancelled one');
});

test('#287: goods through an order', async (t) => {
  const c = await make('micro', group(2));
  const o = await c.write('create_draft_purchase_order', {
    party: 'NCC',
    date: '2026-08-01',
    items: [goodsLine('1200000', 'VAT-10-IN')],
  });
  await c.write('confirm_order', { order: o.name });
  const r = await c.write('draft_receipt_from_order', {
    order: o.name,
    date: '2026-08-05',
  });
  await c.post('PurchaseReceipt', r.draft.name);
  const b = await c.write('draft_invoice_from_order', {
    order: o.name,
    date: '2026-08-06',
  });
  t.deepEqual(b.vatNotDeducted?.receipts, [r.draft.name]);

  // Cancelled and received again: its units no longer count.
  await c.discard(b.draft.name);
  await c.post('PurchaseReceipt', r.draft.name, 'cancel');
  const second = await c.write('draft_receipt_from_order', {
    order: o.name,
    date: '2026-08-07',
  });
  await c.post('PurchaseReceipt', second.draft.name);
  const billed = await c.write('draft_invoice_from_order', {
    order: o.name,
    date: '2026-08-08',
  });
  t.deepEqual(billed.vatNotDeducted?.receipts, [second.draft.name]);
});

test('#287: an order delivered in parts: each receipt by its own price', async (t) => {
  const c = await make('micro', group(2));
  const o = await c.write('create_draft_purchase_order', {
    party: 'NCC',
    date: '2026-08-01',
    items: [goodsLine('1200000', 'VAT-10-IN')],
  });
  await c.write('confirm_order', { order: o.name });
  const [{ orderItem }] = (await c.read('get_order', { order: o.name })).order
    .lines;
  const part = async (tool: string, date: string, quantity: number) =>
    c.write(tool, { order: o.name, date, lines: [{ orderItem, quantity }] });
  const first = (await part('draft_receipt_from_order', '2026-08-05', 6)).draft
    .name;
  await c.post('PurchaseReceipt', first);
  const second = (await part('draft_receipt_from_order', '2026-08-07', 4)).draft
    .name;
  await c.post('PurchaseReceipt', second);
  const both = await part('draft_invoice_from_order', '2026-08-08', 10);
  t.deepEqual(both.vatNotDeducted?.receipts, [first, second], 'for all of it');
  await c.discard(both.draft.name);
  const bill = await part('draft_invoice_from_order', '2026-08-08', 6);
  t.deepEqual(bill.vatNotDeducted?.receipts, [first], 'for the first part');
  await c.post(PI, bill.draft.name);
  const rest = await part('draft_invoice_from_order', '2026-08-09', 4);
  t.deepEqual(
    rest.vatNotDeducted?.receipts,
    [second],
    'the first is billed already'
  );
});

test('#287: journal entries, by what they leave on 133', async (t) => {
  const entry = (lines: Any[], more: Any = {}) =>
    two.write('create_draft_journal_entry', {
      date: '2026-08-05',
      lines,
      ...more,
    });
  const d = await entry([
    { account: '6422', debit: '1000000' },
    { account: '1331', debit: '100000' },
    { account: '1111', credit: '1100000' },
  ]);
  t.deepEqual(facts(d.vatNotDeducted), [
    'micro',
    2,
    '100000.00',
    true,
    'entry',
    false,
    [],
  ]);
  const before = await two.balances('133', '642');
  const again = await entry([
    { account: '6422', debit: '1100000' },
    { account: '1111', credit: '1100000' },
  ]);
  t.notOk(again.vatNotDeducted);
  await two.post(JE, again.name);
  t.deepEqual(await moved(two, before), { 133: 0, 642: 1100000 });
  const between = await entry([
    { account: '1332', debit: '100000' },
    { account: '1331', credit: '100000' },
  ]);
  t.notOk(between.vatNotDeducted, 'moved between two accounts under 133');
  const away = await entry([
    { account: '6422', debit: '100000' },
    { account: '1331', credit: '100000' },
  ]);
  t.notOk(away.vatNotDeducted, 'the correction itself');
  const lent = await entry([
    { account: '1388', debit: '100000' },
    { account: '1111', credit: '100000' },
  ]);
  t.notOk(lent.vatNotDeducted, 'another receivable than 133');
  const opening = await two.doc(JE, d.name);
  opening.entryType = 'Opening Entry';
  t.equal(await vatNotDeductedNote(opening), null, 'an opening entry');
});

test('#287: a bill in another currency: the amount is what posts', async (t) => {
  await two.fyo.doc
    .getNewDoc('Party', {
      name: 'Overseas',
      role: 'Supplier',
      currency: 'USD',
    })
    .sync();
  const d = await two.write('create_draft_purchase_invoice', {
    party: 'Overseas',
    payableAccount: two.acc('331'),
    date: '2026-08-05',
    exchangeRate: '25432',
    items: [{ ...LINE, rate: '10.55' }],
  });
  const posted = (await postingOf(await two.doc(PI, d.name))).find(
    (r) => r.account === two.acc('1331')
  );
  t.ok(posted, 'it posts to 1331');
  t.equal(Number(d.vatNotDeducted?.amount), Number(posted?.debit));
});

test('#287: the approval and the batch show it, and sign nothing of it', async (t) => {
  const d = await two.bill();
  const asked = await two.write('request_approval', {
    schemaName: PI,
    name: d.name,
  });
  const seen = asked.approval.vatNotDeducted;
  t.equal(seen?.amount, '100000.00', 'on the approval');
  t.notOk(
    JSON.stringify(asked.approval.snapshot).includes('vatNotDeducted'),
    'not in what is approved'
  );
  t.ok(
    asked.approval.posting.some(
      (r: Any) => r.account === two.acc('1331') && Number(r.debit) === 100000
    ),
    'what it posts is as before'
  );
  await decideApproval(
    two.fyo,
    asked.approval.id,
    {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'ok',
    },
    TOKEN
  );
  await two.write('submit_document', { schemaName: PI, name: d.name });
  t.equal(await two.note(PI, d.name), null, 'nothing once posted');

  const e = await two.bill({ date: '2026-08-09' });
  const asks = await two.write('request_batch_approval', {
    documents: [{ schemaName: PI, name: e.name }],
  });
  const page = (await handleApprovalsRequest(
    {
      method: 'GET',
      action: 'get',
      id: asks.batch.id,
      query: {},
      headers: { authorization: `Bearer ${TOKEN}` },
    } as Any,
    { getFyo: () => two.fyo } as Any
  )) as Any;
  t.deepEqual(
    [asks.batch, page.payload.batch].map((b: Any) =>
      b?.vatsNotDeducted?.map((x: Any) => [x.name, x.amount])
    ),
    [[[e.name, '100000.00']], [[e.name, '100000.00']]],
    'in the batch’s answer and on its page'
  );
});

test('#287: a draft whose request is approved already', async (t) => {
  const c = await make('micro', group(2));
  const approve = async (schemaName: string, name: string) => {
    const asked = await c.write('request_approval', { schemaName, name });
    await decideApproval(
      c.fyo,
      asked.approval.id,
      {
        decision: 'approve',
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'ok',
      },
      TOKEN
    );
    return asked.approval;
  };
  const held = async (schemaName: string, name: string) => {
    try {
      await c.write('discard_draft', { schemaName, name });
      return null;
    } catch (err) {
      return (err as Any).details?.draftCode;
    }
  };
  const [d] = (
    await c.write('import_purchase_invoices', {
      layout: 'vat-list',
      content: LIST('79', '1000000', '100000'),
      account: '6422',
    })
  ).documents;
  const approval = await approve(PI, d.name);
  t.ok(
    approval.vatNotDeducted?.message.includes('DRAFT_IN_APPROVAL'),
    'the approval’s note says what to do'
  );
  t.equal(await held(PI, d.name), 'DRAFT_IN_APPROVAL');
  const row = (await c.doc(PI, d.name)).items as Doc[];
  const u = await c.write('update_draft_invoice', {
    schemaName: PI,
    name: d.name,
    party: 'NCC',
    date: '2026-08-05',
    items: [
      {
        item: row[0].item,
        quantity: 1,
        rate: '1000000',
        tax: 'VAT-10-IN',
        description: 'Làm lại theo giá đã gồm thuế',
      },
    ],
  });
  t.deepEqual(u.approvalsInvalidated, [approval.id]);
  t.equal(await held(PI, d.name), null, 'then it can be discarded');
  const again = await c.bill({
    items: [GROSS],
    invoiceSeries: 'C26AAA',
    invoiceNumber: '79',
  });
  await c.post(PI, again.name);
  t.deepEqual(await c.balances('133', '642'), { 133: 0, 642: 1100000 });

  const e = await c.write('create_draft_journal_entry', {
    date: '2026-08-05',
    lines: [
      { account: '6422', debit: '1000000' },
      { account: '1331', debit: '100000' },
      { account: '1111', credit: '1100000' },
    ],
  });
  const entry = await approve(JE, e.name);
  t.ok(
    entry.vatNotDeducted?.message.includes('let it post, then request'),
    'an entry can only post first'
  );
  t.equal(await held(JE, e.name), 'DRAFT_IN_APPROVAL', 'it stays held');
  await c.write('submit_document', { schemaName: JE, name: e.name });
  await c.post(JE, e.name, 'cancel');
  const right = await c.write('create_draft_journal_entry', {
    date: '2026-08-05',
    lines: [
      { account: '6422', debit: '1100000' },
      { account: '1111', credit: '1100000' },
    ],
  });
  t.notOk(right.vatNotDeducted);
  await c.post(JE, right.name);
  t.deepEqual(
    await c.balances('133', '642', '111'),
    { 133: 0, 642: 2200000, 111: -1100000 },
    'the entry’s cost once, beside the bill’s'
  );
});

test('#287: a return says nothing', async (t) => {
  const d = (await two.fyo.db.getAllRaw(PI, {
    fields: ['name'],
    filters: { submitted: true },
    orderBy: 'name',
    order: 'desc',
    limit: 1,
  })) as { name: string }[];
  const doc = (await two.doc(PI, d[0].name)) as Doc & {
    getReturnDoc(): Promise<Doc>;
  };
  t.equal(await vatNotDeductedNote(await doc.getReturnDoc()), null);
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
