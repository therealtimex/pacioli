/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 379: goods sent back after their bill, whose replacement came with a
 * goods receipt made from the order. Month end asked for a debit note for goods
 * that are here again. What is right stands by hand: the bill's units that
 * aren't here, at the bill's price with its VAT, 110,000 each. Made up.
 */
import test from 'tape';
import { knexOf } from './dbFailures';
import { Any, closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

const PI = 'PurchaseInvoice';
const PR = 'PurchaseReceipt';
type Method = 'FIFO' | 'MovingAverage';

async function company(kind: Any, method: Method) {
  const c = (await goods(method, kind)) as Any;
  let n = 1;
  const date = () => `2026-08-${String(++n).padStart(2, '0')}`;
  const post = async (schemaName: string, name: string) => {
    await (await c.fyo.doc.getDoc(schemaName, name)).submit();
    return name;
  };
  const sent = async (
    schemaName: string,
    name: string,
    units: number,
    on = date()
  ) => {
    const doc = await (await c.fyo.doc.getDoc(schemaName, name)).getReturnDoc();
    for (const l of doc.items) await l.set('quantity', -units);
    await doc.set('date', day(on));
    if (schemaName === PI) await doc.set('returnReason', 'Trả hàng');
    await doc.sync();
    return post(schemaName, doc.name);
  };
  const order = async (quantity: number) => {
    n = 1;
    const item = await c.item();
    const { name } = await c.write('create_draft_purchase_order', {
      ...{ party: 'NCC', date: '2026-08-01' },
      items: [{ item, quantity, rate: '100000', tax: VAT }],
    });
    await c.write('confirm_order', { order: name });
    const { lines } = (await c.read('get_order', { order: name })).order;
    const its = (units: number, on: string) => ({
      ...{ order: name, date: on },
      lines: [{ orderItem: lines[0].orderItem, quantity: units }],
    });
    return {
      item,
      receive: async (units: number, on = date()) =>
        post(
          PR,
          (
            await c.write('draft_receipt_from_order', {
              ...{ ...its(units, on), location: c.location },
            })
          ).draft.name
        ),
      bill: async (units: number) =>
        post(
          PI,
          (await c.write('draft_invoice_from_order', its(units, date()))).draft
            .name
        ),
      /** As amend_order leaves it, which the tests' own approval refuses. */
      amend: async (units: number) =>
        c.fyo.db.update('PurchaseOrderItem', {
          ...{ name: lines[0].orderItem, quantity: units },
        }),
    };
  };
  const fromBill = async (invoice: string, units: number, on = date()) => {
    const { name } = await c.write('draft_receipt_from_invoice', {
      ...{ invoice, date: on, location: c.location },
    });
    const doc = await c.fyo.doc.getDoc(PR, name);
    await doc.items[0].set('quantity', units);
    await doc.sync();
    return post(PR, name);
  };
  const back = (receipt: string, units: number) => sent(PR, receipt, units);
  const sentBack = (receipt: string, units: number, on: string) =>
    sent(PR, receipt, units, on);
  const note = (bill: string, units: number, on?: string) =>
    sent(PI, bill, units, on);
  /** By goods return: the units and the amount to get a debit note for. */
  const owed = async (month = '08', last = '31') => {
    const { backsWithoutNote } = await c.read('get_period_close_check', {
      ...{ fromDate: `2026-${month}-01`, toDate: `2026-${month}-${last}` },
    });
    return (backsWithoutNote?.documents ?? [])
      .map((x: Any) => [
        ...[x.name, x.goods[0].units, Number(x.owed), Number(x.amount)],
      ])
      .sort((a: Any, b: Any) => (a[0] < b[0] ? -1 : 1));
  };
  /** An order, its bill, and what came from that. */
  const start = async (ordered: number, billed: number, came: number) => {
    const o = await order(ordered);
    const bill = await o.bill(billed);
    return { ...o, bill2: o.bill, bill, first: await fromBill(bill, came) };
  };
  const alone = (item: string, quantity: number) =>
    c.receive([{ item, quantity, rate: 100000 }], date());
  /** A bill typed by hand: it names no order and no goods receipt. */
  const typed = async (item: string, quantity: number, on = date()) =>
    post(
      PI,
      (
        await c.write('create_draft_purchase_invoice', {
          ...{ party: 'NCC', date: on },
          items: [{ item, quantity, rate: '100000', tax: VAT }],
        })
      ).name
    );
  return {
    ...c,
    order,
    fromBill,
    back,
    note,
    owed,
    start,
    alone,
    typed,
    sentBack,
  };
}

/** What each does, then the units of its first goods return still missing. */
const CASES: [string, number, (h: Any) => Promise<string>][] = [
  [
    'nothing came for them',
    2,
    async (h) => h.back((await h.start(6, 6, 6)).first, 2),
  ],
  [
    'all came again from the order',
    0,
    async (h) => {
      const x = await h.start(6, 6, 6);
      const back = await h.back(x.first, 2);
      await x.receive(2);
      return back;
    },
  ],
  [
    'one of the two came again',
    1,
    async (h) => {
      const x = await h.start(6, 6, 6);
      const back = await h.back(x.first, 2);
      await x.receive(1);
      return back;
    },
  ],
  [
    'they came again from the bill',
    0,
    async (h) => {
      const x = await h.start(6, 6, 6);
      const back = await h.back(x.first, 2);
      await h.fromBill(x.bill, 2);
      return back;
    },
  ],
  [
    'what came from the order was the rest of the bill',
    2,
    async (h) => {
      const x = await h.start(6, 6, 4);
      await x.receive(2);
      return h.back(x.first, 2);
    },
  ],
  [
    'what came can be the rest of the order',
    2,
    async (h) => {
      const x = await h.start(8, 6, 6);
      const back = await h.back(x.first, 2);
      await x.receive(2);
      return back;
    },
  ],
  [
    'the rest of the order and the new ones came',
    0,
    async (h) => {
      const x = await h.start(8, 6, 6);
      const back = await h.back(x.first, 2);
      await x.receive(4);
      return back;
    },
  ],
  [
    'the new ones went back too',
    2,
    async (h) => {
      const x = await h.start(6, 6, 6);
      const back = await h.back(x.first, 2);
      await h.back(await x.receive(2), 2);
      return back;
    },
  ],
  [
    'none came, and the order was made smaller',
    2,
    async (h) => {
      const x = await h.start(8, 6, 6);
      const back = await h.back(x.first, 2);
      await x.amend(6);
      return back;
    },
  ],
  [
    'one came again, and the supplier credited the other',
    0,
    async (h) => {
      const x = await h.start(6, 6, 6);
      const back = await h.back(x.first, 2);
      await x.receive(1);
      await h.note(x.bill, 1);
      return back;
    },
  ],
  [
    'one credited, and the rest of the order came',
    1,
    async (h) => {
      const x = await h.start(8, 6, 6);
      const back = await h.back(x.first, 2);
      await h.note(x.bill, 1);
      await x.receive(2);
      return back;
    },
  ],
  [
    'the first two credited, ordered and billed again, then two more back',
    2,
    async (h) => {
      const x = await h.start(6, 6, 6);
      await h.back(x.first, 2);
      await h.note(x.bill, 2);
      await x.receive(2);
      await x.bill2(2);
      return h.back(x.first, 2);
    },
  ],
  [
    'the bill was made from the receipt',
    0,
    async (h) => {
      const o = await h.order(6);
      const first = await o.receive(6);
      const { name } = await h.write('draft_invoice_from_receipt', {
        ...{ receipt: first, date: '2026-08-20' },
      });
      await (await h.fyo.doc.getDoc(PI, name)).submit();
      const back = await h.back(first, 2);
      await o.receive(2);
      return back;
    },
  ],
  [
    'new ones came on a receipt by itself: no order says so',
    2,
    async (h) => {
      const x = await h.start(6, 6, 6);
      const back = await h.back(x.first, 2);
      await h.alone(x.item, 2);
      return back;
    },
  ],
  [
    'the supplier billed the new ones too, on a typed bill',
    2,
    async (h) => {
      const x = await h.start(6, 6, 6);
      const back = await h.back(x.first, 2);
      await x.receive(2);
      await h.typed(x.item, 2);
      return back;
    },
  ],
  [
    'and gave credit on that typed bill',
    0,
    async (h) => {
      const x = await h.start(6, 6, 6);
      const back = await h.back(x.first, 2);
      await x.receive(2);
      await h.note(await h.typed(x.item, 2), 2);
      return back;
    },
  ],
  [
    'a typed bill with its own goods',
    0,
    async (h) => {
      const x = await h.start(6, 6, 6);
      const back = await h.back(x.first, 2);
      await x.receive(2);
      await h.fromBill(await h.typed(x.item, 3), 3);
      return back;
    },
  ],
  [
    'the first two credited, the new ones on a typed bill, then two more back',
    2,
    async (h) => {
      const x = await h.start(6, 6, 6);
      await h.back(x.first, 2);
      await h.note(x.bill, 2);
      await x.receive(2);
      await h.typed(x.item, 2);
      return h.back(x.first, 2);
    },
  ],
];

for (const kind of ['household', 'tt133'])
  for (const method of ['MovingAverage', 'FIFO'] as Method[]) {
    test(`issue 379: ${kind}, ${method}: goods replaced from the order`, async (t) => {
      const h: Any = await company(kind, method);
      const wanted = [];
      const each = kind === 'household' ? 110_000 : 100_000;
      for (const [name, units, act] of CASES) {
        const back = await act(h);
        if (units) wanted.push([back, units, units * 110_000, units * each]);
        t.deepEqual(await h.owed(), wanted, name);
      }
      await closeAll();
      t.end();
    });
  }

test('issue 379: two goods returns: the first is replaced first', async (t) => {
  const h: Any = await company('tt133', 'MovingAverage');
  const x = await h.start(6, 6, 6);
  const one = await h.back(x.first, 1);
  const two = await h.back(x.first, 2);
  const of = (name: string, n: number) => [name, n, n * 110_000, n * 100_000];
  t.deepEqual(await h.owed(), [of(one, 1), of(two, 2)], 'none came');
  await x.receive(1);
  t.deepEqual(await h.owed(), [of(two, 2)], 'one came');
  await x.receive(1);
  t.deepEqual(await h.owed(), [of(two, 1)], 'two came');
  await h.note(x.bill, 1);
  t.deepEqual(await h.owed(), [], 'the debit note for the third');
  await closeAll();
  t.end();
});

test('issue 379: the debit note of the month after is still named', async (t) => {
  const h: Any = await company('tt133', 'MovingAverage');
  const x = await h.start(6, 6, 6);
  const back = await h.back(x.first, 2);
  await h.note(x.bill, 2, '2026-09-03');
  t.deepEqual(await h.owed(), [[back, 2, 220_000, 200_000]], 'in August');
  t.deepEqual(await h.owed('09', '30'), [], 'not in September');
  await closeAll();
  t.end();
});

for (const from of ['the order', 'the bill'])
  test(`issue 379: new ones from ${from} came the month after`, async (t) => {
    const h: Any = await company('tt133', 'MovingAverage');
    const x = await h.start(6, 6, 6);
    const back = await h.back(x.first, 2);
    t.deepEqual(await h.owed(), [[back, 2, 220_000, 200_000]], 'before');
    if (from === 'the order') await x.receive(2, '2026-09-03');
    else await h.fromBill(x.bill, 2, '2026-09-03');
    t.deepEqual(await h.owed(), [], 'August, looked at again');
    t.deepEqual(await h.owed('09', '30'), [], 'not in September');
    await closeAll();
    t.end();
  });

test('issue 475: new ones of the month after went back again, or were billed', async (t) => {
  const h: Any = await company('tt133', 'MovingAverage');
  const x = await h.start(6, 6, 6);
  const back = await h.back(x.first, 2);
  const again = await x.receive(2, '2026-09-03');
  t.deepEqual(await h.owed(), [], 'they are here');
  await h.sentBack(again, 2, '2026-09-04');
  // The first one: the second was of goods with no bill.
  const its = [[back, 2, 220_000, 200_000]];
  t.deepEqual(await h.owed(), its, 'in August: none came to stay');
  t.deepEqual(await h.owed('09', '30'), its, 'in September');
  await x.receive(2, '2026-09-05');
  t.deepEqual(await h.owed(), [], 'and new ones for those');
  await h.typed(x.item, 2, '2026-09-06');
  t.deepEqual(await h.owed(), [], "the bill for them isn't in August");
  t.deepEqual(await h.owed('09', '30'), its, 'but in September');
  await closeAll();
  t.end();
});

for (const [units, left] of [
  [2, 2],
  [3, 1],
  [4, 0],
])
  test(`issue 475: two bills on one order, 2 back of each, ${units} came again`, async (t) => {
    const h: Any = await company('tt133', 'MovingAverage');
    const o = await h.order(12);
    const firsts = [];
    for (let i = 0; i < 2; i++)
      firsts.push(await h.fromBill(await o.bill(6), 6));
    const backs = [await h.back(firsts[0], 2), await h.back(firsts[1], 2)];
    await o.receive(units);
    t.deepEqual(
      await h.owed(),
      left ? [[backs[1], left, left * 110_000, left * 100_000]] : [],
      'only what is still missing, of the one that went back last'
    );
    await closeAll();
    t.end();
  });

test('issue 475: more typed bills of the item than one question to the database can name', async (t) => {
  const h: Any = await company('tt133', 'MovingAverage');
  const x = await h.start(6, 6, 6);
  const back = await h.back(x.first, 2);
  await x.receive(2);
  // Each with its own goods, but for the last one: that one is asked about.
  const bill = await h.typed(x.item, 1);
  const own = await h.fromBill(bill, 1);
  const knex = await knexOf(h.fyo);
  const MANY = 33_000;
  for (const [schemaName, name] of [
    [PI, bill],
    [PR, own],
  ]) {
    const [doc] = await knex(schemaName).where({ name });
    const lines = await knex(`${schemaName}Item`).where({ parent: name });
    const nameOf = (of: string, i: number) => `${of}-${i}`;
    const copies = Array.from({ length: MANY }, (_, i) => i);
    const put = (table: string, rows: Any[]) =>
      knex.transaction((tx: Any) => tx.batchInsert(table, rows, 100));
    await put(
      schemaName,
      copies.map((i) => ({
        ...{ ...doc, name: nameOf(name, i) },
        ...(schemaName === PR ? { backReference: nameOf(bill, i) } : {}),
      }))
    );
    await put(
      `${schemaName}Item`,
      copies.map((i) => ({
        ...{ ...lines[0], name: nameOf(lines[0].name, i) },
        parent: nameOf(name, i),
      }))
    );
  }
  t.deepEqual(await h.owed(), [], 'all of them have their goods');
  await knex(PR)
    .where({ name: `${own}-${MANY - 1}` })
    .update({ cancelled: 1 });
  t.deepEqual(await h.owed(), [[back, 1, 110_000, 100_000]], 'but one');
  // The copies have no entries in the ledger: they go before the books close.
  for (const [schemaName, name] of [
    [PI, bill],
    [PR, own],
  ]) {
    await knex(`${schemaName}Item`).where('parent', 'like', `${name}-%`).del();
    await knex(schemaName).where('name', 'like', `${name}-%`).del();
  }
  await closeAll();
  t.end();
});
