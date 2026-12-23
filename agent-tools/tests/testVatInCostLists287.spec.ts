/**
 * Issue 287 part 2 (task wo1): what reads the input VAT when a company can't
 * deduct it. The purchase list keeps each bill with the VAT its supplier
 * printed and says it is in the cost; 01/GTGT isn't given to a household or a
 * landlord, and leaves VAT in the cost out of [24] and [25].
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import test from 'tape';
import { Any, Company, group, make, PI, closeAll } from './vatCompany287';

const AUGUST = { fromDate: '2026-08-01', toDate: '2026-08-31' };
const list = (c: Company, more: Any = {}) =>
  c.read('get_vat_invoice_list', { kind: 'purchase', ...AUGUST, ...more });
const refusal = async (c: Company, period: string) => {
  try {
    await c.read('get_vat_return', { period });
    return null;
  } catch (e) {
    return (e as Any).details;
  }
};
const line = (ret: Any, id: string) =>
  Number(ret.indicators.find((i: Any) => i.id === id).value);

test('#287: the purchase list keeps the VAT as printed, and says where it is', async (t) => {
  const c = await make('micro', group(2));
  const bill = await c.bill();
  await c.post(PI, bill.name);
  const l = await list(c);
  t.deepEqual(
    l.rows.map((r: Any) => [r.rate, Number(r.net), Number(r.vat), r.vatInCost]),
    [['10', 1000000, 100000, true]],
    'net and VAT as the supplier printed them'
  );
  t.deepEqual(
    [l.total, l.vatInCost].map((x: Any) => [
      x.invoices,
      Number(x.net),
      Number(x.vat),
    ]),
    [
      [1, 1000000, 100000],
      [1, 1000000, 100000],
    ],
    'all of it is in the cost'
  );
  const { csv } = await list(c, { format: 'csv' });
  t.ok(/Không được khấu trừ thuế GTGT/.test(csv), 'the printed list says so');

  const back = await c.write('create_draft_credit_note', {
    invoiceType: PI,
    invoice: bill.name,
    date: '2026-08-20',
    returnReason: 'trả lại',
  });
  await c.post(PI, back.name);
  const both = await list(c);
  t.deepEqual(
    [Number(both.total.vat), Number(both.vatInCost.vat)],
    [0, 0],
    'its return takes the same VAT out'
  );
});

test('#287: two rates in one bill keep their own VAT', async (t) => {
  const c = await make('household');
  await c.write('create_item', {
    name: 'Sách',
    for: 'Purchases',
    itemType: 'Service',
    incomeAccount: c.acc('5113'),
    expenseAccount: c.acc('6422'),
    tax: null,
  });
  const bill = await c.bill({
    items: [
      { item: 'Dịch vụ', quantity: 1, rate: '1000000', tax: 'VAT-10-IN' },
      { item: 'Sách', quantity: 1, rate: '400000', tax: 'VAT-5-IN' },
    ],
  });
  await c.post(PI, bill.name);
  t.deepEqual(
    (await list(c)).byRate.map((r: Any) => [
      r.rate,
      Number(r.net),
      Number(r.vat),
    ]),
    [
      ['10', 1000000, 100000],
      ['5', 400000, 20000],
    ]
  );
});

test('#287: a company that deducts reads as before', async (t) => {
  const c = await make('micro', group(3));
  await c.post(PI, (await c.bill()).name);
  const l = await list(c);
  t.deepEqual(
    [Number(l.total.vat), l.vatInCost, l.rows[0].vatInCost],
    [100000, undefined, undefined]
  );
  t.notOk(/Không được khấu trừ/.test((await list(c, { format: 'csv' })).csv));
  const ret = await c.read('get_vat_return', { period: '2026-08' });
  t.deepEqual(
    [line(ret, '23'), line(ret, '24'), line(ret, '25'), ret.vatInCost],
    [1000000, 100000, 100000, undefined]
  );
});

test('#287: 01/GTGT isn’t a household’s or a landlord’s return', async (t) => {
  for (const type of ['household', 'landlord']) {
    const c = await make(type);
    for (const period of ['2026-08', '2026-Q3'])
      t.deepEqual(
        await refusal(c, period).then((d) => [d?.reason, d?.organizationType]),
        ['VAT_RETURN_NOT_BY_DEDUCTION', type],
        `${type} ${period}`
      );
  }
  t.equal(
    await refusal(await make(null), '2026-08'),
    null,
    'Circular 133: given'
  );
});

test('#287: a group that changes: only deductible VAT is in the return', async (t) => {
  const c = await make('micro', group(2));
  await c.set(group(3, '2026-08-16'));
  await c.post(PI, (await c.bill({ date: '2026-08-05' })).name);
  await c.post(PI, (await c.bill({ date: '2026-08-20' })).name);
  const l = await list(c);
  t.deepEqual(
    [l.total, l.vatInCost].map((x: Any) => [x.invoices, Number(x.vat)]),
    [
      [2, 200000],
      [1, 100000],
    ],
    'the list has both, and marks the first'
  );
  t.deepEqual(await c.balances('133'), { 133: 100000 });
  const ret = await c.read('get_vat_return', { period: '2026-08' });
  t.deepEqual(
    [line(ret, '23'), line(ret, '24'), line(ret, '25')],
    [2000000, 100000, 100000],
    'both purchases, the VAT of the second'
  );
  t.deepEqual(
    [ret.vatInCost.invoices, Number(ret.vatInCost.vat)],
    [1, 100000],
    'and the rest is said'
  );
  t.ok(ret.ledger.ties, 'the return ties with 1331');
});

test('#287: a late bill from before it deducted, in a period by deduction', async (t) => {
  const c = await make('micro', group(2));
  await c.set(group(3, '2026-09-01'));
  const late = await c.bill({
    date: '2026-09-10',
    invoiceDate: '2026-08-20',
    invoiceSeries: 'C26AAA',
    invoiceNumber: '7',
  });
  await c.post(PI, late.name);
  const ret = await c.read('get_vat_return', { period: '2026-09' });
  t.deepEqual(
    [line(ret, '24'), Number(ret.vatInCost.vat), ret.ledger.ties],
    [0, 100000, true]
  );
});

test('#297: VAT the company owes itself is named only when it is deducted', async (t) => {
  const c = await make('micro', group(2));
  await c.set(group(3, '2026-08-16'));
  await c.fyo.doc
    .getNewDoc('Tax', {
      name: 'Abroad',
      details: [
        { account: c.acc('1331'), rate: 10 },
        { account: c.acc('33311'), rate: -10 },
      ],
    })
    .sync();
  const items = [
    { item: 'Dịch vụ', quantity: 1, rate: '1000000', tax: 'Abroad' },
  ];
  const cost = await c.bill({ items });
  await c.post(PI, cost.name);
  const named = async (period = '2026-08') => {
    const ret = await c.read('get_vat_return', {
      period,
      carriedForwardIn: '0',
    });
    return [
      Number(line(ret, '24')),
      ret.issues
        .filter((i: Any) => /BILLS_OWE_VAT|LEDGER_DIFFERS/.test(i.code))
        .map((i: Any) => [i.code, i.documents ?? []]),
    ];
  };
  t.deepEqual(
    await named(),
    [0, [['LEDGER_DIFFERS', []]]],
    'in the cost: this return doesn’t deduct it, so it doesn’t say so'
  );
  const deducted = await c.bill({ items, date: '2026-08-20' });
  await c.post(PI, deducted.name);
  t.deepEqual(
    await named(),
    [
      100000,
      [
        ['BILLS_OWE_VAT', [deducted.name]],
        ['LEDGER_DIFFERS', []],
      ],
    ],
    'only the deducted one, and the ledger’s note stays for the other'
  );
  const note = await c.write('create_draft_credit_note', {
    invoiceType: PI,
    invoice: cost.name,
    date: '2026-09-10',
    returnReason: 'trả lại',
  });
  await c.post(PI, note.name);
  t.deepEqual(
    await named('2026-09'),
    [0, [['LEDGER_DIFFERS', []]]],
    'its debit note follows the bill, though the company deducts by then'
  );
});

test.onFinish(closeAll);
