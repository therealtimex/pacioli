/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 340: a bill made from a goods receipt takes the supplier's VAT
 * invoice, so the same invoice isn't entered a second time.
 *
 * - draft_invoice_from_receipt and update_draft_invoice take the series and
 *   number (stored as a typed bill's), the first the printed date too.
 * - Then a list's row, a typed bill and an expense receipt find the bill,
 *   and the bill from the receipt finds theirs: refused, saying what to do.
 * - The printed date is the VAT's day when the taxes are chosen.
 * - Without a number: the answer asks for it, and says when the bill looks
 *   like another one, as the list's does for its rows.
 *
 * Synthetic companies; all names and figures are made up (rule 9).
 */
import test from 'tape';
import { handleApprovalsRequest } from '../approverHttp';
import { closeAll, make, TOKEN } from './vatCompany287';

type Any = any;
const PI = 'PurchaseInvoice';
const TAX = '0109990009';
const VAT = { invoiceSeries: '1c26 taa', invoiceNumber: '0000123' };
const DATE = '2026-08-05';
const LINES = [
  { item: 'Hàng', quantity: 10, rate: '100000', tax: 'VAT-10-IN' },
];
const deducts = {
  vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
};
const list = (...rows: [string, string][]) =>
  [
    'STT,Ký hiệu mẫu số,Ký hiệu hóa đơn,Số hóa đơn,Ngày lập,MST người bán,Tên người bán,Tổng tiền chưa thuế,Tổng tiền thuế,Tổng tiền chiết khấu,Tổng tiền phí,Tổng tiền thanh toán,Đơn vị tiền tệ,Trạng thái hóa đơn,Kết quả kiểm tra hóa đơn',
    ...rows.map(
      ([no, day], i) =>
        `${
          i + 1
        },1,C26TAA,${no},${day},${TAX},NCC,1000000,100000,0,0,1100000,VND,Hóa đơn mới,Tổng cục thuế đã nhận không mã`
    ),
  ].join('\n');

const refused = async (f: () => Promise<Any>) => {
  try {
    await f();
  } catch (e) {
    const { code, message, details } = e as Any;
    return { code, message: String(message), details } as Any;
  }
  return null;
};
const count = (c: Any) => c.fyo.db.count(PI) as Promise<number>;
async function receive(c: Any, date = DATE) {
  const r = await c.write('create_draft_purchase_receipt', {
    party: 'NCC',
    date,
    items: [
      { item: 'Hàng', quantity: 10, rate: '100000', location: c.location },
    ],
  });
  await c.post('PurchaseReceipt', r.name);
  return r.name as string;
}
const billOf = (c: Any, receipt: string, more: Any = {}) =>
  c.write('draft_invoice_from_receipt', {
    receipt,
    lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
    ...more,
  }) as Promise<Any>;
const fromList = (c: Any, ...rows: [string, string][]) =>
  c.write('import_purchase_invoices', {
    layout: 'vat-list',
    content: list(...(rows.length ? rows : [['123', '05/08/2026'] as Any])),
    account: '6422',
  }) as Promise<Any>;
const typed = (c: Any, more: Any = VAT) =>
  c.write('create_draft_purchase_invoice', {
    party: 'NCC',
    date: DATE,
    items: LINES,
    ...more,
  }) as Promise<Any>;
const claim = (c: Any) =>
  c.write('create_draft_expense_claim', {
    employee: 'NV',
    date: DATE,
    reference: 'CP-1',
    receipts: [
      {
        date: DATE,
        description: 'Hàng',
        expenseAccount: '6422',
        amount: '1100000',
        vatInvoice: {
          sellerTaxId: TAX,
          sellerName: 'NCC',
          series: '1C26TAA',
          number: '123',
          lines: [{ rate: '10', net: '1000000', vat: '100000' }],
        },
      },
    ],
  }) as Promise<Any>;

test('the bill from the receipt first: no way in for the same invoice', async (t) => {
  const c: Any = await make('tt133', deducts);
  await c.write('create_party', { name: 'NV', role: 'Both' });
  const b = await billOf(c, await receive(c), { ...VAT, invoiceDate: DATE });
  t.deepEqual(
    [b.invoiceSeries, b.invoiceNumber, b.invoiceDate, b.controlFindings],
    ['1C26TAA', '123', DATE, undefined],
    'stored as a typed bill’s; nothing looks like it'
  );
  t.notOk(/series and number/.test(b.next), 'not asked for');
  const n = await count(c);
  for (const state of ['a draft', 'posted']) {
    if (state === 'posted') await c.post(PI, b.name);
    const row = await fromList(c);
    t.deepEqual(
      [row.created, row.existing, row.conflicts],
      [0, 1, []],
      `${state}: a list finds it`
    );
    const e = await refused(() => typed(c));
    t.deepEqual(
      [e.code, e.details.document],
      ['CONFLICT', b.name],
      `${state}: a typed bill is refused`
    );
    t.ok(/don't enter it again/.test(e.message), e.message);
  }
  const got = await refused(() => claim(c));
  t.ok(
    !got || got.code === 'CONFLICT',
    `an expense receipt drafts no second bill (${String(got?.message)})`
  );
  t.equal(await count(c), n, 'one bill, all the time');
});

test('the invoice first, then the bill from the receipt: refused, with the way out', async (t) => {
  const c: Any = await make('tt133', deducts);
  const receipt = await receive(c);
  const other = await receive(c);
  const [{ name }] = (await fromList(c)).documents;
  const n = await count(c);
  const draft = await refused(() => billOf(c, receipt, VAT));
  t.deepEqual(
    [draft.code, draft.details.document, await count(c)],
    ['CONFLICT', name, n],
    'nothing saved'
  );
  t.ok(
    /discard_draft it, then call this again/.test(draft.message),
    draft.message
  );
  await c.discard(name);
  const b = await billOf(c, receipt, VAT);
  t.equal(b.invoiceNumber, '123', 'discarded, then drafted from the receipt');
  const second = await refused(() => billOf(c, other, VAT));
  t.ok(
    second.message.includes(`was made from ${receipt}, not from ${other}`) &&
      second.message.includes('partOfInvoice: true'),
    second.message
  );
  await c.discard(b.name);
  await c.post(PI, (await typed(c)).name);
  const posted = await refused(() => billOf(c, receipt, VAT));
  t.ok(
    /is posted and wasn't made from a receipt.*tell the Human/.test(
      posted.message
    ),
    posted.message
  );
});

test('update_draft_invoice gives a bill its number, once', async (t) => {
  const c: Any = await make('tt133', deducts);
  const b = await billOf(c, await receive(c));
  t.ok(/no VAT invoice series and number/.test(b.next), 'asked for');
  const change = (name: string, more: Any = {}) =>
    c.write('update_draft_invoice', {
      schemaName: PI,
      name,
      party: 'NCC',
      date: DATE,
      items: LINES,
      ...more,
    }) as Promise<Any>;
  const given = await change(b.name, VAT);
  t.deepEqual(
    [given.invoiceSeries, given.invoiceNumber],
    ['1C26TAA', '123'],
    'stored'
  );
  const kept = await change(b.name);
  t.equal(kept.invoiceNumber, '123', 'left out: kept');
  t.equal((await change(b.name, VAT)).invoiceNumber, '123', 'its own: taken');
  t.equal((await fromList(c)).existing, 1, 'a list finds it');
  const two = await billOf(c, await receive(c));
  t.equal(
    (await refused(() => change(two.name, VAT)))?.code,
    'CONFLICT',
    'on a second bill: refused'
  );
  t.equal((await c.doc(PI, two.name)).invoiceNumber ?? null, null, 'unchanged');
  t.ok(
    (
      await refused(() => change(two.name, { invoiceNumber: '9' }))
    ).details.issues.some((i: Any) => i.field === 'invoiceSeries'),
    'one without the other: refused'
  );
});

test('a sale takes neither: its e-invoice would not be issued', async (t) => {
  const c: Any = await make('tt133', deducts);
  const sale = {
    party: 'KH',
    date: DATE,
    items: [
      { item: 'Dịch vụ', quantity: 1, rate: '100000', tax: 'VAT-10-OUT' },
    ],
  };
  const s = await c.write('create_draft_sales_invoice', sale);
  const e = await refused(() =>
    c.write('update_draft_invoice', {
      schemaName: 'SalesInvoice',
      name: s.name,
      ...sale,
      ...VAT,
    })
  );
  t.deepEqual(
    [e?.code, (e?.details.issues ?? []).map((i: Any) => i.field)],
    ['VALIDATION_ERROR', ['invoiceSeries', 'invoiceNumber']],
    'refused, each by name'
  );
});

test('the printed date is the VAT’s day: as a typed bill with it', async (t) => {
  const c: Any = await make('tt133', {
    vatMethod: { method: 'direct', effectiveFrom: '2026-01-01' },
  });
  await c.set({
    vatMethod: { method: 'deduction', effectiveFrom: '2026-07-01' },
  });
  const receipt = await receive(c, '2026-06-30');
  const tax = { date: '2026-06-30' };
  const facts = (b: Any) => [
    b.invoiceDate,
    b.items.map((l: Any) => l.tax),
    b.grandTotal,
    Boolean(b.vatInCost),
  ];
  const june = await billOf(c, receipt, tax);
  t.ok(june.vatInCost, 'dated 30 June: its VAT is part of the cost');
  await c.discard(june.name);
  const july = await billOf(c, receipt, {
    ...tax,
    ...VAT,
    invoiceDate: '2026-07-02',
  });
  const same = facts(july);
  await c.discard(july.name);
  const hand = await typed(c, { ...tax, ...VAT, invoiceDate: '2026-07-02' });
  t.deepEqual(same, facts(hand), 'printed 2 July: as the typed bill');
  t.equal(same[3], false, 'deducted');
});

test('the bill’s own date: not before the invoice, unless told', async (t) => {
  const c: Any = await make('tt133', deducts);
  const receipt = await receive(c, '2026-08-28');
  const dated = async (more: Any) => {
    const b = await billOf(c, receipt, { ...VAT, ...more });
    await c.discard(b.name);
    return [b.date, b.dateNote] as [string, string | undefined];
  };
  t.deepEqual(
    [
      await dated({ invoiceDate: '2026-09-02' }),
      await dated({ invoiceDate: '2026-08-20' }),
      await dated({}),
    ],
    [
      ['2026-09-02', undefined],
      ['2026-08-28', undefined],
      ['2026-08-28', undefined],
    ],
    'the later of the receipt’s date and the printed one'
  );
  const [date, note] = await dated({
    date: '2026-08-28',
    invoiceDate: '2026-09-02',
  });
  t.equal(date, '2026-08-28', 'a given date is kept');
  t.equal(
    note,
    "The bill is dated 2026-08-28, before the supplier's invoice (2026-09-02). If the company deducts VAT and the two dates are in different VAT periods, the VAT is deducted a period too early. Tell the Human, and unless there is a reason, date the bill 2026-09-02 with update_draft_invoice.",
    'and the answer says what that means'
  );
  t.deepEqual(
    await dated({ date: '2026-08-28', invoiceDate: '2026-08-30' }),
    ['2026-08-28', undefined],
    'in one month: nothing to say'
  );
});

test('the printed date decides the tax Pacioli chooses, too', async (t) => {
  const c: Any = await make('tt133', deducts);
  const item = await c.doc('Item', 'Hàng');
  await item.setAndSync({ tax: 'VAT-8-OUT' });
  const receipt = await receive(c, '2026-12-30');
  const ask = (more: Any) =>
    c.write('draft_invoice_from_receipt', { receipt, ...more }) as Promise<Any>;
  const e = await refused(() => ask({ ...VAT, invoiceDate: '2027-01-02' }));
  t.equal(
    e?.details?.reason,
    'LINE_TAX_NEEDED',
    'printed after the 8% ended: the tax is asked for'
  );
  const b = await ask({ ...VAT, invoiceDate: '2026-12-31' });
  t.equal(b.items[0].tax, 'VAT-8-IN', 'printed on its last day: 8%');
});

test('no number: the answers say when a bill looks like another', async (t) => {
  const c: Any = await make('tt133', deducts);
  const b = await billOf(c, await receive(c));
  const { documents } = await fromList(
    c,
    ['123', '05/08/2026'],
    ['124', '25/08/2026']
  );
  const seen = (d: Any) =>
    (d.controlFindings ?? []).map((f: Any) => [f.rule, f.strength, f.others]);
  t.deepEqual(
    documents.map(seen),
    [[['DUPLICATE_BILL', 'likely', [b.name]]], []],
    'the list: the row with its total and day, not the other'
  );
  const again = await billOf(c, await receive(c));
  t.ok(
    seen(again).some(([rule]: Any) => rule === 'DUPLICATE_BILL'),
    'a second bill from a receipt says so too'
  );
});

test('a double bill, cancelled and drafted again: the first bill is still named', async (t) => {
  const c: Any = await make('tt133', deducts);
  const b = await billOf(c, await receive(c));
  await c.post(PI, b.name);
  const others = (d: Any) =>
    (d.controlFindings ?? []).map((f: Any) => [f.strength, f.others]);
  const page = async (name: string) => {
    const asked = await c.write('request_approval', { schemaName: PI, name });
    const r = (await handleApprovalsRequest(
      {
        method: 'GET',
        id: asked.approval.id,
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => c.fyo } as Any
    )) as Any;
    return others(r.payload.approval);
  };
  const first = [['likely', [b.name]]];
  const second = (await fromList(c)).documents[0];
  t.deepEqual(others(second), first, 'the list names the receipt’s bill');
  await c.post(PI, second.name);
  await c.post(PI, second.name, 'cancel');
  const third = (await fromList(c)).documents[0];
  t.deepEqual(
    [third.replacesCancelled, others(third)],
    [second.name, first],
    'the cancelled bill, and the one still in the books'
  );
  t.deepEqual(await page(third.name), first, 'the approval names it too');
  const { findings } = await c.read('get_control_findings', {
    fromDate: '2026-08-01',
    toDate: '2026-08-31',
    status: 'all',
  });
  t.deepEqual(
    findings.map((f: Any) => [
      f.strength,
      f.status,
      f.subject.map((s: Any) => s.name),
    ]),
    [
      ['exact', 'resolved', [second.name, third.name]],
      ['likely', 'open', [b.name, third.name]],
    ],
    'the check: one matter is settled, the other is open'
  );
  await c.post(PI, b.name, 'cancel');
  t.deepEqual(
    await page(third.name),
    [],
    'nothing to say once only the new bill is left'
  );
});

test('two live bills with one number: named once, by the number', async (t) => {
  const c: Any = await make('tt133', deducts);
  const bill = () => c.bill({ supplierReference: 'HD-77' });
  const one = await bill();
  const two = await bill();
  t.deepEqual(
    (two.controlFindings ?? []).map((f: Any) => [f.strength, f.others]),
    [['exact', [one.name]]],
    'not also as a bill that looks like it'
  );
});

test('two equal parts of one invoice are no double bill, also after a cancel', async (t) => {
  const c: Any = await make('tt133', deducts);
  const vat = { ...VAT, invoiceDate: DATE };
  const one = await billOf(c, await receive(c), vat);
  await c.post(PI, one.name);
  const receipt = await receive(c);
  const total = String(2 * Number(one.grandTotal));
  const part = { ...vat, partOfInvoice: true, partOfInvoiceTotal: total };
  const wrong = await billOf(c, receipt, part);
  await c.post(PI, wrong.name);
  await c.post(PI, wrong.name, 'cancel');
  const two = await billOf(c, receipt, part);
  t.deepEqual(
    [two.invoiceNumber, two.controlFindings],
    [one.invoiceNumber, undefined],
    'each has a goods receipt of its own'
  );
});

test('close', closeAll);
