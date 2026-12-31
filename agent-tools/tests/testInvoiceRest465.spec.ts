/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 465: one VAT invoice on two bills, the goods' from their receipt and
 * the rest without one: a service, or units that never came.
 *
 * - The rest takes the number with `partOfInvoice` and the paper's total, one
 *   an invoice, and never more than the total.
 * - A list's row is compared with the sum of both.
 * - The books can't tell it from a bill entered twice: the finding stays, and
 *   asks; nothing proposes to cancel one of them.
 *
 * Synthetic companies; all names and figures are made up (rule 9).
 */
import test from 'tape';
import { duplicatesForPeriod } from '../controls/duplicates';
import { whichCopy } from '../controls/whichCopy';
import { partOfInvoiceNote } from '../partOfInvoice';
import { closeAll, make } from './vatCompany287';

type Any = any;
const PI = 'PurchaseInvoice';
const TAX = '0109990009';
const DATE = '2026-08-05';
const VAT = { invoiceSeries: '1C26TAA', invoiceNumber: '123' };
const PART = { ...VAT, partOfInvoice: true };
const paper = (total: number) => ({
  ...PART,
  partOfInvoiceTotal: String(total),
});
const refused = async (f: () => Promise<Any>) => {
  try {
    await f();
  } catch (e) {
    const { code, message, details } = e as Any;
    return { code, message: String(message), details } as Any;
  }
  return null;
};
const company = () =>
  make('tt133', {
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  }) as Promise<Any>;
/** A posted receipt of so many, at 100 000 each. */
async function receive(c: Any, quantity: number, date = DATE) {
  const r = await c.write('create_draft_purchase_receipt', {
    party: 'NCC',
    date,
    items: [{ item: 'Hàng', quantity, rate: '100000', location: c.location }],
  });
  await c.post('PurchaseReceipt', r.name);
  return r.name as string;
}
const billOf = (c: Any, receipt: string, more: Any = {}, tax = 'VAT-10-IN') =>
  c.write('draft_invoice_from_receipt', {
    receipt,
    lineTaxes: [{ line: 1, tax }],
    ...more,
  }) as Promise<Any>;
/** The list: rows of net and VAT, one for each rate of the one invoice. */
const fromList = (c: Any, net: number, vat: number) =>
  c.write('import_purchase_invoices', {
    layout: 'vat-list',
    content: [
      'STT,Ký hiệu mẫu số,Ký hiệu hóa đơn,Số hóa đơn,Ngày lập,MST người bán,Tên người bán,Tổng tiền chưa thuế,Tổng tiền thuế,Tổng tiền chiết khấu,Tổng tiền phí,Tổng tiền thanh toán,Đơn vị tiền tệ,Trạng thái hóa đơn,Kết quả kiểm tra hóa đơn',
      `1,1,C26TAA,123,05/08/2026,${TAX},NCC,${net},${vat},0,0,${
        net + vat
      },VND,Hóa đơn mới,Tổng cục thuế đã nhận không mã`,
    ].join('\n'),
    account: '6422',
  }) as Promise<Any>;
const duplicates = async (c: Any) =>
  (
    await c.read('get_control_findings', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    })
  ).findings
    .filter((f: Any) => f.rule === 'DUPLICATE_BILL' && f.status === 'open')
    .map((f: Any) => [f.strength, f.subject.map((s: Any) => s.name)]);

const service = async (c: Any) =>
  (
    await c.write('create_item', {
      name: 'Vận chuyển',
      for: 'Purchases',
      itemType: 'Service',
      expenseAccount: c.acc('6422'),
      incomeAccount: c.acc('5111'),
      tax: null,
      rate: '600000',
    })
  ).name as string;
const typed = (
  c: Any,
  item: string,
  quantity: number,
  rate: number,
  more = {}
) =>
  c.write('create_draft_purchase_invoice', {
    party: 'NCC',
    date: DATE,
    items: [{ item, quantity, rate: String(rate), tax: 'VAT-10-IN' }],
    ...more,
  }) as Promise<Any>;
const count = async (c: Any) =>
  ((await c.fyo.db.getAllRaw(PI, { fields: ['name'] })) as Any[]).length;
const finding = async (c: Any) =>
  (await duplicatesForPeriod(c.fyo, '2026-01-01', '2026-12-31')).bills.findings;

test('goods and a service on one invoice', async (t) => {
  const c = await company();
  const fee = await service(c);
  const a = await billOf(c, await receive(c, 4), { ...VAT, invoiceDate: DATE });
  await c.post(PI, a.name);
  const bare = await refused(() => typed(c, fee, 1, 600000, VAT));
  t.equal(bare.code, 'CONFLICT');
  t.match(
    bare.message,
    /the same bill, don't enter it again\..*partOfInvoiceTotal/
  );
  const none = await refused(() => typed(c, fee, 1, 600000, PART));
  t.equal(none?.details?.field, 'partOfInvoiceTotal', 'the paper’s total');
  const before = await count(c);
  const more = await refused(() => typed(c, fee, 1, 600000, paper(1000000)));
  t.match(
    more.message,
    /would come to 1100000\.00 VND .*more than the 1000000/
  );
  t.equal(await count(c), before, 'nothing was saved');
  const b = await typed(c, fee, 1, 600000, paper(1100000));
  t.deepEqual(
    [
      b.partOfInvoice.parts,
      b.partOfInvoice.rest,
      b.partOfInvoice.together,
      b.partOfInvoice.toCome,
      b.invoiceDate,
      b.invoiceStillMisses,
    ],
    [[a.name, b.name], b.name, '1100000.00', undefined, DATE, undefined],
    'named, added up, and the other’s date'
  );
  await c.post(PI, b.name);
  const list = await c.read('get_vat_invoice_list', {
    kind: 'purchase',
    fromDate: '2026-08-01',
    toDate: '2026-08-31',
  });
  t.deepEqual(
    (list.rows ?? list.invoices).map((r: Any) => [r.invoiceNumber, r.vat]),
    [
      ['123', '40000'],
      ['123', '60000'],
    ],
    'the VAT list has the number twice'
  );
  const inBooks = await fromList(c, 1000000, 100000);
  t.deepEqual(
    [inBooks.created, inBooks.existing, inBooks.conflicts],
    [0, 1, []],
    'the list’s row is their sum'
  );
  const off = await fromList(c, 400000, 40000);
  t.deepEqual(
    [off.created, off.conflicts[0]?.parts],
    [0, [a.name, b.name]],
    'more than the paper: named'
  );

  // Right or twice: the books can't tell.
  const [f, ...others] = await finding(c);
  t.equal(others.length, 0);
  t.deepEqual(
    [f.strength, f.status, f.facts.maybeParts],
    [
      'exact',
      'open',
      { rest: b.name, together: '1100000.00', currency: 'VND', both: [] },
    ]
  );
  t.equal((await whichCopy(c.fyo, f)).ask, 'maybeParts', 'no cancel proposed');
  const { findings } = await c.read('get_control_findings', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.match(
    findings.find((x: Any) => x.rule === 'DUPLICATE_BILL').reason.en,
    /right if they are parts of it: together they come to 1,100,000 VND, VAT included/
  );
});

test('units that never came, and one rest an invoice', async (t) => {
  const c = await company();
  const a = await billOf(c, await receive(c, 4), { ...VAT, invoiceDate: DATE });
  const whole = await refused(() =>
    typed(c, 'Hàng', 10, 100000, paper(1100000))
  );
  t.match(
    whole.message,
    /1540000\.00 VND .*more than/,
    'all of it as the rest'
  );
  const b = await typed(c, 'Hàng', 4, 100000, paper(1100000));
  t.equal(b.invoiceStillMisses?.amount, '220000.00', 'less: said');
  t.deepEqual(b.partOfInvoice.toCome, [{ item: 'Hàng', units: 4 }]);
  const [f] = await finding(c);
  t.deepEqual(f.facts.maybeParts, {
    rest: b.name,
    together: '880000.00',
    currency: 'VND',
    both: ['Hàng'],
  });
  t.deepEqual(
    [(await whichCopy(c.fyo, f)).ask],
    ['maybeParts'],
    'the same lines on both, and still no copy'
  );
  const third = await refused(() =>
    typed(c, 'Hàng', 2, 100000, paper(1100000))
  );
  t.match(third.message, /add it there with update_draft_invoice/);
  const change = (quantity: number, total?: number) =>
    c.write('update_draft_invoice', {
      schemaName: PI,
      name: b.name,
      party: 'NCC',
      date: DATE,
      items: [{ item: 'Hàng', quantity, rate: '100000', tax: 'VAT-10-IN' }],
      ...(total ? { partOfInvoiceTotal: String(total) } : {}),
    });
  const silent = await refused(() => change(6));
  t.equal(silent?.details?.field, 'partOfInvoiceTotal', 'more: with the total');
  t.equal((await change(3)).invoiceStillMisses, undefined, 'less: without');
  const over = await refused(() => change(7, 1100000));
  t.match(over.message, /more than the 1100000.*draft is unchanged/);
  const six = await change(6, 1100000);
  t.equal(six.invoiceStillMisses, undefined, 'all of it now');
  t.equal(six.partOfInvoice.together, '1100000.00');

  const asked = await c.write('request_approval', {
    schemaName: PI,
    name: b.name,
  });
  const got = await c.read('get_approval', { id: asked.approval.id });
  const page = got.approval ?? got;
  t.deepEqual(
    [page.partOfInvoice?.rest, page.partOfInvoice?.toCome],
    [b.name, [{ item: 'Hàng', units: 6 }]],
    'on the approval'
  );
  t.notOk(JSON.stringify(page.snapshot).includes(a.name), 'not signed');
});

test('what never came, once a debit note took it off', async (t) => {
  const c = await company();
  await billOf(c, await receive(c, 4), { ...VAT, invoiceDate: DATE });
  const b = await typed(c, 'Hàng', 6, 100000, paper(1100000));
  await c.post(PI, b.name);
  const toCome = async () =>
    (await partOfInvoiceNote(await c.doc(PI, b.name)))?.toCome;
  t.deepEqual(await toCome(), [{ item: 'Hàng', units: 6 }]);
  const got = await c.write('draft_receipt_from_invoice', {
    invoice: b.name,
    date: DATE,
  });
  const receipt = await c.doc('PurchaseReceipt', got.name);
  await (receipt.items as Any[])[0].set('quantity', 4);
  await receipt.sync();
  await c.post('PurchaseReceipt', got.name);
  t.deepEqual(await toCome(), [{ item: 'Hàng', units: 2 }]);
  const note = await c.write('create_draft_credit_note', {
    invoiceType: PI,
    invoice: b.name,
    date: '2026-08-20',
    returnReason: 'Không giao',
    lines: [{ item: 'Hàng', quantity: 2 }],
  });
  t.deepEqual(await toCome(), [{ item: 'Hàng', units: 2 }], 'a draft');
  await c.post(PI, note.name);
  t.equal(await toCome(), undefined, 'the supplier corrected it');
});

test('the other order, and the goods’ bill cancelled', async (t) => {
  const c = await company();
  const fee = await service(c);
  const s = await typed(c, fee, 1, 600000, { ...VAT, invoiceDate: DATE });
  const r = await receive(c, 4);
  const bare = await refused(() => billOf(c, r, VAT));
  t.match(bare.message, /has no goods receipt.*partOfInvoiceTotal/);
  const a = await billOf(c, r, paper(1100000));
  t.deepEqual(a.partOfInvoice.parts, [s.name, a.name].sort());
  await c.post(PI, s.name);
  await c.post(PI, a.name);
  await c.post(PI, a.name, 'cancel');
  const again = await billOf(c, r, paper(1100000));
  t.equal(again.partOfInvoice.rest, s.name, 'the goods’ bill once more');

  // The same item on both: it can be the same goods.
  const d = await company();
  const first = await receive(d, 4);
  const goods = await billOf(d, first, { ...VAT, invoiceDate: DATE });
  await d.post(PI, goods.name);
  const rest = await typed(d, 'Hàng', 6, 100000, paper(1100000));
  await d.post(PI, rest.name);
  await d.post(PI, goods.name, 'cancel');
  const no = await refused(() => billOf(d, first, paper(1100000)));
  t.match(no.message, /It has Hàng too\..*have it cancelled first/);
  await d.post(PI, rest.name, 'cancel');
  const g2 = await billOf(d, first, { ...VAT, invoiceDate: DATE });
  await d.post(PI, g2.name);
  const r2 = await typed(d, 'Hàng', 6, 100000, paper(1100000));
  t.equal(r2.partOfInvoice.together, '1100000.00', 'by the way it names');
});

test('two deliveries and the rest; the same bill typed again', async (t) => {
  const c = await company();
  const fee = await service(c);
  await billOf(c, await receive(c, 4), { ...VAT, invoiceDate: DATE });
  await billOf(c, await receive(c, 5), paper(1650000));
  const b = await typed(c, fee, 1, 600000, paper(1650000));
  t.deepEqual(
    [b.partOfInvoice.parts.length, b.partOfInvoice.together],
    [3, '1650000.00']
  );
  const [f] = await finding(c);
  t.equal((f.facts.maybeParts as Any).together, '1650000.00');

  // An older version, or a person on the forms: the same goods typed.
  const d = await company();
  const a = await billOf(d, await receive(d, 4), { ...VAT, invoiceDate: DATE });
  const x = await typed(d, 'Hàng', 4, 100000);
  const doc = await d.doc(PI, x.name);
  await doc.setAndSync({ ...VAT, invoiceSeries: 'C26TAA' });
  t.deepEqual(
    await duplicates(d),
    [['exact', [a.name, x.name]]],
    'still named'
  );
  const row = await fromList(d, 400000, 40000);
  t.equal(row.conflicts.length, 1, 'and the list says it is too much');
});

test('one adjusting invoice for both parts', async (t) => {
  const c = await company();
  const fee = await service(c);
  const a = await billOf(c, await receive(c, 4), { ...VAT, invoiceDate: DATE });
  const b = await typed(c, fee, 1, 600000, paper(1100000));
  await c.post(PI, a.name);
  await c.post(PI, b.name);
  for (const invoice of [a.name, b.name]) {
    const note = await c.write('create_draft_credit_note', {
      invoiceType: PI,
      invoice,
      date: '2026-08-20',
      returnReason: 'Giảm giá',
    });
    const doc = await c.doc(PI, note.name);
    await doc.setAndSync({ invoiceSeries: '1C26TAA', invoiceNumber: '999' });
    await c.post(PI, note.name);
    t.deepEqual(
      (await finding(c)).map((f: Any) => f.status),
      ['resolved'],
      'no notice of its own'
    );
  }
});

test('a list’s bill for all of it, then the goods', async (t) => {
  const c = await company();
  await fromList(c, 1000000, 100000);
  const r = await receive(c, 4);
  const bare = await refused(() => billOf(c, r, VAT));
  t.match(bare.message, /is for the goods of .* too, discard_draft it/);
  const no = await refused(() => billOf(c, r, paper(1100000)));
  t.match(no.message, /would come to 1540000\.00 VND .*more than the 1100000/);
  t.equal(await count(c), 1);
});

test('issue 253: a discount off each part, a percentage and an amount', async (t) => {
  const c = await company();
  const fee = await service(c);
  await c.write('update_accounting_settings', {
    ...{ enableDiscounting: true, discountAccount: c.acc('5111') },
  });
  // Goods 4 x 100,000 less 10%: 360,000 and VAT 36,000 are 396,000. The
  // service 600,000 less 50,000: 550,000 and VAT 55,000 are 605,000. On the
  // paper: 910,000 and 91,000, to pay 1,001,000.
  const a = await billOf(c, await receive(c, 4), { ...VAT, invoiceDate: DATE });
  const discounted = await c.write('update_draft_invoice', {
    ...{ schemaName: PI, name: a.name, party: 'NCC', date: DATE },
    items: [{ item: 'Hàng', quantity: 4, rate: '100000', tax: 'VAT-10-IN' }],
    discountPercent: '10',
  });
  t.equal(Number(discounted.grandTotal), 396000, 'the goods');
  await c.post(PI, a.name);
  const off = { discountAmount: '50000' };
  const over = await refused(() =>
    typed(c, fee, 1, 600000, { ...paper(1000000), ...off })
  );
  t.match(over?.message ?? '', /would come to 1001000\.00 VND/, 'too much');
  const b = await typed(c, fee, 1, 600000, { ...paper(1001000), ...off });
  t.deepEqual(
    [Number(b.grandTotal), b.partOfInvoice.together, b.invoiceStillMisses],
    [605000, '1001000.00', undefined],
    'exactly the paper'
  );
  const change = (more: Any) =>
    c.write('update_draft_invoice', {
      ...{ schemaName: PI, name: b.name, party: 'NCC', date: DATE },
      items: [{ item: fee, quantity: 1, rate: '600000', tax: 'VAT-10-IN' }],
      ...more,
    });
  const without = await refused(() => change(paper(1001000)));
  t.match(without?.message ?? '', /1056000\.00 VND/, 'its discount left out');
  const less = await change({ ...paper(1001000), discountAmount: '60000' });
  t.equal(less.invoiceStillMisses?.amount, '11000.00', '10,000 and its VAT');
  await change({ ...paper(1001000), ...off });
  await c.post(PI, b.name);
  const list = await c.read('get_vat_invoice_list', {
    kind: 'purchase',
    ...{ fromDate: '2026-08-01', toDate: '2026-08-31' },
  });
  t.ok(
    /910000/.test(JSON.stringify(list)) && /91000/.test(JSON.stringify(list)),
    'the list adds up to the paper'
  );
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
