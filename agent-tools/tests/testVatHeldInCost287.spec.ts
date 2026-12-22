/**
 * Issue 287 with issues 289, 291 and 296 (task wo1): input VAT on 1332, and
 * VAT that a template holds until the bill is paid. A business that can't
 * deduct has both in the cost. The return counts them for a company that
 * deducts; none of it comes back for one that can't, in [22], [24], the tie
 * or what an earlier version showed.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { restoreVatInCost } from 'models/baseModels/Invoice/vatInCost';
import { heldTaxRows } from 'models/baseModels/Invoice/heldTaxRows';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { Any, Company, closeAll, group, LINE, make, PI } from './vatCompany287';
import { updatedAt } from './vatReturnMoment';

const ASSETS = 'TSCĐ 10';
const HELD = 'Treo 10';
const REVERSE = 'Tự kê 10';

/** The company's own tax templates: on 1332, held on 1388, and owed itself. */
async function company(type: string, settings?: Any) {
  const c = await make(type, settings);
  const row = (account: string, rate = 10, to?: string) => ({
    account: c.acc(account),
    rate,
    ...(to ? { payment_account: c.acc(to) } : {}),
  });
  for (const [name, details] of [
    [ASSETS, [row('1332')]],
    [HELD, [row('1388', 10, '1331')]],
    [REVERSE, [row('1331'), row('33311', -10)]],
  ] as const)
    await c.fyo.doc.getNewDoc('Tax', { name, details: [...details] }).sync();
  return c;
}
const billed = async (c: Company, tax: string, date: string) => {
  const { name } = await c.bill({ date, items: [{ ...LINE, tax }] });
  await c.post(PI, name);
  return name as string;
};
const pay = async (c: Company, name: string, date: string) => {
  const bill = (await c.doc(PI, name)) as Invoice;
  const payment = bill.getPayment() as Doc;
  await payment.set({
    date: new Date(`${date}T12:00:00`),
    account: c.acc('1111'),
    paymentAccount: c.acc('331'),
  });
  await payment.sync();
  await c.post('Payment', payment.name!);
};
const line = (ret: Any, id: string) =>
  Number(ret.indicators.find((i: Any) => i.id === id).value);
const AUGUST = { fromDate: '2026-08-01', toDate: '2026-08-31' };

for (const type of ['household', 'landlord'])
  test(`#287: a ${type}: VAT on 1332 and held VAT are in the cost`, async (t) => {
    const c = await company(type);
    const assets = await billed(c, ASSETS, '2026-08-05');
    const held = await billed(c, HELD, '2026-08-06');
    const now = { 133: 0, 1388: 0, 6422: 2200000 };
    t.deepEqual(await c.balances('133', '1388', '6422'), now);
    t.deepEqual(await heldTaxRows(c.fyo), [], 'nothing is held');
    for (const name of [assets, held]) await pay(c, name, '2026-08-25');
    t.deepEqual(
      await c.balances('133', '1388', '6422', '331'),
      { ...now, 331: 0 },
      'paying them moves no VAT'
    );
    const list = await c.read('get_vat_invoice_list', {
      kind: 'purchase',
      ...AUGUST,
    });
    t.deepEqual(
      [list.total, list.vatInCost].map((x: Any) => [
        x.invoices,
        Number(x.net),
        Number(x.vat),
      ]),
      [
        [2, 2000000, 200000],
        [2, 2000000, 200000],
      ],
      'the list has the VAT as printed, all of it in the cost'
    );
    t.deepEqual(
      [list.otherInputVat, list.recounted],
      [undefined, undefined],
      'and none on another VAT account'
    );
    await updatedAt(c.fyo);
    await c.read('get_vat_return', { period: '2026-Q3' }).then(
      () => t.fail('a return was given'),
      (e: Any) => t.equal(e.details.reason, 'VAT_RETURN_NOT_BY_DEDUCTION')
    );
  });

test('#287: a quarter in two groups: only the second one’s VAT counts', async (t) => {
  const c = await company('micro', group(2));
  await c.set(group(3, '2026-08-16'));
  const inCost = [
    await billed(c, ASSETS, '2026-08-05'),
    await billed(c, HELD, '2026-08-06'),
    await billed(c, REVERSE, '2026-08-07'),
  ];
  const assets = await billed(c, ASSETS, '2026-08-20');
  const held = await billed(c, HELD, '2026-08-21');
  t.deepEqual(
    await c.balances('1331', '1332', '1388', '6422', '33311'),
    { 1331: 0, 1332: 100000, 1388: 100000, 6422: 5300000, 33311: -100000 },
    'the first three are in the cost'
  );
  await updatedAt(c.fyo);
  for (const period of ['2026-08', '2026-Q3']) {
    const ret = await c.read('get_vat_return', { period });
    t.deepEqual(
      ['22', '23', '24', '25'].map((id) => line(ret, id)),
      [0, 5000000, 200000, 200000],
      `${period}: all five purchases, the VAT of two`
    );
    t.deepEqual(
      [ret.vatInCost.invoices, Number(ret.vatInCost.net)],
      [3, 3000000]
    );
    t.equal(Number(ret.vatInCost.vat), 300000);
    t.equal(Number(ret.ledger.inputVat.difference), 0, 'it ties with 133');
    const said = JSON.stringify([ret.changes, ret.issues]);
    for (const name of inCost)
      t.notOk(
        said.includes(`"${name}"`),
        `${name} isn't named as counted anew`
      );
    for (const name of [assets, held])
      t.ok(said.includes(`"${name}"`), `${name} is`);
    const was = (id: string) =>
      ret.changes.lines.find((l: Any) => l.id === id) as Any;
    t.deepEqual(
      [Number(was('24').before), Number(was('24').now)],
      [0, 200000],
      'an earlier version showed none of the two'
    );
    t.deepEqual(
      [Number(was('23').before), Number(was('23').now)],
      [5200000, 5000000],
      'and had their VAT in [23]'
    );
  }
  // Paid in September: the VAT held goes to 1331, once.
  for (const name of [inCost[1], held]) await pay(c, name, '2026-09-10');
  t.deepEqual(await c.balances('1331', '1388'), { 1331: 100000, 1388: 0 });
  const later = await c.read('get_vat_return', { period: '2026-09' });
  t.deepEqual(
    [line(later, '22'), line(later, '24')],
    [100000, 0],
    'August’s 200,000 less the 100,000 it owes itself'
  );
});

test('#287: held VAT that shares its account with another tax isn’t named as deducted', async (t) => {
  const c = await company('micro', group(2));
  await c.set(group(3, '2026-08-16'));
  // On this bill 1388 takes a tax that isn't held for 1331 too, so its rows
  // stay as they always were.
  await c.fyo.doc
    .getNewDoc('Tax', {
      name: 'Khác 5',
      details: [{ account: c.acc('1388'), rate: 5 }],
    })
    .sync();
  const items = [];
  for (const tax of [HELD, 'Khác 5', ASSETS]) {
    const item = `Dịch vụ ${tax}`;
    await c.write('create_item', {
      name: item,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: c.acc('5113'),
      expenseAccount: c.acc('6422'),
      tax: null,
    });
    items.push({ ...LINE, item, tax });
  }
  const { name } = await c.bill({ items });
  await c.post(PI, name);
  t.deepEqual(await c.balances('133', '1388', '6422'), {
    133: 0,
    1388: 150000,
    6422: 3100000,
  });
  await updatedAt(c.fyo);
  const ret = await c.read('get_vat_return', { period: '2026-08' });
  t.equal(line(ret, '24'), 0, 'none of it is deducted');
  t.equal(ret.vatInCost.invoices, 1);
  const codes = ret.issues.map((i: Any) => i.code);
  t.notOk(codes.includes('BILLS_VAT_HELD'), codes.join(', '));
  const list = await c.read('get_vat_invoice_list', {
    kind: 'purchase',
    ...AUGUST,
  });
  t.equal(list.otherInputVat, undefined);
});

test('#287: a debit note of a held bill takes its VAT out of the cost', async (t) => {
  const c = await company('household');
  const name = await billed(c, HELD, '2026-08-05');
  const back = await c.write('create_draft_credit_note', {
    invoiceType: PI,
    invoice: name,
    date: '2026-08-20',
    returnReason: 'trả lại',
  });
  await c.post(PI, back.name);
  t.deepEqual(await c.balances('133', '1388', '6422', '331'), {
    133: 0,
    1388: 0,
    6422: 0,
    331: 0,
  });
  t.deepEqual(await heldTaxRows(c.fyo), []);
});

test('#287: a file from an older version: held bills are told apart', async (t) => {
  const c = await company('micro', group(2));
  await c.set(group(3, '2026-08-16'));
  const inCost = await billed(c, HELD, '2026-08-05');
  await billed(c, HELD, '2026-08-20');
  await c.fyo.db.update(PI, { name: inCost, vatPostedTo: null });
  t.deepEqual(await restoreVatInCost(c.fyo), [inCost], 'only the first');
});

test.onFinish(closeAll);
