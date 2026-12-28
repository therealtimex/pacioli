/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 379: goods of one receipt at two prices go back.
 * - The page of a goods return has the amounts that it posts: as a draft, once
 *   posted, and after any later document.
 * - Month end settles a goods return with the debit note it was entered for, so
 *   it names the note that waits, and no return that has its note.
 * Synthetic (shared rule 9).
 */
import { onReceipt, waitingNotes } from 'models/inventory/waitingNotes';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { withReceiptDiscount } from '../approvalReceiptDiscount';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

const { PurchaseReceipt: P, PurchaseInvoice: PI } = ModelNameEnum;
const K = 1000;
const END = '2026-12-31';

interface Paper {
  name: string;
  step: string;
}

/**
 * A line: units, price, and 1 for a second item. `bill 2,1`: by line; `sell 3`;
 * `free 1@120`: no bill for it; `bare 1@120`: billed, and without its debit
 * note; `note 1@120`, of the second bill `note 1@120@2`; `goods 1`: of the first
 * note.
 */
async function story(kind: Any, method: Any, off: number, lines: number[][]) {
  const g: Any = await goods(method, kind);
  const items = [await g.item(), await g.item()];
  const [item] = items;
  const itemOf = (line: number[]) => items[line[2] ?? 0];
  const receipt = await g.receive(
    lines.map((l) => ({ item: itemOf(l), quantity: l[0], rate: l[1] * K })),
    '2026-11-01'
  );
  const { name } = receipt;
  const rows = (await g.fyo.doc.getDoc(P, name)).items;
  /** The bill's line, from 1: it has those with units. */
  let billed: number[] = [];
  const placeOf = (line: number) =>
    billed.slice(0, line + 1).filter(Boolean).length;
  const notes: Paper[] = [];
  const backs: (Paper & { draft: string })[] = [];
  const bills: string[] = [];
  let today = 1;
  const page = async (its: string) =>
    JSON.stringify(
      (await withReceiptDiscount(g.fyo, { schemaName: P, name: its } as Any))
        .receiptDiscount ?? null
    );
  const submit = async (schemaName: string, its: string) =>
    (
      await g.fyo.doc.getDoc(schemaName, its, { skipDocumentCache: true })
    ).submit();
  const back = async (its: string, step: string) => {
    const draft = await page(its);
    await submit(P, its);
    backs.push({ name: its, step, draft });
  };
  const go = async (step: string) => {
    today += 1;
    const date = `2026-11-${String(today).padStart(2, '0')}`;
    const [what, how] = step.split(' ');
    const [units, price, nth] = how.split('@').map(Number);
    const line = lines.findIndex(([, p]) => p === price);
    if (what === 'bill') {
      const each = how.split(',').map(Number);
      if (!bills.length) billed = each;
      const doc = await g.post(
        PI,
        {
          party: 'NCC',
          date: day(date),
          account: g.acc('331'),
          backReference: name,
        },
        lines.flatMap(([, rate, n], l) =>
          each[l]
            ? [
                {
                  item: items[n ?? 0],
                  account: g.acc('3389'),
                  quantity: each[l],
                  rate: rate * K,
                  tax: VAT,
                  ...(off ? { itemDiscountPercent: off } : {}),
                },
              ]
            : []
        )
      );
      bills.push(doc.name);
    } else if (what === 'note') {
      const note = await g.write('create_draft_credit_note', {
        invoiceType: PI,
        invoice: bills[(nth || 1) - 1],
        date,
        returnReason: 'made up',
        lines: [
          { item: itemOf(lines[line]), line: placeOf(line), quantity: units },
        ],
      });
      await submit(PI, note.name);
      notes.push({ name: note.name, step: `${notes.length + 1}: ${how}` });
    } else if (what === 'goods') {
      const { drafts } = await g.write('draft_stock_return_for_note', {
        invoiceType: PI,
        note: notes[units - 1].name,
        date,
      });
      for (const d of drafts) await back(d.name, step);
    } else if (what === 'free') {
      const its = await g.write('draft_stock_return', {
        against: { schemaName: P, name },
        lines: [{ line: rows[line].name, quantity: units }],
        date,
      });
      await back(its.name, step);
    } else if (what === 'sell') {
      await g.ship(item, date, units);
    } else {
      const its = await g.post(
        P,
        { party: 'NCC', date: day(date), returnAgainst: name },
        step
          .split(' ')
          .slice(1)
          .map((x) => x.split('@').map(Number))
          .map(([n, p]) => ({
            item: itemOf(lines.find((l) => l[1] === p)!),
            location: g.location,
            quantity: -n,
            rate: p * K,
          }))
      );
      backs.push({ name: its.name, step, draft: '' });
    }
  };
  /** What left the stock with a goods return. */
  const went = async (its: string) =>
    (
      (await g.fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
        fields: ['quantity', 'value'],
        filters: { referenceType: P, referenceName: its },
      })) as { quantity: number; value: string }[]
    )
      .filter((x) => x.quantity < 0)
      .reduce((a, x) => a - Number(x.value), 0);
  /** What it posts on goods received, not yet invoiced. */
  const posts = async (its: string) =>
    (
      (await g.fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: ['debit', 'credit'],
        filters: { referenceName: its, account: g.acc('3389') },
      })) as { debit: string; credit: string }[]
    ).reduce((a, x) => a + Number(x.debit) - Number(x.credit), 0);
  const waits = async (to = END) => {
    const { notes: its, backs: those } = await waitingNotes(g.fyo, to);
    const stepOf = (list: Paper[]) => (x: { name: string }) =>
      list.find((p) => p.name === x.name)?.step ?? x.name;
    return [its.map(stepOf(notes)), those.map(stepOf(backs))];
  };
  /** What the list comes to, and what is on the account. */
  const sums = async () => {
    const { notes: its, backs: those } = await waitingNotes(g.fyo, END);
    const total = (list: { amount: Any }[]) =>
      list.reduce((a, x) => a + x.amount.float, 0);
    return [total(those) - total(its), (await g.balances('3389'))['3389']];
  };
  return { go, page, backs, went, posts, waits, sums };
}

/** The amounts on a page; null: it has no row. */
const amountOn = (page: string): number | null => {
  const rows: Any[] = JSON.parse(page)?.rows ?? [];
  if (!rows.length) return null;
  return rows.reduce(
    (a, r) => a + r.unbilled * Number(r.rate) + r.billed * Number(r.net),
    0
  );
};

/** What it says that the return posts; null where it says no such thing. */
const postsOn = (page: string): number | null => {
  const { ownCost, otherLine, carried }: Any = JSON.parse(page) ?? {};
  if (ownCost !== undefined) return Number(ownCost);
  return otherLine || carried ? null : amountOn(page);
};

const KINDS = [
  ['household', 0],
  ['tt133', 10],
] as [Any, number][];
const LINES = [
  [3, 80],
  [3, 120],
];
const TURNED = [...LINES].reverse();
const ORDERS: [number[][], string][] = [
  [
    LINES,
    'free 1@120; bill 1,1; note 1@80; goods 1; note 1@120; goods 2; bill 2,1',
  ],
  [
    LINES,
    'bill 1,1; free 1@80; note 1@80; note 1@120; goods 2; goods 1; bill 1,2',
  ],
  [LINES, 'bill 3,2; bare 2@120; note 1@120'],
  // After a sale these go at the average.
  [
    TURNED,
    'bill 1,1; note 1@80; free 1@80; note 1@120; sell 3; goods 2; goods 1; bill 2,1',
  ],
  [
    TURNED,
    'bill 1,1; sell 3; note 1@120; note 1@80; goods 2; goods 1; free 1@120; bill 1,2',
  ],
  [
    TURNED,
    'bill 1,1; note 1@80; goods 1; note 1@120; sell 3; goods 2; free 1@120; bill 1,2',
  ],
];

for (const [kind, off] of KINDS)
  for (const method of METHODS)
    test(`the page of a goods return: ${kind}, ${method}, ${off}% off`, async (t) => {
      for (const [lines, order] of ORDERS) {
        const c = await story(kind, method, off, lines);
        const seen = new Map<string, string>();
        let told = 0;
        for (const step of order.split('; ')) {
          await c.go(step);
          for (const { name, step: its, draft } of c.backs) {
            const page = await c.page(name);
            const on = amountOn(page);
            const went = await c.went(name);
            const isNew = !seen.has(name);
            if (isNew && draft && amountOn(draft) !== null)
              t.ok(
                Math.abs(amountOn(draft)! - went) < 1,
                `${its}: the draft has what it posts`
              );
            if (isNew && draft)
              t.equal(
                on === null,
                amountOn(draft) === null,
                `${its}: a row where its draft had one`
              );
            if (isNew && draft)
              t.equal(
                /"vat":true/.test(page),
                /"vat":true/.test(draft),
                `${its}: VAT, or a discount, as its draft said`
              );
            if (on !== null)
              t.ok(
                Math.abs(on - went) < 1,
                `${its}, after ${step}: ${on} on its page, ${went} went`
              );
            const says = postsOn(page);
            const posts = await c.posts(name);
            if (says !== null) told += 1;
            if (says !== null)
              t.ok(
                Math.abs(says - posts) < 1,
                `${its}, after ${step}: it says ${says}, and posts ${posts}`
              );
            const { rows = [] } = JSON.parse(page) ?? {};
            if (method === 'FIFO')
              t.notOk(
                rows.some((r: Any) => r.leftAt === 'average'),
                'no average, first in, first out'
              );
            // A row comes once a bill puts something on these goods, and stays.
            const was = seen.get(name);
            if (was && amountOn(was) !== null)
              t.equal(page, was, `${its}, after ${step}: its page stays`);
            seen.set(name, page);
          }
        }
        t.ok(
          [...seen.values()].every((p) => amountOn(p) !== null),
          'in the end each has its goods on its page'
        );
        t.ok(told > 0, `what they post is said ${told} times`);
        await closeAll();
      }
      t.end();
    });

for (const method of METHODS)
  test(`no bill yet: what leaves the stock, and what it posts: ${method}`, async (t) => {
    const c = await story('household', method, 0, LINES);
    for (const step of method === 'FIFO'
      ? ['sell 2', 'free 1@80']
      : ['free 1@80'])
      await c.go(step);
    const { draft, name } = c.backs[0];
    for (const page of [draft, await c.page(name)]) {
      const { rows, ownOut, ownCost, atAverage } = JSON.parse(page) ?? {};
      if (method === 'FIFO') {
        t.notOk(atAverage, 'no average, first in, first out');
        continue;
      }
      t.deepEqual([rows, atAverage], [[], true], 'no row');
      t.equal(Number(ownOut), await c.went(name), `${ownOut} left the stock`);
      t.equal(Number(ownCost), await c.posts(name), `it posts ${ownCost}`);
      t.notEqual(ownOut, ownCost, 'not the same');
    }
    await closeAll();
    t.end();
  });

for (const method of METHODS)
  test(`two lines of the same goods in one return: ${method}`, async (t) => {
    const c = await story('household', method, 0, LINES);
    await c.go('bill 3,3');
    await c.go('bare 1@120 1@120');
    const { name } = c.backs[0];
    const page = await c.page(name);
    const units = JSON.parse(page).rows.reduce(
      (a: number, r: Any) => a + r.units,
      0
    );
    t.equal(units, 2, 'each unit once');
    t.ok(Math.abs(amountOn(page)! - (await c.went(name))) < 1, 'what left');
    t.equal(postsOn(page), await c.posts(name), 'what it posts');
    await closeAll();
    t.end();
  });

test('a rounding at average cost is nothing to say', async (t) => {
  const c = await story('household', 'MovingAverage', 0, [
    [4, 80],
    [2, 80.001],
  ]);
  await c.go('free 1@80.001');
  const { name } = c.backs[0];
  const [went, posts] = [await c.went(name), await c.posts(name)];
  t.ok(went !== posts && Math.abs(went - posts) <= 1, `${went}, ${posts}`);
  t.equal(await c.page(name), 'null', 'its page says nothing');
  await closeAll();
  t.end();
});

test('three at the average, and what they had cost, to the đồng', async (t) => {
  const c = await story('household', 'MovingAverage', 0, [
    [5, 100],
    [2, 120],
  ]);
  for (const step of ['bill 5,2', 'note 3@100', 'goods 1']) await c.go(step);
  const [{ name, draft }] = c.backs;
  for (const page of [draft, await c.page(name)])
    t.equal(JSON.parse(page).ownCost, '330000.00', 'not 329,999.99999999998');
  t.equal(await c.posts(name), 330000, 'as it posts');
  await closeAll();
  t.end();
});

test('all of them went back before a bill, at average cost: no bill is named', async (t) => {
  const c = await story(2, 'MovingAverage', 0, [
    [2, 100],
    [4, 90],
    [3, 80],
  ]);
  await c.go('bare 2@100 4@90 3@80');
  t.equal(await c.page(c.backs[0].name), 'null', 'its page has no row');
  await closeAll();
  t.end();
});

test('part of the goods went for a note, one had no bill: no row at no price', async (t) => {
  const c = await story(2, 'FIFO', 0, [
    [5, 33.333],
    [3, 41.7],
    [3, 70, 1],
    [4, 110, 1],
  ]);
  const order =
    'bill 5,0,2,0; bill 0,0,0,3; note 5@33.333; note 1@70; sell 3; bare 4@33.333 1@41.7 3@70';
  for (const step of order.split('; ')) await c.go(step);
  const { rows } = JSON.parse(await c.page(c.backs[0].name));
  t.deepEqual(
    rows.map((r: Any) => [r.units, Number(r.rate)]),
    [[3, 70_000]],
    'only the goods whose bill put VAT on them'
  );
  await closeAll();
  t.end();
});

test('one of its goods has a bill, the other none', async (t) => {
  const others = [
    [3, 200, 1],
    [3, 240, 1],
  ];
  const c = await story('household', 'MovingAverage', 0, [...LINES, ...others]);
  await c.go('bill 3,3');
  await c.go('bare 1@120 1@240');
  const { name } = c.backs[0];
  const { rows, ownOut, ownCost } = JSON.parse(await c.page(name));
  t.equal(rows.length, 1, 'a row for the billed one');
  t.equal(Number(ownOut), await c.went(name), `both left at ${ownOut}`);
  t.equal(Number(ownCost), await c.posts(name), `and post ${ownCost}`);
  await closeAll();
  t.end();
});

test('which goods they were can’t be told: no row, not a wrong one', async (t) => {
  const c = await story('household', 'FIFO', 0, TURNED);
  const order = 'bill 2,1; bare 1@120; bare 1@80; bare 2@120; bare 1@120';
  for (const step of order.split('; ')) await c.go(step);
  const { name } = c.backs[3];
  t.equal(await c.went(name), 80_000, 'the last one left, at the other price');
  t.equal(await c.page(name), 'null', 'its page has no row');
  for (const { name: its, step } of c.backs.slice(0, 3))
    t.equal(amountOn(await c.page(its)), await c.went(its), step);
  await closeAll();
  t.end();
});

for (const [kind, off] of KINDS)
  for (const method of METHODS)
    test(`one goods return, a bill for one of its two units: ${kind}, ${method}`, async (t) => {
      const c = await story(kind, method, off, LINES);
      await c.go('bill 3,2');
      await c.go('bare 2@120');
      const [{ name }] = c.backs;
      const [row, ...others] = JSON.parse(await c.page(name)).rows;
      t.equal(others.length, 0, 'one row');
      t.deepEqual([row.unbilled, row.billed], [1, 1], 'one of each');
      const [rate, net] = [Number(row.rate), Number(row.net)];
      const went = await c.went(name);
      if (method === 'FIFO')
        t.deepEqual(
          [rate, net],
          [120_000, kind === 'household' ? 132_000 : 108_000],
          'the price of its line, and what the bill made of it'
        );
      else
        t.ok(
          rate === net && Math.abs(rate - went / 2) < 1,
          `at average cost each is ${went / 2}: ${rate} and ${net}`
        );
      t.equal(row.leftAt, method === 'FIFO' ? undefined : 'average');
      const posts = await c.posts(name);
      const { ownCost } = JSON.parse(await c.page(name));
      if (method === 'FIFO') t.equal(ownCost, undefined, 'the row says it');
      else t.equal(Number(ownCost), posts, `and the return posts ${posts}`);
      await closeAll();
      t.end();
    });

// All that was billed is credited in the end: today the bills put nothing on
// these goods.
const LATER = [
  ['note 2@33.333', 'note 5@41.7', 'bill 1,0', 'note 1@33.333@2'],
  [
    ...['note 1@33.333', 'goods 2', 'note 2@41.7', 'sell 1', 'note 2@41.7'],
    ...['bill 1,0', 'sell 1', 'note 1@33.333@2'],
  ],
];
for (const kind of ['tt133', 'household'])
  for (const [n, later] of LATER.entries())
    test(`later papers take no amounts off the page of a posted return: ${kind}, ${n}`, async (t) => {
      const c = await story(kind, 'FIFO', 7, [
        [5, 33.333],
        [5, 41.7],
      ]);
      for (const step of ['bill 4,5', 'note 2@33.333', 'goods 1'])
        await c.go(step);
      const { name } = c.backs[0];
      const page = await c.page(name);
      t.equal(amountOn(page), await c.went(name), 'it has what it posted');
      t.equal(/"vat":true/.test(page), kind === 'household', 'with VAT or not');
      for (const step of later) {
        await c.go(step);
        t.equal(await c.page(name), page, `after ${step}: the same`);
      }
      await closeAll();
      t.end();
    });

test('part of it is that of other goods: no row says that a bill was for them', async (t) => {
  const c = await story('household', 'FIFO', 7, [
    [5, 80],
    [5, 120],
    [4, 110, 1],
  ]);
  for (const step of ['bill 0,0,2', 'note 2@110', 'sell 2']) await c.go(step);
  await c.go('bare 5@80 1@110');
  const [{ name }] = c.backs;
  const { rows } = JSON.parse(await c.page(name));
  t.deepEqual(
    rows.filter((r: Any) => Number(r.rate) === 80 * K),
    [],
    'no bill was for those at 80,000'
  );
  await closeAll();
  t.end();
});

for (const off of [0, 7])
  test(`goods without a bill that left at an older price: nothing of a bill: ${off}%`, async (t) => {
    const g: Any = await goods('FIFO', 'tt133');
    const item = await g.item();
    await g.receive([{ item, quantity: 5, rate: 40 * K }], '2026-11-01');
    const { name } = await g.receive(
      [{ item, quantity: 5, rate: 33 * K }],
      '2026-11-02'
    );
    const on = (d: number, more: object) => ({
      party: 'NCC',
      date: day(`2026-11-0${d}`),
      ...more,
    });
    const back = await g.post(P, on(3, { returnAgainst: name }), [
      { item, location: g.location, quantity: -2, rate: 33 * K },
    ]);
    const page = async () =>
      (
        await withReceiptDiscount(g.fyo, {
          schemaName: P,
          name: back.name,
        } as Any)
      ).receiptDiscount?.rows ?? [];
    t.deepEqual(await page(), [], 'no bill: no row');
    await g.post(PI, on(4, { account: g.acc('331'), backReference: name }), [
      {
        ...{ item, account: g.acc('3389'), quantity: 5, rate: 33 * K },
        ...{ tax: VAT, ...(off ? { itemDiscountPercent: off } : {}) },
      },
    ]);
    t.deepEqual(
      (await page()).filter((x: Any) => x.billed),
      [],
      'nor once a bill has come: these had none'
    );
    await closeAll();
    t.end();
  });

test('Month end: a return is for the debit note it was entered for', async (t) => {
  const c = await story('tt133', 'FIFO', 10, [
    [4, 90],
    [4, 100],
  ]);
  for (const step of ['bill 3,4', 'free 1@90', 'note 2@90', 'note 1@90'])
    await c.go(step);
  await c.go('note 1@100');
  await c.go('goods 1');
  t.deepEqual(await c.waits(), [['2: 1@90', '3: 1@100'], []], 'two wait');
  await c.go('goods 2');
  t.deepEqual(await c.waits(), [['3: 1@100'], []], 'one waits');
  await c.go('goods 3');
  t.deepEqual(await c.waits(), [[], []], 'each return has its note');
  await closeAll();
  t.end();
});

// Issue 415: a debit note is for the goods of all the deliveries of its bill.
for (const method of METHODS)
  for (const prices of [
    [90, 80],
    [90, 90],
  ])
    test(`Month end: a bill in two deliveries: ${method}, ${prices.join()}`, async (t) => {
      const g: Any = await goods(method, 'tt133');
      const item = await g.item();
      const line = (quantity: number, price: number) => ({
        item,
        quantity,
        rate: price * K,
      });
      const head = (d: number, more: object = {}) => ({
        party: 'NCC',
        date: day(`2026-11-0${d}`),
        ...more,
      });
      const bill = await g.post(
        PI,
        head(1, { account: g.acc('331') }),
        prices.map((p) => ({ ...line(4, p), account: g.acc('3389'), tax: VAT }))
      );
      const receipts: Any[] = [];
      for (const [i, p] of prices.entries())
        receipts.push(
          await g.post(P, head(2 + i, { backReference: bill.name }), [
            { ...line(4, p), location: g.location },
          ])
        );
      const { name: note } = await g.write('create_draft_credit_note', {
        invoiceType: PI,
        invoice: bill.name,
        date: '2026-11-04',
        returnReason: 'made up',
        lines: [
          { item, line: 1, quantity: 3 },
          { item, line: 2, quantity: 1 },
        ],
      });
      await (await g.fyo.doc.getDoc(PI, note)).submit();
      const waits = async () => {
        const { notes, backs } = await waitingNotes(g.fyo, END);
        return [
          notes.map((n) => [
            n.name,
            n.receipt,
            n.goods[0].units,
            Math.round(n.amount.float),
          ]),
          backs.map((b) => b.name),
        ];
      };
      const send = (d: number, i: number, units: number) =>
        g.post(
          P,
          head(d, { returnAgainst: receipts[i].name, backReference: note }),
          [{ ...line(-units, prices[i]), location: g.location }]
        );
      const [a, b] = prices.map((p) => p * K);
      const [first, second] = receipts.map((r) => r.name);
      t.deepEqual(
        await waits(),
        [[[note, first, 4, 3 * a + b]], []],
        'the note waits, once, for all four'
      );
      const back = await send(5, 1, 1);
      t.deepEqual(
        await waits(),
        [[[note, first, 3, 3 * a]], []],
        'one went back from the second delivery: three wait'
      );
      await send(6, 0, 3);
      t.deepEqual(await waits(), [[], []], 'all went back: nothing waits');
      await (await g.fyo.doc.getDoc(P, back.name)).cancel();
      t.deepEqual(
        await waits(),
        [[[note, second, 1, b]], []],
        'the one of the second delivery waits again'
      );
      await closeAll();
      t.end();
    });

// Issue 415: one went back at another price than the debit note is for.
for (const method of METHODS)
  for (const kind of ['tt133', 'household'])
    for (const parts of [1, 2])
      test(`Month end: another line's went back: ${method}, ${kind}, ${parts} deliveries`, async (t) => {
        const g: Any = await goods(method, kind as Any);
        const item = await g.item();
        const vat = kind === 'household' ? 1.1 : 1;
        const [a, b] = [90 * K, 80 * K];
        const on = (d: number, more: object) => ({
          party: 'NCC',
          date: day(`2026-11-0${d}`),
          ...more,
        });
        const bill = await g.post(
          PI,
          on(1, { account: g.acc('331') }),
          [a, b].map((rate) => ({
            item,
            account: g.acc('3389'),
            quantity: 6,
            rate,
            tax: VAT,
          }))
        );
        const receipts: Any[] = [];
        for (let i = 0; i < parts; i++)
          receipts.push(
            await g.post(
              P,
              on(2 + i, { backReference: bill.name }),
              [a, b].map((p) => ({
                item,
                location: g.location,
                quantity: 6 / parts,
                rate: p * vat,
              }))
            )
          );
        const said = async () => {
          const its = (await g.read('get_period_close_check', {
            fromDate: '2026-11-01',
            toDate: '2026-12-31',
          })) as Any;
          return (its.openAfterReturns?.receipts ?? []).map((x: Any) => [
            x.receipt,
            Number(x.amount),
          ]);
        };
        const { name: note } = await g.write('create_draft_credit_note', {
          invoiceType: PI,
          invoice: bill.name,
          date: '2026-11-05',
          returnReason: 'made up',
          lines: [{ item, line: 1, quantity: 1 }],
        });
        await (await g.fyo.doc.getDoc(PI, note)).submit();
        t.deepEqual(await said(), [], 'not while the note waits');
        const [{ name }] = receipts.slice(-1);
        const back = (d: number, rate: number) =>
          g.post(P, on(d, { returnAgainst: name, backReference: note }), [
            { item, location: g.location, quantity: -1, rate: rate * vat },
          ]);
        const wrong = await back(6, b);
        t.deepEqual(
          await said(),
          [[name, Math.round((b - a) * vat)]],
          'what stays open is named'
        );
        await (await g.fyo.doc.getDoc(P, wrong.name)).cancel();
        await back(7, a);
        t.deepEqual(await said(), [], 'the right one went back: nothing');
        await closeAll();
        t.end();
      });

test('a bill made from a receipt, and a receipt from the bill: one group', async (t) => {
  const g: Any = await goods('FIFO', 'tt133');
  const item = await g.item();
  const first = await g.receive(
    [{ item, quantity: 5, rate: 90 * K }],
    '2026-11-01'
  );
  const bill = await g.post(
    PI,
    {
      ...{ party: 'NCC', date: day('2026-11-02'), account: g.acc('331') },
      backReference: first.name,
    },
    [90 * K, 80 * K].map((rate) => ({
      ...{ item, account: g.acc('3389'), quantity: 5, rate, tax: VAT },
    }))
  );
  const next = await g.post(
    P,
    { party: 'NCC', date: day('2026-11-03'), backReference: bill.name },
    [{ item, location: g.location, quantity: 5, rate: 80 * K }]
  );
  const { name: note } = await g.write('create_draft_credit_note', {
    ...{ invoiceType: PI, invoice: bill.name, date: '2026-11-05' },
    returnReason: 'made up',
    lines: [{ item, line: 2, quantity: 2 }],
  });
  await (await g.fyo.doc.getDoc(PI, note)).submit();
  const { notes } = await waitingNotes(g.fyo, END);
  t.deepEqual(
    notes.map((n: Any) => [n.name, n.receipt, n.amount.float]),
    [[note, next.name, 160 * K]],
    'Month end: two wait, of the second delivery'
  );
  for (const { name } of [first, next]) {
    const on = (await onReceipt(g.fyo, name))!;
    t.deepEqual(
      on.notes.map((n) => [n.name, n.units]),
      [[note, 2]],
      `${name}: the notice on a draft says the same`
    );
  }
  await closeAll();
  t.end();
});

test('a receipt with two bills, one of them delivered later: one group', async (t) => {
  const g: Any = await goods('FIFO', 'tt133');
  const [item, other] = [await g.item(), await g.item()];
  const first = await g.receive(
    [{ item, quantity: 5, rate: 90 * K }],
    '2026-11-01'
  );
  const bill = (d: number, lines: number[][]) =>
    g.post(
      PI,
      {
        ...{ party: 'NCC', date: day(`2026-11-0${d}`), account: g.acc('331') },
        backReference: first.name,
      },
      lines.map(([quantity, price, is]) => ({
        item: is ? other : item,
        ...{
          account: g.acc('3389'),
          quantity,
          rate: price * K,
          tax: VAT,
        },
      }))
    );
  const one = await bill(2, [[3, 90]]);
  const two = await bill(3, [
    [2, 90],
    [5, 80, 1],
  ]);
  const next = await g.post(
    P,
    { party: 'NCC', date: day('2026-11-04'), backReference: two.name },
    [{ item: other, location: g.location, quantity: 5, rate: 80 * K }]
  );
  const { name: note } = await g.write('create_draft_credit_note', {
    ...{ invoiceType: PI, invoice: one.name, date: '2026-11-05' },
    returnReason: 'made up',
    lines: [{ item, line: 1, quantity: 1 }],
  });
  await (await g.fyo.doc.getDoc(PI, note)).submit();
  const { notes } = await waitingNotes(g.fyo, END);
  t.deepEqual(
    notes.map((n: Any) => [n.name, n.receipt]),
    [[note, first.name]],
    "Month end: one waits, of its own bill's receipt"
  );
  for (const { name } of [first, next])
    t.deepEqual(
      (await onReceipt(g.fyo, name))!.notes.map((n) => [n.name, n.units]),
      [[note, 1]],
      `${name}: the notice on a draft says the same`
    );
  await closeAll();
  t.end();
});

test('Month end: the goods came in at the price before the discount: as before', async (t) => {
  const g: Any = await goods('FIFO', 'tt133');
  const item = await g.item();
  const on = (d: number, more: object) => ({
    party: 'NCC',
    date: day(`2026-11-0${d}`),
    ...more,
  });
  const bill = await g.post(
    PI,
    on(1, { account: g.acc('331') }),
    [90 * K, 80 * K].map((rate) => ({
      ...{ item, account: g.acc('3389'), quantity: 6, rate, tax: VAT },
      itemDiscountPercent: 5,
    }))
  );
  const { name } = await g.post(
    P,
    on(2, { backReference: bill.name }),
    [90 * K, 80 * K].map((rate) => ({
      ...{ item, location: g.location, quantity: 6, rate },
    }))
  );
  const { name: note } = await g.write('create_draft_credit_note', {
    ...{ invoiceType: PI, invoice: bill.name, date: '2026-11-05' },
    returnReason: 'made up',
    lines: [{ item, line: 1, quantity: 1 }],
  });
  await (await g.fyo.doc.getDoc(PI, note)).submit();
  await g.post(P, on(6, { returnAgainst: name, backReference: note }), [
    { item, location: g.location, quantity: -1, rate: 90 * K },
  ]);
  const its = (await g.read('get_period_close_check', {
    fromDate: '2026-11-01',
    toDate: '2026-12-31',
  })) as Any;
  t.deepEqual(
    (its.openAfterReturns?.receipts ?? []).map((x: Any) => x.receipt),
    [name],
    'the receipt is named'
  );
  await closeAll();
  t.end();
});

for (const [off, came] of [
  [0, [100, 110]],
  [10, [90, 100]],
])
  test(`Month end: the receipts have other prices than the bill: not named, ${off}% off`, async (t) => {
    const g: Any = await goods('FIFO', 'tt133');
    const item = await g.item();
    const on = (d: number, more: object) => ({
      party: 'NCC',
      date: day(`2026-11-0${d}`),
      ...more,
    });
    const bill = await g.post(PI, on(1, { account: g.acc('331') }), [
      {
        item,
        account: g.acc('3389'),
        quantity: 10,
        rate: 100 * K,
        tax: VAT,
        ...(off ? { itemDiscountPercent: off } : {}),
      },
    ]);
    const receipts: Any[] = [];
    for (const [quantity, rate] of [
      [6, (came as number[])[0] * K],
      [4, (came as number[])[1] * K],
    ])
      receipts.push(
        await g.post(P, on(2, { backReference: bill.name }), [
          { item, location: g.location, quantity, rate },
        ])
      );
    const { name: note } = await g.write('create_draft_credit_note', {
      invoiceType: PI,
      invoice: bill.name,
      date: '2026-11-05',
      returnReason: 'made up',
      lines: [{ item, line: 1, quantity: 2 }],
    });
    await (await g.fyo.doc.getDoc(PI, note)).submit();
    await g.post(
      P,
      on(6, { returnAgainst: receipts[0].name, backReference: note }),
      [
        {
          item,
          location: g.location,
          quantity: -2,
          rate: (came as number[])[0] * K,
        },
      ]
    );
    const its = (await g.read('get_period_close_check', {
      fromDate: '2026-11-01',
      toDate: '2026-12-31',
    })) as Any;
    t.deepEqual(
      its.openAfterReturns?.receipts ?? [],
      [],
      'no goods return left it'
    );
    await closeAll();
    t.end();
  });

// [step, the notes and the returns that Month end names after it]
const MISSING: [string, string[], string[]][][] = [
  [
    ['bill 3,3', [], []],
    ['bare 1@80', [], ['bare 1@80']],
    ['bare 1@120', [], ['bare 1@80', 'bare 1@120']],
    ['note 1@80', [], ['bare 1@120']],
    ['note 1@120', [], []],
  ],
  // One without its note goes at the price of the note that waits, and counts
  // as its goods: the return that comes for the note has none then.
  [
    ['bill 3,3', [], []],
    ['note 1@120', ['1: 1@120'], []],
    ['note 1@120', ['1: 1@120', '2: 1@120'], []],
    ['goods 2', ['1: 1@120'], []],
    ['bare 1@80', [], []],
    ['goods 1', [], ['goods 1']],
    ['note 1@80', [], []],
  ],
];

for (const [kind, off] of KINDS)
  for (const [n, steps] of MISSING.entries())
    test(`Month end: a debit note is missing: ${kind}, ${n + 1}`, async (t) => {
      const c = await story(kind, 'FIFO', off, LINES);
      for (const [step, notes, backs] of steps) {
        await c.go(step);
        t.deepEqual(await c.waits(), [notes, backs], `after ${step}`);
        const [named, open] = await c.sums();
        t.equal(named, open, `after ${step}: what they come to is on 3389`);
      }
      await closeAll();
      t.end();
    });

test('close', closeAll);
