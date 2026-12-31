/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 440: goods were used, or made into others, then some went back to the
 * supplier, and the stock movement is cancelled. What the goods return put on
 * an account stays there. 3 at 100,000 or 120,000 that go back, and 12 at the
 * other price; each case beside the same books without the movement.
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { restsThatStay } from 'models/inventory/restStays';
import { usesThatStay } from 'models/inventory/usedStays';
import { invokeAgentTool } from '../invoke';
import { withRestStays } from '../restStays';
import {
  REST_STAYS,
  REST_STAYS_LINE,
  USED_STAYS,
  USED_STAYS_LINE,
} from '../restStaysWords';
import { closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

type Any = any;
const [FIFO, AVERAGE] = METHODS;
const NOV = '2026-11-30';

/** Documents that are posted one after the other have their own times. */
const apart = () => new Promise((done) => setTimeout(done, 3));

async function shop(
  method: Any = AVERAGE,
  isCheap = true,
  prices = 1,
  batch?: string
) {
  const g = (await goods(method, 'tt133')) as Any;
  const { fyo, location } = g;
  const item = (await g.item()) as string;
  const made = (await g.item()) as string;
  if (batch) {
    await (await fyo.doc.getDoc('Item', item)).setAndSync({ hasBatch: true });
    for (const name of [batch, 'Lô khác'])
      await fyo.doc.getNewDoc('Batch', { name, item }).sync();
  }
  const [its, others] = isCheap ? [100000, 120000] : [120000, 100000];
  const lot = await g.receive(
    [
      { item, quantity: 3, rate: its, batch },
      ...(prices > 1 ? [{ item, quantity: 1, rate: others, batch }] : []),
    ],
    '2026-11-01'
  );
  await g.receive([{ item, quantity: 12, rate: others, batch }], '2026-11-01');
  const move = async (
    movementType: string,
    rows: Any[],
    date = '2026-11-02'
  ): Promise<Doc> => {
    const head = { movementType, date: day(date) };
    const doc = await g.post('StockMovement', head, rows);
    await apart();
    return doc;
  };
  const from = { item, fromLocation: location, rate: 1, batch };
  return {
    ...{ g, fyo, item },
    issue: (account?: string, quantity = 1) =>
      move('MaterialIssue', [
        { ...from, quantity, ...(account ? { account: g.acc(account) } : {}) },
      ]),
    /** One on 6422 of another day, place or batch. */
    other: (row: Any, date?: string) =>
      move(
        'MaterialIssue',
        [{ ...from, quantity: 1, account: g.acc('6422'), ...row }],
        date
      ),
    make: () =>
      move('Manufacture', [
        { ...from, quantity: 2 },
        { item: made, toLocation: location, quantity: 1, rate: 200000 },
      ]),
    sell: async (quantity: number, date = '2026-11-02') => {
      const sale = (await g.ship(item, date, quantity)) as Doc;
      await apart();
      return sale;
    },
    back: async () => {
      const head = { party: 'NCC', date: day('2026-11-04') };
      await g.post('PurchaseReceipt', { ...head, returnAgainst: lot.name }, [
        { item, location, quantity: -3, rate: its, batch },
      ]);
      await apart();
    },
    cancel: async (doc: Doc) => {
      await (await fyo.doc.getDoc(doc.schemaName, doc.name)).cancel();
      await apart();
    },
    /** Beside the request to cancel `doc`: account, way, most. */
    asked: async (doc: Doc) =>
      short(await usesThatStay(fyo, { movement: doc.name! })),
    /** At Month end, with what the notice for sales has. */
    left: async (toDate = NOV) => {
      const known = await restsThatStay(fyo, { toDate });
      return short(await usesThatStay(fyo, { toDate, known }));
    },
    monthEnd: async () =>
      (
        await invokeAgentTool(fyo, 'get_period_close_check', {
          fromDate: '2026-11-01',
          toDate: NOV,
        })
      ).result as Any,
    /** What is on an account. */
    on: async (account: string) =>
      Math.round(
        (
          (await fyo.db.getAllRaw('AccountingLedgerEntry', {
            fields: ['account', 'debit', 'credit'],
            filters: { reverted: false },
          })) as Any[]
        )
          .filter((e) => String(e.account).startsWith(account))
          .reduce((n, e) => n + Number(e.debit) - Number(e.credit), 0)
      ),
  };
}
const short = (all: Awaited<ReturnType<typeof usesThatStay>>) =>
  all
    .map(
      (r) =>
        `${r.account.split(' ')[0]} ${r.way} ${r.most.float}` +
        (r.severalPrices ? ' several' : '')
    )
    .join(', ');

for (const isCheap of [true, false]) {
  const way = isCheap ? 'high' : 'low';
  const n = isCheap ? 1 : -1;

  test(`440: a stock issue, ${way}`, async (t) => {
    const c = await shop(AVERAGE, isCheap);
    const issue = await c.issue('6422');
    t.equal(await c.asked(issue), '', 'nothing before the goods return');
    await c.back();
    t.equal(await c.asked(issue), `6422 ${way} 4000`, 'beside the request');
    t.equal(await c.left(), '', 'not at Month end while it stands');
    await c.cancel(issue);
    t.equal(await c.on('6422'), n * 4000, 'it stays on the account');
    t.equal(await c.left(), `6422 ${way} 4000`, 'and Month end says so');
    t.equal(await c.left('2026-11-03'), '', 'not before the goods return');
    await c.sell(12, '2026-11-20');
    t.equal(await c.on('6422'), n * 4000, 'all sold: still there');
    t.equal(await c.left(), '', 'but no goods and no value are left');
    await closeAll();
  });

  test(`440: made into others, ${way}`, async (t) => {
    const c = await shop(AVERAGE, isCheap);
    const made = await c.make();
    await c.back();
    t.equal(await c.asked(made), `632 ${way} 8000`, 'beside the request');
    await c.cancel(made);
    t.equal(await c.on('632'), n * 8000, 'on the cost of goods sold');
    t.equal(await c.left(), `632 ${way} 8000`, 'at Month end');
    await closeAll();
  });

  test(`440: used in two ways, ${way}`, async (t) => {
    // The return puts all of it on the cost of goods sold then.
    const uses: [string, (c: Any) => Promise<Doc>, number][] = [
      ['a sale stands', (c) => c.sell(2), 12000],
      ['another account', (c) => c.issue('6421'), 8000],
      ['a production stands', (c) => c.make(), 12000],
    ];
    for (const [what, use, most] of uses) {
      const c = await shop(AVERAGE, isCheap);
      await use(c);
      const issue = await c.issue('6422');
      await c.back();
      const line = `632 ${way} ${most}`;
      t.equal(await c.asked(issue), line, `${what}: beside the request`);
      await c.cancel(issue);
      t.equal(await c.on('6422'), 0, 'not on the account of the issue');
      t.equal(await c.left(), line, `${what}: at Month end`);
      await closeAll();
    }
  });
}

test('440: a sale and a stock issue, both cancelled', async (t) => {
  const c = await shop();
  const sale = await c.sell(2);
  const issue = await c.issue('6422');
  await c.back();
  await c.cancel(sale);
  t.equal(await c.asked(issue), '632 high 12000', 'always beside the request');
  await c.cancel(issue);
  t.equal(await c.left(), '', 'the notice for sales has it already');
  const { restStays, usedStays } = await c.monthEnd();
  t.ok(restStays, 'there');
  t.notOk(usedStays, 'once');
  await closeAll();
  t.end();
});

test('440: an account the setting no longer has', async (t) => {
  const c = await shop();
  const issue = await c.issue();
  await c.back();
  const line = await c.asked(issue);
  t.match(line, / high 4000$/, 'the account of the setting then');
  const settings = c.fyo.singles.InventorySettings;
  await settings.setAndSync('costOfGoodsSold', c.g.acc('6421'));
  await c.cancel(issue);
  t.equal(await c.left(), line, 'the return’s own account');
  await closeAll();
  t.end();
});

test('440: nothing stays', async (t) => {
  const c = await shop();
  const issue = await c.issue('6422');
  await c.cancel(issue);
  await c.back();
  t.equal(await c.left(), '', 'cancelled before the goods return');
  const late = await c.issue('6422');
  t.equal(await c.asked(late), '', 'used after it');
  await c.cancel(late);
  t.equal(await c.left(), '', 'and cancelled');
  t.equal(await c.on('6422'), 0, 'nothing is off');
  await closeAll();

  const d = await shop();
  const moved = await d.g.move(d.item, '2026-11-02', 2);
  await apart();
  await d.back();
  t.equal(await d.asked(moved), '', 'a transfer');
  await d.cancel(moved);
  t.equal(await d.left(), '', 'and its cancel');
  await closeAll();

  const f = await shop(FIFO, false);
  t.equal((await usesThatStay(f.fyo)).length, 0, 'first in, first out');
  await closeAll();
  t.end();
});

test('440: what another movement left is not of this one', async (t) => {
  // One that stands has the goods return put 4,000 on 6422 each time.
  const c = await shop();
  await c.issue('6422');
  const early = await c.issue('6422');
  await c.cancel(early);
  await c.back();
  t.equal(await c.on('6422'), 120000, 'the one that stands, and its 4,000');
  t.equal(await c.left(), '', 'cancelled before the goods return');
  const late = await c.issue('6422');
  t.equal(await c.asked(late), '', 'used after it');
  await c.cancel(late);
  t.equal(await c.left(), '', 'and cancelled');
  await closeAll();

  // Goods left in another place, and the return puts nothing on an account.
  const others: [string, string | undefined, Any, number][] = [
    ['another place', undefined, { fromLocation: 'Kho 2', quantity: 5 }, 5],
    ['another batch', 'Lô 1', { batch: 'Lô khác' }, 1],
  ];
  for (const [what, batch, row, used] of others) {
    const d = await shop(AVERAGE, true, 1, batch);
    const its = { item: d.item, quantity: 5, rate: 110000, batch: row.batch };
    const place = row.fromLocation;
    await d.g.receive(
      [{ ...its, ...(place ? { location: place } : {}) }],
      '2026-11-01'
    );
    await d.issue('6422');
    const other = await d.other(row);
    await d.back();
    t.equal(await d.on('6422'), 120000 + used * 110000, `${what}: 4,000`);
    t.equal(await d.asked(other), '', `${what}: beside the request`);
    await d.cancel(other);
    t.equal(await d.left(), '', `${what}: at Month end`);
    await closeAll();
  }

  const e = await shop();
  await e.issue('6422');
  const there = await e.g.move(e.item, '2026-11-02', 2);
  await apart();
  const { item } = e;
  await e.g.post(
    'StockMovement',
    { movementType: 'MaterialTransfer', date: day('2026-11-02') },
    [
      {
        ...{ item, quantity: 2, rate: 1 },
        ...{ fromLocation: 'Kho 2', toLocation: e.g.location },
      },
    ]
  );
  await apart();
  await e.back();
  t.equal(await e.on('6422'), 120000, 'moved there and back: 4,000');
  t.equal(await e.asked(there), '', 'not of the transfer');
  await closeAll();

  const f = await shop();
  await f.issue('6422');
  const next = await f.other({}, '2026-11-06');
  await f.back();
  t.equal(await f.on('6422'), 232000, 'one of a later day: nothing on it');
  t.equal(await f.asked(next), '', 'and nothing to say');
  await closeAll();
  t.end();
});

test('440: sold out, and that sale is cancelled too', async (t) => {
  const c = await shop();
  const issue = await c.issue('6422');
  await c.back();
  await c.cancel(issue);
  const all = await c.sell(12, '2026-11-20');
  t.equal(await c.left(), '', 'no goods are left');
  await c.cancel(all);
  t.equal(await c.left(), '6422 high 4000', 'they are back, and it stays');
  await closeAll();

  const d = await shop();
  const used = await d.issue('6422');
  await d.back();
  await d.cancel(used);
  const sale = await d.sell(12, '2026-11-20');
  t.equal(await d.left(), '', 'sold out again');
  await d.g.post(
    'Shipment',
    { party: 'KH', date: day('2026-11-21'), returnAgainst: sale.name },
    [{ item: d.item, location: d.g.location, quantity: -2, rate: 150000 }]
  );
  await apart();
  t.equal(await d.left(), '6422 high 4000', 'a customer brings some back');
  await closeAll();

  // Goods bought after none were left are others.
  for (const what of ['sale', 'issue']) {
    const e = await shop();
    const first = await e.issue('6422');
    await e.back();
    await e.cancel(first);
    await e.sell(12, '2026-11-20');
    const its = { item: e.item, quantity: 5, rate: 100000 };
    await e.g.receive([its], '2026-11-21');
    await apart();
    const next =
      what === 'sale'
        ? await e.sell(5, '2026-11-22')
        : await e.other({ quantity: 5 }, '2026-11-22');
    t.equal(await e.left(), '', `new goods, gone too: ${what}`);
    await e.cancel(next);
    t.equal(await e.left(), '', `new goods are back: ${what}`);
    await closeAll();
  }
  t.end();
});

test('440: goods left in another place', async (t) => {
  const c = await shop();
  const issue = await c.issue('6422');
  await c.back();
  await c.cancel(issue);
  const said = await c.left();
  t.ok(said, 'named');
  await c.g.move(c.item, '2026-11-20', 12);
  await apart();
  t.equal(await c.left(), said, 'all of them were moved');
  await c.g.ship(c.item, '2026-11-21', 12, 'Kho 2');
  await apart();
  t.equal(await c.left(), '', 'and sold there');
  await closeAll();

  // One sale from both places is no transfer: here all are gone.
  const e = await shop();
  const used = await e.issue('6422');
  await e.back();
  const there = { item: e.item, location: 'Kho 2' };
  await e.g.receive([{ ...there, quantity: 5, rate: 120000 }], '2026-11-04');
  await apart();
  await e.cancel(used);
  t.ok(await e.left(), 'before the sale');
  const its = { item: e.item, location: e.g.location, quantity: 12 };
  await e.g.post('Shipment', { party: 'KH', date: day('2026-11-20') }, [
    { ...its, rate: 150000 },
    { ...there, quantity: 5, rate: 150000 },
  ]);
  await apart();
  t.equal(await e.left(), '', 'not after it');
  await closeAll();

  // The notice for sales, too.
  const d = await shop();
  const sale = await d.sell(1);
  await d.back();
  await d.cancel(sale);
  const { restStays } = await d.monthEnd();
  t.equal(restStays?.lines.length, 1, 'a sale');
  await d.g.move(d.item, '2026-11-20', 12);
  await apart();
  t.deepEqual((await d.monthEnd()).restStays, restStays, 'and moved');
  await closeAll();
  t.end();
});

test('440: one return, a sale and a stock issue', async (t) => {
  // Two batches: the return puts one part on the cost of goods sold, which the
  // notice for sales says, and the other on 6422.
  const g = (await goods(AVERAGE, 'tt133')) as Any;
  const { fyo, location } = g;
  const item = (await g.item()) as string;
  await (await fyo.doc.getDoc('Item', item)).setAndSync({ hasBatch: true });
  const batches = ['Lô 1', 'Lô 2'];
  for (const name of batches)
    await fyo.doc.getNewDoc('Batch', { name, item }).sync();
  const of = (quantity: number, rate: number) =>
    batches.map((batch) => ({ item, location, quantity, rate, batch }));
  const lot = await g.receive(of(3, 100000), '2026-11-01');
  await apart();
  await g.receive(of(12, 120000), '2026-11-01');
  await apart();
  const sale = await g.post(
    'Shipment',
    { party: 'KH', date: day('2026-11-02') },
    [{ item, location, quantity: 1, rate: 150000, batch: 'Lô 1' }]
  );
  await apart();
  const its = { item, fromLocation: location, quantity: 1, rate: 1 };
  const issue = await g.post(
    'StockMovement',
    { movementType: 'MaterialIssue', date: day('2026-11-02') },
    [{ ...its, batch: 'Lô 2', account: g.acc('6422') }]
  );
  await apart();
  await g.post(
    'PurchaseReceipt',
    { party: 'NCC', date: day('2026-11-04'), returnAgainst: lot.name },
    of(-3, 100000)
  );
  await apart();
  for (const doc of [sale, issue]) {
    await (await fyo.doc.getDoc(doc.schemaName, doc.name)).cancel();
    await apart();
  }
  const end = (
    await invokeAgentTool(fyo, 'get_period_close_check', {
      fromDate: '2026-11-01',
      toDate: NOV,
    })
  ).result as Any;
  t.equal(end.restStays?.lines.length, 1, 'the sale');
  t.equal(end.usedStays?.lines.length, 1, 'and the stock issue');
  t.match(end.usedStays?.lines[0].en ?? '', /on 6422 /, 'on its own account');
  await closeAll();
  t.end();
});

test('440: what the pages and the agent get', async (t) => {
  const c = await shop(AVERAGE, true, 2);
  // Fewer, and what is left is worth no more than its dearest price.
  const issue = await c.issue('6422', 6);
  await c.back();
  const { schemaName, name } = issue as Any;
  const beside = (action?: string) =>
    withRestStays(c.fyo, { schemaName, name, action });
  t.deepEqual(await beside(), {}, 'only on the cancel');
  const { usedStays } = await beside('cancel');
  t.equal(usedStays!.lines.length, 1);
  t.match(
    usedStays!.lines[0].en,
    /^Hàng 1: check 6422 .* \(PREC-\d+\)\. The difference may be larger than .* or go either way\.$/,
    'one receipt at two prices: either way'
  );
  t.equal(usedStays!.words, USED_STAYS.amounts.asked);
  const asked = (await c.g.write('request_approval', {
    ...{ schemaName, name, action: 'cancel' },
  })) as Any;
  const read = (
    await invokeAgentTool(c.fyo, 'get_approval', { id: asked.approval.id })
  ).result as Any;
  t.deepEqual(read.approval?.usedStays ?? read.usedStays, usedStays, 'read');
  await c.cancel(issue);
  const end = await c.monthEnd();
  t.deepEqual(end.usedStays.lines, usedStays!.lines, 'the same at Month end');
  t.equal(
    end.usedStays.words,
    USED_STAYS.amounts.cancelled,
    'with its own words'
  );
  t.notOk(end.restStays, 'no sale came back');
  t.ok(end.worthOutside, 'which names no account');
  await closeAll();

  const d = await shop(AVERAGE, true, 2);
  await d.sell(1);
  const issue5 = await d.issue('6422', 5);
  await d.back();
  await d.cancel(issue5);
  t.match(await d.left(), /^632 high/, 'on the cost of goods sold');
  const once = await d.monthEnd();
  t.ok(once.worthOutside, 'that notice says it');
  // The return put a part on the account of the issue: only this one says so.
  t.equal(await d.on('6422'), 15000, 'what the cancelled issue leaves');
  t.equal(once.usedStays.lines.length, 2, 'once, and the sale that stands');
  t.match(
    once.usedStays.lines[0].en,
    /6422 .* too high\. Estimated difference: 15,000/
  );
  await closeAll();
  t.end();
});

/** `isUsed`: 2 went out by a stock issue, else they were sold. */
async function atZero(isUsed: boolean, how: string) {
  // 5 were bought and all are gone. Then 3 at 100,000 and 12 at 120,000 come,
  // 1 goes out and the 3 go back.
  const books = async (isTwin: boolean) => {
    const g = (await goods(AVERAGE, 'tt133')) as Any;
    const { fyo, location } = g;
    const item = (await g.item()) as string;
    const out = async (account: string, quantity: number, date: string) => {
      const doc = isUsed
        ? await g.post(
            'StockMovement',
            { movementType: 'MaterialIssue', date: day(date) },
            [
              {
                ...{ item, fromLocation: location, quantity, rate: 1 },
                account: g.acc(account),
              },
            ]
          )
        : await g.ship(item, date, quantity);
      await apart();
      return doc as Doc;
    };
    // Older goods had sold out: that doesn't end the notice.
    await g.receive([{ item, quantity: 1, rate: 100000 }], '2026-09-28');
    await apart();
    await g.ship(item, '2026-09-29', 1);
    await apart();
    await g.receive([{ item, quantity: 5, rate: 100000 }], '2026-10-01');
    await apart();
    const first = isTwin ? null : await out('6422', 2, '2026-10-02');
    await g.ship(item, '2026-10-03', 3);
    await apart();
    const lot = await g.receive(
      [{ item, quantity: 3, rate: 100000 }],
      '2026-11-01'
    );
    await apart();
    await g.receive([{ item, quantity: 12, rate: 120000 }], '2026-11-01');
    await apart();
    await out('6421', 1, '2026-11-02');
    await g.sendBack(lot, item, '2026-11-04', 3, 100000);
    await apart();
    const said: string[] = [];
    if (first) {
      let { schemaName, name } = first;
      let action = 'cancel';
      const back = fyo.doc.getNewDoc('Shipment', {
        ...{ party: 'KH', date: day('2026-11-06'), returnAgainst: name },
      });
      if (how === 'return') {
        const its = { item, location, quantity: -2, rate: 150000 };
        await back.append('items', its);
        await back.sync();
        [schemaName, name, action] = ['Shipment', back.name, 'submit'];
      }
      const beside = (await withRestStays(fyo, {
        ...{ schemaName, name: name!, action },
      })) as Any;
      if (how === 'return') await back.submit();
      else await first.cancel();
      await apart();
      const end = (
        await invokeAgentTool(fyo, 'get_period_close_check', {
          fromDate: '2026-11-01',
          toDate: '2026-11-30',
        })
      ).result as Any;
      for (const r of [beside, end])
        for (const v of [r.restStays, r.usedStays])
          said.push(...(v?.lines ?? []).map((l: Any) => l.en));
    }
    const entries = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { reverted: false },
    })) as Any[];
    const cost = entries
      .filter((e) => String(e.account).startsWith(isUsed ? '6421' : '632'))
      .reduce((n, e) => n + Number(e.debit) - Number(e.credit), 0);
    await closeAll();
    return { cost, said };
  };
  const [its, twin] = [await books(false), await books(true)];
  return { off: Math.round(its.cost - twin.cost), said: its.said };
}

test('440: the difference can exceed the estimate', async (t) => {
  // The changed average is in it too, so no line may name a ceiling.
  for (const [isUsed, how] of [
    [true, 'cancel'],
    [false, 'cancel'],
    [false, 'return'],
  ] as const) {
    const { off, said } = await atZero(isUsed, how);
    const what = `${isUsed ? 'a stock issue' : 'a sale'}, ${how}`;
    t.equal(off, 5882, `${what}: so much is wrong`);
    t.equal(said.length, 2, 'beside the request and at Month end');
    const subject = isUsed ? 'amount on 6421 .*' : 'cost of goods sold';
    for (const s of said)
      t.match(
        s,
        new RegExp(
          `: the ${subject} may be too high\\. Estimated difference: 4,000 .*\\(PREC-`
        )
      );
  }
  const texts = [REST_STAYS_LINE, USED_STAYS_LINE, REST_STAYS, USED_STAYS].map(
    (x) => JSON.stringify(x)
  );
  for (const x of texts)
    t.notOk(
      /at most|up to|maximum|nhiều nhất|tối đa|najwyżej|maksymaln/i.test(x),
      'no ceiling in any language'
    );
  t.end();
});
