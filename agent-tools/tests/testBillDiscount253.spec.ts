/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 253, step 1: a Vietnamese company's supplier's bill with a discount on
 * the whole bill, entered through the agent's tools. It lowers what the goods
 * cost and leaves nothing on 3389; also when the bill was first, as a file from
 * Frappe Books can have it. Synthetic (shared rule 9).
 */
import test from 'tape';
import {
  C,
  company,
  filed,
  posting,
  RECEIPT,
  receiptFrom,
  TEN,
  typed,
} from './billDiscount253';
import { Any, closeAll, PI } from './vatCompany287';
import { day, METHODS, VAT } from './vatGoods287';

const OFF = { discountPercent: '10' };
/** Nothing stays on 3389, nothing is income, and the stock ties. */
const clears = async (t: test.Test, c: C, want: Record<string, number>) => {
  t.deepEqual(await c.books(), { 3389: 0, 632: 0, 711: 0, 1331: 0, ...want });
  await c.ties(t, 'the stock');
};
const goodsOf = (a: Any) =>
  (a.receiptDiscount?.rows ?? []).map((r: Any) => [
    Number(r.discount),
    Number(r.inStock),
    Number(r.sold),
  ]);

/** December's VAT return, [23] and [24], and its list of purchases. */
const declared = async (c: C) => {
  const { indicators } = await c.read('get_vat_return', { period: '2026-12' });
  const { rows } = await c.read('get_vat_invoice_list', {
    kind: 'purchase',
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
  });
  return [
    ['23', '24'].map((id) =>
      Number(indicators.find((i: Any) => i.id === id).value)
    ),
    rows.map((r: Any) => [Number(r.net), Number(r.vat)]),
  ];
};

for (const m of METHODS)
  for (const sold of [0, 5])
    test(`${m}: receipt first, ${sold} of 10 sold, then the bill with 10% off`, async (t) => {
      const c = await company(m);
      const item = await c.item();
      const receipt = await c.receive(TEN(item), '2026-12-01');
      if (sold) await c.ship(item, '2026-12-03', sold);
      const draft = await c.billOf(receipt, '2026-12-08', OFF);
      t.deepEqual(
        [draft.discount.applied, draft.taxes[0].amount, draft.grandTotal],
        ['100000.00', '90000.00', '990000.00'],
        'the VAT is on what is left'
      );
      const seen = await c.post(PI, draft.name);
      const gone = sold * 10000;
      t.deepEqual(
        posting(seen),
        {
          331: -990000,
          1331: 90000,
          3389: 1000000,
          1561: gone - 100000,
          ...(gone ? { 632: -gone } : {}),
        },
        'what the approver sees it post'
      );
      t.deepEqual(
        goodsOf(seen),
        [[100000, 100000 - gone, gone]],
        'and what it does to the goods’ cost'
      );
      await clears(t, c, {
        331: -990000,
        1331: 90000,
        1561: 900000 - sold * 90000,
        632: sold * 90000,
      });
    });

test('bill first with an amount off, then the receipt made from it', async (t) => {
  const c = await company();
  const item = await c.item();
  const draft = await filed(
    c,
    [{ item, quantity: 10, rate: '100000', tax: VAT }],
    { discountAmount: '100000' }
  );
  const seen = await c.post(PI, draft.name);
  t.deepEqual(posting(seen), { 331: -990000, 1331: 90000, 3389: 900000 });
  t.equal(seen.snapshot.discountAccount, null, 'no account of its own');
  await receiptFrom(c, draft.name);
  await clears(t, c, { 331: -990000, 1331: 90000, 1561: 900000 });
});

for (const first of ['receipt', 'bill'])
  test(`three lines, a discount that doesn’t divide; ${first} first`, async (t) => {
    const c = await company();
    const items: Any[] = [];
    for (const [quantity, rate] of [
      [3, 33333],
      [7, 11117],
      [1, 99999],
    ])
      items.push({ item: await c.item(), quantity, rate });
    const discount = { discountAmount: '10001' };
    if (first === 'receipt') {
      const receipt = await c.receive(items, '2026-12-01');
      const d = await c.billOf(receipt, '2026-12-08', discount);
      t.deepEqual(
        goodsOf(await c.post(PI, d.name)).map((r: number[]) => r[0]),
        [3600, 2801, 3600],
        'the shares add up to 10,001'
      );
    } else {
      const d = await filed(
        c,
        items.map((l) => ({ ...l, rate: String(l.rate), tax: VAT })),
        discount
      );
      await c.post(PI, d.name);
      await receiptFrom(c, d.name);
    }
    await clears(t, c, { 331: -294598, 1331: 26782, 1561: 267816 });
    // Two of the seven go back: the same share of the discount with them.
    const [bill] = await c.fyo.db.getAllRaw(PI, { fields: ['name'] });
    await c.backWithNote(String(bill.name), items[1].item, 2);
    const now = await c.books();
    t.equal(now['3389'], 0, 'nothing stays after a debit note');
    t.equal(now['1561'], 267816 - Math.round(((77819 - 2801) * 2) / 7));
    await c.ties(t, 'the stock');
  });

// A receipt at the bill's rate, and at another: then the difference between the
// two rates stays on 3389, with or without a discount.
for (const [rate, left] of [
  [102000, 0],
  [100000, 20000],
])
  for (const off of [{}, OFF])
    test(`a bill in USD; received at ${rate}; ${JSON.stringify(
      off
    )}`, async (t) => {
      const c = await company();
      const party = { name: 'Ngoài', role: 'Supplier', currency: 'USD' };
      await c.fyo.doc
        .getNewDoc('Party', { ...party, defaultAccount: c.acc('331') })
        .sync();
      const item = await c.item();
      const receipt = await c.made(
        RECEIPT,
        { party: 'Ngoài', date: day('2026-12-01') },
        [{ item, location: c.location, quantity: 10, rate }]
      );
      await c.ship(item, '2026-12-03', 4);
      const { name } = await c.write('draft_invoice_from_receipt', {
        receipt: receipt.name,
        date: '2026-12-08',
        exchangeRate: '25500',
      });
      const d = await c.write('update_draft_invoice', {
        schemaName: PI,
        name,
        party: 'Ngoài',
        date: '2026-12-08',
        exchangeRate: '25500',
        items: [{ item, quantity: 10, rate: '4', tax: VAT }],
        ...off,
      });
      const isOff = off === OFF;
      t.equal(d.grandTotal, isOff ? '39.60' : '44.00');
      t.deepEqual(
        goodsOf(await c.post(PI, d.name)),
        isOff ? [[102000, 61200, 40800]] : [],
        '4 USD at 25,500'
      );
      const less = isOff ? 10200 : 0;
      await clears(t, c, {
        331: isOff ? -1009800 : -1122000,
        1331: isOff ? 91800 : 102000,
        1561: (rate - less) * 6,
        632: (rate - less) * 4,
        3389: left,
      });
      const base = isOff ? 918000 : 1020000;
      t.deepEqual(
        await declared(c),
        [[base, base / 10], [[base, base / 10]]],
        'the VAT return and its list: after the discount'
      );
    });

for (const sold of [0, 5])
  test(`VAT that can’t be deducted: receipt first, ${sold} sold`, async (t) => {
    const c = await company('FIFO', 2);
    const item = await c.item();
    const receipt = await c.receive(TEN(item), '2026-12-01');
    if (sold) await c.ship(item, '2026-12-03', sold);
    const d = await c.billOf(receipt, '2026-12-08', OFF);
    const seen = await c.post(PI, d.name);
    t.deepEqual(
      goodsOf(seen),
      [[10000, 10000 - sold * 1000, sold * 1000]],
      '100,000 off, 90,000 VAT on'
    );
    await clears(t, c, {
      331: -990000,
      1561: 990000 - sold * 99000,
      632: sold * 99000,
    });
  });

for (const first of ['receipt', 'bill'])
  for (const [kind, vat] of [
    ['tt133', 9000],
    [2, 0],
  ] as const)
    test(`a debit note for 3 of 10; ${first} first; company ${kind}`, async (t) => {
      const c = await company('FIFO', kind);
      const item = await c.item();
      let bill: string;
      if (first === 'receipt') {
        const receipt = await c.receive(TEN(item), '2026-12-01');
        ({ name: bill } = await c.billOf(receipt, '2026-12-08', OFF));
        await c.post(PI, bill);
      } else {
        const line = { item, quantity: 10, rate: '100000', tax: VAT };
        ({ name: bill } = await filed(c, [line], OFF));
        await c.post(PI, bill);
        await receiptFrom(c, bill);
      }
      const note = await c.backWithNote(bill, item, 3);
      t.deepEqual(
        [note.discount.applied, note.grandTotal],
        ['-30000.00', '-297000.00'],
        'the same share of the discount'
      );
      await clears(t, c, {
        331: -99000 * 7,
        1331: vat * 7,
        1561: (99000 - vat) * 7,
      });
    });

// finance-architect's cases: accounts of lines, and what each one posts.
for (const [what, lines, discount, posts, noDeduction] of [
  [
    'goods and services at two rates and without VAT',
    [
      [1000000, VAT, null],
      [500000, 'VAT-5-IN', '6422'],
      [333333, null, '6421'],
    ],
    { discountAmount: '100001' },
    { 3389: 945454, 6422: 472727, 6421: 315151, 1331: 118181, 331: -1851513 },
    null,
  ],
  [
    'a fixed asset and a cost paid in advance',
    [
      [40000000, VAT, '2111'],
      [12000000, VAT, '242'],
    ],
    OFF,
    { 2111: 36000000, 242: 10800000, 1331: 4680000, 331: -51480000 },
    { 2111: 39600000, 242: 11880000, 331: -51480000 },
  ],
] as const)
  for (const [kind, want] of [
    ['tt133', posts],
    [2, noDeduction],
  ] as const)
    if (want)
      test(`${what}; company ${kind}`, async (t) => {
        const c = await company('FIFO', kind);
        const items: Any[] = [];
        for (const [rate, tax, account] of lines) {
          let item = await c.item();
          if (account) {
            item = `Dịch vụ ${account}`;
            const cost = account.startsWith('64') ? account : '6422';
            await c.fyo.doc
              .getNewDoc('Item', {
                name: item,
                for: 'Both',
                itemType: 'Service',
                incomeAccount: c.acc('5113'),
                expenseAccount: c.acc(cost),
              })
              .sync();
          }
          const own = account && !account.startsWith('64') ? { account } : {};
          items.push({ item, quantity: 1, rate: String(rate), tax, ...own });
        }
        const hasGoods = lines.some(([, , account]) => !account);
        const d = await (hasGoods ? filed : typed)(c, items, discount);
        t.deepEqual(posting(await c.post(PI, d.name)), want);
      });

test('close', closeAll);
