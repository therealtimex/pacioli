/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 437: a price with a fraction of a đồng, such as 101,851.85, is compared
 * as entered. Bills of one goods receipt in parts: the VAT that can't be
 * deducted goes to the goods, and the next draft has all that is left.
 * Synthetic (shared rule 9).
 */
import { Version } from 'utils/version';
import { ENTERED_PRICE_NEED } from 'models/needVersion';
import { RUNNING } from 'utils/appVersion';
import test from 'tape';
import { closeAll, make } from './vatCompany287';
import type { Any } from './vatCompany287';

const PI = 'PurchaseInvoice';
const PR = 'PurchaseReceipt';
const METHODS = ['FIFO', 'MovingAverage'];
let count = 0;

const company = async (type: string, method: string) => {
  const c: Any = await make(type);
  await c.fyo.singles.InventorySettings.setAndSync('valuationMethod', method);
  return c;
};

/** Goods of one item, received on one receipt: `lines` are [units, price]. */
async function receive(
  c: Any,
  lines: [number, string][],
  unit?: string,
  party = 'NCC'
) {
  const item = `Hàng 437-${++count}`;
  await c.write('create_item', {
    name: item,
    for: 'Both',
    itemType: 'Product',
    incomeAccount: c.acc('5111'),
    tax: null,
    trackItem: true,
    ...(unit ? { unit } : {}),
  });
  const was = await c.balances('3389', '156', '1331');
  const receipt = await c.write('create_draft_purchase_receipt', {
    party,
    date: '2026-08-01',
    items: lines.map(([quantity, rate]) => ({
      item,
      quantity,
      rate,
      location: c.location,
    })),
  });
  await c.post(PR, receipt.name);
  const draft = (more: Any = {}) =>
    c.write('draft_invoice_from_receipt', {
      receipt: receipt.name,
      date: '2026-08-03',
      ...more,
    });
  const edit = (name: string, its: [number, string][]) =>
    c.write('update_draft_invoice', {
      schemaName: PI,
      name,
      party: 'NCC',
      date: '2026-08-03',
      items: its
        .filter(([n]) => n)
        .map(([quantity, rate]) => ({
          item,
          quantity,
          rate,
          tax: 'VAT-10-IN',
        })),
    });
  /** What the bill posted, and of which kinds the approval warned. */
  const bill = async (its: [number, string][]) => {
    const d = await draft();
    await edit(d.name, its);
    const asked = await c.post(PI, d.name);
    return (asked.vatInCost?.left ?? []).map((l: Any) => l.kind);
  };
  const moved = async () => {
    const now = await c.balances('3389', '156', '1331');
    return (code: string) => now[code] - was[code];
  };
  return { item, receipt: receipt.name, draft, bill, moved };
}

const needs = async (c: Any) =>
  (
    await c.fyo.db.getSingleValues({
      fieldname: 'minAppVersion',
      parent: 'SystemSettings',
    })
  )[0]?.value ?? null;

const near = (a: number, b: number, by = 4) => Math.abs(a - b) <= by;

const [A, B] = ['101851.85', '83333.33'];
/** [what, received, the bills]: at the receipt's own prices. */
const CASES: [string, [number, string][], number[][], string?][] = [
  ['one price, a second bill', [[21, '44545.45']], [[10], [11]]],
  ['one price, three bills', [[45, '244545.45']], [[15], [15], [15]]],
  [
    'two prices, some of both',
    [
      [10, A],
      [10, B],
    ],
    [
      [6, 5],
      [4, 5],
    ],
  ],
  [
    'two prices, one after the other',
    [
      [10, A],
      [10, B],
    ],
    [
      [10, 0],
      [0, 10],
    ],
  ],
  [
    'two prices, few units',
    [
      [3, A],
      [3, B],
    ],
    [
      [1, 1],
      [2, 2],
    ],
  ],
  [
    'many units',
    [
      [50, A],
      [40, B],
    ],
    [
      [20, 10],
      [30, 30],
    ],
  ],
  [
    'parts of a unit',
    [
      [2.5, A],
      [7.5, B],
    ],
    [
      [1.5, 2.5],
      [1, 5],
    ],
    'Kg',
  ],
  [
    'whole prices',
    [
      [10, '101852'],
      [10, '83333'],
    ],
    [
      [6, 5],
      [4, 5],
    ],
  ],
];

for (const method of METHODS)
  test(`issue 437, ${method}: a household's VAT goes to the goods`, async (t) => {
    const c = await company('household', method);
    for (const [what, lines, bills, unit] of CASES) {
      const g = await receive(c, lines, unit);
      let billed = 0;
      const all = lines.reduce((a, [n, p]) => a + n * Number(p), 0);
      for (const its of bills) {
        const kinds = await g.bill(its.map((n, i) => [n, lines[i][1]]));
        billed += its.reduce((a, n, i) => a + n * Number(lines[i][1]), 0);
        const at = await g.moved();
        t.deepEqual(kinds, [], `${what}: no warning of another price`);
        t.ok(near(at('3389'), billed - all), `${what}: 3389 has the rest only`);
        t.ok(near(at('156'), all + billed * 0.1), `${what}: the goods have it`);
      }
    }
    await closeAll();
    t.end();
  });

test('issue 437: the next draft has all units that are left', async (t) => {
  for (const type of ['household', 'tt133']) {
    const c = await company(type, 'FIFO');
    for (const [what, lines, [first], unit] of CASES) {
      const g = await receive(c, lines, unit);
      await g.bill(first.map((n, i) => [n, lines[i][1]]));
      const d = await g.draft();
      t.deepEqual(
        [
          d.items.map((l: Any) => [Number(l.quantity), Number(l.rate)]),
          d.notBilled,
        ],
        [
          lines
            .map(([n, p], i) => [n - first[i], Number(p)])
            .filter(([n]) => n),
          undefined,
        ],
        `${type}, ${what}`
      );
    }
    await closeAll();
  }
  t.end();
});

test('issue 437: units that the next draft leaves out are named', async (t) => {
  const c = await company('household', 'FIFO');
  // One unit at less than a đồng more than others: counted as one price.
  const lines: [number, string][] = [
    [23, '3697.53'],
    [5, '3700.63'],
    [1, '3698.4'],
  ];
  const g = await receive(c, lines);
  await g.bill([[5, '3700.63']]);
  const d = await g.draft();
  t.deepEqual(
    d.items.map((l: Any) => [Number(l.quantity), Number(l.rate)]),
    [[23, 3697.53]],
    'the draft has the others'
  );
  t.equal(d.notBilled?.length, 1, 'one sentence');
  t.match(
    String(d.notBilled?.[0]),
    new RegExp(
      `^${g.item}: 1 at \\D*3[.,]697[.,]53\\D* on ${g.receipt} are still to be billed, and this draft leaves them out\\. If the supplier's bill has them, add them to the draft, at the price on that bill$`
    ),
    'its units, at a price that the receipt has'
  );
  await c.discard(d.name);
  const kinds = await g.bill([
    [23, '3697.53'],
    [1, '3698.4'],
  ]);
  const at = await g.moved();
  t.deepEqual(kinds, [], 'added as it says: no warning');
  t.ok(near(at('3389'), 0), 'and nothing waits any more');
  t.ok(near(at('156'), (23 * 3697.53 + 5 * 3700.63 + 3698.4) * 1.1), 'goods');
  await closeAll();
  t.end();
});

/** What the draft of a bill in dollars is asked with. */
const AT_RATE = { exchangeRate: '25340' };
/** Of a supplier in dollars, billed in two parts: the receipt's prices. */
const DOLLARS: [string, string[]][] = [
  ['as exact as the bill', ['222738.6', '80074.4']],
  ['rounded to whole đồng', ['222739', '80074']],
];

for (const type of ['household', 'tt133'])
  test(`issue 437: two prices in dollars, ${type}`, async (t) => {
    const c = await company(type, 'FIFO');
    await c.fyo.doc
      .getNewDoc('Party', {
        name: 'Abroad',
        role: 'Supplier',
        currency: 'USD',
        defaultAccount: c.acc('331'),
      })
      .sync();
    for (const [what, prices] of DOLLARS) {
      const lines = prices.map((p): [number, string] => [10, p]);
      const g = await receive(c, lines, undefined, 'Abroad');
      for (const its of [
        [6, 5],
        [4, 5],
      ]) {
        const d = await g.draft(AT_RATE);
        await c.write('update_draft_invoice', {
          schemaName: PI,
          name: d.name,
          party: 'Abroad',
          date: '2026-08-03',
          exchangeRate: '25340',
          items: its.map((quantity, i) => ({
            item: g.item,
            quantity,
            rate: ['8.79', '3.16'][i],
            tax: 'VAT-10-IN',
          })),
        });
        await c.post(PI, d.name);
        if (its[0] === 4) continue;
        const next = await g.draft(AT_RATE);
        t.deepEqual(
          next.items.map((l: Any) => Number(l.quantity)),
          [4, 5],
          `${what}: the next draft has the rest`
        );
        await c.discard(next.name);
      }
      const at = await g.moved();
      t.ok(near(at('3389'), 0, 10), `${what}: nothing waits any more`);
      const all = (10 * 8.79 + 10 * 3.16) * 25340;
      const goods = type === 'household' ? all * 1.1 : all;
      t.ok(near(at('156'), goods, 150), `${what}: the goods`);
    }
    await closeAll();
    t.end();
  });

test('issue 437: another price is still another price', async (t) => {
  const c = await company('household', 'FIFO');
  for (const [price, own] of [
    ['101852', '101853'],
    [A, '112037.04'],
  ]) {
    const g = await receive(c, [[10, price]]);
    t.deepEqual(await g.bill([[6, own]]), ['price'], `${price}, ${own}: named`);
    const at = await g.moved();
    t.ok(near(at('156'), 10 * Number(price)), 'its VAT waits, as before');
  }
  await closeAll();
  t.end();
});

test('issue 437: which version may open the file', async (t) => {
  // Until the release has its number, this very version has to open the file.
  const mark = Version.gt(ENTERED_PRICE_NEED, RUNNING)
    ? RUNNING
    : ENTERED_PRICE_NEED;
  for (const [what, lines, bills, isMarked] of [
    [
      'whole prices',
      [
        [10, '101852'],
        [10, '83333'],
      ],
      [[6, 5]],
      false,
    ],
    ['found before too', [[21, '44545.45']], [[21]], false],
    ['one price, a second bill', [[21, '44545.45']], [[10], [11]], true],
    [
      'two prices',
      [
        [10, A],
        [10, B],
      ],
      [[6, 5]],
      true,
    ],
  ] as [string, [number, string][], number[][], boolean][]) {
    const c = await company('household', 'FIFO');
    const g = await receive(c, lines);
    for (const its of bills) await g.bill(its.map((n, i) => [n, lines[i][1]]));
    const now = await needs(c);
    t.equal(now === mark, isMarked, `${what}: ${String(now)}`);
    await closeAll();
  }
  t.end();
});
