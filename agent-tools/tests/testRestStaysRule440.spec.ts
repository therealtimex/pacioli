/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issues 440 and 443: which goods returns the notice counts for a sale, until
 * when Month end names them, and which left the stock a value outside its
 * prices. Amounts in thousands.
 */
import { restsThatStay } from 'models/inventory/restStays';
import { worthsOutside } from 'models/inventory/worthOutside';
import test from 'tape';
import { invokeAgentTool } from '../invoke';
import { withRestStays } from '../restStays';
import { Any, P, S } from './averageRest404';
import { closeAll } from './vatCompany287';
import { day, goods } from './vatGoods287';

const TWO = 'Kho 2';
const K = 1000;

async function trade(kind: 'tt133' | 'household' = 'tt133') {
  const g = await goods('MovingAverage', kind);
  const { fyo, location } = g;
  type Line = [string, number, number?];
  const post = async (
    type: string,
    date: string,
    lines: Line[],
    { of, at = location }: { of?: string; at?: string } = {}
  ) =>
    (
      await g.post(
        type,
        {
          party: type === S ? 'KH' : 'NCC',
          date: day(date),
          ...(of ? { returnAgainst: of } : {}),
        },
        lines.map(([item, quantity, rate = 200]) => ({
          item,
          location: at,
          quantity: of ? -quantity : quantity,
          rate: rate * K,
        }))
      )
    ).name!;
  const stays = async (o: Parameters<typeof restsThatStay>[1] = {}) =>
    (await restsThatStay(fyo, o)).map((r) => ({
      ...r,
      most: r.most.float / K,
    }));
  const monthEnd = async (toDate = '2026-11-30') =>
    (
      await invokeAgentTool(fyo, 'get_period_close_check', {
        fromDate: '2026-11-01',
        toDate,
      })
    ).result as Any;
  const open = async (date: string, row: Any) =>
    g.post(
      'StockMovement',
      { movementType: 'MaterialReceipt', date: day(date) },
      [row]
    );
  const moveBack = async (item: string, date: string, quantity: number) =>
    g.post(
      'StockMovement',
      { movementType: 'MaterialTransfer', date: day(date) },
      [{ item, fromLocation: TWO, toLocation: location, quantity, rate: 1 }]
    );
  return { ...g, post, stays, monthEnd, open, moveBack };
}
/** 10 at 100 and 10 at 120, on two receipts. */
async function two(at?: string) {
  const c = await trade();
  const item = await c.item();
  const cheap = await c.post(P, '2026-11-01', [[item, 10, 100]], { at });
  const dear = await c.post(P, '2026-11-02', [[item, 10, 120]], { at });
  return { ...c, item, another: c.item, cheap, dear };
}

test('a sale entered after the goods return, dated before it', async (t) => {
  const c = await two();
  const { item, dear } = c;
  const there = await c.post(S, '2026-11-05', [[item, 15]]);
  await c.post(P, '2026-11-10', [[item, 5, 120]], { of: dear });
  // At the average, or the entries after it wouldn't add up any more.
  await c.post(P, '2026-11-06', [[item, 3, 110]]);
  const after = await c.post(S, '2026-11-06', [[item, 3]]);
  t.equal((await c.stays({ sale: there })).length, 1);
  t.deepEqual(await c.stays({ sale: after }), []);
  t.end();
});

test('another storage place', async (t) => {
  for (const isMoved of [false, true]) {
    const c = await two();
    const { item } = c;
    // All leave the first place: sold, or some of them moved to the other.
    const sale = await c.post(S, '2026-11-05', [[item, isMoved ? 14 : 20]]);
    if (isMoved) await c.move(item, '2026-11-06', 6);
    await c.post(P, '2026-11-07', [[item, 10, 100]], { at: TWO });
    const dear = await c.post(P, '2026-11-07', [[item, 10, 200]], { at: TWO });
    const lines: [string, number][] = [[item, isMoved ? 21 : 15]];
    await c.post(S, '2026-11-08', lines, { at: TWO });
    await c.post(P, '2026-11-10', [[item, 5, 200]], { of: dear, at: TWO });
    t.equal(
      (await c.stays({ sale })).length,
      isMoved ? 1 : 0,
      isMoved ? 'moved between them: it can be either' : 'nothing moved'
    );
  }
  t.end();
});

test('both kinds of goods returns: the larger side', async (t) => {
  const c = await two();
  const { item, dear } = c;
  const sale = await c.post(S, '2026-11-05', [[item, 15]]);
  await c.post(P, '2026-11-06', [[item, 5, 120]], { of: dear });
  const next = await c.post(P, '2026-11-07', [[item, 10, 100]]);
  await c.post(P, '2026-11-07', [[item, 10, 200]]);
  await c.post(S, '2026-11-08', [[item, 10]]);
  await c.post(P, '2026-11-09', [[item, 10, 100]], { of: next });
  const sides = (
    (await c.fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['value'],
      filters: { item, quantity: ['in', [0]] },
    })) as Any[]
  ).map((r) => Number(r.value) / K);
  t.ok(sides.some((v) => v > 0) && sides.some((v) => v < 0), String(sides));
  const [r] = await c.stays({ sale });
  t.equal(r.way, 'either');
  t.equal(r.most, Math.max(...sides.map(Math.abs)));
  t.end();
});

test('Month end: goods back before the goods return don’t count', async (t) => {
  const c = await two();
  const { item, dear } = c;
  const sale = await c.post(S, '2026-11-05', [[item, 15]]);
  const lines: [string, number][] = [[item, 5]];
  await c.post(S, '2026-11-06', lines, { of: sale });
  await c.post(P, '2026-11-10', [[item, 9, 120]], { of: dear });
  t.deepEqual(await c.stays(), [], 'they were back already');
  await c.post(S, '2026-11-11', lines, { of: sale });
  t.equal((await c.stays()).length, 1, 'these come after it');
  t.end();
});

test('beside an approval: its own goods, and no cancelled return', async (t) => {
  const c = await two();
  const { item, dear, fyo } = c;
  const tea = await c.another();
  await c.post(P, '2026-11-01', [[tea, 10, 100]]);
  const sale = await c.post(S, '2026-11-05', [
    [item, 15],
    [tea, 5],
  ]);
  await c.post(P, '2026-11-10', [[item, 5, 120]], { of: dear });
  const draft = fyo.doc.getNewDoc(S, {
    party: 'KH',
    date: day('2026-11-12'),
    returnAgainst: sale,
  });
  const { location } = c;
  await draft.append('items', { item: tea, location, quantity: -1, rate: 1 });
  await draft.sync();
  const beside = async (name: string, action?: string) =>
    Object.keys(await withRestStays(fyo, { schemaName: S, name, action }));
  t.deepEqual(await beside(draft.name!), [], 'only tea comes back');
  t.deepEqual(await beside(sale, 'cancel'), ['restStays']);
  const back = await c.post(S, '2026-11-13', [[item, 5]], { of: sale });
  t.deepEqual(await beside(back, 'cancel'), [], 'the goods leave again');
  t.end();
});

test('named until the goods are sold, or used up', async (t) => {
  for (const end of ['supplier', 'used', 'sold']) {
    const c = await two();
    const { item, cheap, dear } = c;
    const sale = await c.post(S, '2026-11-03', [[item, 15]]);
    await c.post(P, '2026-11-04', [[item, 5, 120]], { of: dear });
    await c.post(S, '2026-11-05', [[item, 15]], { of: sale });
    t.equal((await c.stays())[0]?.most, 50, `${end}: all are back`);
    if (end === 'sold') await c.post(S, '2026-11-06', [[item, 15]]);
    if (end === 'used') await c.issue(item, '2026-11-06', 15);
    if (end === 'supplier') {
      await c.post(P, '2026-11-07', [[item, 5, 120]], { of: dear });
      await c.post(P, '2026-11-07', [[item, 10, 100]], { of: cheap });
    }
    const left = await c.worth(item);
    t.equal(left, end === 'supplier' ? 50 * K : 0, `${end}: the stock’s value`);
    t.equal((await c.stays()).length, end === 'supplier' ? 1 : 0);
  }
  t.end();
});

test('a dong isn’t named', async (t) => {
  const c = await trade();
  const item = await c.item();
  await c.post(P, '2026-11-01', [[item, 1, 100]]);
  const dear = await c.post(P, '2026-11-02', [[item, 1, 100.002]]);
  const sale = await c.post(S, '2026-11-03', [[item, 1]]);
  await c.post(P, '2026-11-04', [[item, 1, 100.002]], { of: dear });
  t.deepEqual(await c.stays({ sale }), []);
  t.end();
});

test('issue 443: a value outside the prices of the goods there', async (t) => {
  const c = await trade();
  const item = await c.item();
  await c.post(P, '2026-11-01', [[item, 1, 100]]);
  const both = await c.post(P, '2026-11-02', [
    [item, 1, 10],
    [item, 1, 500],
  ]);
  await c.post(S, '2026-11-03', [[item, 1]]);
  t.deepEqual(await worthsOutside(c.fyo), [], 'nothing went back');
  const sent = await c.post(P, '2026-11-04', [[item, 1, 500]], { of: both });
  const [w, ...more] = await worthsOutside(c.fyo);
  t.equal(more.length, 0);
  t.equal(w.document, sent);
  t.equal(w.units, 1);
  t.equal(Math.round(w.value.float), -93333);
  t.deepEqual([w.from.float, w.to.float], [10 * K, 100 * K]);

  const { restStays, worthOutside } = await c.monthEnd();
  t.notOk(restStays, 'nothing came back from a customer');
  const [line] = worthOutside.lines;
  t.match(
    line.en,
    /: 1 left after .*, worth -?.*93[.,]333.* 10[.,]000.* to 100/
  );
  t.match(worthOutside.words.en, /Cancel nothing/);
  t.notOk((await c.monthEnd('2026-11-03')).worthOutside, 'before it');
  t.end();
});

test('issue 443: right goods returns aren’t named', async (t) => {
  for (const kind of ['tt133', 'household'] as const) {
    const c = await trade(kind);
    const item = await c.item();
    const one = await c.post(P, '2026-11-01', [[item, 10, 100]]);
    const both = await c.post(P, '2026-11-02', [
      [item, 5, 100],
      [item, 5, 120],
    ]);
    await c.post(P, '2026-11-03', [[item, 5, 120]], { of: both });
    await c.post(S, '2026-11-04', [[item, 3]]);
    await c.post(P, '2026-11-05', [[item, 2, 100]], { of: one });
    t.deepEqual(await worthsOutside(c.fyo), [], kind);
    t.equal(await c.worth(item), 10 * 100 * K);
  }
  t.end();
});

test('issue 443: opening stock, and a discount on the bill', async (t) => {
  const c = await trade();
  const { location: toLocation } = c;
  const item = await c.item();
  const opening = { item, toLocation, quantity: 10, rate: 110 * K };
  await c.open('2026-11-01', opening);
  const both = await c.post(P, '2026-11-02', [
    [item, 1, 100],
    [item, 5, 120],
  ]);
  await c.post(P, '2026-11-03', [[item, 5, 120]], { of: both });
  t.equal(await c.worth(item), 1200 * K);
  t.deepEqual(await worthsOutside(c.fyo), [], 'opening stock has a price too');

  const tea = await c.item();
  const receipt = await c.receive(
    [
      { item: tea, quantity: 1, rate: 100 * K },
      { item: tea, quantity: 9, rate: 120 * K },
    ],
    '2026-11-02'
  );
  await c.billOf(receipt, '2026-11-03', { [tea]: { itemDiscountPercent: 10 } });
  await c.post(P, '2026-11-04', [[tea, 9, 120]], { of: receipt.name! });
  t.equal(Math.round(await c.worth(tea)), 90 * K);
  t.deepEqual(await worthsOutside(c.fyo), [], 'nor is the discount a fault');
  t.end();
});

test('issue 443: not what was off before, nor between places', async (t) => {
  const c = await trade();
  const item = await c.item();
  await c.post(P, '2026-11-01', [[item, 6, 30]]);
  const dear = await c.post(P, '2026-11-02', [[item, 3, 100]]);
  const both = await c.post(P, '2026-11-03', [
    [item, 1, 40],
    [item, 3, 80],
  ]);
  const sale = await c.post(S, '2026-11-04', [[item, 9]]);
  await c.post(P, '2026-11-05', [[item, 3, 100]], { of: dear });
  await c.post(P, '2026-11-06', [[item, 1, 40]], { of: both });
  await c.post(S, '2026-11-07', [[item, 9]], { of: sale });
  await c.post(P, '2026-11-08', [[item, 3, 80]], { of: both });
  t.ok((await c.worth(item)) > 6 * 30 * K, 'above the price of what is left');
  const named = await c.monthEnd();
  t.equal(named.worthOutside.lines.length, 1, 'named with its value');
  t.notOk(named.restStays, 'once');

  const tea = await c.item();
  await c.post(P, '2026-11-01', [[tea, 5, 30]]);
  const three = await c.post(P, '2026-11-02', [
    [tea, 6, 100],
    [tea, 1, 102],
  ]);
  await c.post(P, '2026-11-03', [[tea, 1, 102]], { of: three });
  await c.move(tea, '2026-11-04', 1);
  await c.post(P, '2026-11-05', [[tea, 1, 100]], { of: three });
  await c.post(P, '2026-11-06', [[tea, 5, 100]], { of: three });
  const places = [await c.worth(tea), await c.worth(tea, TWO)];
  t.equal(places[0] + places[1], 5 * 30 * K, 'right in all');
  t.notEqual(places[1], 30 * K, 'but not in each');
  const all = await worthsOutside(c.fyo);
  t.notOk(all.some((w) => w.item === tea));
  t.end();
});

test('issue 443: also after a customer brought goods back', async (t) => {
  const c = await trade();
  const item = await c.item();
  await c.post(P, '2026-11-01', [[item, 6, 100]]);
  const both = await c.post(P, '2026-11-02', [
    [item, 1, 10],
    [item, 3, 500],
  ]);
  const sale = await c.post(S, '2026-11-03', [[item, 5]]);
  const sent = await c.post(P, '2026-11-04', [[item, 3, 500]], { of: both });
  t.equal((await c.monthEnd()).worthOutside.lines.length, 1);
  await c.post(S, '2026-11-05', [[item, 1]], { of: sale });
  t.ok((await c.worth(item)) < 0, 'the cost of goods sold is too high');
  t.equal((await c.stays()).length, 1, 'issue 440 would say: too low');
  const { restStays, worthOutside } = await c.monthEnd();
  t.notOk(restStays);
  t.match(worthOutside.lines[0].en, new RegExp(sent));
  t.end();
});

test('issue 443: serial numbers count once', async (t) => {
  const c = await trade();
  const { fyo, location } = c;
  await fyo.singles.InventorySettings!.setAndSync({ enableSerialNumber: true });
  const item = 'Máy có số seri';
  await fyo.doc
    .getNewDoc('Item', {
      name: item,
      for: 'Both',
      trackItem: true,
      hasSerialNumber: true,
      incomeAccount: c.acc('5111'),
    })
    .sync();
  const line = (first: number, rate: number) => ({
    item,
    location,
    rate: rate * K,
    serialNumber: [0, 1, 2, 3, 4].map((n) => `SN${first + n}`).join('\n'),
  });
  const receipt = fyo.doc.getNewDoc(P, {
    party: 'NCC',
    date: day('2026-11-01'),
  });
  await receipt.append('items', { ...line(1, 100), quantity: 5 });
  await receipt.append('items', { ...line(6, 120), quantity: 5 });
  await receipt.sync();
  await receipt.submit();
  const back = fyo.doc.getNewDoc(P, {
    party: 'NCC',
    date: day('2026-11-02'),
    returnAgainst: receipt.name,
  });
  await back.append('items', { ...line(6, 120), quantity: -5 });
  await back.sync();
  await back.submit();
  t.equal(await c.worth(item), 5 * 100 * K);
  t.deepEqual(await worthsOutside(fyo), []);
  t.end();
});

test('issue 443: VAT that isn’t deducted, on the bill', async (t) => {
  const c = await trade('household');
  const item = await c.item();
  const receipt = await c.receive(
    [
      { item, quantity: 5, rate: 100 * K },
      { item, quantity: 1, rate: 130 * K },
    ],
    '2026-11-01'
  );
  await c.billOf(receipt, '2026-11-02', { [item]: {} });
  await c.post(P, '2026-11-03', [[item, 1, 130]], { of: receipt.name! });
  t.equal(Math.round(await c.worth(item)), 5 * 110 * K, 'with the VAT');
  t.deepEqual(await worthsOutside(c.fyo), []);
  t.end();
});

test('issue 443: a move between places brings no price', async (t) => {
  const c = await trade();
  const item = await c.item();
  await c.post(P, '2026-11-01', [[item, 6, 30]]);
  const dear = await c.post(P, '2026-11-02', [[item, 3, 100]]);
  const both = await c.post(P, '2026-11-03', [
    [item, 1, 40],
    [item, 3, 80],
  ]);
  await c.move(item, '2026-11-03', 1);
  await c.moveBack(item, '2026-11-03', 1);
  const sale = await c.post(S, '2026-11-04', [[item, 9]]);
  await c.post(P, '2026-11-05', [[item, 3, 100]], { of: dear });
  await c.post(P, '2026-11-06', [[item, 1, 40]], { of: both });
  await c.post(S, '2026-11-07', [[item, 9]], { of: sale });
  const sent = await c.post(P, '2026-11-08', [[item, 3, 80]], { of: both });
  const named = await worthsOutside(c.fyo);
  t.deepEqual(
    named.map((w) => [w.document, Math.round(w.to.float / K)]),
    [[sent, 30]]
  );
  t.end();
});

test('issue 443: a value left with no goods', async (t) => {
  const c = await trade();
  const item = await c.item();
  const own = await c.post(P, '2026-11-01', [[item, 1, 40]]);
  const both = await c.post(P, '2026-11-02', [
    [item, 6, 40],
    [item, 3, 0],
  ]);
  await c.post(S, '2026-11-03', [[item, 6]]);
  await c.post(P, '2026-11-04', [[item, 1, 40]], { of: own });
  const sent = await c.post(P, '2026-11-05', [[item, 3, 0]], { of: both });
  t.ok((await c.worth(item)) > K, 'a value');
  const [one] = await worthsOutside(c.fyo);
  t.equal(one?.document, sent);
  t.equal(one?.units, 0);
  // Others come and go back: none left again, and the value is still there.
  const next = await c.post(P, '2026-11-06', [[item, 2, 50]]);
  await c.post(P, '2026-11-07', [[item, 2, 50]], { of: next });
  t.ok((await c.worth(item)) > K, 'the same value');
  t.deepEqual(
    (await worthsOutside(c.fyo)).map((w) => w.document),
    [sent]
  );
  t.end();
});

test('issue 443: off before the goods return, not by it', async (t) => {
  const c = await trade();
  const item = await c.item();
  await c.post(P, '2026-11-01', [[item, 8, 30]]);
  const both = await c.post(P, '2026-11-02', [
    [item, 1, 30],
    [item, 2, 31],
  ]);
  const dear = await c.post(P, '2026-11-03', [[item, 10, 100]]);
  const sale = await c.post(S, '2026-11-04', [[item, 10]]);
  await c.post(P, '2026-11-05', [[item, 10, 100]], { of: dear });
  await c.post(S, '2026-11-06', [[item, 10]], { of: sale });
  t.ok((await c.worth(item)) > 11 * 31 * K, 'off already');
  await c.post(P, '2026-11-07', [[item, 1, 31]], { of: both });
  t.ok((await c.worth(item)) > 10 * 31 * K, 'and still');
  t.deepEqual(await worthsOutside(c.fyo), []);
  t.end();
});

test('goods used up: their own account, not the sales’', async (t) => {
  const c = await trade();
  const item = await c.item();
  await c.post(P, '2026-11-01', [[item, 5, 100]]);
  const sale = await c.post(S, '2026-11-02', [[item, 5]]);
  await c.post(P, '2026-11-03', [[item, 10, 100]]);
  const dear = await c.post(P, '2026-11-03', [[item, 10, 120]]);
  await c.issue(item, '2026-11-04', 15);
  await c.post(P, '2026-11-05', [[item, 5, 120]], { of: dear });
  t.deepEqual(await c.stays({ sale }), []);
  t.end();
});

test('issue 443: until it is sold out; one price isn’t it', async (t) => {
  const c = await trade();
  const item = await c.item();
  const one = await c.post(P, '2026-11-01', [[item, 10, 100]]);
  const both = await c.post(P, '2026-11-02', [
    [item, 1, 100],
    [item, 5, 120],
  ]);
  await c.post(S, '2026-11-03', [[item, 3]]);
  await c.post(P, '2026-11-04', [[item, 3, 120]], { of: both });
  await c.post(S, '2026-11-05', [[item, 1]]);
  const sent = await c.post(P, '2026-11-06', [[item, 2, 120]], { of: both });
  t.ok((await c.worth(item)) < 7 * 100 * K, 'below the cheapest price');
  t.deepEqual(
    (await worthsOutside(c.fyo)).map((w) => w.document),
    [sent]
  );
  await c.post(S, '2026-11-07', [[item, 7]]);
  t.equal(await c.worth(item), 0);
  t.deepEqual(await worthsOutside(c.fyo), [], 'it has evened out');
  t.ok(one);

  // A stored value that is off for another reason, on a receipt of one price.
  const tea = await c.item();
  const dear = await c.post(P, '2026-11-01', [[tea, 10, 120]]);
  const two = await c.post(P, '2026-11-02', [
    [tea, 2, 100],
    [tea, 2, 120],
  ]);
  await c.post(P, '2026-11-03', [[tea, 2, 100]], { of: two });
  const back = await c.post(P, '2026-11-04', [[tea, 1, 120]], { of: dear });
  const [row] = (await c.fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['name', 'value'],
    filters: { referenceName: back },
  })) as Any[];
  const write = (value: string | number) =>
    c.fyo.db.update('StockLedgerEntry', {
      name: row.name,
      value: c.fyo.pesa(value),
    });
  await write(-500 * K);
  t.deepEqual(await worthsOutside(c.fyo), []);
  await write(row.value);
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
