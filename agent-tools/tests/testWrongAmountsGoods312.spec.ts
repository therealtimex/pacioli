/**
 * Which goods the list of wrong amounts names (models/inventory/
 * wrongAmounts.ts), beside testWrongAmounts312: several receipts, batches,
 * goods moved or issued, prices that don't divide, a year from July. Each
 * history is one that this version still posts so: a sale or an issue dated
 * before a bill that was entered earlier.
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import { wrongAmountList } from '../wrongAmounts';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

const make = async (method: Any, group: Any = 'household') =>
  (await goods(method, group)) as Any;
const cost = (f: Any) => f.cost.map((c: Any) => [c.account, c.amount.float]);
const stock = (f: Any) =>
  f.stock.map((s: Any) => [s.location, s.units, s.booked.float, s.right.float]);

for (const method of METHODS) {
  test(`goods, ${method}: documents in the order of their days are never named`, async (t) => {
    const g = await make(method);
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 3, rate: 33333 }],
      '2026-12-01'
    );
    const r2 = await g.receive(
      [{ item: a, quantity: 7, rate: 47619 }],
      '2026-12-02'
    );
    await g.billOf(r, '2026-12-03', { [a]: {} });
    await g.billOf(r2, '2026-12-04', { [a]: {} });
    for (const [d, n] of [
      ['05', 2],
      ['06', 1],
      ['07', 3],
      ['08', 1],
    ] as const)
      await g.ship(a, `2026-12-${d}`, n);
    t.deepEqual(await wrongAmounts(g.fyo), [], 'nothing for a rounded đồng');
  });

  test(`goods, ${method}: an issue to 6422, and goods in two places`, async (t) => {
    const g = await make(method);
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    await g.billOf(r, '2026-12-14', { [a]: {} });
    await g.issue(a, '2026-12-06', 4);
    const [f, ...more] = await wrongAmounts(g.fyo);
    t.equal(more.length, 0);
    t.equal(f.cant, null);
    t.deepEqual(cost(f), [[g.acc('6422'), -40000]], "the issue's own account");
    t.deepEqual(stock(f), [[g.location, 6, 700000, 660000]]);
    await g.move(a, '2026-12-20', 3);
    const [after] = await wrongAmounts(g.fyo);
    t.equal(after.cant, null);
    t.equal(
      stock(after).reduce((x: number, s: Any) => x + s[2] - s[3], 0),
      40000,
      'the same amount, wherever the goods are'
    );
    t.deepEqual(cost(after), cost(f));
  });

  test(`goods, ${method}: another item beside it isn't named`, async (t) => {
    const g = await make(method);
    const [a, b] = [await g.item(), await g.item()];
    const r = await g.receive(
      [
        { item: a, quantity: 10, rate: 100000 },
        { item: b, quantity: 10, rate: 100000 },
      ],
      '2026-12-01'
    );
    await g.billOf(r, '2026-12-14', { [a]: {}, [b]: {} });
    await g.ship(a, '2026-12-06', 4);
    await g.ship(b, '2026-12-20', 4);
    const found = await wrongAmounts(g.fyo);
    t.deepEqual(
      found.flatMap((f) => f.stock.map((s) => s.item)),
      [a]
    );
  });
}

/** Two receipts at one price; the first one's bill counts a late sale out. */
async function twoReceipts() {
  const g = await make('FIFO');
  const a = await g.item();
  const line = [{ item: a, quantity: 10, rate: 100000 }];
  const r = await g.receive(line, '2026-12-01');
  const other = await g.receive(line, '2026-12-02');
  await g.billOf(other, '2026-12-03', { [a]: {} });
  await g.billOf(r, '2026-12-14', { [a]: {} });
  await g.ship(a, '2026-12-06', 4);
  return { g, a, receipts: [r.name, other.name].sort() };
}

test('goods, FIFO: two receipts in one place are one line, until the books are right', async (t) => {
  const { g, a, receipts } = await twoReceipts();
  const [f, ...more] = await wrongAmounts(g.fyo);
  t.equal(more.length, 0);
  t.deepEqual(f.receipts, receipts);
  t.deepEqual(cost(f), [[g.acc('632'), -40000]]);
  t.deepEqual(
    stock(f),
    [[g.location, 16, 1800000, 1760000]],
    'all that is there: the 40,000 can go out with either'
  );
  await g.ship(a, '2026-12-28', 6);
  t.deepEqual(stock((await wrongAmounts(g.fyo))[0]), [
    [g.location, 10, 1140000, 1100000],
  ]);
  await g.ship(a, '2026-12-29', 10);
  t.deepEqual(await wrongAmounts(g.fyo), [], 'all sold for 2,200,000: right');
});

test('goods, FIFO: two receipts, corrected as the page says', async (t) => {
  const { g, a } = await twoReceipts();
  const [{ units, booked, right }] = (await wrongAmounts(g.fyo))[0].stock;
  const move = async (movementType: string, place: string, value: Any) => {
    const d = await g.post(
      'StockMovement',
      { movementType, date: day('2026-12-28') },
      [
        {
          item: a,
          [place]: g.location,
          quantity: units,
          rate: value.float / units,
          account: g.acc('632'),
        },
      ]
    );
    return (await g.gl(d))['632'];
  };
  t.equal(
    await move('MaterialIssue', 'fromLocation', booked),
    booked.float,
    'they go out at what the page says they are worth'
  );
  await move('MaterialReceipt', 'toLocation', right);
  t.deepEqual(await wrongAmounts(g.fyo), []);
  const sold = await g.ship(a, '2026-12-30', 16);
  t.equal((await g.gl(sold))['632'], 1760000);
  t.deepEqual(await wrongAmounts(g.fyo), []);
});

test('goods, FIFO: two prices, corrected by lot as the page says', async (t) => {
  const g = await make('FIFO');
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  const other = await g.receive(
    [{ item: a, quantity: 10, rate: 120000 }],
    '2026-12-02'
  );
  await g.billOf(other, '2026-12-03', { [a]: {} });
  await g.billOf(r, '2026-12-14', { [a]: {} });
  await g.ship(a, '2026-12-06', 4);
  const list = (await wrongAmountList(g.fyo, '2026-12-31'))!;
  const [s] = list.lines[0].stock;
  t.deepEqual([s.units, s.booked, s.right], [16, '2020000.00', '1980000.00']);
  t.deepEqual(s.lots, [
    { units: 6, right: '660000.00' },
    { units: 10, right: '1320000.00' },
  ]);
  t.ok(
    list.lines[0].words.en.includes(
      'the oldest first: 6 worth 660,000 đồng, 10 worth 1,320,000 đồng.'
    ),
    list.lines[0].words.en
  );
  t.ok(/on lines of their own/.test(list.advice!.en));
  const account = g.acc('632');
  const move = (movementType: string, rows: Any[]) =>
    g.post('StockMovement', { movementType, date: day('2026-12-28') }, rows);
  await move('MaterialIssue', [
    { item: a, fromLocation: g.location, quantity: 16, rate: 126250, account },
  ]);
  await move(
    'MaterialReceipt',
    s.lots!.map((l) => ({
      item: a,
      toLocation: g.location,
      quantity: l.units,
      rate: Number(l.right) / l.units,
      account,
    }))
  );
  t.deepEqual(await wrongAmounts(g.fyo), []);
  const sold = await g.ship(a, '2026-12-30', 6);
  t.equal((await g.gl(sold))['632'], 660000, 'the oldest, at 110,000');
  t.equal(await g.worth(a), 1320000);
  t.deepEqual(await wrongAmounts(g.fyo), []);
});

for (const method of METHODS)
  test(`goods, ${method}: moved together before their bills, in either order`, async (t) => {
    for (const [line, off] of [
      [{}, 100000],
      [{ tax: null, itemDiscountPercent: 10 }, -100000],
    ] as const)
      for (const order of [
        [0, 1],
        [1, 0],
      ]) {
        const g = await goods(method);
        const a = await g.item();
        const ten = [{ item: a, quantity: 10, rate: 100000 }];
        const both = [
          await g.receive(ten, '2026-12-01'),
          await g.receive(ten, '2026-12-02'),
        ];
        await g.move(a, '2026-12-03', 20);
        await g.ship(a, '2026-12-04', 10, 'Kho 2');
        for (const i of order)
          await g.billOf(both[i], '2026-12-05', { [a]: line });
        const { 632: cost } = await g.balances('632');
        t.equal(cost, 1000000 + 2 * off, 'both count as sold first');
        const [f] = await wrongAmounts(g.fyo);
        t.equal(f.cost[0].amount.float, off, 'and it is named, with how much');
        await g.ship(a, '2026-12-06', 10, 'Kho 2');
        const { 632: all } = await g.balances('632');
        t.equal(all, 2000000 + 2 * off, 'right once all are sold');
      }
  });

test('goods, FIFO: goods without a bill in the same place are counted with them', async (t) => {
  const g = await make('FIFO');
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  await g.receive([{ item: a, quantity: 5, rate: 120000 }], '2026-12-02');
  await g.billOf(r, '2026-12-14', { [a]: {} });
  await g.ship(a, '2026-12-06', 4);
  const [f] = await wrongAmounts(g.fyo);
  t.deepEqual(f.receipts, [r.name]);
  t.deepEqual(stock(f), [[g.location, 11, 1300000, 1260000]]);
});

test('goods, FIFO: a return from a sale of two receipts, all at one cost', async (t) => {
  const g = await make('FIFO');
  const a = await g.item();
  const line = [{ item: a, quantity: 4, rate: 100000 }];
  const r = await g.receive(line, '2026-12-01');
  const r2 = await g.receive(line, '2026-12-04');
  const sale = await g.ship(a, '2026-12-11', 6);
  await g.post(
    'Shipment',
    { party: 'KH', date: day('2026-12-15'), returnAgainst: sale.name },
    [{ item: a, location: g.location, quantity: -2, rate: 150000 }]
  );
  await g.billOf(r, '2026-12-08', { [a]: {} });
  await g.billOf(r2, '2026-12-12', { [a]: {} });
  t.equal(await g.worth(a), 440000, '4 left at 110,000');
  t.deepEqual(await wrongAmounts(g.fyo), []);
  const b = await g.item();
  const late = await g.receive(
    [{ item: b, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  await g.billOf(late, '2026-12-14', { [b]: {} });
  await g.ship(b, '2026-12-06', 4);
  const { lines, advice } = (await wrongAmountList(g.fyo, '2026-12-31'))!;
  t.deepEqual(lines[0].receipts, [late.name]);
  t.equal(lines[0].stock[0].lots, undefined, 'all at one cost');
  t.notOk(/on lines of their own/.test(advice!.en));
  t.ok(/goods a customer sent back can have two right values/.test(advice!.en));
});

test('goods, average cost: a bill wholly on 632, of goods issued to 6422', async (t) => {
  const g = await make('MovingAverage');
  const a = await g.item();
  const line = [{ item: a, quantity: 5, rate: 100000 }];
  await g.receive(line, '2026-12-01');
  const r = await g.receive(line, '2026-12-02');
  await g.issue(a, '2026-12-20', 5);
  await g.issue(a, '2026-12-10', 5);
  await g.billOf(r, '2026-12-03', { [a]: {} });
  const [f, ...more] = await wrongAmounts(g.fyo);
  t.equal(more.length, 0);
  t.deepEqual(cost(f).sort(), [
    [g.acc('632'), 50000],
    [g.acc('6422'), -50000],
  ]);
});

test('goods: the value counts a part of another year, and the page says so', async (t) => {
  const g = await make('FIFO');
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 6, rate: 100000 }],
    '2026-12-23'
  );
  const b = await g.billOf(r, '2026-12-24', { [a]: {} });
  await g.ship(a, '2027-01-06', 5);
  const note = await g.noteOf(b, '2026-12-25', { [a]: 3 });
  const words = async (d: string) =>
    (await wrongAmountList(g.fyo, d))?.lines[0].words.en ?? '';
  const december = await words('2026-12-31');
  t.ok(/worth 640,000 đồng in the books/.test(december), december);
  t.ok(
    december.includes(
      `These amounts count the entries that move part of ${note.name} to another year`
    ),
    'the ledger has 660,000 until they are posted'
  );
  const january = await words('2027-01-31');
  t.ok(/In 2027, .* is 20,000 đồng too low/.test(january), january);
  t.ok(/These amounts count/.test(january), 'the cost counts it too');
});

test('goods: a company that deducts VAT has nothing to check', async (t) => {
  for (const method of METHODS) {
    const g = await make(method, 'tt133');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    const bill = await g.billOf(r, '2026-12-14', { [a]: {} });
    t.ok((await g.gl(bill))['1331'], 'the VAT is deducted');
    await g.ship(a, '2026-12-06', 4);
    await g.sendBack(r, a, '2026-12-07', 2);
    t.deepEqual(await wrongAmounts(g.fyo), []);
  }
});

test('goods, average cost: right books of two receipts, and those that are not', async (t) => {
  const g = await make('MovingAverage');
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  const other = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-03'
  );
  await g.ship(a, '2026-12-20', 4);
  await g.billOf(r, '2026-12-22', { [a]: {} });
  await g.billOf(other, '2026-12-05', { [a]: {} });
  t.deepEqual(
    await wrongAmounts(g.fyo),
    [],
    'every unit costs 110,000: right by the true average (issue 305)'
  );
  await g.ship(a, '2026-12-12', 3);
  const [f] = await wrongAmounts(g.fyo);
  t.equal(f.cant, 'twoAverages', 'no amount where the two averages differ');
  t.deepEqual(f.receipts, [r.name, other.name].sort());
  t.deepEqual([f.cost, f.stock, f.open], [[], [], []]);
  t.deepEqual(f.years, ['2026-01-01']);
  t.ok(f.left);
});

test('goods: a line Pacioli can’t check ends with its goods and its year', async (t) => {
  const g = await make('MovingAverage');
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  const other = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-03'
  );
  await g.ship(a, '2026-12-20', 4);
  await g.billOf(r, '2026-12-22', { [a]: {} });
  await g.billOf(other, '2026-12-05', { [a]: {} });
  await g.ship(a, '2026-12-12', 3);
  const at = async (d: string, options = {}) =>
    (await wrongAmountList(g.fyo, d, options))?.lines.map((l) => l.state) ?? [];
  t.deepEqual(await at('2026-12-31'), ['amountUnknown']);
  t.deepEqual(await at('2027-12-31'), ['amountUnknown'], 'goods are left');
  t.deepEqual(await at('2027-12-31', { costOnly: true }), []);
  await g.ship(a, '2027-02-01', 13);
  t.deepEqual(await at('2028-12-31'), [], 'all gone in 2027');
});

test('goods: a year from July, and its filing', async (t) => {
  const g = await make('FIFO', 2);
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  await g.billOf(r, '2026-12-14', { [a]: {} });
  await g.ship(a, '2026-12-06', 4);
  const file = (year: string, filedOn: string): Promise<Doc> =>
    g.fyo.doc
      .getNewDoc('AnnualFiling', {
        year,
        filing: 'citFinalization',
        filedOn: day(filedOn),
        approverId: 'owner',
        reason: 'filed',
        actionId: `filing-${year}`,
      })
      .sync();
  const [f] = await wrongAmounts(g.fyo);
  t.deepEqual(
    f.cost.map((c) => c.yearStart),
    ['2026-07-01']
  );
  await file('2026', '2026-09-20');
  const before = await wrongAmountList(g.fyo, '2026-12-31');
  t.equal(before!.lines[0].cost.length, 1);
  t.ok(/In the year from 01\/07\/2026/.test(before!.lines[0].words.en));
  t.ok(
    /If a return for the year from 01\/07\/2026 is filed/.test(
      before!.advice!.en
    ),
    "the filing of 2025/26 isn't this year's"
  );
  await file('2027', '2027-09-20');
  const after = await wrongAmountList(g.fyo, '2027-06-30');
  t.ok(/recorded as filed on 20\/09\/2027/.test(after!.advice!.en));
});

/** One unit in at 0 and out again on one day, as the page says. */
async function oneUnit(g: Any, item: string, account: string, row = {}) {
  const at = { item, quantity: 1, rate: 0, account, ...row };
  const date = day('2026-12-28');
  const move = (movementType: string, place: Any) =>
    g.post('StockMovement', { movementType, date }, [{ ...at, ...place }]);
  await move('MaterialReceipt', { toLocation: g.location });
  await move('MaterialIssue', { fromLocation: g.location });
}

for (const method of METHODS)
  test(`goods, ${method}: none are left, corrected as the page says`, async (t) => {
    for (const kind of ['sold', 'issued', 'serial']) {
      const g = await make(method);
      let a = await g.item();
      if (kind === 'serial') {
        await g.fyo.singles.InventorySettings.setAndSync({
          enableSerialNumber: true,
        });
        a = 'Máy';
        const item = g.fyo.doc.getNewDoc('Item', {
          name: a,
          rate: 100000,
          for: 'Both',
          trackItem: true,
          incomeAccount: g.acc('5111'),
          hasSerialNumber: true,
        });
        await item.sync();
      }
      const row = {
        item: a,
        location: g.location,
        quantity: 4,
        ...(kind === 'serial' ? { serialNumber: 'S1\nS2\nS3\nS4' } : {}),
      };
      const post = (schemaName: string, party: string, d: string) =>
        g.post(schemaName, { party, date: day(d) }, [{ ...row, rate: 100000 }]);
      const r = await post('PurchaseReceipt', 'NCC', '2026-12-02');
      await g.billOf(r, '2026-12-14', { [a]: {} });
      if (kind === 'issued') await g.issue(a, '2026-12-06', 4);
      else await post('Shipment', 'KH', '2026-12-06');
      const to = g.acc(kind === 'issued' ? '6422' : '632');
      const { lines, advice } = (await wrongAmountList(g.fyo, '2026-12-31'))!;
      t.deepEqual(
        lines[0].stock.map((s) => [s.units, Number(s.booked), Number(s.right)]),
        [[0, 40000, 0]],
        kind
      );
      t.deepEqual(
        lines[0].cost.map((c) => [c.account, Number(c.amount)]),
        [[to, -40000]]
      );
      t.ok(/one unit comes in at 0/.test(advice!.en));
      t.notOk(/share the units/.test(advice!.en), 'one account');
      t.notOk(/the goods go out and in/.test(advice!.en), 'there are none');
      const isSerial = kind === 'serial';
      await oneUnit(g, a, to, isSerial ? { serialNumber: 'S5' } : {});
      t.equal(await wrongAmountList(g.fyo, '2026-12-31'), null);
      t.equal(await g.worth(a), 0);
      await g.ties(t, kind);
    }
  });

for (const method of METHODS)
  test(`goods, ${method}: none are left, and two accounts share the amount`, async (t) => {
    for (const way of ['the bill again', 'units at 0']) {
      const g = await make(method);
      const a = await g.item();
      const r = await g.receive(
        [{ item: a, quantity: 4, rate: 100000 }],
        '2026-12-02'
      );
      const bill = await g.billOf(r, '2026-12-14', { [a]: {} });
      await g.ship(a, '2026-12-06', 3);
      await g.issue(a, '2026-12-07', 1);
      const { lines, advice } = (await wrongAmountList(g.fyo, '2026-12-31'))!;
      t.deepEqual(
        lines[0].cost.map((c) => [c.account, Number(c.amount)]).sort(),
        [
          [g.acc('632'), -30000],
          [g.acc('6422'), -10000],
        ]
      );
      t.ok(/share the units in the proportion/.test(advice!.en));
      if (way === 'units at 0') {
        const move = (movementType: string, quantity: number, code: string) =>
          g.post('StockMovement', { movementType, date: day('2026-12-28') }, [
            {
              item: a,
              quantity,
              rate: 0,
              account: g.acc(code),
              [movementType === 'MaterialIssue'
                ? 'fromLocation'
                : 'toLocation']: g.location,
            },
          ]);
        await move('MaterialReceipt', 4, '632');
        await move('MaterialIssue', 3, '632');
        await move('MaterialIssue', 1, '6422');
      } else {
        const its = await g.fyo.doc.getDoc('PurchaseInvoice', bill.name, {
          skipDocumentCache: true,
        });
        await its.cancel();
        const again = await g.fyo.doc.getDoc('PurchaseReceipt', r.name, {
          skipDocumentCache: true,
        });
        await g.billOf(again, '2026-12-14', { [a]: {} });
      }
      t.equal(await g.worth(a), 0, way);
      t.equal(await wrongAmountList(g.fyo, '2026-12-31'), null);
      await g.ties(t, way);
    }
  });

test('goods: none were left, and more have come in since', async (t) => {
  const g = await make('FIFO');
  const a = await g.item();
  const line = [{ item: a, quantity: 4, rate: 100000 }];
  const r = await g.receive(line, '2026-12-02');
  await g.billOf(r, '2026-12-14', { [a]: {} });
  await g.ship(a, '2026-12-06', 4);
  await g.receive(line, '2027-01-05');
  const { advice } = (await wrongAmountList(g.fyo, '2026-12-31'))!;
  t.ok(/the goods go out and in/.test(advice!.en));
  t.notOk(/one unit comes in at 0/.test(advice!.en));
});

test('goods, FIFO: goods without a bill take the amount out', async (t) => {
  for (const way of ['sale', 'move']) {
    const g = await make('FIFO');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 4, rate: 100000 }],
      '2026-12-01'
    );
    await g.receive([{ item: a, quantity: 5, rate: 90000 }], '2026-12-02');
    await g.billOf(r, '2026-12-14', { [a]: {} });
    await g.ship(a, '2026-12-06', 4);
    t.deepEqual(stock((await wrongAmounts(g.fyo))[0]), [
      [g.location, 5, 490000, 450000],
    ]);
    if (way === 'move') {
      await g.move(a, '2026-12-20', 5);
      const [f] = await wrongAmounts(g.fyo);
      t.equal(f.cant, null);
      t.deepEqual(stock(f), [['Kho 2', 5, 490000, 450000]], 'it went along');
    }
    await g.ship(a, '2026-12-21', 5, way === 'move' ? 'Kho 2' : g.location);
    t.deepEqual(await wrongAmounts(g.fyo), [], `${way}: 890,000 for all 9`);
  }
});

test('goods, FIFO: another amount than what was left behind isn’t explained', async (t) => {
  const g = await make('FIFO');
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 4, rate: 100000 }],
    '2026-12-01'
  );
  await g.receive([{ item: a, quantity: 5, rate: 90000 }], '2026-12-02');
  await g.billOf(r, '2026-12-14', { [a]: {} });
  await g.ship(a, '2026-12-06', 4);
  const last = await g.ship(a, '2026-12-20', 5);
  const [row] = (await g.fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['name'],
    filters: { referenceName: last.name },
  })) as Any[];
  const set = (value: number) =>
    g.fyo.db.update('StockLedgerEntry', {
      name: row.name,
      value: g.fyo.pesa(value).store,
    });
  // As if it had left with 50,000 more than its own, and only 40,000 were left.
  await set(-500000);
  const [f] = await wrongAmounts(g.fyo);
  await set(-490000);
  t.equal(f?.cant, 'unclear');
  t.deepEqual(await wrongAmounts(g.fyo), []);
});

test('goods, FIFO: serial numbers of two receipts in one sale', async (t) => {
  const g = await make('FIFO');
  await g.fyo.singles.InventorySettings.setAndSync({
    enableSerialNumber: true,
  });
  const a = 'Máy';
  const item = g.fyo.doc.getNewDoc('Item', {
    name: a,
    rate: 100000,
    for: 'Both',
    trackItem: true,
    incomeAccount: g.acc('5111'),
    hasSerialNumber: true,
  });
  await item.sync();
  const post = (schemaName: string, d: string, rate: number, sn: string[]) =>
    g.post(
      schemaName,
      { party: schemaName === 'Shipment' ? 'KH' : 'NCC', date: day(d) },
      [
        {
          item: a,
          location: g.location,
          quantity: sn.length,
          rate,
          serialNumber: sn.join('\n'),
        },
      ]
    );
  await post('PurchaseReceipt', '2026-12-01', 90000, ['S1', 'S2']);
  const r = await post('PurchaseReceipt', '2026-12-02', 100000, ['S3', 'S4']);
  await g.billOf(r, '2026-12-03', { [a]: {} });
  const sale = await post('Shipment', '2026-12-06', 150000, ['S1', 'S2', 'S3']);
  t.equal((await g.gl(sale))['632'], 290000, 'each row at 96,667');
  t.deepEqual(await wrongAmounts(g.fyo), []);
});

test('goods: a discount alone, of a company that deducts VAT', async (t) => {
  const g = await make('MovingAverage', 'tt133');
  const a = await g.item();
  const line = [{ item: a, quantity: 5, rate: 100000 }];
  await g.receive(line, '2026-12-01');
  const r = await g.receive(line, '2026-12-02');
  await g.issue(a, '2026-12-20', 5);
  await g.issue(a, '2026-12-10', 5);
  const bill = await g.billOf(r, '2026-12-03', {
    [a]: { itemDiscountPercent: 10 },
  });
  t.notEqual(bill.vatPostedTo, 'Cost');
  t.equal(bill.discountPostedTo, 'Goods');
  const [f] = await wrongAmounts(g.fyo);
  t.deepEqual(f?.receipts, [r.name]);
  t.deepEqual(cost(f).sort(), [
    [g.acc('632'), -50000],
    [g.acc('6422'), 50000],
  ]);
});

test('goods: amounts that don’t add up are never given', async (t) => {
  const g = await make('FIFO');
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  const bill = await g.billOf(r, '2026-12-03', { [a]: {} });
  t.deepEqual(await wrongAmounts(g.fyo), []);
  // The stock's entry of the bill isn't what the ledger has.
  const [row] = (await g.fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['name'],
    filters: { referenceName: bill.name },
  })) as Any[];
  const set = (value: number) =>
    g.fyo.db.update('StockLedgerEntry', {
      name: row.name,
      value: g.fyo.pesa(value).store,
    });
  await set(90000);
  const [f] = await wrongAmounts(g.fyo);
  await set(100000);
  t.equal(f?.cant, 'unclear');
});

test('goods, FIFO: the last lot takes what rounding leaves', async (t) => {
  const g = await make('FIFO');
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 3, rate: 33333 }],
    '2026-12-01'
  );
  const r2 = await g.receive(
    [{ item: a, quantity: 3, rate: 43333 }],
    '2026-12-02'
  );
  await g.move(a, '2026-12-03', 4);
  await g.billOf(r, '2026-12-14', { [a]: {} });
  await g.billOf(r2, '2026-12-05', { [a]: {} });
  await g.ship(a, '2026-12-06', 2, 'Kho 2');
  const [f] = await wrongAmounts(g.fyo);
  const at = f.stock.find((s) => s.location === 'Kho 2')!;
  t.deepEqual(
    at.lots.map((l) => [l.units, l.right.float]),
    [
      [1, 36666],
      [1, 47667],
    ],
    '36,666.33 and 47,666.33 are 84,333'
  );
});

test('goods, FIFO: right goods beside wrong ones aren’t named with them', async (t) => {
  // Only the cost and 3389 are wrong, not the stock.
  const g = await make('FIFO');
  const a = await g.item();
  const line = [{ item: a, quantity: 10, rate: 100000 }];
  const r = await g.receive(line, '2026-12-01');
  await g.billOf(r, '2026-12-14', { [a]: {} });
  await g.sendBack(r, a, '2026-12-06', 4);
  await g.ship(a, '2026-12-20', 6);
  const [alone] = await wrongAmounts(g.fyo);
  t.deepEqual(alone.stock, [], 'the stock is right');
  const other = await g.receive(line, '2026-12-21');
  await g.billOf(other, '2026-12-22', { [a]: {} });
  const [f, ...more] = await wrongAmounts(g.fyo);
  t.equal(more.length, 0);
  t.deepEqual(f.receipts, [r.name]);
});

test('goods, FIFO: right goods beside some Pacioli can’t check', async (t) => {
  const g = await make('FIFO');
  const a = await g.item();
  const r = await g.receive(
    [
      { item: a, quantity: 5, rate: 100000 },
      { item: a, quantity: 5, rate: 120000 },
    ],
    '2026-12-01'
  );
  await g.billOf(r, '2026-12-14', { [a]: {} });
  await g.ship(a, '2026-12-06', 2);
  await g.sendBack(r, a, '2026-12-16', 2);
  const other = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-17'
  );
  await g.billOf(other, '2026-12-18', { [a]: {} });
  const found = await wrongAmounts(g.fyo);
  t.deepEqual(
    found.map((f) => [f.receipts, Boolean(f.cant)]),
    [[[r.name], true]]
  );
});

test('goods: a return of a sale of one receipt needs no sentence', async (t) => {
  const g = await make('FIFO');
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  await g.billOf(r, '2026-12-14', { [a]: {} });
  await g.ship(a, '2026-12-06', 4);
  const sale = await g.ship(a, '2026-12-20', 3);
  await g.post(
    'Shipment',
    { party: 'KH', date: day('2026-12-21'), returnAgainst: sale.name },
    [{ item: a, location: g.location, quantity: -1, rate: 150000 }]
  );
  const { advice } = (await wrongAmountList(g.fyo, '2026-12-31'))!;
  t.notOk(/a customer sent back/.test(advice!.en));
});

test('goods: a later year doesn’t say that it counts the entries', async (t) => {
  const g = await make('FIFO');
  const [a, c] = [await g.item(), await g.item()];
  const r = await g.receive(
    [
      { item: a, quantity: 6, rate: 100000 },
      { item: c, quantity: 4, rate: 100000 },
    ],
    '2026-12-22'
  );
  const b = await g.billOf(r, '2026-12-24', { [a]: {}, [c]: {} });
  // This one's stock stays wrong in every year.
  await g.ship(c, '2026-12-23', 1);
  await g.ship(a, '2027-01-06', 5);
  await g.noteOf(b, '2026-12-25', { [a]: 3 });
  const words = async (d: string) =>
    (await wrongAmountList(g.fyo, d))?.lines[0].words.en ?? '';
  t.ok(/These amounts count/.test(await words('2027-12-31')));
  const y28 = await words('2028-12-31');
  t.ok(/left on 31\/12\/2028/.test(y28), 'the stock is still wrong');
  t.notOk(/These amounts count/.test(y28));
});

test('goods: only in Vietnam’s books, with nothing to read: null', async (t) => {
  const g = await make('FIFO');
  t.equal(await wrongAmountList(g.fyo, '2026-12-31'), null);
});

test('close', closeAll);
