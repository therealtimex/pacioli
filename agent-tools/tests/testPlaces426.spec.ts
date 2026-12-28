/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
// Issue 426, at average cost: goods of one receipt in several storage places at
// different prices, sent back. Each place keeps its own average. Synthetic.
import { AverageStory } from 'models/inventory/averagePrices';
import { PriceStory } from 'models/inventory/linePrices';
import { swapsAt } from 'models/inventory/noteSwaps';
import { yearMovePlans } from 'models/inventory/yearMove';
import { postingYearMove } from 'models/inventory/yearMoveEntries';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { goodsBackNote } from '../goodsBackNote';
import { company } from './linePrices358';
import { Any, closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

const { PurchaseReceipt: P, PurchaseInvoice: PI, Shipment: S } = ModelNameEnum;
const [FAR, THIRD] = ['Kho 2', 'Kho 3'];
/** Units, price, place. */
type Line = [number, number, string?];

const start = async (
  kind: 'household' | 'tt133' = 'tt133',
  method: 'MovingAverage' | 'FIFO' = 'MovingAverage'
) => {
  const g: Any = await goods(method, kind);
  await g.fyo.doc.getNewDoc('Location', { name: THIRD }).sync();
  const item = await g.item();
  const near = g.location as string;
  const receive = (lines: Line[], bill?: Any) =>
    g.post(
      P,
      {
        party: 'NCC',
        date: day('2026-08-01'),
        ...(bill ? { backReference: bill.name } : {}),
      },
      lines.map(([quantity, rate, location = near]) => ({
        item,
        quantity,
        rate,
        location,
      }))
    );
  const bill = (receipt: Any, lines: Line[], date = '2026-08-03') =>
    g.post(
      PI,
      {
        party: 'NCC',
        date: day(date),
        account: g.acc('331'),
        ...(receipt ? { backReference: receipt.name } : {}),
      },
      lines.map(([quantity, rate]) => ({
        item,
        account: g.acc('3389'),
        tax: VAT,
        quantity,
        rate,
      }))
    );
  const backDoc = async (receipt: Any, lines: Line[], date: string) => {
    const doc = g.fyo.doc.getNewDoc(P, {
      party: 'NCC',
      date: day(date),
      returnAgainst: receipt.name,
    });
    for (const [quantity, rate, location = near] of lines)
      await doc.append('items', { item, quantity: -quantity, rate, location });
    return doc;
  };
  const back = async (receipt: Any, lines: Line[], date = '2026-08-10') => {
    const doc = await backDoc(receipt, lines, date);
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const move = (quantity: number, from: string, to: string, date: string) =>
    g.post(
      'StockMovement',
      { movementType: 'MaterialTransfer', date: day(date) },
      [{ item, fromLocation: from, toLocation: to, quantity }]
    );
  const customer = (sale: Any, quantity: number, to: string, date: string) =>
    g.post(S, { party: 'KH', date: day(date), returnAgainst: sale.name }, [
      { item, location: to, quantity: -quantity, rate: 150000 },
    ]);
  /** The value in each place, to the dong. */
  const worths = async () => {
    const all = [];
    for (const at of [near, FAR, THIRD])
      all.push(Math.round(await g.worth(item, at)));
    return all;
  };
  const open = async () =>
    Math.round((await g.balances('3389'))['3389'] ?? 0) || 0;
  /** What Pacioli works a further return out from is what the books have. */
  const agrees = async (t: test.Test, receipt: Any, label: string) => {
    const told = [0, 0, 0];
    for (const r of [receipt].flat()) {
      const doc = await backDoc(r, [], '2027-02-28');
      const story: Any = await PriceStory.of(doc, r.name, `${item}\u0000`);
      [near, FAR, THIRD].forEach((at, i) => {
        told[i] += story?.worthAt(at) ?? NaN;
      });
    }
    const books = await worths();
    t.ok(
      told.every((n, i) => Math.abs(n - books[i]) <= 2),
      `${label}: each place as in the stock (${told.map(Math.round).join()})`
    );
  };
  const needs = async () => {
    const rows = await g.fyo.db.getSingleValues({
      fieldname: 'minAppVersion',
      parent: 'SystemSettings',
    });
    return String(rows[0]?.value ?? '');
  };
  const c = { g, item, near, receive, bill, back, backDoc, move, customer };
  return { ...c, worths, open, agrees, needs };
};
const LINES: Line[] = [
  [5, 33333],
  [2, 60000, FAR],
];

test('issue 426: the other place keeps its value', async (t) => {
  for (const [what, lines, sent, after] of [
    ['two prices', LINES, 4, [33333, 120000, 0]],
    ['free goods there', [LINES[0], [2, 0, FAR]], 4, [33333, 0, 0]],
    ['all of one place', LINES, 5, [0, 120000, 0]],
    ['one price', [LINES[0], [2, 33333, FAR]], 4, [33333, 66666, 0]],
  ] as [string, Line[], number, number[]][]) {
    const c = await start();
    const receipt = await c.receive(lines);
    await c.back(receipt, [[sent, 33333]]);
    t.deepEqual(await c.worths(), after, `${what}: what each place keeps`);
    if (what !== 'one price') await c.agrees(t, receipt, what);
    const left = lines
      .map(([n, rate], i): Line => [i ? n : n - sent, rate])
      .filter(([n, rate]) => n && rate);
    await c.bill(receipt, left, '2026-08-12');
    t.equal(await c.open(), 0, `${what}: nothing is open after the bill`);
    t.deepEqual(await c.worths(), after, `${what}: the bill changes no place`);
    await c.g.ties(t, what);
    await closeAll();
  }
  t.end();
});

test('issue 426: a household has the VAT of each line in its place', async (t) => {
  const c = await start('household');
  const receipt = await c.receive([
    [5, 80000],
    [4, 60000, FAR],
  ]);
  await c.bill(receipt, [
    [5, 80000],
    [4, 60000],
  ]);
  t.deepEqual(await c.worths(), [440000, 264000, 0], 'billed');
  await c.back(receipt, [[2, 80000]]);
  t.deepEqual(await c.worths(), [264000, 264000, 0], 'two went back');
  await c.agrees(t, receipt, 'household');
  await c.back(receipt, [
    [1, 80000],
    [1, 60000, FAR],
  ]);
  t.deepEqual(await c.worths(), [176000, 198000, 0], 'one of each place');
  await c.agrees(t, receipt, 'one return of two places');
  await c.g.ties(t, 'household');
  await closeAll();
  t.end();
});

test('issue 426: goods that were moved take their value along', async (t) => {
  const c = await start();
  const receipt = await c.receive(LINES);
  await c.move(3, c.near, FAR, '2026-08-05');
  t.deepEqual(await c.worths(), [66666, 219999, 0], 'moved');
  await c.agrees(t, receipt, 'moved');
  await c.back(receipt, [[3, 33333, FAR]]);
  t.deepEqual(await c.worths(), [66666, 120000, 0], 'those went back');
  await c.agrees(t, receipt, 'went back');
  await c.back(receipt, [[2, 33333]], '2026-08-11');
  await c.back(receipt, [[2, 60000, FAR]], '2026-08-12');
  t.deepEqual(await c.worths(), [0, 0, 0], 'no goods, no value');
  t.equal(await c.open(), 0, 'nor on 3389');
  await c.g.ties(t, 'moved');
  await closeAll();
  t.end();
});

test('issue 426: a customer brings goods to another place', async (t) => {
  const c = await start();
  const receipt = await c.receive([
    [10, 500000],
    [10, 300000, FAR],
  ]);
  const sale = await c.g.ship(c.item, '2026-08-05', 6);
  await c.customer(sale, 4, FAR, '2026-08-06');
  t.deepEqual(await c.worths(), [2000000, 5000000, 0], 'at what they cost');
  await c.agrees(t, receipt, 'brought');
  // To a third place, and one of them sold again from there.
  await c.move(1, FAR, THIRD, '2026-08-07');
  await c.agrees(t, receipt, 'one moved on');
  await c.move(1, THIRD, FAR, '2026-08-08');
  await c.back(receipt, [[4, 500000, FAR]]);
  const cost = async () => Math.round((await c.g.balances('632'))['632'] ?? 0);
  t.deepEqual(
    [...(await c.worths()), await cost()],
    [2000000, 3000000, 0, 1000000],
    'the four that came back went, and the two sold keep their cost'
  );
  await c.agrees(t, receipt, 'sent back');
  await c.g.ties(t, 'customer');
  await closeAll();
  t.end();
});

/**
 * A sale: place, units. A move: from, to, units. A customer: of which sale,
 * units, to where. A goods return: from where, of which line, units.
 */
type Act = ['sell' | 'move' | 'customer' | 'back', ...number[]];
/** What each place has at the end, then the cost of goods sold. */
const BOOKS: [string, Line[], Act[], number[], 'household'?][] = [
  [
    'mixed by a move, sold out, brought to the other place',
    [
      [10, 100000],
      [10, 80000, FAR],
    ],
    [
      ['move', 0, 1, 4],
      ['sell', 1, 14],
      ['customer', 0, 3, 0],
      ['back', 0, 1, 2],
    ],
    [697143, 0, 0, 942857],
  ],
  [
    'the same, at the price of the others',
    [
      [10, 100000],
      [10, 80000, FAR],
    ],
    [
      ['move', 0, 1, 4],
      ['sell', 1, 14],
      ['customer', 0, 3, 0],
      ['back', 0, 0, 4],
    ],
    [457143, 0, 0, 942857],
  ],
  [
    'one sale comes back to another place, then to its own',
    [
      [4, 60000],
      [5, 120500, FAR],
    ],
    [
      ['move', 1, 0, 5],
      ['sell', 0, 7],
      ['customer', 0, 3, 1],
      ['customer', 0, 1, 0],
      ['back', 0, 1, 2],
    ],
    [80167, 280833, 0, 240500],
  ],
  [
    'free goods that a customer brings to the other place',
    [
      [5, 80000],
      [5, 0, FAR],
    ],
    [
      ['sell', 1, 3],
      ['move', 0, 1, 2],
      ['sell', 1, 4],
      ['customer', 0, 3, 0],
      ['back', 0, 0, 2],
    ],
    [80000, 0, 0, 160000],
  ],
  [
    'brought to where free goods are, no goods left',
    [
      [5, 120500],
      [8, 0, FAR],
    ],
    [
      ['sell', 0, 5],
      ['customer', 0, 2, 1],
      ['sell', 1, 4],
      ['back', 1, 0, 2],
    ],
    [0, 0, 0, 361500],
  ],
  [
    'sold before the others came in',
    [
      [4, 80000],
      [4, 60000, FAR],
    ],
    [
      ['sell', 1, 3],
      ['back', 1, 1, 1],
      ['sell', 0, 4],
      ['customer', 1, 2, 1],
      ['back', 1, 0, 1],
    ],
    [0, 80000, 0, 340000],
  ],
  [
    'the VAT of moved goods goes with them',
    [
      [3, 80000],
      [3, 100000, FAR],
      [6, 0],
    ],
    [
      ['move', 1, 0, 3],
      ['sell', 0, 12],
      ['customer', 0, 7, 1],
      ['sell', 1, 3],
      ['back', 1, 0, 1],
    ],
    [0, 129250, 0, 376750],
    'household',
  ],
  [
    'more of a price than the place had',
    [
      [8, 80000],
      [4, 0, FAR],
      [6, 80000, THIRD],
      [2, 0, THIRD],
    ],
    [
      ['back', 2, 0, 1],
      ['back', 2, 2, 2],
      ['back', 2, 0, 4],
    ],
    [593600, 22400, 0, 0],
    'household',
  ],
  [
    'the last one takes what rounding left there',
    [
      [7, 33333],
      [4, 120500, FAR],
      [6, 0, FAR],
      [4, 33333],
    ],
    [
      ['sell', 1, 6],
      ['sell', 0, 11],
      ['back', 1, 1, 4],
      ['customer', 1, 4, 1],
      ['move', 1, 0, 3],
      ['sell', 0, 2],
      ['back', 1, 3, 1],
    ],
    [33333, 0, 0, 299997],
  ],
];

test('issue 426: small books, each place and the cost', async (t) => {
  for (const [name, lines, acts, right, kind] of BOOKS) {
    const c = await start(kind);
    const places = [c.near, FAR, THIRD];
    let n = 1;
    const at = () => `2026-08-${String(++n).padStart(2, '0')}`;
    const receipt = await c.receive(lines);
    if (kind)
      await c.bill(
        receipt,
        lines.filter((l) => l[1]),
        at()
      );
    const sales: Any[] = [];
    for (const [what, ...x] of acts)
      if (what === 'sell')
        sales.push(
          await c.g.post(S, { party: 'KH', date: day(at()) }, [
            {
              ...{ item: c.item, location: places[x[0]] },
              ...{ quantity: x[1], rate: 150000 },
            },
          ])
        );
      else if (what === 'move')
        await c.move(x[2], places[x[0]], places[x[1]], at());
      else if (what === 'customer')
        await c.customer(sales[x[0]], x[1], places[x[2]], at());
      else await c.back(receipt, [[x[2], lines[x[1]][1], places[x[0]]]], at());
    const cost = Math.round((await c.g.balances('632'))['632'] ?? 0);
    const got = [...(await c.worths()), cost];
    t.ok(
      got.every((x, i) => Math.abs(x - right[i]) <= 2),
      `${name}: ${got.join()}`
    );
    await c.g.ties(t, name);
    await closeAll();
  }
  t.end();
});

test('issue 426: a sale of two receipts comes back elsewhere', async (t) => {
  const c = await start();
  const one = await c.receive([
    [2, 50000],
    [3, 80000, FAR],
  ]);
  const two = await c.receive([[4, 50000]]);
  // Two of the first and three of the second; the last of them comes back.
  const sale = await c.g.ship(c.item, '2026-08-05', 5);
  await c.customer(sale, 1, FAR, '2026-08-06');
  t.deepEqual(await c.worths(), [50000, 290000, 0], 'at its cost');
  const story: Any = await PriceStory.of(
    await c.backDoc(one, [], '2026-08-20'),
    one.name,
    `${c.item}\u0000`
  );
  t.equal(Math.round(story.worthAt(FAR)), 240000, 'it is of the second');
  await c.customer(sale, 3, FAR, '2026-08-07');
  const after: Any = await PriceStory.of(
    await c.backDoc(one, [], '2026-08-20'),
    one.name,
    `${c.item}\u0000`
  );
  t.equal(Math.round(after.worthAt(FAR)), 290000, 'then one of the first');
  t.ok(two.name, 'two receipts');
  await closeAll();
  t.end();
});

test('issue 426: one bill for two receipts, both in two places', async (t) => {
  const c = await start();
  const bill = await c.bill(null, [
    [8, 50000],
    [4, 80000],
  ]);
  const lines: Line[] = [
    [4, 50000],
    [2, 80000, FAR],
  ];
  const one = await c.receive(lines, bill);
  const two = await c.receive(lines, bill);
  t.deepEqual(await c.worths(), [400000, 320000, 0], 'both came in');
  await c.back(two, [[2, 80000, FAR]]);
  t.deepEqual(await c.worths(), [400000, 160000, 0], 'the second went back');
  await c.back(one, [[3, 50000]]);
  t.deepEqual(await c.worths(), [250000, 160000, 0], 'then of the first');
  await c.agrees(t, [one, two], 'both');
  await c.g.ties(t, 'two receipts');
  await closeAll();
  t.end();
});

test('issue 426: one price, with VAT in one place only', async (t) => {
  const c = await start('household');
  const receipt = await c.receive([
    [5, 100000, FAR],
    [5, 100000],
  ]);
  await c.back(receipt, [[1, 100000]], '2026-08-02');
  const bill = c.g.fyo.doc.getNewDoc(PI, {
    party: 'NCC',
    date: day('2026-08-03'),
    account: c.g.acc('331'),
    backReference: receipt.name,
  });
  for (const [quantity, tax] of [
    [5, undefined],
    [4, VAT],
  ])
    await bill.append('items', {
      item: c.item,
      account: c.g.acc('3389'),
      quantity,
      rate: 100000,
      ...(tax ? { tax } : {}),
    });
  await bill.sync();
  await bill.submit();
  t.deepEqual(await c.worths(), [440000, 500000, 0], 'where its lines are');
  await c.g.ties(t, 'one price');
  await closeAll();
  t.end();
});

test('issue 426: free goods there that a bill was for already', async (t) => {
  const c = await start('household');
  const receipt = await c.receive([
    [6, 0],
    [4, 72500, FAR],
    [2, 0, FAR],
  ]);
  await c.bill(receipt, [[6, 0]]);
  await c.g.ship(c.item, '2026-08-05', 3);
  await c.back(receipt, [[2, 0, FAR]], '2026-08-06');
  t.deepEqual(await c.worths(), [0, 290000, 0], 'they take nothing along');
  await c.bill(receipt, [[4, 72500]], '2026-08-07');
  await c.agrees(t, receipt, 'billed in parts');
  const [near] = await c.worths();
  await c.back(receipt, [[1, 72500, FAR]]);
  t.equal((await c.worths())[0], near, 'nothing comes from the first place');
  await c.agrees(t, receipt, 'one at its price back');
  await c.g.ties(t, 'free goods');
  await closeAll();
  t.end();
});

test('issue 426: a debit note for goods that went back as others', async (t) => {
  // The free one went back, then the debit note says it was one at a price: as
  // with one place, that one's value leaves the stock with the note.
  const all = new Map<string, number[]>();
  for (const to of ['', FAR]) {
    const c = await start('household');
    const receipt = await c.receive([
      [5, 33333],
      [1, 0],
    ]);
    const bill = await c.bill(receipt, [[5, 33333]]);
    if (to) await c.move(2, c.near, to, '2026-08-04');
    const note = async (quantity: number, date: string) =>
      c.g.noteOf(bill, date, { [c.item]: quantity });
    await c.back(receipt, [[3, 33333]], '2026-08-05');
    await note(3, '2026-08-05');
    await c.bill(receipt, [[1, 0]], '2026-08-06');
    await c.back(receipt, [[1, 33333]], '2026-08-07');
    await note(1, '2026-08-07');
    await c.back(receipt, [[1, 0, to || undefined]], '2026-08-08');
    await note(1, '2026-08-09');
    const worth = (await c.worths()).reduce((a, n) => a + n, 0);
    all.set(to, [worth, await c.open()]);
    await c.back(receipt, [[1, 33333, to || undefined]], '2026-08-10');
    t.deepEqual(await c.worths(), [0, 0, 0], `${to || 'one place'}: the end`);
    t.equal(await c.open(), 0, 'nothing is open');
    await c.g.ties(t, to || 'one place');
    await closeAll();
  }
  t.deepEqual(all.get(FAR), all.get(''), 'after the note, as with one place');
  t.end();
});

test('issue 426: a bill with VAT in the cost, for two receipts', async (t) => {
  const c = await start('household');
  const one = await c.receive([
    [4, 50000],
    [2, 80000, FAR],
  ]);
  const bill = await c.bill(one, [
    [8, 50000],
    [4, 80000],
  ]);
  const two = await c.receive(
    [
      [4, 55000],
      [2, 88000, FAR],
    ],
    bill
  );
  t.deepEqual(await c.worths(), [440000, 352000, 0], 'with the VAT of each');
  const putOn = async (receipt: Any) => {
    const its = await swapsAt(
      bill,
      receipt.name,
      { item: c.item, batch: '' },
      true
    );
    return [...(its?.at ?? [])].sort((a, b) => b[1] - a[1]);
  };
  t.deepEqual(
    await putOn(one),
    [
      [c.near, 20000],
      [FAR, 16000],
    ],
    'its VAT is on the first'
  );
  t.deepEqual(await putOn(two), [], 'and none of it on the other');
  await c.back(two, [[2, 88000, FAR]]);
  t.deepEqual(await c.worths(), [440000, 176000, 0], 'the second went back');
  await c.g.ties(t, 'two receipts, VAT');
  await closeAll();
  t.end();
});

/** 3 at one place and 2 at another, moved to and fro to have many rows. */
const inTwo = (least: number, part = 0) => {
  const story = new AverageStory(
    [
      { price: 3, units: 3, part },
      { price: 20, units: 2, part: 10 * part },
    ],
    least
  );
  const [near, far] = ['A', 'B'];
  story.add({ kind: 'in', place: near, units: 3, price: 3 });
  story.add({ kind: 'in', place: far, units: 2, price: 20 });
  for (let i = 0; i < 20; i++) {
    story.add({ kind: 'out', place: near, units: 1, to: 'Cost', by: `S${i}` });
    story.add({
      ...{ kind: 'back', place: near, units: 1 },
      ...{ from: 'Cost', by: `S${i}` },
    });
  }
  return { story, near, far };
};

test('issue 426: what rounding is goes by the currency', (t) => {
  const told: Record<string, unknown[]> = {};
  for (const [name, least] of [
    ['dollar', 0.01],
    ['dong', 1],
  ] as [string, number][]) {
    // An older document left 0.90 more at one place than its goods are worth.
    const { story, near, far } = inTwo(least);
    story.begin();
    story.postedAt({ at: new Map([[near, 0.9]]), all: 0.9 });
    const own = (price: string) => ({ at: [], price });
    const kind = 'returned' as const;
    story.add({ kind, of: 'R', place: near, units: 3, own: own('3') });
    story.add({ kind, of: 'R', place: far, units: 2, own: own('20') });
    const { moves } = story;
    // A bill that put 0.40 of a place's VAT at the other.
    const { story: billed } = inTwo(least, 0.1);
    const at = new Map([
      [near, 0.7],
      [far, 1.6],
    ]);
    const swaps = billed.bill(undefined, { at, all: 2.3 });
    told[name] = [
      Math.round(moves * 100) / 100,
      swaps.map((s) => Math.round(s.was * 100) / 100),
      billed.isOwnWay,
    ];
  }
  t.deepEqual(told.dollar, [0, [-0.4, 0.4], true], '0.40 is one in dollars');
  t.deepEqual(told.dong, [0, [], false], 'and nothing in dong');
  t.end();
});

test('issue 426: books in dollars', async (t) => {
  const c = await company('United States', 'MovingAverage');
  const { fyo } = c;
  await fyo.doc.getNewDoc('Location', { name: 'Shed' }).sync();
  let n = 0;
  const post = async (schemaName: string, head: object, rows: object[]) => {
    const date = new Date(`2026-04-0${++n}T00:00:00`);
    const doc = fyo.doc.getNewDoc(schemaName, { date, party: 'Sup', ...head });
    for (const r of rows) await doc.append('items', { item: 'X', ...r });
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const line = (quantity: number, rate: number, location = 'Yard') => ({
    ...{ quantity, rate, location },
  });
  const receipt = await post(P, {}, [line(3, 3.33), line(3, 20.55, 'Shed')]);
  const back = { returnAgainst: receipt.name };
  const worths = async () => {
    const story: Any = await PriceStory.of(
      fyo.doc.getNewDoc(P, { ...back, date: new Date('2026-05-01T00:00:00') }),
      receipt.name,
      'X\u0000'
    );
    const rows = (await fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['location', 'value', 'rate', 'quantity'],
    })) as Any[];
    return ['Yard', 'Shed'].map((at) => {
      const books = rows
        .filter((r) => r.location === at)
        .reduce((a, r) => a + Number(r.value ?? r.rate * r.quantity), 0);
      return [books, story.worthAt(at)].map((x) => Math.round(x * 100) / 100);
    });
  };
  await post(P, back, [line(-1, 3.33)]);
  t.deepEqual(
    await worths(),
    [
      [6.66, 6.66],
      [61.65, 61.65],
    ],
    'the other place keeps its value'
  );
  await post(P, back, [line(-1, 20.55)]);
  const [yard, shed] = await worths();
  t.ok(
    [yard, shed].every(([a, b]) => Math.abs(a - b) <= 0.02),
    'each place as in the stock, to the cent'
  );
  const [stock, , open] = await c.now();
  t.deepEqual([stock, open], [47.76, -47.76], 'and what waits for the bill');
  await c.close();
  t.end();
});

test('issue 426: a bill after its goods left in the next year', async (t) => {
  const ends = [];
  for (const isMoved of [false, true]) {
    const c = await start('household');
    const receipt = await c.receive(LINES);
    await c.g.ship(c.item, '2027-01-05', 2);
    await c.bill(receipt, LINES, '2026-12-15');
    const plans = isMoved ? await yearMovePlans(c.g.fyo) : [];
    if (isMoved) t.equal(plans.length, 1, 'its part is moved to that year');
    for (const { document } of plans) {
      const its = await c.g.write('draft_late_bill_entries', { document });
      const names = its.drafts.map((d: Any) => d.name) as string[];
      await postingYearMove(c.g.fyo, names, async () => {
        for (const name of names)
          await (await c.g.fyo.doc.getDoc('JournalEntry', name)).submit();
      });
    }
    const what = isMoved ? 'moved' : 'not moved';
    await c.agrees(t, receipt, `${what}, billed`);
    await c.back(receipt, [[2, 33333]], '2027-01-10');
    await c.agrees(t, receipt, `${what}, sent back`);
    ends.push([...(await c.worths()), await c.open()]);
    await c.g.ties(t, what);
    await closeAll();
  }
  t.deepEqual(ends[1], ends[0], 'the entries change nothing of it');
  t.deepEqual(ends[0].slice(0, 2), [36666, 132000], 'each place its own');
  t.end();
});

test('issue 426: cancelled, and entered again', async (t) => {
  const c = await start('household');
  const receipt = await c.receive(LINES);
  await c.bill(receipt, LINES);
  const before = await c.worths();
  const doc = await c.back(receipt, [[4, 33333]]);
  const after = await c.worths();
  await doc.cancel();
  t.deepEqual(await c.worths(), before, 'as before it');
  await c.agrees(t, receipt, 'cancelled');
  await c.back(receipt, [[4, 33333]]);
  t.deepEqual(await c.worths(), after, 'the same again');
  await c.agrees(t, receipt, 'again');
  await closeAll();
  t.end();
});

test('issue 426: which books need this version', async (t) => {
  const has = new Map<string, string>();
  for (const [what, method, lines] of [
    ['two places', 'MovingAverage', LINES],
    ['one place', 'MovingAverage', [LINES[0], [2, 60000]]],
    ['one price', 'MovingAverage', [LINES[0], [2, 33333, FAR]]],
    ['first in, first out', 'FIFO', LINES],
  ] as [string, 'MovingAverage' | 'FIFO', Line[]][]) {
    const c = await start('tt133', method);
    const receipt = await c.receive(lines);
    const was = await c.needs();
    await c.back(receipt, [[4, 33333]]);
    has.set(what, was === (await c.needs()) ? 'as before' : 'more');
    await closeAll();
  }
  t.deepEqual(
    [...has],
    [
      ['two places', 'more'],
      ['one place', 'as before'],
      ['one price', 'as before'],
      ['first in, first out', 'as before'],
    ],
    'only when the places are told apart'
  );
  t.end();
});

test('issue 426: a bill in another order needs this version too', async (t) => {
  const has: string[] = [];
  for (const lines of [LINES, [LINES[0], [2, 60000]]] as Line[][]) {
    const c = await start('household');
    const receipt = await c.receive(lines);
    const was = await c.needs();
    await c.bill(receipt, [...lines].reverse());
    has.push(was === (await c.needs()) ? 'as before' : 'more');
    await c.g.ties(t, 'another order');
    await closeAll();
  }
  t.deepEqual(has, ['more', 'as before'], 'two places, one place');
  t.end();
});

test('issue 426: one other place has that price', async (t) => {
  const c = await start();
  const receipt = await c.receive([
    [4, 80000],
    [3, 60000, FAR],
  ]);
  const draft = await c.backDoc(receipt, [[1, 60000]], '2026-08-10');
  await draft.sync();
  const note: Any = await goodsBackNote(draft);
  t.notOk(note?.unsure, 'so it is sure');
  await draft.submit();
  // One at 80,000 is in the other place for it.
  t.deepEqual(await c.worths(), [240000, 200000, 0], 'it is exchanged');
  await closeAll();
  t.end();
});

test('issue 426: goods at one price, some with a bill', async (t) => {
  const c = await start('household');
  const receipt = await c.receive([
    [4, 80000],
    [3, 80000, FAR],
    [2, 60000, FAR],
  ]);
  await c.bill(receipt, [[4, 80000]], '2026-08-03');
  const [near] = await c.worths();
  await c.back(receipt, [[3, 80000, FAR]]);
  t.equal((await c.worths())[0], near, 'the other place stays as it was');
  await c.back(receipt, [[2, 60000, FAR]], '2026-08-12');
  t.deepEqual(await c.worths(), [352000, 0, 0], 'four with their VAT');
  t.equal(await c.open(), 0, 'nothing on 3389');
  await c.g.ties(t, 'one price');
  await closeAll();
  t.end();
});

test('issue 426: the draft says when no paper tells the place', async (t) => {
  const c = await start();
  const receipt = await c.receive([
    [3, 33333],
    [2, 60000, FAR],
    [2, 60000, THIRD],
  ]);
  const said = async (line: Line) => {
    const draft = await c.backDoc(receipt, [line], '2026-08-10');
    await draft.sync();
    const note: Any = await goodsBackNote(draft);
    await draft.delete();
    return note?.unsure as Record<'en' | 'vi' | 'pl', string> | undefined;
  };
  t.equal(await said([1, 33333]), undefined, 'not for goods of their place');
  t.equal(await said([1, 60000, FAR]), undefined, 'nor of another one');
  const words = await said([1, 60000]);
  t.ok(
    words?.en.startsWith(
      `The goods of ${String(receipt.name)} were in several`
    ),
    'but where no goods came at that price, and two others have it'
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.notOk(/[{}]/.test(words?.[lang] ?? '{'), `${lang}: filled in`);
  await c.back(receipt, [[1, 60000]]);
  const [near, far, third] = await c.worths();
  t.equal(near + far + third, 279999, 'the stock is right in total');
  t.ok(Math.min(near, far, third) > 0, 'no place is below zero');
  await c.g.ties(t, 'unsure');
  await closeAll();
  t.end();
});
