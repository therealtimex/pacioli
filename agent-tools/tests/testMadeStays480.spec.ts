/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 480: goods were made from an item, some of which went back to the
 * supplier later. The production isn't cancelled while the goods return has a
 * value on the goods made; with the return cancelled first and entered again,
 * the books are those of a company that never made them.
 */
import { setPeriodLock } from 'models/closing/periodLock';
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { withReturnReason } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

type Any = any;
const [FIFO, AVERAGE] = METHODS as unknown as Any[];

/** Documents that are posted one after the other have their own times. */
const apart = () => new Promise((done) => setTimeout(done, 3));

interface Plan {
  /** Other pieces of the made item, bought. */
  others?: number;
  /** Two items are made. */
  two?: boolean;
  kind?: 'household';
  bill?: boolean;
}

async function shop(method: Any, plan: Plan = {}) {
  const g = (await goods(method, plan.kind ?? 'tt133')) as Any;
  const { fyo, location } = g;
  const [item, made, second] = [await g.item(), await g.item(), await g.item()];
  const posted = async <T>(doing: Promise<T>): Promise<T> => {
    const doc = await doing;
    await apart();
    return doc;
  };
  const lot = await posted<Doc>(
    g.receive(
      [
        { item, quantity: 5, rate: 50000 },
        { item, quantity: 5, rate: 200000 },
      ],
      '2026-11-01'
    )
  );
  const more = await posted<Doc>(
    g.receive([{ item, quantity: 3, rate: 95000 }], '2026-11-01')
  );
  if (plan.others)
    await posted(
      g.receive(
        [{ item: made, quantity: plan.others, rate: 500000 }],
        '2026-11-01'
      )
    );
  let bill = plan.bill
    ? await posted<Doc>(g.billOf(lot, '2026-11-01', { [item]: {} }))
    : null;
  const move = (movementType: string, rows: Any[], date = '2026-11-02') =>
    posted<Doc>(
      g.post('StockMovement', { movementType, date: day(date) }, rows)
    );
  const cancel = async ({ schemaName, name }: Any): Promise<string> => {
    try {
      await (await fyo.doc.getDoc(schemaName, name)).cancel();
      return '';
    } catch (error) {
      return (error as Error).message;
    } finally {
      await apart();
    }
  };
  /** As versions up to 0.4.96 did it: nothing held the production. */
  const cancelAsBefore = async (doc: Any): Promise<string> => {
    const rows = (
      (await fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['name', 'quantity', 'lots'],
      })) as Any[]
    ).filter((e) => !Number(e.quantity) && e.lots);
    const put = async (lotsOf: (e: Any) => string) => {
      for (const e of rows)
        await fyo.db.update('StockLedgerEntry', {
          ...{ name: e.name, lots: lotsOf(e) },
        } as Any);
    };
    await put(() => '[]');
    const why = await cancel(doc);
    await put((e) => e.lots as string);
    return why;
  };
  return {
    ...{ fyo, lot, more, item, made, cancel, cancelAsBefore },
    monthEnd: async (toDate = '2026-11-30'): Promise<Any> => {
      const { result } = await invokeAgentTool(fyo, 'get_period_close_check', {
        ...{ fromDate: `${toDate.slice(0, 8)}01`, toDate },
      } as Any);
      return result;
    },
    make: (quantity = 6, pieces = 2) =>
      move('Manufacture', [
        { item, fromLocation: location, quantity, rate: 1 },
        { item: made, toLocation: location, quantity: pieces, rate: 250000 },
        ...(plan.two
          ? [{ item: second, toLocation: location, quantity: 1, rate: 500000 }]
          : []),
      ]),
    /** The made goods are made into something else. */
    makeOn: (quantity: number) =>
      move('Manufacture', [
        { item: made, fromLocation: location, quantity, rate: 1 },
        { item: second, toLocation: location, quantity: 1, rate: 500000 },
      ]),
    /** The made goods go to another place. */
    away: (quantity: number) =>
      posted<Doc>(g.move(made, '2026-11-02', quantity)),
    sell: (name: string, quantity: number, date = '2026-11-03') =>
      posted<Doc>(g.ship(name, date, quantity)),
    back: (rate = 50000, quantity = 4, date = '2026-11-04') =>
      posted<Doc>(g.sendBack(lot, item, date, quantity, rate)),
    /** The bill for the first receipt, entered now. */
    billNow: (line: Any = {}) => {
      return posted<Doc>(g.billOf(lot, '2026-11-01', { [item]: line })).then(
        (b) => (bill = b)
      );
    },
    pay: async (invoice: Doc) => {
      const payment = (invoice as Any).getPayment() as Doc;
      const isOut = payment.paymentType === 'Pay';
      await payment.set(isOut ? 'account' : 'paymentAccount', g.acc('1111'));
      await payment.sync();
      await payment.submit();
      await apart();
      return payment;
    },
    note: async (rate: number, quantity = 4, date = '2026-11-05') => {
      const note = withReturnReason(
        (await (bill as Any).getReturnDoc()) as Any
      );
      await note.set('date', day(date));
      for (let i = note.items.length - 1; i >= 0; i--)
        if (Math.round(note.items[i].rate.float) !== rate)
          await note.remove('items', i);
      for (const line of note.items) await line.set('quantity', -quantity);
      await note.sync();
      await note.submit();
      await apart();
      return note as Doc;
    },
    receive: (quantity: number, rate: number) =>
      posted<Doc>(g.receive([{ item, quantity, rate }], '2026-11-03')),
    /** What asking for the cancel answers. */
    asked: async ({ schemaName, name }: Any): Promise<Any> => {
      try {
        await invokeAgentTool(fyo, 'request_approval', {
          ...{ schemaName, name, action: 'cancel' },
          ...{ idempotencyKey: `made-480-${name as string}` },
          ...{ agentId: 'agent', reason: 'made by mistake' },
        } as Any);
        return null;
      } catch (error) {
        return error;
      }
    },
    lock: (lockDate: string) =>
      setPeriodLock(fyo, {
        ...{ lockDate, approverId: 'owner', approverKind: 'human' },
        reason: 'the month is finished',
      } as Any),
    /** Units and value by item and place, and the accounts; zeros left out. */
    books: async () => {
      const out: Record<string, number> = {};
      const add = (key: string, n: unknown) => {
        out[key] = (out[key] ?? 0) + Number(n);
      };
      const names: Any = { [item]: 'item', [made]: 'made', [second]: 'second' };
      for (const e of (await fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['item', 'quantity', 'value', 'location'],
      })) as Any[]) {
        const key = `${names[e.item] as string} ${e.location as string}`;
        add(`${key} units`, e.quantity);
        add(`${key} value`, e.value);
      }
      for (const e of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit'],
        filters: { reverted: false },
      })) as Any[])
        add(
          String(e.account).split(' ')[0],
          Number(e.debit) - Number(e.credit)
        );
      return Object.fromEntries(
        Object.entries(out)
          .map(([k, v]) => [k, Math.round(v)] as [string, number])
          .filter(([, v]) => v)
          .sort()
      );
    },
  };
}
type Shop = Awaited<ReturnType<typeof shop>>;

/** The books of a company that never made anything. */
async function never(method: Any, plan: Plan, then: (c: Shop) => Promise<Any>) {
  const c = await shop(method, plan);
  await then(c);
  const books = await c.books();
  await closeAll();
  return books;
}

test('480: the goods return goes first, and all is right then', async (t) => {
  const cases: [string, Any, Plan, number][] = [
    ['first in, first out', FIFO, {}, 50000],
    ['average cost', AVERAGE, {}, 50000],
    ['others in stock, first in, first out', FIFO, { others: 2 }, 50000],
    ['others in stock, average cost', AVERAGE, { others: 2 }, 50000],
    ['the dear ones, average cost', AVERAGE, { others: 2 }, 200000],
    ['two items made', FIFO, { two: true }, 50000],
    ['VAT in the cost', AVERAGE, { kind: 'household', bill: true }, 50000],
  ];
  for (const [label, method, plan, rate] of cases) {
    const right = await never(method, plan, (c) => c.back(rate));
    const c = await shop(method, plan);
    const production = await c.make();
    const back = await c.back(rate);
    const before = await c.books();
    const why = await c.cancel(production);
    t.ok(
      why.includes(`while ${back.name!} is still posted`),
      `${label}: refused`
    );
    t.ok(why.includes('Nothing was cancelled'), `${label}: says so`);
    t.deepEqual(await c.books(), before, `${label}: nothing changed`);
    const asked = await c.asked(production);
    t.equal(
      String(asked?.message).split(' No approval')[0],
      `name: ${why}`,
      `${label}: the request says the same`
    );
    // Issue 485: billed goods, sent back without a debit note.
    const { checkFirst, ...step } = asked?.details?.cancelFirst?.[0] ?? {};
    t.deepEqual(
      [step, asked?.details?.cancelFirst?.length],
      [
        {
          ...{ schemaName: 'PurchaseReceipt', name: back.name },
          ...(plan.bill ? { checkCredit: true } : {}),
        },
        1,
      ],
      `${label}: and names it as data`
    );
    t.equal(!!checkFirst, !!plan.bill, `${label}: the credit, once billed`);
    t.equal(
      why.split('whether the supplier credited all of those').length,
      plan.bill ? 2 : 1,
      `${label}: in the words, once`
    );
    t.equal(await c.cancel(back), '', `${label}: the return can go`);
    t.equal(await c.cancel(production), '', `${label}: then the production`);
    await c.back(rate);
    t.deepEqual(await c.books(), right, `${label}: as if never made`);
    await closeAll();
  }
  t.end();
});

test('480: what is right today is still cancelled', async (t) => {
  // The dear ones went back, and first in, first out took other goods.
  for (const method of [FIFO, AVERAGE]) {
    const c = await shop(method, { bill: true });
    const production = await c.make();
    await c.note(50000);
    t.equal(await c.cancel(production), '', 'only a debit note');
    await closeAll();

    const d = await shop(method);
    const [first, second] = [await d.make(3, 1), await d.make(3, 1)];
    await d.cancel(second);
    t.equal(await d.cancel(first), '', 'no goods return');
    await closeAll();
  }
  const right = await never(FIFO, { others: 2 }, (c) => c.back(200000));
  const c = await shop(FIFO, { others: 2 });
  const production = await c.make();
  await c.back(200000);
  t.equal(await c.cancel(production), '', 'others of the lot went back');
  t.deepEqual(await c.books(), right, 'and all is right');
  await closeAll();
  t.end();
});

test('480: a production is held by its own goods only', async (t) => {
  const c = await shop(FIFO);
  const first = await c.make(5, 1);
  const second = await c.make(1, 1);
  const back = await c.back(50000);
  t.ok((await c.cancel(first)).includes(back.name!), 'of the cheap ones');
  t.equal(await c.cancel(second), '', 'of the dear ones only');
  await closeAll();
  t.end();
});

test('480: goods made and moved', async (t) => {
  for (const method of [FIFO, AVERAGE]) {
    const right = await never(method, {}, (c) => c.back());
    const c = await shop(method);
    const production = await c.make();
    const moved = await c.away(2);
    const back = await c.back();
    t.ok((await c.cancel(moved)).includes(back.name!), 'the move is held');
    const why = await c.cancel(production);
    t.ok(
      why.indexOf(back.name!) < why.indexOf(moved.name!) &&
        why.includes(back.name!),
      'the production names the return, then the move'
    );
    for (const doc of [back, moved, production])
      t.equal(await c.cancel(doc), '', `${doc.name!} in that order`);
    await c.back();
    t.deepEqual(await c.books(), right, 'as if never made');
    await closeAll();
  }
  t.end();
});

test('480: goods made and moved, material sold since', async (t) => {
  for (const method of [FIFO, AVERAGE]) {
    const c = await shop(method);
    const production = await c.make();
    await c.away(2);
    await c.back();
    await c.sell(c.item, 2);
    t.ok(await c.cancel(production), 'refused');
    const its = (await c.asked(production))?.details?.cancelFirst as Any[];
    t.notOk(its?.length, 'no steps');
    await closeAll();
  }
  t.end();
});

test('480: goods made and moved, material sold in between', async (t) => {
  for (const method of [FIFO, AVERAGE]) {
    const c = await shop(method);
    const production = await c.make();
    await c.sell(c.item, 2);
    await c.away(2);
    await c.back(50000, 2);
    t.ok(await c.cancel(production), 'refused');
    const its = (await c.asked(production))?.details?.cancelFirst as Any[];
    if (method === FIFO) t.notOk(its?.length, 'FIFO: no steps');
    else t.ok(its?.length, 'average cost: steps');
    await closeAll();
  }
  t.end();
});

test('480: steps are named only where they can be finished', async (t) => {
  // The goods return is dated in a closed month, before the production.
  const c = await shop(FIFO);
  const production = await c.make();
  const back = await c.back(50000, 4, '2026-11-01');
  await c.lock('2026-11-01');
  const closed = await c.cancel(production);
  t.ok(
    closed.includes(`${back.name!} is in a closed period`),
    'says that it is closed'
  );
  t.ok(closed.includes(`can't cancel ${production.name!}`), 'plainly');
  t.ok(
    closed.includes("Don't cancel anything. Ask your accountant"),
    'the accountant'
  );
  t.notOk(closed.includes('first cancel'), 'no steps');
  t.notOk(
    (await c.asked(production))?.details?.cancelFirst,
    'nor in the answer to the request'
  );
  await closeAll();

  // Others of the made goods were sold since.
  for (const method of [FIFO, AVERAGE]) {
    const d = await shop(method, { others: 2 });
    const its = await d.make();
    await d.back();
    const sale = await d.sell(d.made, 3);
    const why = await d.cancel(its);
    t.ok(why.includes(sale.name!), 'names the sale');
    t.ok(
      why.includes("Don't cancel anything. Ask your accountant"),
      'the accountant'
    );
    t.notOk(why.includes('first cancel'), 'no steps');
    t.notOk((await d.asked(its))?.details?.cancelFirst, 'nor as data');
    await closeAll();
  }

  // Two goods returns: both, the last one first.
  const e = await shop(AVERAGE);
  const its = await e.make();
  const [one, two] = [await e.back(50000, 2), await e.back(50000, 2)];
  const first = (await e.asked(its))?.details?.cancelFirst as Any[];
  t.deepEqual(
    first?.map((s) => s.name as string),
    [two.name, one.name],
    'both returns, the last one first'
  );
  for (const step of first ?? [])
    t.equal(await e.cancel(step), '', `${String(step.name)} can go`);
  t.equal(await e.cancel(its), '', 'then the production');
  await closeAll();
  t.end();
});

test('480: a goods return and a debit note for the other price', async (t) => {
  for (const method of [FIFO, AVERAGE]) {
    const both = async (c: Shop) => {
      await c.back(50000);
      await c.note(200000);
    };
    const right = await never(method, { bill: true }, both);
    const c = await shop(method, { bill: true });
    const production = await c.make();
    await both(c);
    const steps = (await c.asked(production))?.details?.cancelFirst as Any[];
    // First in, first out they cancel each other out on the goods made.
    t.equal(steps?.length ?? 0, method === FIFO ? 0 : 2, 'steps');
    for (const step of steps ?? [])
      t.equal(await c.cancel(step), '', `${String(step.name)} can go`);
    t.equal(await c.cancel(production), '', 'cancelled');
    if (steps) await both(c);
    t.deepEqual(await c.books(), right, 'as if never made');
    await closeAll();
  }
  t.end();
});

test('480: a part of the made goods was sold', async (t) => {
  for (const method of [FIFO, AVERAGE]) {
    const right = await never(method, {}, (c) => c.back());
    const c = await shop(method);
    const production = await c.make();
    const sale = await c.sell(c.made, 1);
    const back = await c.back();
    await c.cancel(sale);
    t.ok((await c.cancel(production)).includes(back.name!), 'refused');
    await c.cancel(back);
    t.equal(await c.cancel(production), '', 'after the return');
    await c.back();
    t.deepEqual(await c.books(), right, 'the cost of goods sold too');
    await closeAll();
  }
  t.end();
});

test('480: Month end names what a cancelled production left', async (t) => {
  for (const method of [FIFO, AVERAGE]) {
    const right = await never(method, {}, (c) => c.back());
    const c = await shop(method);
    const production = await c.make();
    const back = await c.back();
    const before = await c.monthEnd();
    t.ok(before.toDate === '2026-11-30', 'read');
    t.notOk(before.madeStays, 'nothing while it stands');
    t.equal(await c.cancelAsBefore(production), '', 'cancelled as before');
    const books = await c.books();
    for (const toDate of ['2026-11-30', '2026-12-31']) {
      const { madeStays: said, stockOffValue } = await c.monthEnd(toDate);
      t.equal(said?.lines.length, 1, `${toDate}: one line`);
      const [line] = said?.lines ?? [];
      const digits = (s: string) => s.replace(/[^0-9]/g, '');
      const off = Math.abs(books['made Stores value'] ?? 0);
      t.ok(off > 0 && digits(line.en).includes(String(off)), 'the amount');
      t.ok(
        [production.name!, back.name!, c.item, c.made].every((n: string) =>
          line.vi.includes(n)
        ),
        'the documents and items'
      );
      t.ok(line.en.includes(books['made Stores value'] < 0 ? 'low' : 'high'));
      t.ok(
        said.words.en.includes(`cancel only goods return ${back.name!}`),
        'the way out'
      );
      for (const lang of ['en', 'vi', 'pl'] as const) {
        const words = said.words[lang].split('\n');
        t.equal(
          words.filter((w: string) => w.includes(back.name!)).length,
          2,
          `${lang}: the credit of this return, then the way out`
        );
        t.notOk(said.words[lang].includes('{'), `${lang}: filled in`);
      }
      t.notOk(
        JSON.stringify(stockOffValue ?? {}).includes(c.made),
        'not the advice on a value without goods'
      );
    }
    t.notOk((await c.monthEnd('2026-10-31')).madeStays, 'not before it');
    // The advice, tried to its end.
    t.equal(await c.cancel(back), '', 'the return can go');
    await c.back();
    t.deepEqual(await c.books(), right, 'as if never made');
    t.notOk((await c.monthEnd()).madeStays, 'and the notice is gone');
    await closeAll();
  }
  t.end();
});

test('480: Month end sends to the accountant', async (t) => {
  const cases: [string, Plan, (c: Shop) => Promise<Any>, Any?][] = [
    [
      'some were sold since',
      { others: 3 },
      async (c) => {
        await c.back();
        return () => c.sell(c.made, 2);
      },
    ],
    [
      'some were sold before the goods return',
      { others: 3 },
      async (c) => {
        await c.sell(c.made, 2);
        await c.back();
      },
      FIFO,
    ],
    [
      'a goods return, then a debit note',
      { bill: true },
      async (c) => {
        await c.back(50000, 4);
        await c.note(200000, 1);
      },
    ],
    // It can be entered again only for a debit note.
    [
      'billed goods without a debit note',
      { bill: true },
      async (c) => {
        await c.back();
      },
    ],
    [
      'two goods returns',
      {},
      async (c) => {
        await c.back(50000, 2);
        await c.back(50000, 2);
      },
    ],
    [
      'the month is closed',
      {},
      async (c) => {
        await c.back();
        return () => c.lock('2026-11-30');
      },
    ],
  ];
  for (const [label, plan, then, method] of cases) {
    const c = await shop(method ?? AVERAGE, plan);
    const production = await c.make();
    const after = await then(c);
    t.equal(await c.cancelAsBefore(production), '', `${label}: cancelled`);
    if (after) await after();
    const { madeStays: said } = await c.monthEnd();
    t.ok(said, `${label}: named`);
    t.ok(said?.words.en.includes('Don’t cancel anything.'), `${label}: stop`);
    t.notOk(said?.words.en.includes('have your agent'), `${label}: no steps`);
    await closeAll();
  }
  t.end();
});

test('480: a bill entered after the production is a step too', async (t) => {
  const cases: [string, Plan, Any, number][] = [
    ['VAT in the cost', { kind: 'household' }, {}, 50000],
    ['VAT in the cost, the dear ones', { kind: 'household' }, {}, 200000],
  ];
  for (const method of [FIFO, AVERAGE])
    for (const [label, plan, line, rate] of cases) {
      // First in, first out the return of the dear ones left nothing on them.
      if (method === FIFO && rate !== 50000) continue;
      const right = await never(method, plan, async (c) => {
        await c.billNow(line);
        await c.back(rate);
      });
      const c = await shop(method, plan);
      const production = await c.make();
      const bill = await c.billNow(line);
      const back = await c.back(rate);
      const why = await c.cancel(production);
      const steps = (await c.asked(production))?.details?.cancelFirst as Any[];
      t.notOk(why.includes('Later movements'), `${label}: nothing went out`);
      t.deepEqual(
        steps?.map((s) => s.name as string),
        [back.name, bill.name],
        `${label}: the return, then the bill`
      );
      t.ok(
        why.includes(`purchase invoice ${bill.name!}`),
        `${label}: by its own word`
      );
      for (const step of steps ?? [])
        t.equal(await c.cancel(step), '', `${label}: ${String(step.name)}`);
      t.equal(await c.cancel(production), '', `${label}: the production`);
      if (steps) {
        await c.billNow(line);
        await c.back(rate);
      }
      t.deepEqual(await c.books(), right, `${label}: as if never made`);
      await closeAll();
    }
  t.end();
});

test('480: a bill whose discount can’t be entered again', async (t) => {
  for (const method of [FIFO, AVERAGE]) {
    const c = await shop(method);
    const production = await c.make();
    const bill = await c.billNow({
      ...{ setItemDiscountAmount: false, itemDiscountPercent: 10 },
    });
    await c.back();
    const why = await c.cancel(production);
    t.ok(
      why.includes(`can't re-enter the same discount on ${bill.name!}.`),
      'says why'
    );
    t.ok(why.includes("Don't cancel anything."), 'the accountant');
    t.notOk(why.includes('first cancel'), 'no steps');
    t.notOk((await c.asked(production))?.details?.cancelFirst, 'nor as data');
    await closeAll();
  }
  t.end();
});

test('480: goods taken since the goods return', async (t) => {
  for (const method of [FIFO, AVERAGE]) {
    // Some of the material was sold after it: that sale counted it.
    const c = await shop(method);
    const production = await c.make();
    await c.back();
    const sale = await c.sell(c.item, 2);
    const why = await c.cancel(production);
    t.ok(why.includes(`need checking (${sale.name!})`), 'names the sale');
    t.notOk(why.includes('first cancel'), 'no steps');
    t.notOk((await c.asked(production))?.details?.cancelFirst, 'nor as data');
    t.equal(await c.cancelAsBefore(production), '', 'cancelled as before');
    const { madeStays: said } = await c.monthEnd();
    t.ok(said?.words.en.includes('Don’t cancel anything.'), 'Month end: stop');
    await closeAll();
  }
  // A bill among the steps, and more of the material came in after it: at
  // average cost its VAT would go elsewhere the second time.
  const b = await shop(AVERAGE, { kind: 'household' });
  const first = await b.make();
  await b.billNow();
  const more = await b.receive(4, 80000);
  await b.back();
  const said = await b.cancel(first);
  t.ok(said.includes(`need checking (${more.name!})`), 'names the receipt');
  t.notOk(said.includes('first cancel'), 'no steps');
  await closeAll();
  // Another goods return after a debit note: the steps would leave it as it is.
  const d = await shop(FIFO, { bill: true });
  const its = await d.make(4, 1);
  await d.back(50000, 2);
  await d.back(200000, 3);
  await d.note(50000, 3);
  const last = await d.back(200000, 1);
  const why = await d.cancel(its);
  if (why) {
    t.ok(why.includes(last.name!), 'names the later return');
    t.notOk(why.includes('first cancel'), 'no steps');
  }
  t.ok(why, 'refused');
  await closeAll();
  t.end();
});

test('480: goods that went out between the production and the return', async (t) => {
  // First in, first out: the return entered again would take other goods than
  // it did, and leave a wrong amount on 3389. At average cost it doesn't.
  for (const method of [FIFO, AVERAGE])
    for (const how of ['sold', 'used', 'moved', 'before the production']) {
      const label = `${method as string}, ${how}`;
      const isHeld = method === FIFO && how !== 'before the production';
      const g = (await goods(method, 'tt133')) as Any;
      const { fyo, location } = g;
      const [item, made] = [await g.item(), await g.item()];
      const out = async () => {
        await apart();
        const doc =
          how === 'used'
            ? await g.issue(item, '2026-11-03', 2)
            : how === 'moved'
            ? await g.move(item, '2026-11-03', 2)
            : await g.ship(item, '2026-11-03', 2);
        await apart();
        return doc as Doc;
      };
      const lot = await g.receive(
        [
          { item, quantity: 3, rate: 95000 },
          { item, quantity: 4, rate: 200000 },
        ],
        '2026-11-01'
      );
      let went = how === 'before the production' ? await out() : null;
      await apart();
      const production = await g.post(
        'StockMovement',
        { movementType: 'Manufacture', date: day('2026-11-03') },
        [
          { item, fromLocation: location, quantity: 2, rate: 1 },
          { item: made, toLocation: location, quantity: 1, rate: 300000 },
        ]
      );
      went ??= await out();
      await apart();
      const back = () => g.sendBack(lot, item, '2026-11-04', 2, 95000);
      const its = await back();
      await apart();
      const why = await production.cancel().then(
        () => '',
        (error: Error) => error.message
      );
      t.ok(why.includes(its.name), `${label}: refused`);
      t.equal(
        why.includes(`need checking (${went.name!})`),
        isHeld,
        `${label}: ${isHeld ? 'names what went out' : 'has steps'}`
      );
      t.equal(why.includes('first cancel'), !isHeld, `${label}: steps`);
      const check = why.search(
        /confirm that you can re-enter each|unsure you can enter the documents/
      );
      if (!isHeld)
        t.ok(
          check > 0 && check < why.indexOf('first cancel'),
          `${label}: when to stop, before them`
        );
      // Month end, once it was cancelled as before.
      const rows = (
        (await fyo.db.getAllRaw('StockLedgerEntry', {
          fields: ['name', 'quantity', 'lots'],
        })) as Any[]
      ).filter((e) => !Number(e.quantity) && e.lots);
      const put = async (lotsOf: (e: Any) => string) => {
        for (const e of rows)
          await fyo.db.update('StockLedgerEntry', {
            ...{ name: e.name, lots: lotsOf(e) },
          } as Any);
      };
      await put(() => '[]');
      await (await fyo.doc.getDoc('StockMovement', production.name)).cancel();
      await put((e) => e.lots as string);
      const { result } = (await invokeAgentTool(fyo, 'get_period_close_check', {
        ...{ fromDate: '2026-11-01', toDate: '2026-11-30' },
      } as Any)) as Any;
      const words = String(result.madeStays?.words.en);
      t.equal(
        words.includes('Don’t cancel anything.'),
        isHeld,
        `${label}: Month end`
      );
      await closeAll();
    }
  t.end();
});

test('480: dated before the production, entered after it', async (t) => {
  for (const method of [FIFO, AVERAGE])
    for (const kind of ['return', 'note']) {
      const label = `${method as string}, ${kind}`;
      const c = await shop(method, { bill: true });
      const production = await c.make();
      const its =
        kind === 'return'
          ? await c.back(50000, 4, '2026-11-01')
          : await c.note(50000, 4, '2026-11-01');
      const why = await c.cancel(production);
      t.equal(!!why, kind === 'return', `${label}: answers for the production`);
      t.equal(await c.cancel(its), '', `${label}: and it can go itself`);
      if (why) t.equal(await c.cancel(production), '', `${label}: then that`);
      await closeAll();
    }
  t.end();
});

test('480: steps of another production are asked too', async (t) => {
  for (const method of [FIFO, AVERAGE])
    for (const isPaid of [false, true]) {
      const label = `${method as string}${isPaid ? ', paid' : ''}`;
      const c = await shop(method);
      const bill = await c.billNow();
      // Paid already, so that the note is paid back.
      if (isPaid) await c.pay(bill);
      const production = await c.make();
      await c.away(2);
      await c.back(50000, 2);
      const note = await c.note(200000, 2);
      const payment = isPaid ? await c.pay(note) : null;
      const why = await c.cancel(production);
      t.ok(why, `${label}: refused`);
      const steps =
        ((await c.asked(production))?.details?.cancelFirst as Any[]) ?? [];
      let done = true;
      for (const step of steps) {
        const no = await c.cancel(step);
        done &&= !no;
        t.equal(no, '', `${label}: ${String(step.name)} can go`);
      }
      if (steps.length && done)
        t.equal(
          await c.cancel(production),
          '',
          `${label}: then the production`
        );
      if (payment)
        t.notOk(
          steps.some((s) => s.name === note.name),
          `${label}: a paid note is no step`
        );
      await closeAll();
    }
  t.end();
});

test('480: goods made on from the goods made', async (t) => {
  for (const method of [FIFO, AVERAGE]) {
    const right = await never(method, {}, (c) => c.back());
    const c = await shop(method);
    const production = await c.make();
    const on = await c.makeOn(2);
    const back = await c.back();
    const why = await c.cancel(production);
    t.ok(why, 'refused');
    const steps =
      ((await c.asked(production))?.details?.cancelFirst as Any[]) ?? [];
    t.deepEqual(
      steps.map((s) => s.name as string),
      [back.name, on.name],
      'the return, then the second production'
    );
    for (const step of steps)
      t.equal(await c.cancel(step), '', `${String(step.name)} can go`);
    t.equal(await c.cancel(production), '', 'then the first');
    await c.back();
    t.deepEqual(await c.books(), right, 'as if never made');
    await closeAll();
  }
  t.end();
});

test('480: the receipt was made from the bill', async (t) => {
  // Its goods return carries the bill's name, and there is no debit note.
  const g = (await goods(FIFO, 'tt133')) as Any;
  const { fyo, location } = g;
  const [item, made] = [await g.item(), await g.item()];
  const line = { item, quantity: 5, account: g.acc('3389') };
  const bill = await g.post(
    'PurchaseInvoice',
    { party: 'NCC', date: day('2026-11-01'), account: g.acc('331') },
    [
      { ...line, rate: 50000 },
      { ...line, rate: 200000 },
    ]
  );
  await apart();
  const lot = await bill.getStockTransfer();
  await lot.set('date', day('2026-11-01'));
  for (const l of lot.items) await l.set('location', location);
  await lot.sync();
  await lot.submit();
  await apart();
  await g.receive([{ item, quantity: 3, rate: 95000 }], '2026-11-01');
  await apart();
  const production = await g.post(
    'StockMovement',
    { movementType: 'Manufacture', date: day('2026-11-02') },
    [
      { item, fromLocation: location, quantity: 6, rate: 1 },
      { item: made, toLocation: location, quantity: 2, rate: 250000 },
    ]
  );
  await apart();
  const back = await lot.getReturnDoc();
  await back.set('date', day('2026-11-04'));
  await back.remove('items', 1);
  await back.items[0].set('quantity', -4);
  await back.sync();
  await back.submit();
  await apart();
  t.equal(back.backReference, bill.name, 'the bill is on the return');
  const why = await production.cancel().then(
    () => '',
    (error: Error) => error.message
  );
  t.ok(
    why.includes(
      `Re-enter only goods return ${
        back.name as string
      } for the debit note that covers it, against receipt ${
        lot.name as string
      }.`
    ),
    'issue 485: billed, so not against the receipt alone'
  );
  await closeAll();
  t.end();
});

test('480: the notice ends once nothing is left', async (t) => {
  const c = await shop(AVERAGE, { others: 2 });
  const production = await c.make();
  await c.back();
  await c.cancelAsBefore(production);
  t.ok((await c.monthEnd()).madeStays, 'while there are goods');
  await c.sell(c.made, 2, '2026-11-06');
  t.ok((await c.monthEnd()).madeStays, 'the material is off still');
  await c.sell(c.item, 9, '2026-11-06');
  t.notOk((await c.monthEnd()).madeStays, 'nothing left of either');
  await closeAll();
  t.end();
});
