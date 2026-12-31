/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 440: one goods receipt has an item at two prices, 5 at 200,000 and 5
 * at 50,000. Some are sold or used, some go back to the supplier, and the sale
 * or stock issue is cancelled. The difference between the prices stays on its
 * account. With every use of an account cancelled, nothing may be left on it:
 * so what is on it is what the notice has to say.
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { withReturnReason } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { withRestStays } from '../restStays';
import { OTHERS_TITLE, REST_STAYS, USED_STAYS } from '../restStaysWords';
import { knexOf } from './dbFailures';
import { closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

type Any = any;
const [FIFO, AVERAGE] = METHODS;
/** Of an item with batches, that of the other receipt. */
const OTHER = 'Lô khác';

/** Documents that are posted one after the other have their own times. */
const apart = () => new Promise((done) => setTimeout(done, 3));

/** The lines in short: account (none for a sale's), what it says, amount. */
const short = (view?: { lines: { en: string }[] }) =>
  (view?.lines ?? []).map(({ en }) => {
    const account =
      /: (?:check |the amount on )?(\d+) - /.exec(en)?.[1] ?? 'sale';
    if (en.includes('other sales or stock issues')) return 'others';
    if (en.includes('too high or too low (')) return `${account} unknown`;
    const amount = /Estimated difference: ([\d,]+)/.exec(en)?.[1];
    const way = en.includes('too high or too low')
      ? 'either'
      : en.includes('too high')
      ? 'high'
      : 'low';
    return `${account} ${way} ${amount?.replace(/,/g, '') ?? '?'}`;
  });
const both = (r: Any) =>
  [...short(r.restStays), ...short(r.usedStays)].join(', ');

type Lines = [number, number][];
async function shop(
  method: Any,
  batch?: string,
  /** The receipt's lines, and the other's: units, price. */
  [own, other]: [Lines, Lines] = [
    [
      [5, 200000],
      [5, 50000],
    ],
    [[3, 95000]],
  ]
) {
  const g = (await goods(method, 'tt133')) as Any;
  const { fyo, location } = g;
  const item = (await g.item()) as string;
  if (batch) {
    await (await fyo.doc.getDoc('Item', item)).setAndSync({ hasBatch: true });
    for (const name of [batch, OTHER])
      await fyo.doc.getNewDoc('Batch', { name, item }).sync();
  }
  const lot = await g.receive(
    own.map(([quantity, rate]) => ({ item, quantity, rate, batch })),
    '2026-11-01'
  );
  await apart();
  await g.receive(
    other.map(([quantity, rate]) => ({
      ...{ item, quantity, rate },
      batch: batch && OTHER,
    })),
    '2026-11-01'
  );
  await apart();
  const bill = await g.billOf(lot, '2026-11-01', { [item]: {} });
  const posted = async <T>(doc: Promise<T>) => {
    const it = await doc;
    await apart();
    return it;
  };
  return {
    fyo,
    acc: (code: string): string => g.acc(code),
    /** The settings' accounts, by their fields. */
    set: (accounts: Record<string, string>) =>
      fyo.singles.InventorySettings.setAndSync(
        Object.fromEntries(
          Object.entries(accounts).map(([field, code]) => [field, g.acc(code)])
        )
      ),
    /** One movement: this item without an account, another one on `account`. */
    issueBoth: async (quantity: number, account: string, isFirst: boolean) => {
      const more = (await g.item()) as string;
      await g.receive([{ item: more, quantity: 2, rate: 70000 }], '2026-11-01');
      const from = { fromLocation: location, rate: 1 };
      const lines = [
        { ...from, item: more, quantity: 2, account: g.acc(account) },
        { ...from, item, quantity },
      ];
      return posted<Doc>(
        g.post(
          'StockMovement',
          { movementType: 'MaterialIssue', date: day('2026-11-02') },
          isFirst ? lines : lines.reverse()
        )
      );
    },
    move: (quantity: number) =>
      posted<Doc>(g.move(item, '2026-11-02', quantity)),
    issue: (
      account: string,
      quantity: number,
      date = '2026-11-02',
      from = batch
    ) =>
      posted<Doc>(
        g.post(
          'StockMovement',
          { movementType: 'MaterialIssue', date: day(date) },
          [
            {
              ...{ item, fromLocation: location, quantity, rate: 1 },
              batch: from,
              account: g.acc(account),
            },
          ]
        )
      ),
    /** 6 are made into 2 others, and those are sold. */
    makeAndSell: async () => {
      const made = (await g.item()) as string;
      const head = { movementType: 'Manufacture', date: day('2026-11-02') };
      const production = await posted<Doc>(
        g.post('StockMovement', head, [
          { item, fromLocation: location, quantity: 6, rate: 1 },
          { item: made, toLocation: location, quantity: 2, rate: 500000 },
        ])
      );
      const sale = await posted<Doc>(g.ship(made, '2026-11-03', 2));
      return { production, sale };
    },
    sell: (quantity: number, date = '2026-11-02', from = location) =>
      posted<Doc>(
        g.post('Shipment', { party: 'KH', date: day(date) }, [
          { item, location: from, quantity, rate: 150000, batch },
        ])
      ),
    /** What a customer brings back, posted or only drafted. */
    returned: async (sale: Doc, quantity: number, isDraft = false) => {
      const doc = fyo.doc.getNewDoc('Shipment', {
        ...{ party: 'KH', date: day('2026-11-06'), returnAgainst: sale.name },
      });
      const its = { item, location, quantity: -quantity, rate: 150000, batch };
      await doc.append('items', its);
      await doc.sync();
      if (!isDraft) await doc.submit();
      await apart();
      return doc as Doc;
    },
    back: (quantity = 4, rate = 200000) =>
      posted<Doc>(
        g.post(
          'PurchaseReceipt',
          {
            ...{ party: 'NCC', date: day('2026-11-04') },
            returnAgainst: lot.name,
          },
          [{ item, location, quantity: -quantity, rate, batch }]
        )
      ),
    /** A debit note for 4 of the line at `rate`. */
    note: async (rate: number) => {
      const note = withReturnReason(await bill.getReturnDoc()) as Any;
      await note.set('date', day('2026-11-05'));
      for (let i = note.items.length - 1; i >= 0; i--)
        if (Math.round(note.items[i].rate.float) !== rate)
          await note.remove('items', i);
      for (const l of note.items) await l.set('quantity', -4);
      await note.sync();
      await posted(note.submit());
    },
    cancel: async (doc: Doc) =>
      posted((await fyo.doc.getDoc(doc.schemaName, doc.name)).cancel()),
    /** Beside the request to cancel `doc`, or beside a draft. */
    asked: async ({ schemaName, name }: Doc, action = 'cancel') =>
      both(await withRestStays(fyo, { schemaName, name: name!, action })),
    monthEnd: async (toDate = '2026-11-30') =>
      both(
        (
          await invokeAgentTool(fyo, 'get_period_close_check', {
            fromDate: '2026-11-01',
            toDate,
          })
        ).result
      ),
    /** What is on an account, in thousands. */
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
type Shop = Awaited<ReturnType<typeof shop>>;

/** [method, what stays after the return, and after a debit note too]. */
const AMOUNTS: [Any, number, number][] = [
  [AVERAGE, -300000, 300000],
  [FIFO, -600000, 0],
];
const line = (account: string, amount: number) =>
  amount ? `${account} ${amount > 0 ? 'high' : 'low'} ${Math.abs(amount)}` : '';

for (const [method, plain, noted] of AMOUNTS) {
  test(`440: a stock issue, two prices, ${method}`, async (t) => {
    const c = await shop(method);
    const issue = await c.issue('6421', 6);
    t.equal(await c.asked(issue), '', 'nothing before the goods return');
    await c.back();
    t.equal(await c.asked(issue), line('6421', plain), 'beside the request');
    t.equal(await c.monthEnd(), '', 'not at Month end while it stands');
    await c.cancel(issue);
    t.equal(await c.on('6421'), plain, 'it stays on the account');
    t.equal(await c.monthEnd(), line('6421', plain), 'and Month end says so');
    t.equal(await c.monthEnd('2026-11-03'), '', 'not before the return');
    await c.note(50000);
    t.equal(await c.on('6421'), plain, 'a debit note after the cancel');
    t.equal(await c.monthEnd(), line('6421', plain), 'doesn’t count');
    await closeAll();
    t.end();
  });

  test(`440: a debit note before the cancel, ${method}`, async (t) => {
    const c = await shop(method);
    const issue = await c.issue('6421', 6);
    await c.back();
    await c.note(50000);
    t.equal(await c.asked(issue), line('6421', noted), 'beside the request');
    await c.cancel(issue);
    t.equal(await c.on('6421'), noted, 'both together stay');
    t.equal(await c.monthEnd(), line('6421', noted), 'at Month end');
    await closeAll();
    t.end();
  });

  test(`440: a sale, two prices, ${method}`, async (t) => {
    const c = await shop(method);
    const sale = await c.sell(6);
    await c.back();
    const draft = await c.returned(sale, 6, true);
    t.equal(await c.asked(draft, 'submit'), '', 'a customer’s return: nothing');
    await draft.delete();
    const own = line('sale', plain);
    t.equal(await c.asked(sale), own, 'beside the request to cancel it');
    await c.cancel(sale);
    t.equal(await c.on('632'), plain, 'on the cost of goods sold');
    t.equal(await c.monthEnd(), own, 'at Month end');
    await c.sell(9, '2026-11-20');
    t.equal(await c.monthEnd(), '', 'all sold: no goods and no value left');
    await closeAll();

    const d = await shop(method);
    const sold = await d.sell(6);
    await d.back();
    await d.returned(sold, 6);
    t.equal(await d.on('632'), 0, 'the return takes its part along');
    t.equal(await d.monthEnd(), '', 'and nothing is said');
    await closeAll();
    t.end();
  });

  test(`440: a sale and an issue by one return, ${method}`, async (t) => {
    const c = await shop(method);
    const sale = await c.sell(3);
    const issue = await c.issue('6421', 3);
    await c.back();
    await c.cancel(issue);
    await c.cancel(sale);
    const half = plain / 2;
    t.equal(await c.on('632'), half, 'half of it on the cost of goods sold');
    t.equal(await c.on('6421'), half, 'and half on the other account');
    t.equal(
      await c.monthEnd(),
      `${line('sale', half)}, ${line('6421', half)}`,
      'each account once'
    );
    await closeAll();
    t.end();
  });
}

test('440: another use on the same account stands', async (t) => {
  const c = await shop(AVERAGE);
  const issue = await c.issue('6421', 3);
  await c.issue('6421', 3);
  await c.back();
  t.equal(await c.asked(issue), '6421 unknown', 'no amount');
  await c.cancel(issue);
  t.equal(await c.monthEnd(), '6421 unknown', 'at Month end');
  await closeAll();

  // A shop: no amount that grows with the sales that stand.
  const e = await shop(AVERAGE);
  await e.sell(2);
  await e.sell(3);
  const one = await e.sell(1);
  await e.back();
  t.equal(await e.asked(one), 'sale unknown', 'one of six');
  await e.cancel(one);
  t.equal(await e.monthEnd(), 'sale unknown', 'the same at Month end');
  await closeAll();

  // Goods made into others: where their part is, isn't known.
  const f = await shop(AVERAGE);
  const used = await f.issue('6421', 1);
  await f.makeAndSell();
  await f.back();
  t.equal(await f.asked(used), '6421 unknown, others', 'no amount');
  await closeAll();

  // One that was cancelled before doesn't stand any more.
  const g = await shop(FIFO);
  const [before, after] = [await g.issue('6421', 3), await g.issue('6421', 3)];
  await g.back();
  await g.cancel(before);
  t.equal(await g.asked(after), '6421 low 600000', 'both are gone then');
  await closeAll();

  const d = await shop(FIFO);
  await d.issue('632', 3);
  const sale = await d.sell(3);
  await d.back();
  await d.note(50000);
  const says = 'sale unknown, others';
  t.equal(await d.asked(sale), says, 'first in, first out no amount');
  await d.cancel(sale);
  t.equal(await d.monthEnd(), says, 'an issue on 632 is one too');
  await closeAll();
  t.end();
});

test('440: other uses that stand can be off too', async (t) => {
  // First in, first out, also with nothing to say of its own account.
  const c = await shop(FIFO);
  const first = await c.issue('6421', 1);
  await c.issue('6422', 5);
  await c.back();
  await c.note(50000);
  t.equal(await c.asked(first), 'others', 'only the others');
  await c.cancel(first);
  t.equal(await c.on('6421'), 0, 'its own account is right');
  t.equal(await c.monthEnd(), 'others', 'at Month end');
  await closeAll();

  // At average cost only one on another account.
  const d = await shop(AVERAGE);
  await d.sell(3);
  const issue = await d.issue('6421', 3);
  await d.back();
  const own = '6421 low 150000';
  t.equal(await d.asked(issue), `${own}, others`, 'a sale stands');
  await d.cancel(issue);
  t.equal(await d.on('6421'), -150000);
  t.equal(await d.monthEnd(), `${own}, others`);
  await closeAll();

  const e = await shop(AVERAGE);
  const used = await e.issue('6421', 6);
  await e.back();
  await e.issue('6422', 1, '2026-11-06');
  const its = '6421 low 300000';
  t.equal(await e.asked(used), `${its}, others`, 'one after the return');
  await e.cancel(used);
  t.equal(await e.monthEnd(), `${its}, others`);
  await closeAll();

  const f = await shop(AVERAGE);
  const last = await f.issue('6421', 6);
  await f.back();
  await f.cancel(last);
  await f.issue('6422', 1, '2026-11-06');
  t.equal(await f.monthEnd(), its, 'one after the cancel not');
  await closeAll();
  t.end();
});

test('440: which uses a return found', async (t) => {
  for (const [method, plain] of AMOUNTS) {
    const c = await shop(method);
    const early = await c.issue('6422', 1);
    await c.cancel(early);
    const issue = await c.issue('6421', 6);
    await c.back();
    await c.cancel(issue);
    const late = await c.issue('6422', 1, '2026-11-06');
    t.equal(await c.asked(late), '', `${method}: used after the return`);
    await c.cancel(late);
    t.equal(await c.on('6422'), 0, 'nothing on their account');
    t.equal(await c.monthEnd(), line('6421', plain), 'only the one between');
    await closeAll();

    const d = await shop(method, 'Lô 1');
    const its = await d.issue('6421', 6);
    await d.back();
    t.equal(await d.asked(its), line('6421', plain), `${method}: a batch`);
    await closeAll();
  }

  // The goods are in another place then.
  const e = await shop(AVERAGE);
  const issue = await e.issue('6421', 6);
  await e.back();
  await e.cancel(issue);
  await e.move(8);
  await e.sell(1, '2026-11-20');
  t.equal(await e.monthEnd(), '6421 low 300000', 'goods left elsewhere');
  await e.sell(8, '2026-11-21', 'Kho 2');
  t.equal(await e.monthEnd(), '', 'gone there too');
  await closeAll();
  t.end();
});

test('440: a use of the same account that no return found', async (t) => {
  // One use stands, and has the difference rightly. The others were not
  // there when the goods went back.
  for (const [method] of AMOUNTS) {
    const c = await shop(method);
    const early = await c.issue('6421', 1);
    await c.cancel(early);
    await c.issue('6421', 6);
    await c.back();
    t.equal(await c.monthEnd(), '', `${method}: cancelled before the return`);
    const late = await c.issue('6421', 1, '2026-11-06');
    t.equal(await c.asked(late), '', 'used after it');
    await c.cancel(late);
    t.equal(await c.monthEnd(), '', 'and cancelled');
    await closeAll();

    const d = await shop(method, 'Lô 1');
    await d.issue('6421', 6);
    const other = await d.issue('6421', 1, '2026-11-02', OTHER);
    await d.back();
    t.equal(await d.asked(other), '', `${method}: another batch`);
    await closeAll();

    const e = await shop(method);
    const sale = await e.sell(6);
    await e.back();
    await e.cancel(await e.returned(sale, 6));
    t.equal(await e.monthEnd(), '', `${method}: only the return is cancelled`);
    await closeAll();
  }
  t.end();
});

test('440: when the amount is exact', async (t) => {
  // Another account's use stands, or one that came after the papers.
  const c = await shop(AVERAGE);
  await c.sell(3);
  const issue = await c.issue('6421', 3);
  await c.back();
  await c.note(50000);
  await c.cancel(issue);
  t.equal(await c.on('6421'), 150000);
  t.equal(await c.monthEnd(), '6421 high 150000, others', 'another account');
  await closeAll();

  const d = await shop(AVERAGE);
  const used = await d.issue('6421', 6);
  await d.back();
  await d.note(50000);
  await d.issue('6421', 1, '2026-11-06');
  t.equal(await d.asked(used), '6421 high 300000', 'one after them');
  await closeAll();
  t.end();
});

test('440: sold out, and a customer brings some back', async (t) => {
  const c = await shop(AVERAGE);
  const issue = await c.issue('6421', 6);
  await c.back();
  await c.cancel(issue);
  const all = await c.sell(9, '2026-11-05');
  t.equal(await c.monthEnd(), '', 'none left');
  await c.returned(all, 2);
  t.equal(await c.monthEnd(), '6421 low 300000', 'some are back');
  await closeAll();

  // None were left before the cancel: that one brings them back.
  const d = await shop(AVERAGE);
  const used = await d.issue('6421', 6);
  await d.back();
  await d.sell(3, '2026-11-05');
  await d.cancel(used);
  t.equal(await d.monthEnd(), '6421 low 300000, others', 'sold out before');
  await closeAll();
  t.end();
});

test('440: the accounts of the setting then', async (t) => {
  const c = await shop(AVERAGE);
  const sale = await c.sell(6);
  await c.back();
  const line = await c.asked(sale);
  t.equal(line, 'sale low 300000');
  await c.set({ costOfGoodsSold: '6421' });
  t.equal(await c.asked(sale), line, 'the sale’s own');
  await closeAll();
  t.end();
});

test('440: a later use on the same account', async (t) => {
  // By hand, first in, first out: the return puts -120,000 on 6421 and the
  // later issue 3 x 200,000. Without the first issue it had 3 x 80,000, so
  // 6421 is 240,000 too high, not too low.
  const lines: [Lines, Lines] = [
    [
      [3, 120000],
      [3, 80000],
    ],
    [[6, 200000]],
  ];
  for (const method of METHODS) {
    const isFifo = method === FIFO;
    const c = await shop(method, undefined, lines);
    const issue = await c.issue('6421', 3);
    await c.back(3, 120000);
    const before = await c.asked(issue);
    t.match(before, /^6421 (low|high) \d+$/, `${method}: an amount before it`);
    if (isFifo) t.equal(before, '6421 low 120000');
    await c.issue('6421', 3, '2026-11-06');
    const says = isFifo ? '6421 unknown, others' : before;
    t.equal(await c.asked(issue), says, 'and with it');
    await c.cancel(issue);
    if (isFifo) t.equal(await c.on('6421'), 480000);
    t.equal(await c.monthEnd(), says, 'at Month end');
    await closeAll();

    const d = await shop(method, undefined, lines);
    const sale = await d.sell(3);
    await d.back(3, 120000);
    const first = await d.asked(sale);
    await d.sell(3, '2026-11-06');
    const its = isFifo ? 'sale unknown, others' : first;
    t.equal(await d.asked(sale), its, 'two sales');
    await d.cancel(sale);
    t.equal(await d.monthEnd(), its);
    await closeAll();

    const e = await shop(method, undefined, lines);
    const used = await e.issue('6421', 3);
    await e.back(3, 120000);
    await e.sell(3, '2026-11-06');
    t.equal(await e.asked(used), `${before}, others`, 'a later sale');
    await closeAll();
  }
  t.end();
});

test('440: another cost of goods sold account since the sale', async (t) => {
  for (const [method, plain] of AMOUNTS) {
    const c = await shop(method);
    const sale = await c.sell(6);
    await c.set({ costOfGoodsSold: '6421' });
    await c.back();
    t.equal(await c.on('6421'), plain, `${method}: the return’s part is there`);
    t.equal(await c.asked(sale), line('sale', plain), 'and is said');
    await c.issue('6421', 1, '2026-11-06');
    const says = method === FIFO ? 'sale unknown, others' : line('sale', plain);
    t.equal(await c.asked(sale), says, 'an issue on it stands');
    await c.cancel(sale);
    t.equal(await c.monthEnd(), says, 'at Month end');
    await closeAll();
  }

  // Of two sales one stands: its part is on the new account too.
  const d = await shop(FIFO);
  const one = await d.sell(3);
  await d.sell(3);
  await d.set({ costOfGoodsSold: '6421' });
  await d.back();
  t.equal(await d.asked(one), 'sale unknown, others', 'a part of it is right');
  await closeAll();
  t.end();
});

test('440: a movement of two items, one without an account', async (t) => {
  for (const isFirst of [true, false]) {
    const c = await shop(AVERAGE);
    await c.set({ stockIssueAdjustment: '6421' });
    const issue = await c.issueBoth(6, '6422', isFirst);
    await c.set({ stockIssueAdjustment: '632' });
    await c.back();
    const says = line('6421', -300000);
    t.equal(await c.asked(issue), says, 'the setting’s of its day');
    await c.cancel(issue);
    t.equal(await c.on('6421'), -300000);
    t.equal(await c.monthEnd(), says, 'at Month end');
    await closeAll();
  }
  t.end();
});

test('440: goods made into others, and those sold', async (t) => {
  for (const [method, plain] of AMOUNTS) {
    const c = await shop(method);
    const { production, sale } = await c.makeAndSell();
    await c.back();
    await c.cancel(sale);
    const says = line('632', plain);
    t.equal(await c.asked(production), says, `${method}: beside the request`);
    await c.cancel(production);
    t.equal(await c.on('632'), plain, 'it stays there');
    t.equal(await c.monthEnd(), says, 'at Month end');
    await closeAll();
  }

  // A sale of the goods themselves stands: a part of it can be rightly its.
  const d = await shop(AVERAGE);
  const { production, sale } = await d.makeAndSell();
  await d.sell(1, '2026-11-03');
  await d.back();
  await d.cancel(sale);
  t.equal(await d.asked(production), 'others');
  await d.cancel(production);
  t.equal(await d.monthEnd(), 'others');
  await closeAll();
  t.end();
});

/** Rewrites what the return or note stored of such a difference. */
async function rewrite(c: Shop, change: (swap: Any) => void) {
  const knex = await knexOf(c.fyo);
  let count = 0;
  for (const { name, lots } of await knex('StockLedgerEntry')) {
    const all = JSON.parse(lots ?? '[]');
    if (!all[0]?.swap?.gone?.length) continue;
    change(all[0].swap);
    const next = { lots: JSON.stringify(all) };
    await knex('StockLedgerEntry').where({ name }).update(next);
    count += 1;
  }
  return count;
}

test('440: what an entry says of itself', async (t) => {
  // Only rounding, of a note in another currency.
  const c = await shop(AVERAGE);
  const issue = await c.issue('6421', 6);
  await c.back();
  t.equal(await c.asked(issue), '6421 low 300000');
  t.equal(await rewrite(c, (swap) => (swap.cents = true)), 1);
  t.equal(await c.asked(issue), '', 'rounding isn’t one');
  await closeAll();

  // The sale’s part came to nothing: the last account is the issue’s.
  const d = await shop(AVERAGE);
  const sale = await d.sell(1);
  await d.issue('6421', 5);
  await d.back();
  const none = (swap: Any) => {
    swap.gone = swap.gone.filter((g: Any) => /^6421/.test(g.account));
    for (const s of swap.sold) s.amount = '0';
    t.ok(swap.gone.length && swap.sold.length, 'both are there');
  };
  t.equal(await rewrite(d, none), 1);
  t.equal(await d.asked(sale), 'others', 'not on the account of the issue');
  await closeAll();
  t.end();
});

test('440: no goods left, but a value', async (t) => {
  const c = await shop(AVERAGE);
  const issue = await c.issue('6421', 6);
  await c.back();
  await c.cancel(issue);
  const all = await c.sell(9, '2026-11-20');
  t.equal(await c.monthEnd(), '', 'neither');
  const knex = await knexOf(c.fyo);
  const [row] = await knex('StockLedgerEntry').where({
    referenceName: all.name,
  });
  const set = (value: string) =>
    knex('StockLedgerEntry').where({ name: row.name }).update({ value });
  await set(String(Number(row.value) + 5000));
  t.equal(await c.monthEnd(), '6421 low 300000', 'a value stays');
  await set(row.value);
  await closeAll();
  t.end();
});

test('440: a customer’s return before the goods return', async (t) => {
  for (const [method] of AMOUNTS) {
    const c = await shop(method);
    const sale = await c.sell(6);
    const back = await c.returned(sale, 2);
    await c.back(3);
    t.equal(await c.monthEnd(), '', `${method}: nothing is cancelled`);
    await c.cancel(back);
    t.equal(await c.monthEnd(), '', 'a cancelled return isn’t a sale');
    await closeAll();
  }
  t.end();
});

test('440: the words go by what the lines show', async (t) => {
  const c = await shop(FIFO);
  const one = await c.issue('6421', 3);
  await c.issue('6421', 3);
  await c.back();
  const beside = async (s: Shop, { schemaName, name }: Doc): Promise<Any> =>
    withRestStays(s.fyo, { schemaName, name: name!, action: 'cancel' });
  const { usedStays } = await beside(c, one);
  t.equal(usedStays.lines.length, 2);
  t.equal(usedStays.words, USED_STAYS.unknown.asked, 'an account, no amount');
  for (const lang of ['en', 'vi', 'pl'] as const)
    for (const text of usedStays.lines.map((l: Any) => l[lang])) {
      t.notOk(/[{}]/.test(text), `${lang}: every name is filled in`);
      t.match(text, /Hàng 1.*PREC-\d+/, 'the item and the document');
    }
  await closeAll();

  const d = await shop(FIFO);
  const first = await d.issue('6421', 1);
  await d.issue('6422', 5);
  await d.back();
  await d.note(50000);
  const only = (await beside(d, first)).usedStays;
  t.equal(only.words, USED_STAYS.others.asked, 'neither of them');
  await closeAll();

  const e = await shop(FIFO);
  const sale = await e.sell(3);
  await e.sell(3);
  await e.back();
  const { restStays } = await beside(e, sale);
  t.equal(restStays.words, REST_STAYS.unknown, 'a sale without an amount');
  await closeAll();

  // A sale that has nothing of its own: its own words and title.
  const f = await shop(FIFO);
  const small = await f.sell(1);
  await f.issue('6422', 5);
  await f.back();
  await f.note(50000);
  const asked = await beside(f, small);
  t.equal(short(asked.restStays).join(), 'others');
  t.equal(asked.restStays.words, REST_STAYS.others.asked);
  t.equal(asked.restStays.title, OTHERS_TITLE);
  t.notOk(asked.usedStays, 'said once');
  await f.cancel(small);
  const close = (
    await invokeAgentTool(f.fyo, 'get_period_close_check', {
      fromDate: '2026-11-01',
      toDate: '2026-11-30',
    })
  ).result as Any;
  t.equal(close.restStays.words, REST_STAYS.others.cancelled, 'and after it');
  await closeAll();

  const m = await shop(AVERAGE);
  await m.sell(3);
  const mixed = await m.issue('6421', 3);
  await m.back();
  const its = (await beside(m, mixed)).usedStays;
  t.equal(its.lines.length, 2, 'an amount, and the others');
  t.equal(its.words, USED_STAYS.amounts.asked);
  await closeAll();

  // A debit note counts too: both documents are named.
  const n = await shop(AVERAGE);
  const used = await n.issue('6421', 6);
  await n.back();
  await n.note(50000);
  const { lines } = (await beside(n, used)).usedStays;
  t.match(lines[0].en, /6421 .* may be too high\. .*\(PREC-\d+, PINV-\d+\)/);
  await closeAll();

  // No word of an account, an amount or a most where there is none.
  for (const when of ['asked', 'cancelled'] as const)
    for (const { others } of [USED_STAYS, REST_STAYS])
      t.notOk(/account shown|amount|sold too/i.test(others[when].en), when);
  t.notOk(/evens out/.test(REST_STAYS.unknown.en + REST_STAYS.amounts.en));
  t.end();
});
