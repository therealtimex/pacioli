/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 434: what Month end says of bills typed by themselves, of prices rounded
 * to tens, and of bills in dollars made from an order. Each case has a supplier
 * and goods of its own in one company. Synthetic (shared rule 9).
 */
import test from 'tape';
import { closeAll } from './vatCompany287';
import { withReturnReason } from 'tests/helpers';
import { day, goods, VAT } from './vatGoods287';

type Any = any;
type Line = [units: number, price: number, item?: number];
const [PI, PR] = ['PurchaseInvoice', 'PurchaseReceipt'];
const LISTS = [
  ...['otherPrices', 'typedBillsLeft', 'smallPricesLeft'],
  ...['orderVatLeft', 'orderDiscountLeft', 'openAfterReturns'],
];
const RATE = 25340;

interface Case {
  name: string;
  came: Line[][];
  billed?: Line[];
  isUsd?: boolean;
  /** Of what the bill is made; else it is typed by itself. */
  from?: 'receipt' | 'order';
  /** Percent off the bill. */
  off?: number;
  /** The same as an amount, in the bill's currency. */
  offAmount?: string;
  /** The goods receipts are entered after the bill. */
  isLate?: boolean;
  /** Its list and what is left there, where VAT is deducted; then where not. */
  left: [string, number] | null;
  household: [string, number] | null;
}
const typed = (n: number): [string, number] => ['typedBillsLeft', n];
const other = (n: number): [string, number] => ['otherPrices', n];
const small = (n: number): [string, number] => ['smallPricesLeft', n];
const CASES: Case[] = [
  {
    ...{ name: 'T1 the same price', came: [[[8, 80000]]] },
    ...{ billed: [[8, 80000]], left: null, household: typed(-64000) },
  },
  {
    ...{ name: 'T2 dearer', came: [[[8, 80000]]], billed: [[8, 90000]] },
    ...{ left: typed(-80000), household: typed(-152000) },
  },
  {
    ...{ name: 'T2b cheaper', came: [[[8, 80000]]], billed: [[8, 70000]] },
    ...{ left: typed(80000), household: typed(24000) },
  },
  {
    ...{ name: 'T3 two receipts', came: [[[5, 80000]], [[3, 80000]]] },
    ...{ billed: [[8, 90000]] },
    ...{ left: typed(-80000), household: typed(-152000) },
  },
  {
    ...{ name: 'T4 fewer than came', came: [[[8, 80000]]] },
    ...{ billed: [[5, 90000]], left: null, household: null },
  },
  {
    ...{ name: 'T5 more than came', came: [[[8, 80000]]] },
    ...{ billed: [[20, 90000]], left: null, household: null },
  },
  {
    ...{ name: 'T6 dollars, the same', came: [[[10, 222739]]], isUsd: true },
    ...{ billed: [[10, 8.79]], left: null, household: typed(-222735) },
  },
  {
    ...{ name: 'T6b dollars, to tens', came: [[[10, 222740]]], isUsd: true },
    ...{ billed: [[10, 8.79]], left: small(14), household: typed(-222725) },
  },
  {
    ...{ name: 'T7 another rate', came: [[[10, 222387]]], isUsd: true },
    ...{ billed: [[10, 8.79]] },
    ...{ left: typed(-3516), household: typed(-226255) },
  },
  {
    name: 'T8 two items, one dearer',
    came: [
      [
        [8, 80000],
        [4, 10000, 1],
      ],
    ],
    billed: [
      [8, 80000],
      [4, 15000, 1],
    ],
    ...{ left: typed(-20000), household: typed(-90000) },
  },
  {
    ...{ name: 'T10 nothing came', came: [], billed: [[8, 90000]] },
    ...{ left: null, household: null },
  },
  {
    ...{ name: 'T11 one fits', came: [[[8, 80000]], [[8, 90000]]] },
    ...{ billed: [[8, 90000]], left: null, household: typed(-72000) },
  },
  {
    ...{ name: 'L1 bill first, dearer', came: [[[8, 80000]]], isLate: true },
    ...{ billed: [[8, 90000]] },
    ...{ left: typed(-80000), household: typed(-152000) },
  },
  {
    ...{ name: 'L2 bill first, the same', came: [[[8, 80000]]], isLate: true },
    ...{ billed: [[8, 80000]], left: null, household: typed(-64000) },
  },
  {
    ...{ name: 'L3 dollars, 10% off', came: [[[10, 222739]]], isUsd: true },
    ...{ billed: [[10, 8.79]], off: 10 },
    ...{ left: typed(222743), household: typed(22304) },
  },
  { name: 'no bill yet', came: [[[8, 80000]]], left: null, household: null },
  {
    ...{ name: 'F0 made from it, the same', came: [[[10, 222739]]] },
    ...{ billed: [[10, 8.79]], isUsd: true, from: 'receipt' },
    ...{ left: null, household: null },
  },
  {
    ...{ name: 'F1 made from it, another rate', came: [[[10, 222387]]] },
    ...{ billed: [[10, 8.79]], isUsd: true, from: 'receipt' },
    ...{ left: other(-3516), household: other(-226255) },
  },
  {
    ...{ name: 'F2 made from it, to tens', came: [[[10, 222740]]] },
    ...{ billed: [[10, 8.79]], isUsd: true, from: 'receipt' },
    ...{ left: small(14), household: other(-222725) },
  },
  {
    ...{ name: 'F2 to tens, below', came: [[[10, 80070]]] },
    ...{ billed: [[10, 3.16]], isUsd: true, from: 'receipt' },
    ...{ left: small(-44), household: other(-80118) },
  },
  {
    ...{ name: 'F2b to thousands', came: [[[10, 223000]]] },
    ...{ billed: [[10, 8.79]], isUsd: true, from: 'receipt' },
    ...{ left: other(2614), household: other(-220125) },
  },
  {
    // Made from its receipt, the 253 đồng off go on the goods.
    ...{ name: 'F2c to tens, and a discount', came: [[[1000, 222740]]] },
    ...{ billed: [[1000, 8.79]], isUsd: true, from: 'receipt' },
    ...{ offAmount: '0.01', left: other(1400), household: other(-22272460) },
  },
  {
    // Here they stay: less than what rounding can leave on 1,000 units.
    ...{ name: 'T6c typed, to tens, and a discount', isUsd: true },
    ...{ came: [[[1000, 222740]]], billed: [[1000, 8.79]] },
    ...{ offAmount: '0.01', left: typed(1653), household: typed(-22272207) },
  },
  {
    ...{ name: 'O1 from the order', came: [[[10, 222739]]], isUsd: true },
    ...{ billed: [[10, 8.79]], from: 'order', left: null },
    household: ['orderVatLeft', -222735],
  },
  {
    ...{ name: 'O3 from the order, 10% off', came: [[[10, 222739]]] },
    ...{ billed: [[10, 8.79]], isUsd: true, from: 'order', off: 10 },
    left: ['orderDiscountLeft', 222743],
    household: ['orderDiscountLeft', 22304],
  },
];

async function company(kind: 'tt133' | 'household') {
  const g: Any = await goods('MovingAverage', kind);
  const { fyo } = g;
  let n = 0;
  const supplier = async (isUsd = false) => {
    const name = `Supplier ${++n}`;
    await fyo.doc
      .getNewDoc('Party', {
        ...{ name, role: 'Supplier', defaultAccount: g.acc('331') },
        ...(isUsd ? { currency: 'USD' } : {}),
      })
      .sync();
    return name;
  };
  /** What is on any list for these goods receipts. */
  const monthEnd = async (to: string) => {
    const from = `${to.slice(0, 8)}01`;
    const all = await g.read('get_period_close_check', {
      ...{ fromDate: from, toDate: to },
    });
    return {
      all,
      of: (names: string[]) =>
        LISTS.flatMap((list) =>
          ((all[list]?.receipts ?? []) as Any[])
            .filter((x) =>
              (x.receipts ?? [x.receipt]).some((r: string) => names.includes(r))
            )
            .map((x) => ({ ...x, list }))
        ),
    };
  };
  return { ...g, fyo, supplier, monthEnd } as Any;
}

async function enter(g: Any, x: Case): Promise<string[]> {
  const { fyo, post, location } = g;
  const party = await g.supplier(x.isUsd);
  const items = [await g.item(), await g.item()];
  const usd = x.isUsd ? { currency: 'USD', exchangeRate: RATE } : {};
  const billed = x.billed ?? [];
  let order = '';
  let orderItems: Any[] = [];
  if (x.from === 'order') {
    ({ name: order } = await g.write('create_draft_purchase_order', {
      ...{ party, date: '2026-07-30' },
      ...(x.isUsd ? { exchangeRate: String(RATE) } : {}),
      items: billed.map(([quantity, price, i = 0]) => ({
        ...{ item: items[i], quantity, rate: String(price), tax: VAT },
      })),
    }));
    await g.write('confirm_order', { order });
    orderItems = await fyo.db.getAllRaw('PurchaseOrderItem', {
      ...{ fields: ['name'], filters: { parent: order }, orderBy: 'idx' },
      order: 'asc',
    });
  }
  const ofOrder = (i: number) =>
    order ? { orderItem: orderItems[i].name } : {};
  const names: string[] = [];
  const receive = async () => {
    for (const lines of x.came) {
      const doc = await post(
        PR,
        {
          ...{ party, date: day(x.isLate ? '2026-08-12' : '2026-08-03') },
          ...(order ? { order } : {}),
        },
        lines.map(([quantity, rate, i = 0], k) => ({
          ...{ item: items[i], quantity, rate, location, ...ofOrder(k) },
        }))
      );
      names.push(doc.name);
    }
  };
  if (!x.isLate) await receive();
  if (billed.length)
    await post(
      PI,
      {
        ...{ party, date: day('2026-08-06'), account: g.acc('331'), ...usd },
        ...(x.from === 'receipt' ? { backReference: names[0] } : {}),
        ...(order ? { order } : {}),
        ...(x.off ? { discountPercent: x.off } : {}),
        ...(x.offAmount
          ? { setDiscountAmount: true, discountAmount: fyo.pesa(x.offAmount) }
          : {}),
      },
      billed.map(([quantity, price, i = 0], k) => ({
        ...{ item: items[i], quantity, rate: fyo.pesa(price), tax: VAT },
        ...{ account: g.acc('3389'), ...ofOrder(k) },
      }))
    );
  if (x.isLate) await receive();
  return names;
}

const clean = (t: test.Test, w: Any, why: string) => {
  for (const words of [w.en, w.vi, w.pl])
    t.notOk(/[{}]|undefined|null|\[object/.test(words), `${why}: ${words}`);
};

for (const kind of ['tt133', 'household'] as const)
  test(`Month end, each on its list: ${kind}`, async (t) => {
    const g = await company(kind);
    const names: string[][] = [];
    for (const x of CASES) names.push(await enter(g, x));
    const { all, of } = await g.monthEnd('2026-08-31');
    for (const [i, x] of CASES.entries()) {
      const expected = kind === 'tt133' ? x.left : x.household;
      const its = of(names[i]);
      t.deepEqual(
        its.map((y: Any) => [y.list, Math.round(Number(y.amount))]),
        expected ? [expected] : [],
        `${x.name}: ${its[0]?.words.en ?? 'silent'}`
      );
      if (!its[0]) continue;
      clean(t, its[0].words, x.name);
      t.equal(
        /may relate to the same purchase as PINV-/.test(its[0].words.en),
        !x.from,
        'asked where nothing links them'
      );
    }
    for (const list of ['typedBillsLeft', 'smallPricesLeft'])
      if (all[list]) {
        clean(t, all[list].summary, list);
        clean(t, all[list].todo, list);
      }
    t.equal(!!all.smallPricesLeft, kind === 'tt133');
    if (kind === 'tt133') {
      const { account, summary, count, isYearEnd, ...its } =
        all.smallPricesLeft;
      t.deepEqual(
        [count, Number(its.debit), Number(its.credit), isYearEnd],
        [3, 44, 28, false]
      );
      t.equal(
        summary.en,
        `Small differences on “${account}” · 3 receipts · 44 đồng debit, 28 đồng credit, net 16 đồng debit.`
      );
    }
    // The account's own report has both as open, with no guess in it.
    const report = await g.read('get_received_not_billed', {
      asOf: '2026-08-31',
    });
    const [receipt] = names[1];
    const own = report.receipts.find((r: Any) => r.receipt === receipt);
    t.deepEqual([own.invoices, Number(own.open)], [[], 640000]);
    await closeAll();
    t.end();
  });

test('a pair stays, and an entry that names it puts it right', async (t) => {
  const g = await company('tt133');
  const { fyo, post, location } = g;
  const party = await g.supplier();
  const item = await g.item();
  const receive = async (date: string, rate: number) =>
    (
      await post(PR, { party, date: day(date) }, [
        { item, quantity: 8, rate, location },
      ])
    ).name as string;
  const first = await receive('2026-06-03', 80000);
  await post(PI, { party, date: day('2026-06-06'), account: g.acc('331') }, [
    { item, quantity: 8, rate: 90000, tax: VAT, account: g.acc('3389') },
  ]);
  const read = async (to: string) =>
    ((await g.monthEnd(to)).all.typedBillsLeft?.receipts ?? []).map(
      (x: Any) => [x.receipts, Number(x.amount)]
    );
  const named = [[[first], -80000]];
  t.deepEqual(await read('2026-06-30'), named);
  await receive('2026-07-02', 90000);
  t.deepEqual(await read('2026-06-30'), named, 'June read again');
  t.deepEqual(await read('2026-07-31'), named, 'a fitting one came in July');
  const entry = fyo.doc.getNewDoc('JournalEntry', {
    ...{ entryType: 'Journal Entry', date: day('2026-07-20') },
    userRemark: `Giá hóa đơn, ${first}`,
  });
  await entry.append('accounts', {
    ...{ account: g.acc('632'), debit: fyo.pesa(80000), credit: fyo.pesa(0) },
  });
  await entry.append('accounts', {
    ...{ account: g.acc('3389'), debit: fyo.pesa(0), credit: fyo.pesa(80000) },
  });
  await entry.sync();
  await entry.submit();
  t.deepEqual(await read('2026-07-31'), [], 'put right');
  t.deepEqual(await read('2026-06-30'), [], 'and not asked for June again');
  await closeAll();
  t.end();
});

test('a pair stays when some of both went back later', async (t) => {
  const g = await company('tt133');
  const { fyo, post, location } = g;
  const party = await g.supplier();
  const item = await g.item();
  const receive = async (date: string, quantity: number, rate: number) =>
    (
      await post(PR, { party, date: day(date) }, [
        { item, quantity, rate, location },
      ])
    ).name as string;
  const first = await receive('2026-06-01', 8, 80000);
  await receive('2026-06-05', 5, 90000);
  const bill = await post(
    PI,
    { party, date: day('2026-06-10'), account: g.acc('331') },
    [{ item, quantity: 8, rate: 90000, tax: VAT, account: g.acc('3389') }]
  );
  const read = async (to: string) =>
    ((await g.monthEnd(to)).all.typedBillsLeft?.receipts ?? []).map(
      (x: Any) => [x.receipts, Number(x.amount)]
    );
  t.deepEqual(await read('2026-06-30'), [[[first], -80000]]);
  const note = await g.write('create_draft_credit_note', {
    ...{ invoiceType: PI, invoice: bill.name, date: '2026-07-08' },
    ...{ returnReason: 'x', lines: [{ item, line: 1, quantity: 3 }] },
  });
  await (await fyo.doc.getDoc(PI, note.name)).submit();
  const back = fyo.doc.getNewDoc(PR, {
    ...{ party, date: day('2026-07-09'), returnAgainst: first },
  });
  await back.append('items', {
    ...{ item, quantity: -3, rate: fyo.pesa(80000), location },
  });
  await withReturnReason(back).sync();
  await back.submit();
  t.deepEqual(
    (await read('2026-07-31')).map((x: Any) => x[0]),
    [[first]],
    'the same goods receipt'
  );
  t.deepEqual(await read('2026-06-30'), [[[first], -80000]], 'June again');
  await closeAll();
  t.end();
});

test('crossed right pairs, and an entry that names one', async (t) => {
  for (const isCorrected of [false, true]) {
    const g = await company('tt133');
    const { fyo, post, location } = g;
    const party = await g.supplier();
    const item = await g.item();
    const receive = async (date: string, rate: number) =>
      (
        await post(PR, { party, date: day(date) }, [
          { item, quantity: 8, rate, location },
        ])
      ).name as string;
    const bill = (date: string, rate: number) =>
      post(PI, { party, date: day(date), account: g.acc('331') }, [
        { item, quantity: 8, rate, tax: VAT, account: g.acc('3389') },
      ]);
    const first = await receive('2026-01-20', 80000);
    await bill('2026-01-28', 90000);
    const read = async (to: string) =>
      ((await g.monthEnd(to)).all.typedBillsLeft?.receipts ?? []).map(
        (x: Any) => [x.receipts, Number(x.amount)]
      );
    t.deepEqual(await read('2026-01-31'), [[[first], -80000]]);
    const correct = async (userRemark: string, date: string, n: number) => {
      const entry = fyo.doc.getNewDoc('JournalEntry', {
        ...{ entryType: 'Journal Entry', date: day(date), userRemark },
      });
      for (const [account, amount] of [
        ['632', n],
        ['3389', -n],
      ] as const)
        await entry.append('accounts', {
          account: g.acc(account),
          debit: fyo.pesa(Math.max(amount, 0)),
          credit: fyo.pesa(Math.max(-amount, 0)),
        });
      await entry.sync();
      await entry.submit();
    };
    if (isCorrected) {
      await correct(`Giá hóa đơn, ${first}`, '2026-01-31', 80000);
      t.deepEqual(await read('2026-01-31'), [], 'put right');
    }
    const second = await receive('2026-02-03', 90000);
    await bill('2026-02-05', 80000);
    t.deepEqual(
      await read('2026-02-28'),
      isCorrected ? [[[second], 80000]] : [],
      isCorrected ? 'what the entry left too much' : 'both are right'
    );
    if (isCorrected) {
      await correct(`Giá hóa đơn, ${second}`, '2026-02-28', -80000);
      t.deepEqual(await read('2026-02-28'), [], 'put right as well');
      t.equal((await g.balances('3389'))['3389'], 0);
    }
    await closeAll();
  }
  t.end();
});

test('a known limit: an entry for a line that is gone by then', async (t) => {
  const g = await company('tt133');
  const { fyo, post, location } = g;
  const party = await g.supplier();
  const item = await g.item();
  const receive = (date: string, rate: number) =>
    post(PR, { party, date: day(date) }, [
      { item, quantity: 8, rate, location },
    ]);
  const bill = (date: string, rate: number) =>
    post(PI, { party, date: day(date), account: g.acc('331') }, [
      { item, quantity: 8, rate, tax: VAT, account: g.acc('3389') },
    ]);
  const first = await receive('2026-01-20', 80000);
  await bill('2026-01-28', 90000);
  await receive('2026-02-03', 90000);
  await bill('2026-02-05', 80000);
  const entry = fyo.doc.getNewDoc('JournalEntry', {
    ...{ entryType: 'Journal Entry', date: day('2026-03-10') },
    userRemark: `Giá hóa đơn, ${String(first.name)}`,
  });
  for (const [account, debit, credit] of [
    ['632', 80000, 0],
    ['3389', 0, 80000],
  ] as const)
    await entry.append('accounts', {
      ...{ account: g.acc(account), debit: fyo.pesa(debit) },
      credit: fyo.pesa(credit),
    });
  await entry.sync();
  await entry.submit();
  const { all } = await g.monthEnd('2026-03-31');
  t.notOk(all.typedBillsLeft, 'Month end says nothing');
  const report = await g.read('get_received_not_billed', {
    asOf: '2026-03-31',
  });
  t.deepEqual(
    report.unattributed
      .filter((u: Any) => u.referenceName === entry.name)
      .map((u: Any) => Number(u.amount)),
    [80000],
    'the report of the account has it'
  );
  await closeAll();
  t.end();
});

test('two prices that even out in one place, and not in two', async (t) => {
  const g = await company('tt133');
  const { post, location } = g;
  const party = await g.supplier();
  const item = await g.item();
  const receive = async (date: string, other: string) =>
    (
      await post(PR, { party, date: day(date) }, [
        { item, quantity: 5, rate: 70000, location },
        { item, quantity: 5, rate: 90000, location: other },
      ])
    ).name as string;
  const bill = async (date: string) =>
    (
      await post(PI, { party, date: day(date), account: g.acc('331') }, [
        { item, quantity: 10, rate: 80000, tax: VAT, account: g.acc('3389') },
      ])
    ).name as string;
  const inTwo = await receive('2026-08-03', 'Kho 2');
  await receive('2026-08-04', location);
  const bills = [await bill('2026-08-06'), await bill('2026-08-07')];
  const { all } = await g.monthEnd('2026-08-31');
  t.deepEqual(
    all.typedBillsLeft?.receipts.map((x: Any) => [
      ...[x.receipts, x.invoices, Number(x.amount)],
    ]),
    [[[inTwo], [bills[1]], 0]],
    'the first bill is for the goods in one place'
  );
  await closeAll();
  t.end();
});

test('G1: goods at two prices in dollars, some went back', async (t) => {
  const g = await company('tt133');
  const { fyo, post, location } = g;
  for (const [prices, expected] of [
    [[8.79, 3.16], 95111],
    [[8.79], 0],
  ] as const) {
    const party = await g.supplier(true);
    const item = await g.item();
    const units = [10, 5];
    const receipt = await post(
      PR,
      { party, date: day('2026-08-03') },
      prices.map((p, i) => ({
        ...{ item, quantity: units[i], location },
        rate: Math.round(p * RATE),
      }))
    );
    const bill = await post(
      PI,
      {
        ...{ party, date: day('2026-08-06'), account: g.acc('331') },
        ...{ currency: 'USD', exchangeRate: RATE },
        backReference: receipt.name,
      },
      prices.map((p, i) => ({
        ...{ item, quantity: units[i], rate: fyo.pesa(p), tax: VAT },
        account: g.acc('3389'),
      }))
    );
    const note = await g.write('create_draft_credit_note', {
      ...{ invoiceType: PI, invoice: bill.name, date: '2026-08-08' },
      ...{ returnReason: 'x', lines: [{ item, line: 1, quantity: 2 }] },
    });
    await (await fyo.doc.getDoc(PI, note.name)).submit();
    const { drafts } = await g.write('draft_stock_return_for_note', {
      ...{ invoiceType: PI, note: note.name, date: '2026-08-09' },
    });
    for (const x of drafts) await (await fyo.doc.getDoc(PR, x.name)).submit();
    const its = (await g.monthEnd('2026-08-31')).of([receipt.name]);
    t.deepEqual(
      its.map((x: Any) => x.list),
      expected ? ['openAfterReturns'] : [],
      `${prices.length} prices: ${JSON.stringify(its).slice(0, 300)}`
    );
    if (expected)
      t.ok(Math.abs(Math.abs(Number(its[0].amount)) - expected) < 10);
  }
  await closeAll();
  t.end();
});
