/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 344: a sale took goods of two receipts, their bills came at different
 * times, and the customer brings some back. In every order of the documents.
 * Synthetic (shared rule 9). HISTORIES=from-to runs other random histories.
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import { returnsOfMixedSales } from 'models/inventory/customerReturns';
import * as share from 'models/inventory/returnedShare';
import { keyOf, sourceOf } from 'models/inventory/valuation';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import { wrongAmountList } from '../wrongAmounts';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

type Method = typeof METHODS[number];
type Kind = 'VAT' | 'discount' | 'deducted';
const FIFO = METHODS.find((m) => m === 'FIFO')!;
const AVERAGE = METHODS.find((m) => m !== 'FIFO')!;

/** Two receipts of 4; each step is a day later than the one before. */
const start = async (
  method: Method,
  prices = [100000, 100000],
  kind: Kind = 'VAT',
  vats = [10, 10],
  /** Two of the 4 on a line of their own, at this price. */
  seconds: number[] = []
) => {
  const g = (await goods(
    method,
    kind === 'VAT' ? 'household' : 'tt133'
  )) as Any;
  const a = (await g.item()) as string;
  let n = 0;
  const next = () => `2026-12-${String(++n).padStart(2, '0')}`;
  const receipts: Doc[] = [];
  for (const [i, rate] of prices.entries())
    receipts.push(
      await g.receive(
        seconds[i]
          ? [rate, seconds[i]].map((x) => ({ item: a, quantity: 2, rate: x }))
          : [{ item: a, quantity: 4, rate }],
        next()
      )
    );
  const bill = async (i: number, quantity = 4): Promise<Doc> => {
    if (seconds[i])
      return g.billOf(receipts[i], next(), {
        [a]: { tax: vats[i] ? `VAT-${vats[i]}-IN` : null },
      });
    return g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: day(next()),
        account: g.acc('331'),
        backReference: receipts[i].name,
      },
      [
        {
          item: a,
          account: g.acc('3389'),
          rate: prices[i],
          quantity,
          ...(vats[i] ? { tax: `VAT-${vats[i]}-IN` } : {}),
          ...(kind === 'discount' ? { itemDiscountPercent: 10 } : {}),
        },
      ]
    );
  };
  const sell = (quantity: number) =>
    g.ship(a, next(), quantity) as Promise<Doc>;
  const back = (
    sale: Doc,
    quantity: number,
    date = next(),
    location: string = g.location
  ) =>
    g.post(
      'Shipment',
      { party: 'KH', date: day(date), returnAgainst: sale.name },
      [{ item: a, location, quantity: -quantity, rate: 150000 }]
    ) as Promise<Doc>;
  const now = async () => {
    const b = await g.balances('632', '1561', '3389');
    return ['632', '1561', '3389'].map((k) => Math.round(b[k] ?? 0));
  };
  const named = async () =>
    (await wrongAmounts(g.fyo)).map((w) => w.cant ?? 'amounts');
  const fresh = (d: Doc) =>
    g.fyo.doc.getDoc(d.schemaName, d.name, {
      skipDocumentCache: true,
    }) as Promise<Doc>;
  return { g, a, next, bill, sell, back, now, named, fresh, receipts };
};
/** Month end's words name each return, and no cause. */
const namesReturns = async (
  t: test.Test,
  { g }: Awaited<ReturnType<typeof start>>,
  has: boolean,
  label: string
) => {
  const back = (await g.fyo.db.getAllRaw('Shipment', {
    fields: ['name'],
    filters: { returnAgainst: ['!=', ''], submitted: true } as Any,
  })) as { name: string }[];
  const list = await wrongAmountList(g.fyo, '2026-12-31');
  t.ok(list && back.length, `${label}: something is named`);
  for (const words of Object.values(list?.advice ?? {}))
    t.equal(
      back.every((b) => words.includes(b.name)) && /0\.4\.59/.test(words),
      has,
      `${label}: ${has ? 'with' : 'without'} the customer's return`
    );
};
/** `S`: 6 sold, `B`: 2 of them back, `1` and `2`: the receipts' bills. */
const run = async (order: string, x: Awaited<ReturnType<typeof start>>) => {
  let sale: Doc | undefined;
  for (const c of order)
    if (c === 'S') sale = await x.sell(6);
    else if (c === 'B') await x.back(sale!, 2);
    else await x.bill(Number(c) - 1);
};

const ORDERS = [
  ...['12SB', '21SB', '1S2B', '2S1B', '1SB2', '2SB1'],
  ...['S12B', 'S21B', 'S1B2', 'S2B1', 'SB12', 'SB21'],
];
/** 632 by order. At average cost what is left to the first is issue 305. */
const COST: Record<string, (order: string) => number> = {
  [`${FIFO} 100000`]: () => 440000,
  [`${FIFO} 130000`]: (o) => (['12SB', '21SB'].includes(o) ? 484000 : 480000),
  [`${AVERAGE} 100000`]: (o) =>
    ({ '1S2B': 433333, '2S1B': 446667, '1SB2': 420000, '2SB1': 460000 }[o] ??
    440000),
  [`${AVERAGE} 130000`]: (o) =>
    ({
      ...{ '12SB': 506000, '21SB': 506000, '1S2B': 497333, '2S1B': 512667 },
      ...{ '1SB2': 480000, '2SB1': 526000, S12B: 504000, S21B: 504000 },
    }[o] ?? 500000),
};
for (const method of METHODS)
  for (const second of [100000, 130000])
    test(`${method}: every order, the second receipt at ${second}`, async (t) => {
      const all = 440000 + (4 * second * 110) / 100;
      for (const order of ORDERS) {
        const x = await start(method, [100000, second]);
        await run(order, x);
        const cost = COST[`${method} ${second}`](order);
        t.deepEqual(await x.now(), [cost, all - cost, 0], order);
        t.deepEqual(await x.named(), [], `${order}: Month end is quiet`);
        await x.sell(4);
        t.deepEqual(await x.now(), [all, 0, 0], `${order}: all sold`);
      }
    });

test('FIFO: a discount, a bill without VAT, two rates', async (t) => {
  for (const order of ORDERS) {
    const x = await start(FIFO, undefined, 'discount');
    await run(order, x);
    t.deepEqual(await x.now(), [360000, 360000, 0], `${order}: a discount`);
  }
  for (const order of ORDERS) {
    const x = await start(FIFO, undefined, 'VAT', [10, 0]);
    await run(order, x);
    // All billed before: 4 at 110,000 and 2 at 100,000, by their average.
    const cost = ['12SB', '21SB'].includes(order) ? 426667 : 440000;
    t.deepEqual(await x.now(), [cost, 840000 - cost, 0], `${order}: no VAT`);
    t.deepEqual(await x.named(), [], `${order}: Month end is quiet`);
  }
});

for (const method of METHODS)
  test(`${method}: a company that deducts its VAT: nothing changes`, async (t) => {
    for (const order of ORDERS) {
      const x = await start(method, [100000, 130000], 'deducted');
      await run(order, x);
      const cost = method === FIFO ? 440000 : 460000;
      t.deepEqual(await x.now(), [cost, 920000 - cost, 0], order);
    }
  });

for (const method of METHODS)
  test(`${method}: two returns are as one`, async (t) => {
    for (const order of ['1S2B', '2S1B']) {
      const x = await start(method, [100000, 130000]);
      const [one, two] = [Number(order[0]) - 1, Number(order[2]) - 1];
      await x.bill(one);
      const sale = await x.sell(6);
      await x.bill(two);
      await x.back(sale, 1);
      await x.back(sale, 1);
      const cost = COST[`${method} 130000`](order);
      const [sold, stock, open] = await x.now();
      t.ok(Math.abs(sold - cost) <= 1, `${order}: ${sold} is ${cost}`);
      t.deepEqual([sold + stock, open], [1012000, 0]);
      t.deepEqual(await x.named(), [], `${order}: Month end is quiet`);
      // The rest of the sale: nothing of it stays behind.
      await x.back(sale, 4);
      t.deepEqual(await x.now(), [0, 1012000, 0], `${order}: all back`);
    }
  });

test('FIFO: a return between the bills, then another', async (t) => {
  const x = await start(FIFO, [100000, 130000]);
  await x.bill(0);
  const sale = await x.sell(6);
  await x.back(sale, 1);
  await x.bill(1);
  await x.back(sale, 1);
  t.deepEqual(await x.now(), [480000, 532000, 0]);
  t.deepEqual(await x.named(), []);
});

test('FIFO: the second receipt billed in two', async (t) => {
  // Not all billed before the sale until its last bill is.
  for (const order of ['1aSbB', '1aSBb', '1abSB', 'a1SbB']) {
    const x = await start(FIFO, [100000, 130000]);
    let sale: Doc | undefined;
    for (const c of order)
      if (c === 'S') sale = await x.sell(6);
      else if (c === 'B') await x.back(sale!, 2);
      else await x.bill(c === '1' ? 0 : 1, c === '1' ? 4 : 2);
    const [sold, stock, open] = await x.now();
    t.deepEqual([sold + stock, open], [1012000, 0], order);
    t.equal(sold, order === '1abSB' ? 484000 : 480000, order);
  }
});

for (const method of METHODS)
  test(`${method}: a receipt never billed`, async (t) => {
    const x = await start(method);
    await x.bill(0);
    const sale = await x.sell(6);
    await x.back(sale, 2);
    // At average cost as before: a bill to come puts its part on the stock.
    t.deepEqual(
      await x.now(),
      method === FIFO ? [440000, 400000, -400000] : [420000, 420000, -400000]
    );
  });

for (const method of METHODS)
  test(`${method}: the return cancelled and made again; a bill it has a part of`, async (t) => {
    const x = await start(method, [100000, 130000]);
    const first = await x.bill(0);
    const sale = await x.sell(6);
    const second = await x.bill(1);
    const back = await x.back(sale, 2);
    const right = await x.now();
    await (await x.fresh(back)).cancel();
    await x.back(sale, 2);
    t.deepEqual(await x.now(), right, 'the same again');
    // What the first put on the goods is in the sale's own cost.
    t.ok(first.name);
    try {
      await (await x.fresh(second)).cancel();
      t.fail(`${second.name!} was cancelled`);
    } catch (e) {
      t.ok(/Shipment/.test((e as Error).message), `${second.name!} is held`);
    }
  });

for (const method of METHODS)
  test(`${method}: billed before the sale, one cancelled and entered again`, async (t) => {
    for (const isAgainFirst of [true, false]) {
      const x = await start(method, [100000, 130000]);
      const first = await x.bill(0);
      await x.bill(1);
      const sale = await x.sell(6);
      // An invoiced sale keeps the VAT of a bill cancelled after it.
      const { name } = await draftInvoiceFromStockTransfer(x.g.fyo, {
        transferType: 'Shipment',
        transfer: sale.name!,
        date: '2026-12-05',
      });
      await (await x.g.fyo.doc.getDoc('SalesInvoice', name)).submit();
      await (await x.fresh(first)).cancel();
      if (isAgainFirst) await x.bill(0);
      await x.back(sale, 2);
      if (!isAgainFirst) await x.bill(0);
      const [sold, stock, open] = await x.now();
      // The bill entered again finds its goods sold (issue 330's limit): the
      // return adds nothing to that, and Month end says it can't tell.
      const cost = method === FIFO ? 524000 : isAgainFirst ? 532667 : 546000;
      t.deepEqual([sold, stock, open], [cost, 1012000 - cost, 0]);
      t.deepEqual(await x.named(), ['twoAverages']);
      await x.sell(4);
      t.deepEqual(await x.now(), [1012000, 0, 0], 'all sold');
    }
  });

test('average cost: the first bill after the sale has a part in the return', async (t) => {
  const x = await start(AVERAGE);
  const second = await x.bill(1);
  const sale = await x.sell(6);
  const first = await x.bill(0);
  // The goods that come back are of the second receipt; the first's VAT is in
  // them all the same.
  await x.back(sale, 2);
  t.ok(second.name);
  try {
    await (await x.fresh(first)).cancel();
    t.fail(`${first.name!} was cancelled`);
  } catch (e) {
    t.ok(/Shipment/.test((e as Error).message), `${first.name!} is held`);
  }
});

test('FIFO: Month end names a return posted before issue 344', async (t) => {
  const own = share.ownPartsInSale;
  for (const order of ['1S2B', '2S1B']) {
    const x = await start(FIFO);
    (share as Any).ownPartsInSale = () => Promise.resolve(null);
    try {
      await run(order, x);
    } finally {
      (share as Any).ownPartsInSale = own;
    }
    const wrong = order === '1S2B' ? 426667 : 453333;
    t.deepEqual(await x.now(), [wrong, 880000 - wrong, 0], 'as it posted');
    const [w] = await wrongAmounts(x.g.fyo);
    t.deepEqual(
      [w?.cant, w?.cost.map((c) => c.amount.float), w?.stock[0]?.right.float],
      [null, [wrong - 440000], 440000],
      `${order}: with the amounts`
    );
    await namesReturns(t, x, true, order);
  }
});

test('a return is named only where its sale took from several receipts', async (t) => {
  for (const method of METHODS) {
    const x = await start(method, [100000, 100000, 100000]);
    const [one, two, three] = x.receipts.map((r) => r.name!);
    // 4 of each.
    const early = await x.back(await x.sell(3), 1);
    const late = await x.back(await x.sell(5), 1);
    const from = (of: string[], to = '2026-12-31') =>
      returnsOfMixedSales(x.g.fyo, of, to);
    const all = await from([one, two, three]);
    t.deepEqual(await from([]), []);
    t.deepEqual(await from([one, two, three], '2026-11-30'), [], 'not yet');
    if (method === AVERAGE) {
      t.deepEqual(all, [early.name], 'not after goods came back');
      t.deepEqual(await from([one, two]), [], 'one of three isn’t there');
    } else {
      t.deepEqual(all, [late.name], 'the first took of one only');
      t.deepEqual(await from([three]), [], 'nothing of the third was sold');
    }
  }
});

test('FIFO: goods of a stock entry are not a second receipt', async (t) => {
  for (const [label, prices] of [
    ['one receipt', [100000]],
    ['two receipts', [100000, 100000]],
  ] as [string, number[]][]) {
    const x = await start(FIFO, prices);
    const { g, a } = x;
    await g.post(
      'StockMovement',
      { movementType: 'MaterialReceipt', date: day(x.next()) },
      [{ item: a, toLocation: g.location, quantity: 4, rate: 100000 }]
    );
    const sale = await x.sell(prices.length * 4 + 2);
    const lots = (await g.fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['lots'],
      filters: { referenceName: sale.name! },
    })) as { lots: string }[];
    t.ok(
      /StockMovement:/.test(JSON.stringify(lots)),
      `${label}: its goods too`
    );
    const back = await x.back(sale, 1);
    t.deepEqual(
      await returnsOfMixedSales(
        g.fyo,
        x.receipts.map((r) => r.name!),
        '2026-12-31'
      ),
      prices.length > 1 ? [back.name] : [],
      label
    );
  }
});

test('average cost: rather no return than a wrong one', async (t) => {
  const at = (time: string) => new Date(`2026-12-${time}`);
  type Step = (x: Awaited<ReturnType<typeof start>>) => Promise<unknown>;
  const receive =
    (time: string, location?: string): Step =>
    ({ g, a }) =>
      g.post('PurchaseReceipt', { party: 'NCC', date: at(time) }, [
        { item: a, location: location ?? g.location, quantity: 4, rate: 1e5 },
      ]);
  const sell =
    (time: string, quantity: number): Step =>
    ({ g, a }) =>
      g.post('Shipment', { party: 'KH', date: at(time) }, [
        { item: a, location: g.location, quantity, rate: 150000 },
      ]);
  const found: Step = ({ g, a }) =>
    g.post(
      'StockMovement',
      { movementType: 'MaterialReceipt', date: at('03T09:00:00') },
      [{ item: a, toLocation: g.location, quantity: 1, rate: 1e5 }]
    );
  /** All of the second goes back to the supplier: the first is left. */
  const sentBack: Step = async ({ g, a }) => {
    const [, last] = (await g.fyo.db.getAllRaw('PurchaseReceipt', {
      fields: ['name'],
      orderBy: 'date',
      order: 'asc',
    })) as { name: string }[];
    return g.post(
      'PurchaseReceipt',
      { party: 'NCC', date: at('03T09:00:00'), returnAgainst: last.name },
      [{ item: a, location: g.location, quantity: -4, rate: 1e5 }]
    );
  };
  const [one, two] = [receive('01T09:00:00'), receive('02T09:00:00')];
  const sale = sell('04T10:00:00', 2);
  const CASES: [string, boolean, Step[]][] = [
    ['two receipts at its place', true, [one, two, sale]],
    ['later the same day', false, [one, sale, receive('04T15:00:00')]],
    ['at another place', false, [one, receive('02T09:00:00', 'Kho 2'), sale]],
    ['sold out before', false, [one, sell('01T12:00:00', 4), two, sale]],
    ['others came in as well', false, [one, two, found, sale]],
    ['one went back before', false, [one, two, sentBack, sale]],
  ];
  for (const [label, has, steps] of CASES) {
    const x = await start(AVERAGE, []);
    const done: Any[] = [];
    for (const step of steps) done.push(await step(x));
    const sold = done[steps.indexOf(sale)] as Doc;
    const back = await x.back(sold, 1, '2026-12-05');
    const receipts = done
      .filter((d) => d.schemaName === 'PurchaseReceipt' && !d.returnAgainst)
      .map((d) => d.name as string);
    t.equal(receipts.length, 2);
    t.deepEqual(
      await returnsOfMixedSales(x.g.fyo, receipts, '2026-12-31'),
      has ? [back.name] : [],
      label
    );
  }
});

test('several receipts, prices, years; what stays as it was', async (t) => {
  const CASES: [string, Method, number, number][] = [
    // Three receipts, 10 sold, 5 back.
    ['1S23B', FIFO, 673000, 979000],
    ['12S3B', FIFO, 673000, 979000],
    ['123SB', FIFO, 666000, 986000],
    ['1S23B', AVERAGE, 692666, 959334],
    ['1S2B3', AVERAGE, 679666, 972334],
  ];
  for (const [order, method, cost, stock] of CASES) {
    const x = await start(method, [100000, 130000, 160000]);
    let sale: Doc | undefined;
    for (const c of order)
      if (c === 'S') sale = await x.sell(10);
      else if (c === 'B') await x.back(sale!, 5);
      else await x.bill(Number(c) - 1);
    t.deepEqual(await x.now(), [cost, stock, 0], `${method} ${order}`);
    t.deepEqual(await x.named(), [], 'Month end is quiet');
  }
  for (const order of ['1S2B', '2S1B']) {
    const x = await start(FIFO, [100000, 100000], 'VAT', [10, 10], [0, 130000]);
    await run(order, x);
    t.deepEqual(await x.now(), [440000, 506000, 0], `two prices: ${order}`);
    t.deepEqual(await x.named(), [], 'Month end is quiet');
  }
  for (const [method, cost] of [
    [FIFO, 480000],
    [AVERAGE, 497333],
  ] as [Method, number][]) {
    const x = await start(method, [100000, 130000]);
    await x.bill(0);
    const sale = await x.sell(6);
    await x.bill(1);
    await x.back(sale, 2, '2027-01-05');
    t.deepEqual(await x.now(), [cost, 1012000 - cost, 0], 'the next year');
    t.deepEqual(await x.named(), []);
  }
  // Moved before the sale: as before, and Month end names it.
  const x = await start(FIFO, [100000, 130000]);
  await x.bill(0);
  await x.g.move(x.a, '2026-12-04', 8);
  const sale = await x.g.ship(x.a, '2026-12-05', 6, 'Kho 2');
  await x.bill(1);
  await x.back(sale, 2, '2026-12-07', 'Kho 2');
  t.deepEqual(await x.now(), [514667, 497333, 0], 'moved');
  t.deepEqual(await x.named(), ['amounts']);
});

test('FIFO: goods that came back before, sold again: Month end says so', async (t) => {
  const x = await start(FIFO, [130000, 100000], 'VAT', [10, 8]);
  const first = await x.sell(5);
  await x.back(first, 3);
  await x.bill(1);
  const second = await x.sell(5);
  await x.back(second, 2);
  await x.back(second, 1);
  await x.bill(0);
  await x.sell(3);
  const [sold, stock, open] = await x.now();
  t.deepEqual([sold + stock, open], [1004000, 0]);
  t.deepEqual(await x.named(), ['twoAverages'], 'without an amount');
  await x.sell(1);
  t.deepEqual(await x.now(), [1004000, 0, 0], 'all sold');
});

test('corrected as issue 344 told accountants: not named again', async (t) => {
  // Out at its value in the books, in at the sale's cost with all its bills.
  for (const second of [100000, 130000]) {
    const own = share.ownPartsInSale;
    const x = await start(FIFO, [100000, second]);
    (share as Any).ownPartsInSale = () => Promise.resolve(null);
    try {
      await run('1S2B', x);
    } finally {
      (share as Any).ownPartsInSale = own;
    }
    t.deepEqual(await x.named(), ['amounts']);
    const move = (movementType: string, items: Any[]) =>
      x.g.post(
        'StockMovement',
        { movementType, date: day('2026-12-08') },
        items.map((i) => ({ item: x.a, account: x.g.acc('632'), ...i }))
      );
    await move('MaterialIssue', [
      { fromLocation: x.g.location, quantity: 4, rate: 100000 },
    ]);
    const its = second * 1.1;
    await move(
      'MaterialReceipt',
      [its, (440000 + 2 * its) / 6].map((rate) => ({
        toLocation: x.g.location,
        quantity: 2,
        rate,
      }))
    );
    const cost = second === 100000 ? 440000 : 484000;
    t.deepEqual(await x.now(), [cost, 440000 + second * 4.4 - cost, 0]);
    t.deepEqual(await x.named(), [], `the second at ${second}: quiet`);
  }
});

const [from, to] = (process.env.HISTORIES ?? '1-12').split('-').map(Number);
const PRICES = [100000, 100000, 130000];
for (const method of METHODS)
  for (const isTwoLines of [false, true])
    test(`${method}: random histories${
      isTwoLines ? ', two lines' : ''
    }: nothing left behind`, async (t) => {
      for (let seed = from; seed <= to; seed++) {
        let s = seed * 5381 + 3;
        const random = (n: number) => {
          s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
          return Math.floor((s / 2147483648) * n);
        };
        const n = 2 + random(2);
        const prices = Array.from({ length: n }, () => PRICES[random(3)]);
        const vats = prices.map(() => [10, 10, 8, 0][random(4)]);
        const seconds = isTwoLines ? prices.map(() => PRICES[random(3)]) : [];
        const x = await start(method, prices, 'VAT', vats, seconds);
        const bills = prices.map((_, i) => i);
        const sales: { doc: Doc; units: number }[] = [];
        const told = prices.map(
          (p, i) => `4@${p}${seconds[i] ? `/${seconds[i]}` : ''}+${vats[i]}`
        );
        let left = 4 * n;
        for (let i = 0; i < 9; i++) {
          const kind = random(5);
          if (kind < 2 && bills.length) {
            const [b] = bills.splice(random(bills.length), 1);
            await x.bill(b);
            told.push(`BILL${b + 1}`);
          } else if (kind === 2 && sales.some((y) => y.units)) {
            const open = sales.filter((y) => y.units);
            const sale = open[random(open.length)];
            const units = 1 + random(Math.min(3, sale.units));
            await x.back(sale.doc, units);
            sale.units -= units;
            left += units;
            told.push(`back${units}/${sales.indexOf(sale) + 1}`);
          } else if (left) {
            const units = 1 + random(Math.min(6, left));
            sales.push({ doc: await x.sell(units), units });
            left -= units;
            told.push(`sell${units}`);
          }
        }
        for (const b of bills) await x.bill(b);
        const all = prices.reduce(
          (a, p, i) => a + 2 * (p + (seconds[i] ?? p)) * (1 + vats[i] / 100),
          0
        );
        const label = `${seed}: ${told.join(' ')}`;
        const [sold, stock, open] = await x.now();
        t.deepEqual([sold + stock, open], [Math.round(all), 0], label);
        const worth = Math.round((await x.g.worth(x.a)) as number);
        t.ok(Math.abs(worth - stock) <= 1, `${label}: stock ${worth}/${stock}`);
        // A limit: units that came back before, at another price, sold again.
        const isAgain =
          new Set([...prices, ...seconds]).size > 1 &&
          /back.*sell.*back/.test(told.join(' '));
        const named = method === FIFO ? await x.named() : [];
        // Another, as before issue 344 (in 2 of 500): which units of a receipt
        // at two prices came back. The histories run each time have none.
        const isSplit =
          seed > 12 && seconds.some((price, i) => price !== prices[i]);
        t.ok(
          !named.length || isSplit || (isAgain && `${named}` === 'twoAverages'),
          `${label}: Month end is quiet (${named})`
        );
        if (left) await x.sell(left);
        t.deepEqual(
          await x.now(),
          [Math.round(all), 0, 0],
          `${label}: all sold`
        );
      }
    });

test('FIFO: what Month end names is what a new return posts otherwise', async (t) => {
  const own = share.ownPartsInSale;
  const post = async (seed: number, isBefore: boolean) => {
    let s = seed * 7919 + 11;
    const random = (n: number) => {
      s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
      return Math.floor((s / 2147483648) * n);
    };
    const prices = Array.from(
      { length: 2 + random(2) },
      () => PRICES[random(3)]
    );
    const vats = prices.map(() => [10, 10, 8, 0][random(4)]);
    const x = await start(FIFO, prices, 'VAT', vats);
    const bills = prices.map((_, i) => i);
    const told = [prices.map((p, i) => `${p}+${vats[i]}`).join('/')];
    const bill = async () => {
      const [b] = bills.splice(random(bills.length), 1);
      await x.bill(b);
      told.push(`BILL${b + 1}`);
    };
    if (random(3)) await bill();
    const units = 3 + random(4);
    const lots = new Set(
      prices.slice(0, Math.ceil(units / 4)).map((p, i) => `${p}+${vats[i]}`)
    );
    const sale = await x.sell(units);
    told.push(`sell${units}`);
    while (bills.length && random(4)) await bill();
    if (isBefore) (share as Any).ownPartsInSale = () => Promise.resolve(null);
    try {
      const back = 1 + random(units - 1);
      await x.back(sale, back);
      told.push(`back${back}`);
    } finally {
      (share as Any).ownPartsInSale = own;
    }
    while (bills.length) await bill();
    return {
      x,
      told: `${seed}: ${told.join(' ')}`,
      cost: (await x.now())[0],
      isOwnCost: lots.size > 1,
    };
  };
  let named = 0;
  for (let seed = from; seed <= to; seed++) {
    const right = await post(seed, false);
    t.deepEqual(await right.x.named(), [], `${right.told}: quiet`);
    const before = await post(seed, true);
    const off = before.cost - right.cost;
    const [w] = await wrongAmounts(before.x.g.fyo);
    if (!w) {
      // At the sale's cost with all its bills: right too, the issue's way.
      t.ok(Math.abs(off) <= 1 || before.isOwnCost, before.told);
      continue;
    }
    named++;
    const cost = w.cost.reduce((a, c) => a + c.amount.float, 0);
    t.ok(
      !w.cant && Math.abs(cost - off) <= 1,
      `${before.told}: ${w.cant ?? cost} is ${off}`
    );
  }
  t.ok(named, `${named} named`);
});

const lotOf = (receipt: Doc) => sourceOf('PurchaseReceipt', receipt.name!);

test('when all goods of a receipt are billed', async (t) => {
  const x = await start(FIFO, [100000, 130000]);
  const isBilled = async (i: number, when = Infinity) =>
    share.allBilled(
      await share.billedFrom(x.g.fyo, [x.receipts[i].name!]),
      [lotOf(x.receipts[i])],
      `${x.a}\u0000`,
      when
    );
  t.equal(await isBilled(0), false, 'no bill');
  await x.bill(0, 2);
  t.equal(await isBilled(0), false, 'half of them');
  const second = await x.bill(0, 2);
  t.equal(await isBilled(0), true, 'all of them');
  const stood = Date.now();
  await new Promise((r) => setTimeout(r, 20));
  await (await x.fresh(second)).cancel();
  t.equal(await isBilled(0), false, 'one was cancelled');
  t.equal(await isBilled(0, stood), true, 'it counts while it stood');
  await x.g.sendBack(x.receipts[1], x.a, x.next(), 1, 130000);
  const bill = await x.bill(1, 3);
  t.equal(await isBilled(1), true, 'one went back, three are billed');
  t.equal(await isBilled(0), false, 'each receipt for itself');
  await x.g.noteOf(bill, x.next(), { [x.a]: 1 });
  t.equal(await isBilled(1), true, 'a debit note leaves it billed');
  const half = await start(FIFO, [100000]);
  await half.g.noteOf(await half.bill(0, 2), half.next(), { [half.a]: 2 });
  t.equal(
    share.allBilled(
      await share.billedFrom(half.g.fyo, [half.receipts[0].name!]),
      [lotOf(half.receipts[0])],
      `${half.a}\u0000`,
      Infinity
    ),
    false,
    'half is billed: a debit note is no bill for the rest'
  );
});

test('a bill of free goods counts, until it is cancelled', async (t) => {
  const x = await start(FIFO, [0], 'VAT', [0]);
  const isBilled = async () =>
    share.allBilled(
      await share.billedFrom(x.g.fyo, [x.receipts[0].name!]),
      [lotOf(x.receipts[0])],
      `${x.a}\u0000`,
      Infinity
    );
  t.equal(await isBilled(), false, 'no bill');
  const bill = await x.bill(0);
  t.equal(await isBilled(), true, 'billed');
  await (await x.fresh(bill)).cancel();
  t.equal(await isBilled(), false, 'cancelled');
});

test("FIFO: a lot's own part, only when the same goods were taken again", async (t) => {
  const x = await start(FIFO, [100000, 130000]);
  await x.bill(0);
  const sale = await x.sell(6);
  await x.bill(1);
  const { fyo } = x.g;
  const [{ created }] = (await fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['created'],
    filters: { referenceName: sale.name! },
  })) as { created: string }[];
  const [one, two] = x.receipts.map(lotOf);
  const took = (
    source: string,
    quantity: number,
    value: number,
    price: number
  ) => ({
    source,
    placedBy: source,
    quantity,
    value: fyo.pesa(value),
    came: { quantity: 4, value: fyo.pesa(4 * price) },
  });
  const parts = async (its: Any[], value = 700000) => {
    const out = await share.ownPartsInSale(fyo, [
      {
        item: x.a,
        location: x.g.location,
        batch: '',
        value: fyo.pesa(value),
        created,
        lots: [
          { source: one, quantity: 4 },
          { source: two, quantity: 2 },
        ],
        took: its,
      },
    ]);
    return out && [...out.values()].map((m) => Math.round(m.float));
  };
  const same = [took(one, 4, 440000, 100000), took(two, 2, 260000, 130000)];
  t.deepEqual(await parts(same), [3333, -6667]);
  t.equal(await parts(same, 700001), null, 'worth something else');
  t.equal(
    await parts([took(one, 2, 180000, 100000), took(two, 4, 520000, 130000)]),
    null,
    'other quantities, worth the same'
  );
  t.equal(
    await parts([same[0], { ...same[1], placedBy: 'Shipment:SHPM-1' }]),
    null,
    'units that a customer had brought back'
  );
});

test('FIFO: one receipt at two prices, as dear on average as the other', async (t) => {
  const x = await start(FIFO, [100000, 90000], 'VAT', [10, 10], [0, 110000]);
  await run('1S2B', x);
  // 4 at 110,000 and 2 at 99,000; 2 back at 96,667 and their own 9,000 is
  // 211,333.33. Its three parts are rounded one by one: 206,667 at the sale's
  // cost, 18,000 billed since, 13,333 less for its own receipt: 211,334.
  t.deepEqual(await x.now(), [426666, 453334, 0]);
  t.deepEqual(await x.named(), []);
});

test('FIFO: units with unlike VAT come back together, some sold again', async (t) => {
  const x = await start(FIFO, undefined, 'VAT', [10, 0]);
  const sale = await x.sell(6);
  await x.bill(0);
  await x.bill(1);
  await x.back(sale, 3);
  t.deepEqual(await x.named(), []);
  for (const units of [2, 1, 1]) {
    await x.sell(units);
    t.deepEqual(await x.named(), [], `${units} sold: Month end is quiet`);
  }
});

test('FIFO: a sale of moved goods and others: as before', async (t) => {
  const own = share.ownPartsInSale;
  const post = async (isBilledFirst: boolean) => {
    const x = await start(FIFO, [100000]);
    if (isBilledFirst) await x.bill(0);
    await x.g.move(x.a, x.next(), 4);
    if (!isBilledFirst) await x.bill(0);
    const line = { item: x.a, quantity: 4, rate: 130000, location: 'Kho 2' };
    const other = await x.g.receive([line], x.next());
    const sale = await x.g.ship(x.a, x.next(), 6, 'Kho 2');
    await x.g.billOf(other, x.next(), { [x.a]: {} });
    await x.back(sale, 2, x.next(), 'Kho 2');
    return x.now();
  };
  for (const isBilledFirst of [true, false]) {
    const now = await post(isBilledFirst);
    (share as Any).ownPartsInSale = () => Promise.resolve(null);
    try {
      t.deepEqual(
        now,
        await post(isBilledFirst),
        `billed ${isBilledFirst ? 'before' : 'after'} they were moved`
      );
    } finally {
      (share as Any).ownPartsInSale = own;
    }
  }
});

test('FIFO: all billed before the sale, but back without their VAT', async (t) => {
  // The average of all is right then: 640,000 for 6. Month end says so.
  const x = await start(FIFO, undefined, 'VAT', [10, 0]);
  const own = share.ownPartsInSale;
  const key = `${keyOf(x.a, x.g.location, '')}\u0000${lotOf(x.receipts[1])}`;
  (share as Any).ownPartsInSale = () =>
    Promise.resolve(new Map([[key, x.g.fyo.pesa(-40000).div(6)]]));
  try {
    await run('12SB', x);
  } finally {
    (share as Any).ownPartsInSale = own;
  }
  t.deepEqual(await x.now(), [440000, 400000, 0], 'as it posted');
  const [w] = await wrongAmounts(x.g.fyo);
  t.deepEqual(
    [w?.cant, w?.cost.map((c) => Math.round(c.amount.float))],
    [null, [13333]],
    'with the amount'
  );
});

test('average cost: Month end names a return posted before issue 344', async (t) => {
  const { billedFrom } = share;
  for (const [order, second, cost] of [
    ['1S2B', 100000, 420000],
    ['S12B', 130000, 500000],
  ] as [string, number, number][]) {
    const x = await start(AVERAGE, [100000, second]);
    (share as Any).billedFrom = () => Promise.resolve(new Map());
    try {
      await run(order, x);
    } finally {
      (share as Any).billedFrom = billedFrom;
    }
    t.equal((await x.now())[0], cost, `${order}: as it posted`);
    t.deepEqual(await x.named(), ['twoAverages'], 'without an amount');
    await namesReturns(t, x, true, `average, ${order}`);
  }
});

test('close', closeAll);
