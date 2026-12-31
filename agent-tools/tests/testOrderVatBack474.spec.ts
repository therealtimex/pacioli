/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 474: goods received from their bill went back, and new ones came with a
 * goods receipt made from the order, in a household: its VAT isn't in their
 * cost. Month end names that VAT, and the goods still owed for beside it (issue
 * 379); together they are what is open on 3389. By hand: 100,000 each and
 * 10,000 VAT. Made up.
 */
import { receivedNotBilled } from 'models/inventory/receivedNotBilled';
import test from 'tape';
import { Any, closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

const PI = 'PurchaseInvoice';
const PR = 'PurchaseReceipt';

async function company(kind: Any, method: Any) {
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
  const ordered = async (quantity = 6) => {
    const item = await c.item();
    const { name } = await c.write('create_draft_purchase_order', {
      ...{ party: 'NCC', date: '2026-08-01' },
      items: [{ item, quantity, rate: '100000', tax: VAT }],
    });
    await c.write('confirm_order', { order: name });
    const { lines } = (await c.read('get_order', { order: name })).order;
    const its = (units: number, on = date()) => ({
      ...{ order: name, date: on },
      lines: [{ orderItem: lines[0].orderItem, quantity: units }],
    });
    const drafted = (units: number, on?: string) =>
      c.write('draft_receipt_from_order', {
        ...{ ...its(units, on), location: c.location },
      });
    const receive = async (units: number, on?: string) =>
      post(PR, (await drafted(units, on)).draft.name);
    return { item, its, drafted, receive };
  };
  /** An order, its bill for 6, and `came` of them received from that. */
  const start = async (quantity = 6, came = 6, rate = 100000) => {
    const o = await ordered(quantity);
    const made = await c.write('draft_invoice_from_order', o.its(6));
    const its6 = await c.fyo.doc.getDoc(PI, made.draft.name);
    await its6.items[0].set('rate', c.fyo.pesa(rate));
    await its6.sync();
    const bill = await post(PI, made.draft.name);
    /** `units`, or what is left of the bill. */
    const fromBill = async (units?: number) => {
      const { name } = await c.write('draft_receipt_from_invoice', {
        ...{ invoice: bill, date: date(), location: c.location },
      });
      const doc = await c.fyo.doc.getDoc(PR, name);
      if (units) await doc.items[0].set('quantity', units);
      await doc.sync();
      return post(PR, name);
    };
    return { ...o, bill, first: await fromBill(came), fromBill };
  };
  const seen = async (month = '08', last = '31') => {
    const x = await c.read('get_period_close_check', {
      ...{ fromDate: `2026-${month}-01`, toDate: `2026-${month}-${last}` },
    });
    return {
      words: (x.orderVatLeft?.receipts ?? []).map((r: Any) => r.words.en),
      vat: (x.orderVatLeft?.receipts ?? []).map((r: Any) => Number(r.amount)),
      owed: (x.backsWithoutNote?.documents ?? []).map((r: Any) =>
        Number(r.owed)
      ),
      price: (x.otherPrices?.receipts ?? []).map((r: Any) => Number(r.amount)),
      open: (await c.balances('3389'))['3389'],
    };
  };
  return {
    ...{ ...c, ordered, start, seen },
    cancel: async (name: string) => (await c.fyo.doc.getDoc(PR, name)).cancel(),
    back: (receipt: string, units: number, on?: string) =>
      sent(PR, receipt, units, on),
    note: (bill: string, units: number, on?: string) =>
      sent(PI, bill, units, on),
  };
}

interface Case {
  name: string;
  /** What Month end names: this VAT, and these amounts owed for goods. */
  vat: number[];
  owed: number[];
  /** On 3389. */
  open: number;
  act: (h: Any) => Promise<Any>;
}
const CASES: Case[] = [
  {
    name: 'nothing came for them',
    ...{ vat: [], owed: [220000], open: 220000 },
    act: async (h) => {
      const x = await h.start();
      return h.back(x.first, 2);
    },
  },
  {
    name: 'all came again from the order',
    ...{ vat: [-20000], owed: [], open: 20000 },
    act: async (h) => {
      const x = await h.start();
      await h.back(x.first, 2);
      return x.receive(2);
    },
  },
  {
    name: 'one of the two came again',
    ...{ vat: [-10000], owed: [110000], open: 120000 },
    act: async (h) => {
      const x = await h.start();
      await h.back(x.first, 2);
      return x.receive(1);
    },
  },
  {
    name: 'one came again, and the supplier credited the other',
    ...{ vat: [-10000], owed: [], open: 10000 },
    act: async (h) => {
      const x = await h.start();
      await h.back(x.first, 2);
      await x.receive(1);
      return h.note(x.bill, 1);
    },
  },
  {
    name: 'they came again from the bill',
    ...{ vat: [], owed: [], open: 0 },
    act: async (h) => {
      const x = await h.start();
      await h.back(x.first, 2);
      return x.fromBill(2);
    },
  },
  {
    name: 'what came from the order was the rest of the bill',
    ...{ vat: [-20000], owed: [220000], open: 240000 },
    act: async (h) => {
      const x = await h.start(6, 4);
      await x.receive(2);
      return h.back(x.first, 2);
    },
  },
  {
    name: 'what came can be the rest of the order',
    ...{ vat: [], owed: [220000], open: 20000 },
    act: async (h) => {
      const x = await h.start(8);
      await h.back(x.first, 2);
      return x.receive(2);
    },
  },
  {
    name: 'the rest of the order and the new ones came',
    ...{ vat: [-20000], owed: [], open: -180000 },
    act: async (h) => {
      const x = await h.start(8);
      await h.back(x.first, 2);
      return x.receive(4);
    },
  },
  {
    name: 'the new ones went back too',
    ...{ vat: [], owed: [220000], open: 220000 },
    act: async (h) => {
      const x = await h.start();
      await h.back(x.first, 2);
      return h.back(await x.receive(2), 2);
    },
  },
  {
    name: 'credited, and then the rest of the order came',
    ...{ vat: [], owed: [], open: -200000 },
    act: async (h) => {
      const x = await h.start(8);
      await h.back(x.first, 2);
      await h.note(x.bill, 2);
      return x.receive(2);
    },
  },
  {
    name: 'sent back twice, one of the three came again',
    ...{ vat: [-10000], owed: [220000], open: 230000 },
    act: async (h) => {
      const x = await h.start();
      await h.back(x.first, 1);
      await h.back(x.first, 2);
      return x.receive(1);
    },
  },
  // Six billed, four from the bill and two by the order: two went back.
  ...[6, 8, 10].map((of) => ({
    name: `both credited, ordered ${of}`,
    ...{ vat: [-20000], owed: [], open: 20000 },
    act: async (h: Any) => {
      const x = await h.start(of, 4);
      await x.receive(2);
      await h.back(x.first, 2);
      return h.note(x.bill, 2);
    },
  })),
  {
    name: 'both credited before the two by the order came',
    ...{ vat: [-20000], owed: [], open: 20000 },
    act: async (h) => {
      const x = await h.start(10, 4);
      await h.back(x.first, 2);
      await h.note(x.bill, 2);
      return x.receive(2);
    },
  },
  {
    name: 'one of the two credited, and more of the order to come',
    ...{ vat: [-20000], owed: [110000], open: 130000 },
    act: async (h) => {
      const x = await h.start(10, 4);
      await x.receive(2);
      await h.back(x.first, 2);
      return h.note(x.bill, 1);
    },
  },
];

for (const kind of ['household', 'tt133'])
  for (const method of ['MovingAverage', 'FIFO'])
    test(`${kind}, ${method}: goods that came again`, async (t) => {
      for (const { name, vat, owed, open, act } of CASES) {
        const h = await company(kind, method);
        await act(h);
        const { words, ...seen } = await h.seen();
        if (kind === 'household') {
          t.deepEqual(seen, { vat, owed, price: [], open }, name);
          t.equal(words.length, vat.length, `${name}: with what to do`);
        } else {
          t.deepEqual([seen.vat, seen.price], [[], []], `${name}: no VAT`);
          t.deepEqual(seen.owed, owed, `${name}: owed`);
        }
      }
      await closeAll();
      t.end();
    });

for (const [kind, one, two] of [
  ['household', -32000, -64000],
  ['tt133', -20000, -40000],
] as [string, number, number][])
  test(`${kind}: billed at 120,000, and new ones at 100,000`, async (t) => {
    const h = await company(kind, 'FIFO');
    const x = await h.start(6, 6, 120000);
    await h.back(x.first, 2);
    await x.receive(1);
    const part = await h.seen();
    t.deepEqual([part.price, part.owed], [[one], [132000]], 'one of the two');
    const other = kind === 'household' ? 132000 : 120000;
    t.equal(part.open, other - one, 'both together are what is open');
    await x.receive(1);
    const all = await h.seen();
    t.deepEqual([all.price, all.owed], [[two], []], 'both');
    t.equal(all.open, -two);
    t.deepEqual([part.vat, all.vat], [[], []], 'said once');
    await closeAll();
    t.end();
  });

for (const [kind, left] of [
  ['household', 64000],
  ['tt133', 40000],
] as [string, number][])
  test(`${kind}: at another price, two that went back are credited`, async (t) => {
    // It changes nothing in what can be known: the bill never had all its goods.
    for (const [of, price] of [
      [6, [-left]],
      // More is to come, so the bill can be for that, at its price.
      [10, []],
    ] as [number, number[]][])
      for (const isBack of [false, true]) {
        const h = await company(kind, 'MovingAverage');
        const x = await h.start(of, 4, 120000);
        await x.receive(2);
        if (isBack) {
          await h.back(x.first, 2);
          await h.note(x.bill, 2);
        }
        const { words: _, ...its } = await h.seen();
        const label = `ordered ${of}, ${isBack ? 'credited' : 'none back'}`;
        t.deepEqual(its, { vat: [], owed: [], price, open: left }, label);
      }
    await closeAll();
    t.end();
  });

test('some went back, and the rest of the order came: only the new ones', async (t) => {
  // The bill made from the first receipt, and the bill before it.
  const h = await company('household', 'MovingAverage');
  const x = await h.ordered(6);
  const first = await x.receive(3, '2026-08-02');
  const { name: bill } = await h.write('draft_invoice_from_receipt', {
    ...{ receipt: first, date: '2026-08-03' },
  });
  await (await h.fyo.doc.getDoc(PI, bill)).submit();
  await h.back(first, 2, '2026-08-05');
  await x.receive(4, '2026-08-06');
  const now = async () => {
    const { words: _, ...seen } = await h.seen();
    return seen;
  };
  // 5 are here and 3 are billed, one of which waits: 3 aren't billed.
  t.deepEqual(
    await now(),
    { vat: [-10000], owed: [110000], price: [], open: -180000 },
    '110,000 - 300,000 + 10,000'
  );
  await h.note(bill, 1);
  t.deepEqual(
    await now(),
    { vat: [-10000], owed: [], price: [], open: -290000 },
    'the same after the debit note that it asks for'
  );

  // The draft names what the bill has first, Month end the rest of the order
  // first. Either way what is named, and nothing else, is left on 3389.
  const began = async () => {
    const o = await company('household', 'FIFO');
    const y = await o.start(8);
    await o.back(y.first, 2);
    return { o, y };
  };
  const { o, y } = await began();
  const { draft, orderVat } = await y.drafted(3);
  t.deepEqual(
    orderVat.goods.map((g: Any) => [g.units, Number(g.amount), g.way]),
    [[2, 20000, 'receive']]
  );
  await (await o.fyo.doc.getDoc(PR, draft.name)).submit();
  const left = { vat: [-10000], owed: [110000], price: [], open: -80000 };
  const { words: _, ...posted } = await o.seen();
  t.deepEqual(posted, left, 'two for the rest of the order, one new');
  await o.note(y.bill, 1);
  const { words: _1, ...noted } = await o.seen();
  t.deepEqual(noted, { ...left, owed: [], open: -190000 }, 'and its note');

  const other = await began();
  await other.y.fromBill(2);
  await other.y.receive(1);
  const { words: _2, ...advised } = await other.o.seen();
  t.deepEqual(
    advised,
    { vat: [], owed: [], price: [], open: -100000 },
    'as the draft says: one that is not billed, and nothing else'
  );
  await closeAll();
  t.end();
});

test('the report keeps the rest of the order by itself', async (t) => {
  const rows = async (h: Any, on: string) =>
    (await receivedNotBilled(h.fyo, on)).receipts.map((x) => [
      ...x.receipts,
      x.open.float,
    ]);
  // Two went back, and what came since is the rest of the order.
  const h = await company('household', 'MovingAverage');
  const x = await h.start(8);
  await h.back(x.first, 2);
  const rest = await x.receive(2);
  t.deepEqual(await rows(h, '2026-08-31'), [
    [x.first, -220000],
    [rest, 200000],
  ]);
  // They go back in September: in August only the rest waits for its bill.
  const c = await company('household', 'MovingAverage');
  const y = await c.start(8);
  const more = await y.receive(2);
  await c.back(y.first, 2, '2026-09-02');
  t.deepEqual(await rows(c, '2026-08-31'), [[more, 200000]]);
  await closeAll();
  t.end();
});

test('goods of a receipt from the order went back: no bill made again from it', async (t) => {
  const h = await company('household', 'MovingAverage');
  const x = await h.ordered(6);
  const made = await h.write('draft_invoice_from_order', x.its(3));
  await (await h.fyo.doc.getDoc(PI, made.draft.name)).submit();
  const receipt = await x.receive(4);
  const back = await h.back(receipt, 2);
  const { words, vat } = await h.seen();
  t.deepEqual(vat, [-20000]);
  t.match(words[0], new RegExp(`went back \\(${back}\\)\\. Cancel nothing`));
  // The accountant decides also with enough left for the bill (known limits).
  const c = await company('household', 'MovingAverage');
  const y = await c.ordered(6);
  const its = await c.write('draft_invoice_from_order', y.its(3));
  await (await c.fyo.doc.getDoc(PI, its.draft.name)).submit();
  const gone = await c.back(await y.receive(6), 2);
  const { words: other } = await c.seen();
  t.equal(other.length, 1);
  t.match(other[0], new RegExp(`went back \\(${gone}\\)\\. Cancel nothing`));

  // And on the draft: the bill isn't to be made again.
  const d = await company('household', 'MovingAverage');
  const z = await d.ordered(6);
  const all = await d.write('draft_invoice_from_order', z.its(6));
  await (await d.fyo.doc.getDoc(PI, all.draft.name)).submit();
  const some = await z.receive(4);
  const ways = async () =>
    (await z.drafted(1)).orderVat.goods.map((g: Any) => [g.units, g.way]);
  t.deepEqual(await ways(), [[1, 'rebill']]);
  await d.back(some, 1);
  t.deepEqual(await ways(), [[1, 'ask']]);
  await closeAll();
  t.end();
});

test('two items on the bill, and only one lacks something', async (t) => {
  // 3 of each came and are billed, 1 of each went back. Then the other 3 of the
  // first came, and the 1 of the second: one of the first still waits.
  const seen = async (kind: Any, prices: number[], billedAt?: number) => {
    const h = await company(kind, 'MovingAverage');
    const items = [await h.item(), await h.item()];
    const { name } = await h.write('create_draft_purchase_order', {
      ...{ party: 'NCC', date: '2026-08-01' },
      items: items.map((item, i) => ({
        ...{ item, quantity: [6, 3][i], rate: String(prices[i]), tax: VAT },
      })),
    });
    await h.write('confirm_order', { order: name });
    const { lines } = (await h.read('get_order', { order: name })).order;
    const receive = async (units: number[], date: string) => {
      const { draft } = await h.write('draft_receipt_from_order', {
        ...{ order: name, date, location: h.location },
        lines: units.map((quantity, i) => ({
          ...{ orderItem: lines[i].orderItem, quantity },
        })),
      });
      await (await h.fyo.doc.getDoc(PR, draft.name)).submit();
      return draft.name;
    };
    const first = await receive([3, 3], '2026-08-02');
    const { name: bill } = await h.write('draft_invoice_from_receipt', {
      ...{ receipt: first, date: '2026-08-03' },
    });
    const doc = await h.fyo.doc.getDoc(PI, bill);
    if (billedAt)
      for (const l of doc.items) await l.set('rate', h.fyo.pesa(billedAt));
    await doc.sync();
    await doc.submit();
    await h.back(first, 1, '2026-08-05');
    await receive([3, 1], '2026-08-06');
    const { words: _, ...its } = await h.seen();
    return its;
  };
  t.deepEqual(
    await seen('household', [100000, 50000]),
    { vat: [-5000], owed: [110000], price: [], open: -185000 },
    '110,000 + 5,000 - 300,000'
  );
  // The bill put the goods that are here at its price: what went back left at
  // it, and the new one came at the order's.
  for (const [kind, waits, price] of [
    ['household', 132000, 160000],
    ['tt133', 120000, 100000],
  ] as [string, number, number][]) {
    const its = await seen(kind, [100000, 100000], 120000);
    t.deepEqual(its.owed, [132000], `${kind}: owed, with the VAT`);
    t.deepEqual(its.price.map(Math.abs), [price], `${kind}: other price`);
    t.equal(its.open, waits + price - 300000, `${kind}: together it is 3389`);
  }
  await closeAll();
  t.end();
});

for (const { name, ordered, bills, back, owed } of [
  {
    name: 'two bills for one item: what waits is counted once',
    ...{ ordered: [4, 4], back: [1, 1], owed: [110000] },
    bills: [
      [2, 4],
      [2, 0],
    ],
  },
  {
    name: 'goods that no bill was for went back: they wait for none',
    ...{ ordered: [5, 3], back: [2, 1], owed: [] },
    bills: [[3, 3]],
  },
])
  test(name, async (t) => {
    // All came on one goods receipt. One of the second item came again, by the
    // order: its VAT of 5,000 is left, and nothing of the first item is.
    const h = await company('household', 'MovingAverage');
    const items = [await h.item(), await h.item()];
    const { name: order } = await h.write('create_draft_purchase_order', {
      ...{ party: 'NCC', date: '2026-08-01' },
      items: items.map((item, i) => ({
        ...{ item, quantity: ordered[i], rate: ['100000', '50000'][i] },
        tax: VAT,
      })),
    });
    await h.write('confirm_order', { order });
    const { lines } = (await h.read('get_order', { order })).order;
    /** These units of the two items, posted. */
    const post = async (doc: Any, units: number[], sign = 1) => {
      for (let i = doc.items.length - 1; i >= 0; i--) {
        const its = units[items.indexOf(doc.items[i].item)];
        if (its) await doc.items[i].set('quantity', sign * its);
        else await doc.remove('items', i);
      }
      await doc.sync();
      await (await h.fyo.doc.getDoc(doc.schemaName, doc.name)).submit();
    };
    const receive = async (units: number[], date: string) => {
      const { draft } = await h.write('draft_receipt_from_order', {
        ...{ order, date, location: h.location },
        lines: units.flatMap((quantity, i) =>
          quantity ? [{ orderItem: lines[i].orderItem, quantity }] : []
        ),
      });
      await (await h.fyo.doc.getDoc(PR, draft.name)).submit();
      return draft.name;
    };
    const first = await receive(ordered, '2026-08-02');
    for (const units of bills) {
      const { name: bill } = await h.write('draft_invoice_from_receipt', {
        ...{ receipt: first, date: '2026-08-03' },
      });
      await post(await h.fyo.doc.getDoc(PI, bill), units);
    }
    const gone = await (await h.fyo.doc.getDoc(PR, first)).getReturnDoc();
    await gone.set('date', day('2026-08-05'));
    await post(gone, back, -1);
    await receive([0, 1], '2026-08-06');
    const { words: _, open: _open, ...its } = await h.seen();
    t.deepEqual(its, { vat: [-5000], owed, price: [] });
    await closeAll();
    t.end();
  });

test('all goods went back from the receipt that the bill was made from', async (t) => {
  const h = await company('household', 'MovingAverage');
  const x = await h.ordered();
  const first = await x.receive(6, '2026-08-02');
  const { name: bill } = await h.write('draft_invoice_from_receipt', {
    ...{ receipt: first, date: '2026-08-10' },
  });
  await (await h.fyo.doc.getDoc(PI, bill)).submit();
  await h.back(first, 6, '2026-08-12');
  const { orderVat } = await x.drafted(6, '2026-08-14');
  t.deepEqual(
    orderVat.goods.map((g: Any) => [g.units, Number(g.amount), g.way]),
    [[6, 60000, 'ask']]
  );
  const no = await h
    .write('draft_receipt_from_invoice', {
      ...{ invoice: bill, date: '2026-08-14', location: h.location },
    })
    .catch((e: Any) => e);
  t.match(String(no.message), /nothing left to receive/, 'as it can’t');
  await closeAll();
  t.end();
});

for (const isBilledFirst of [true, false])
  test(`a receipt from the order that went back in full, ${
    isBilledFirst ? 'after' : 'before'
  } the bill: it stays`, async (t) => {
    // Six are billed; two came, both went back, two came again, and now four.
    const h = await company('household', 'MovingAverage');
    const x = await h.ordered();
    const bill = async () => {
      const { draft } = await h.write('draft_invoice_from_order', x.its(6));
      await (await h.fyo.doc.getDoc(PI, draft.name)).submit();
    };
    // Each is dated a day after the one before it.
    if (isBilledFirst) await bill();
    const back = await h.back(await x.receive(2), 2);
    if (!isBilledFirst) await bill();
    const told = (its: Any) =>
      its.goods.map((g: Any) => [g.units, Number(g.amount), g.way]);
    // None of its goods are in: from the bill, nothing comes in twice.
    const none = await x.drafted(2);
    t.deepEqual(told(none.orderVat), [[2, 20000, 'receive']]);
    await (await h.fyo.doc.getDoc(PR, none.draft.name)).submit();
    const { draft, orderVat } = await x.drafted(4);
    t.deepEqual(told(orderVat), [[4, 40000, 'ask']]);
    t.match(
      orderVat.words.en,
      /linked to it went back, .* So cancel nothing\./
    );
    t.match(orderVat.next, /Cancel and correct nothing\./);
    const makesAgain = /agent cancel the bill|draft_invoice_from_receipt/;
    t.notOk(makesAgain.test(orderVat.next + orderVat.words.en));
    await (await h.fyo.doc.getDoc(PR, draft.name)).submit();
    const { words, ...seen } = await h.seen();
    t.deepEqual(seen, { vat: [-60000], owed: [], price: [], open: 60000 });
    t.match(words[0], new RegExp(`went back \\(${back}\\)\\. Cancel nothing`));
    await closeAll();
    t.end();
  });

test('one went back and is credited, and more of the order is to come', async (t) => {
  const now = async (h: Any, month?: string, last?: string) => {
    const { words: _, open: _open, ...its } = await h.seen(month, last);
    return its;
  };
  for (const month of ['08', '09']) {
    const h = await company('household', 'MovingAverage');
    // Six are billed, three of them came with the bill.
    const x = await h.start(10, 3);
    await h.back(x.first, 1, '2026-08-20');
    await h.note(x.bill, 1, `2026-${month}-21`);
    await x.receive(4, '2026-08-22');
    // Five are billed, and six are here: 30,000 of VAT, less 100,000 for the one
    // that no bill is for. Until it is credited, the one that went back is owed.
    t.equal((await h.balances('3389'))['3389'], -70000);
    const owed = month === '08' ? [] : [110000];
    const august = { vat: [-30000], owed, price: [] };
    t.deepEqual(await now(h), august, `credited in ${month}: August`);
    const later = await now(h, '09', '30');
    t.deepEqual(later, { vat: [-30000], owed: [], price: [] }, 'September');
  }
  await closeAll();
  t.end();
});

/** 100,000 off 3389, with the bill's number in its text. */
async function vatEntry(h: Any, bill: string) {
  const doc = h.fyo.doc.getNewDoc('JournalEntry', {
    ...{ date: day('2026-08-28'), entryType: 'Journal Entry' },
    userRemark: `Thuế GTGT của ${bill}`,
  });
  const [sum, none] = [100000, 0].map((n) => h.fyo.pesa(n));
  await doc.append('accounts', {
    ...{ account: h.acc('632'), debit: sum, credit: none },
  });
  await doc.append('accounts', {
    ...{ account: h.acc('3389'), debit: none, credit: sum },
  });
  await doc.sync();
  await (await h.fyo.doc.getDoc('JournalEntry', doc.name)).submit();
}

test('the VAT put right by an entry, and goods that no bill has yet', async (t) => {
  // Twelve came and ten are billed: the row stays, for the two.
  const h = await company('household', 'MovingAverage');
  const x = await h.ordered(20);
  const { draft } = await h.write('draft_invoice_from_order', x.its(10));
  await (await h.fyo.doc.getDoc(PI, draft.name)).submit();
  await x.receive(12);
  const row = async () => {
    const [{ open, vatLeft }] = (
      await h.read('get_received_not_billed', { asOf: '2026-08-31' })
    ).receipts;
    return { open: Number(open), vatLeft: vatLeft && Number(vatLeft) };
  };
  t.deepEqual(await row(), { open: 100000, vatLeft: 100000 });
  await vatEntry(h, draft.name);
  t.deepEqual((await h.seen()).vat, []);
  t.deepEqual(await row(), { open: 100000, vatLeft: undefined });
  await closeAll();
  t.end();
});

test('as much VAT as the goods that no bill has yet: 3389 is at 0', async (t) => {
  const h = await company('household', 'MovingAverage');
  const x = await h.ordered(20);
  const { draft } = await h.write('draft_invoice_from_order', x.its(10));
  await (await h.fyo.doc.getDoc(PI, draft.name)).submit();
  const receipt = await x.receive(11);
  const { words, ...seen } = await h.seen();
  t.deepEqual(seen, { vat: [-100000], owed: [], price: [], open: 0 });
  t.match(words[0], new RegExp(`^${receipt} .*100,000 đồng is left`));
  const row = async () =>
    (await h.read('get_received_not_billed', { asOf: '2026-08-31' }))
      .receipts[0];
  const { open, vatLeft } = await row();
  t.deepEqual([open, vatLeft].map(Number), [0, 100000], 'and the row says why');
  // The accountant's entry, which names the bill, puts it right.
  await vatEntry(h, draft.name);
  t.deepEqual((await h.seen()).vat, [], 'and it is off the list');
  t.equal(await row(), undefined, 'at 0, with nothing to say: no row');
  await closeAll();
  t.end();
});

for (const isPart of [true, false])
  test(`goods back from a receipt with a bill for ${
    isPart ? 'part' : 'all'
  } of it`, async (t) => {
    const h = await company('household', 'MovingAverage');
    const x = await h.ordered(12);
    const first = await x.receive(6);
    const { name: own } = await h.write('draft_invoice_from_receipt', {
      ...{ receipt: first, date: '2026-08-05' },
    });
    const doc = await h.fyo.doc.getDoc(PI, own);
    if (isPart) await doc.items[0].set('quantity', 4);
    await doc.sync();
    await doc.submit();
    const { draft } = await h.write('draft_invoice_from_order', x.its(6));
    await (await h.fyo.doc.getDoc(PI, draft.name)).submit();
    if (!isPart) await x.receive(2);
    await h.back(first, 1);
    if (!isPart) await h.note(own, 1);
    const { orderVat } = await x.drafted(2);
    const its = orderVat.goods.find((g: Any) => g.bill === draft.name);
    // With part of it billed, the one that went back can be of either bill.
    t.equal(its?.way, isPart ? 'ask' : 'rebill');
    await closeAll();
    t.end();
  });

test('goods of two bills on one draft, each its own way', async (t) => {
  const h = await company('household', 'MovingAverage');
  const x = await h.ordered(10);
  const bill = async (units: number) => {
    const { draft } = await h.write('draft_invoice_from_order', x.its(units));
    await (await h.fyo.doc.getDoc(PI, draft.name)).submit();
    return draft.name;
  };
  const [a, b] = [await bill(6), await bill(4)];
  await x.receive(3);
  const { orderVat } = await x.drafted(7);
  t.deepEqual(
    orderVat.goods.map((g: Any) => [g.bill, g.units, g.way]),
    [
      [a, 3, 'rebill'],
      [b, 4, 'receive'],
    ]
  );
  const order = (text: string, parts: string[]) =>
    parts.map((p) => text.indexOf(p));
  // First b's own goods receipt, then where a's go, then what holds for that.
  const { next, words } = orderVat;
  for (const at of [
    order(next, [
      `make it from ${b}`,
      `The goods of ${a} go on`,
      `of ${a} came`,
    ]),
    order(words.en, [`bill ${b}`, `goods of bill ${a} go`, `bill ${a} came`]),
  ])
    t.ok(at[1] > 0 && at[1] < at[2], `where they go, before how: ${at}`);
  t.ok(next.indexOf(`make it from ${b}`) < next.indexOf(`goods of ${a} go`));
  for (const lang of ['en', 'vi', 'pl'])
    t.notOk(/[{}]/.test(words[lang]), `${lang}: filled in`);

  // One way only: nothing of another goods receipt.
  const c = await company('household', 'MovingAverage');
  const y = await c.ordered(6);
  const { draft } = await c.write('draft_invoice_from_order', y.its(6));
  await (await c.fyo.doc.getDoc(PI, draft.name)).submit();
  await y.receive(3);
  const one = (await y.drafted(3)).orderVat;
  t.notOk(/by themselves/.test(one.next + one.words.en));
  await closeAll();
  t.end();
});

test('the bill was made from the goods receipt, and the goods went back after it', async (t) => {
  const h = await company('household', 'MovingAverage');
  const x = await h.ordered();
  const first = await x.receive(6, '2026-08-02');
  const { name: bill } = await h.write('draft_invoice_from_receipt', {
    ...{ receipt: first, date: '2026-08-10' },
  });
  await (await h.fyo.doc.getDoc(PI, bill)).submit();
  await h.back(first, 2, '2026-08-12');
  const { '3389': gone } = await h.balances('3389');
  t.equal(gone, 220000, 'they left with their VAT');
  const { draft, orderVat } = await x.drafted(2, '2026-08-14');
  t.deepEqual(
    orderVat?.goods.map((g: Any) => [g.units, Number(g.amount), g.way]),
    [[2, 20000, 'ask']],
    'so the new ones lack it'
  );
  await (await h.fyo.doc.getDoc(PR, draft.name)).submit();
  const { words: _, ...seen } = await h.seen();
  t.deepEqual(seen, { vat: [-20000], owed: [], price: [], open: 20000 });
  await closeAll();
  t.end();
});

for (const method of ['MovingAverage', 'FIFO'])
  test(`${method}: the bill was made from the goods receipt`, async (t) => {
    const start = async (units: number) => {
      const h = await company('household', method);
      const x = await h.ordered();
      const first = await x.receive(units);
      const { name: bill } = await h.write('draft_invoice_from_receipt', {
        ...{ receipt: first, date: '2026-08-20' },
      });
      // The supplier billed all six.
      if (units < 6)
        await h.write('update_draft_invoice', {
          ...{ schemaName: PI, name: bill, party: 'NCC', date: '2026-08-20' },
          items: [{ item: x.item, quantity: 6, rate: '100000', tax: VAT }],
        });
      await (await h.fyo.doc.getDoc(PI, bill)).submit();
      return { h, x, bill, back: await h.back(first, 2) };
    };
    const post = async (h: Any, name: string) =>
      (await h.fyo.doc.getDoc(PR, name)).submit();
    // The bill put its VAT on all six; what went back left without it.
    const all = await start(6);
    const again = await all.x.drafted(2);
    t.notOk(again.orderVat, 'as many as went back: nothing to say');
    await post(all.h, again.draft.name);
    const { words: none, ...right } = await all.h.seen();
    t.deepEqual(right, { vat: [], owed: [], price: [], open: 0 });
    t.deepEqual(none, []);
    const { '156': stock } = await all.h.balances('156');
    t.equal(stock, 660000, 'six goods with all of the VAT');

    const { h, x, bill, back } = await start(4);
    const { draft, orderVat } = await x.drafted(4);
    t.deepEqual(
      orderVat.goods.map((g: Any) => [g.units, Number(g.amount), g.way]),
      [[2, 20000, 'ask']],
      'the two that the bill has more'
    );
    t.match(
      orderVat.words.en,
      /linked to it went back, .* So cancel nothing\./
    );
    await post(h, draft.name);
    const { words, ...seen } = await h.seen();
    t.deepEqual(seen, { vat: [-20000], owed: [], price: [], open: 20000 });
    t.match(words[0], new RegExp(`went back \\(${back}\\)\\. Cancel nothing`));
    await closeAll();
    t.end();
  });

test('what Month end says of them, followed', async (t) => {
  const h = await company('household', 'MovingAverage');
  const x = await h.start();
  await h.back(x.first, 2);
  const other = await x.receive(2);
  const [words] = (await h.seen()).words;
  t.match(
    words,
    new RegExp(
      `receipt ${x.first} was made .* cancel ${other}, .* ${x.bill}\\. Recreate each`
    )
  );
  await h.cancel(other);
  const again = await h.fyo.doc.getDoc(PR, await x.fromBill());
  t.equal(again.items[0].quantity, 2, 'as many as came again');
  const { words: after, ...seen } = await h.seen();
  t.deepEqual(after, []);
  t.deepEqual(seen, { vat: [], owed: [], price: [], open: 0 });
  await closeAll();
  t.end();
});

test('one came again in the month, one in the next', async (t) => {
  const h = await company('household', 'MovingAverage');
  const x = await h.start();
  await h.back(x.first, 2);
  await x.receive(1);
  await x.receive(1, '2026-09-03');
  const [august, september] = [await h.seen(), await h.seen('09', '30')];
  t.deepEqual([august.owed, september.owed], [[], []], 'nothing is owed for');
  t.deepEqual(september.vat, [-20000], 'both by September');
  t.deepEqual(august.vat, [-10000], 'only the one that was here in August');
  await closeAll();
  t.end();
});

test('goods that went back after the month', async (t) => {
  const h = await company('household', 'MovingAverage');
  const x = await h.start(8);
  await x.receive(2);
  await h.back(x.first, 2, '2026-09-02');
  await x.receive(2, '2026-09-03');
  const august = await h.seen();
  t.deepEqual(august.vat, [], 'August had only the rest of the order');
  t.deepEqual((await h.seen('09', '30')).vat, [-20000], 'the new ones');
  await closeAll();
  t.end();
});
