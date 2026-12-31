/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 340: one VAT invoice for several deliveries, a bill for each made
 * from its own goods receipt.
 *
 * - The second bill takes the number only with `partOfInvoice: true`, and
 *   only beside bills that are all made from receipts of their own.
 * - The answers, the approval and the batch name the parts and their sum.
 * - A list's row is compared with the sum: equal, it is in the books;
 *   different, a conflict, nothing drafted.
 * - The parts are no duplicates; anything else with the number still is.
 *
 * Synthetic companies; all names and figures are made up (rule 9).
 */
import test from 'tape';
import { serializeInvoice } from '../helpers';
import { closeAll, make } from './vatCompany287';

type Any = any;
const PI = 'PurchaseInvoice';
const TAX = '0109990009';
const DATE = '2026-08-05';
const VAT = { invoiceSeries: '1C26TAA', invoiceNumber: '123' };
// The paper: 11 units at 110 000 with VAT, in up to three deliveries.
const PART = { ...VAT, partOfInvoice: true, partOfInvoiceTotal: '1210000' };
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

test('two deliveries, one invoice: asked for, named, added up', async (t) => {
  const c = await company();
  const [r1, r2, r3] = [
    await receive(c, 4),
    await receive(c, 6),
    await receive(c, 1),
  ];
  const a = await billOf(c, r1, { ...VAT, invoiceDate: DATE });
  t.equal(a.partOfInvoice, undefined, 'one bill: no part of anything');
  const no = await refused(() => billOf(c, r2, VAT));
  t.ok(/call again with partOfInvoice: true/.test(no.message), no.message);
  t.ok(
    /and partOfInvoiceTotal, .* enter no bill for them/.test(no.message),
    'issue 425: with the total on the invoice, or not at all'
  );
  const wrongDay = await refused(() =>
    billOf(c, r2, { ...PART, invoiceDate: '2026-08-06' })
  );
  t.equal(wrongDay?.details?.field, 'invoiceDate', 'one invoice, one date');
  const b = await billOf(c, r2, PART);
  const { message, ...view } = b.partOfInvoice;
  t.deepEqual(
    [view, b.invoiceDate, b.controlFindings],
    [
      {
        party: 'NCC',
        series: '1C26TAA',
        number: '123',
        parts: [a.name, b.name],
        together: '1100000.00',
        currency: 'VND',
      },
      DATE,
      undefined,
    ],
    'both named, their sum, the other’s date, no duplicate'
  );
  t.ok(
    message.includes(`with ${a.name}. Together 1100000.00 VND, VAT included`),
    message
  );

  const asked = await c.write('request_approval', {
    schemaName: PI,
    name: b.name,
  });
  const got = await c.read('get_approval', { id: asked.approval.id });
  t.deepEqual(
    (got.approval ?? got).partOfInvoice?.parts,
    [a.name, b.name],
    'on the approval'
  );
  t.notOk(
    JSON.stringify((got.approval ?? got).snapshot).includes(a.name),
    'not in what is signed'
  );

  t.deepEqual(
    [await fromList(c, 1000000, 100000)].map((x) => [
      x.created,
      x.existing,
      x.conflicts,
      x.documents[0].parts,
    ])[0],
    [0, 1, [], [a.name, b.name]],
    'the list’s row is their sum: in the books'
  );
  const off = await fromList(c, 1100000, 110000);
  t.deepEqual(
    [off.created, off.conflicts[0].parts, off.conflicts[0].differences],
    [
      0,
      [a.name, b.name],
      [
        'net at VAT-10-IN is 1000000, source says 1100000',
        'VAT at 10% is 100000, source says 110000',
      ],
    ],
    'another sum: a conflict with both sums, nothing drafted'
  );
  const three = await billOf(c, r3, PART);
  t.equal(
    three.partOfInvoice.together,
    '1210000.00',
    'a third part: all three'
  );
  t.equal((await fromList(c, 1100000, 110000)).existing, 1, 'then it fits');
  t.deepEqual(await duplicates(c), [], 'no duplicates');
});

test('two rates, and a cancelled part', async (t) => {
  const c = await company();
  const a = await billOf(c, await receive(c, 5), { ...VAT, invoiceDate: DATE });
  const b = await billOf(c, await receive(c, 5), PART, 'VAT-5-IN');
  t.equal(b.partOfInvoice.together, '1075000.00', 'each at its rate');
  const row = await fromList(c, 1000000, 75000);
  t.equal(row.created, 0, 'one row can’t say two rates: nothing drafted');
  const d = await billOf(c, await receive(c, 1), PART);
  await c.post(PI, a.name);
  await c.post(PI, b.name);
  await c.post(PI, d.name);
  await c.post(PI, d.name, 'cancel');
  const of = async (name: string) =>
    ((await serializeInvoice(c.fyo, await c.doc(PI, name))) as Any)
      .partOfInvoice?.parts;
  t.deepEqual(
    [await of(a.name), await of(d.name)],
    [[a.name, b.name], undefined],
    'a cancelled part: out of the others, and no part itself'
  );
  await c.post(PI, b.name, 'cancel');
  const left = (await serializeInvoice(c.fyo, await c.doc(PI, a.name))) as Any;
  t.equal(left.partOfInvoice, undefined, 'the other one is no part any more');
});

test('a part without the printed date: the list says which one', async (t) => {
  const c = await company();
  const a = await billOf(c, await receive(c, 4, '2026-08-03'), VAT);
  await billOf(c, await receive(c, 6), { ...PART, invoiceDate: DATE });
  t.deepEqual(
    (await fromList(c, 1000000, 100000)).conflicts[0].differences,
    [`${a.name}'s date is 2026-08-03, source says ${DATE}`],
    'its date differs, the sum doesn’t'
  );
});

test('no way past the once-only check', async (t) => {
  const c = await company();
  const [r1, r2] = [await receive(c, 4), await receive(c, 6)];
  const typed = await c.write('create_draft_purchase_invoice', {
    party: 'NCC',
    date: DATE,
    items: [{ item: 'Hàng', quantity: 4, rate: '100000', tax: 'VAT-10-IN' }],
    ...VAT,
  });
  const beside = await refused(() => billOf(c, r1, PART));
  t.deepEqual(
    [beside?.code, /discard_draft it/.test(beside?.message)],
    ['CONFLICT', true],
    'beside a typed bill: refused all the same'
  );
  await c.discard(typed.name);
  const a = await billOf(c, r1, PART);
  t.equal(a.partOfInvoice, undefined, 'the first one, flag or not: a bill');
  const twice = await refused(() => billOf(c, r1, PART));
  t.ok(
    twice?.code === 'CONFLICT' &&
      twice.message.includes(`${a.name} was made from ${r1} with this number`),
    `the same receipt and number twice: ${twice?.message}`
  );
  t.equal(
    (await refused(() => billOf(c, r1, {})))?.details?.linkCode,
    'ALREADY_LINKED',
    'without the number: the core refuses, as ever'
  );
  const e = await refused(() =>
    c.write('create_draft_purchase_invoice', {
      party: 'NCC',
      date: DATE,
      items: [{ item: 'Hàng', quantity: 6, rate: '100000', tax: 'VAT-10-IN' }],
      ...VAT,
    })
  );
  t.equal(e?.code, 'CONFLICT', 'a typed bill: refused');
  await c.write('create_party', {
    name: 'NCC khác',
    role: 'Supplier',
    taxId: '0109990017',
  });
  const other = await c.write('create_draft_purchase_invoice', {
    party: 'NCC khác',
    date: DATE,
    items: [{ item: 'Hàng', quantity: 6, rate: '100000', tax: 'VAT-10-IN' }],
    ...VAT,
  });
  t.ok(other.name, 'another seller’s invoice with that number: its own');
  // An older repeat beside the parts, as before the check: still found.
  const b = await billOf(c, r2, PART);
  const old = await c.bill();
  await c.fyo.db.update(PI, { name: old.name, ...VAT });
  t.deepEqual(
    await duplicates(c),
    [['exact', [a.name, b.name, old.name]]],
    'a bill from no receipt with the number: an exact duplicate'
  );
  // The core refuses a second bill of one receipt; an older file may hold one.
  await c.fyo.db.update(PI, { name: old.name, backReference: r1 });
  t.deepEqual(
    await duplicates(c),
    [['exact', [a.name, b.name, old.name]]],
    'nor is a second bill of the same receipt a part'
  );
  // As when the core lets a receipt be billed again: the number still can't.
  const again = await billOf(c, await receive(c, 1), {});
  await c.fyo.db.update(PI, { name: again.name, backReference: r1 });
  const later = await refused(() =>
    c.write('update_draft_invoice', {
      schemaName: PI,
      name: again.name,
      party: 'NCC',
      date: DATE,
      items: [{ item: 'Hàng', quantity: 1, rate: '100000', tax: 'VAT-10-IN' }],
      ...PART,
    })
  );
  t.ok(
    later?.code === 'CONFLICT' && /don't enter it again/.test(later.message),
    `its number isn't taken a second time: ${later?.message}`
  );
});

test('the number added later: the flag once, then the part is known', async (t) => {
  const c = await company();
  const a = await billOf(c, await receive(c, 4), { ...VAT, invoiceDate: DATE });
  const b = await billOf(c, await receive(c, 6));
  const change = (more: Any = {}) =>
    c.write('update_draft_invoice', {
      schemaName: PI,
      name: b.name,
      party: 'NCC',
      date: DATE,
      items: [{ item: 'Hàng', quantity: 6, rate: '100000', tax: 'VAT-10-IN' }],
      ...more,
    }) as Promise<Any>;
  t.equal((await refused(() => change(VAT)))?.code, 'CONFLICT', 'without it');
  const given = await change(PART);
  t.deepEqual(
    [given.partOfInvoice?.parts, given.invoiceDate],
    [[a.name, b.name], DATE],
    'with it: a part, with the invoice’s date'
  );
  t.deepEqual(
    (await change()).partOfInvoice?.parts,
    [a.name, b.name],
    'changed again without it: still a part'
  );
});

test('a batch says it once for each invoice', async (t) => {
  const c = await company();
  const a = await billOf(c, await receive(c, 4), VAT);
  const b = await billOf(c, await receive(c, 6), PART);
  const req = await c.write('request_batch_approval', {
    documents: [a, b].map((d) => ({ schemaName: PI, name: d.name })),
  });
  const got = await c.read('get_batch_approval', {
    id: req.batch?.id ?? req.id,
  });
  t.deepEqual(
    (got.batch ?? got).partsOfInvoices?.map((p: Any) => [p.parts, p.together]),
    [[[a.name, b.name], '1100000.00']],
    'both parts, once'
  );
});

test('a claim isn’t settled against several bills', async (t) => {
  const c = await company();
  await c.write('create_party', { name: 'NV', role: 'Both' });
  await billOf(c, await receive(c, 4), { ...VAT, invoiceDate: DATE });
  await billOf(c, await receive(c, 6), PART);
  const e = await refused(() =>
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
    })
  );
  t.ok(/one for each delivery/.test(e?.message), e?.message);
});

test('close', closeAll);
