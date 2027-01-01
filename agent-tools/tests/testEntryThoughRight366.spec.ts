/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 366: an entry on 3389 for a receipt whose documents left nothing there.
 * Two debit notes against one bill, the first cancelled, the goods of the later
 * one sent back (issue 377): the amounts are right then, and the entry alone
 * puts them off. Month end names it. Since issue 488 that cancel is refused, so
 * it is made here as earlier versions made it. Synthetic (shared rule 9).
 */
import test from 'tape';
import { wrongAmountList } from '../wrongAmounts';
import { cancelAlone } from './cancelAlone488';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

const Y26 = '2026-12-31';
const Y27 = '2027-12-31';

async function start(method: typeof METHODS[number], inside?: Any) {
  const g = inside ?? ((await goods(method, 'household')) as Any);
  const item = (await g.item()) as string;
  const receipt = await g.receive(
    [{ item, quantity: 3, rate: 100000 }],
    '2026-12-01'
  );
  const bill = await g.billOf(receipt, '2026-12-02', {
    [item]: { quantity: 3 },
  });
  const first = await g.noteOf(bill, '2026-12-03', { [item]: 2 });
  await g.ship(item, '2026-12-04', 1);
  const second = await g.noteOf(bill, '2026-12-05', { [item]: 1 });
  const refusal = await cancelAlone(g.fyo, String(first.name));
  const back = (on = '2026-12-09') => g.sendBack(receipt, item, on, 1, 100000);
  /** More than 0: a debit on 3389, a credit on 632. */
  const entry = async (amount: number, date = Y26, remark?: string) => {
    const d = g.fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: day(date),
      userRemark: remark ?? `for ${receipt.name as string}`,
    });
    for (const [code, n] of [
      ['3389', amount],
      ['632', -amount],
    ] as const)
      await d.append('accounts', {
        account: g.acc(code),
        debit: g.fyo.pesa(Math.max(n, 0)),
        credit: g.fyo.pesa(Math.max(-n, 0)),
      });
    await d.sync();
    await d.submit();
    return d as Any;
  };
  const line = async (date = Y26) => {
    const list = await wrongAmountList(g.fyo, date);
    const l = list?.lines.find((x) => x.receipts.includes(receipt.name));
    return {
      count: list?.count ?? 0,
      state: l?.state ?? 'none',
      en: l?.words.en ?? '',
      all: Object.values(l?.words ?? {}).join(' '),
      entries: l?.entries.map((e) => e.name) ?? [],
      cost: l?.cost ?? [],
    };
  };
  return { g, item, receipt, bill, second, refusal, back, entry, line };
}

for (const method of METHODS)
  test(`an entry for a receipt that is right: ${method}`, async (t) => {
    const x = await start(method);
    t.match(x.refusal, /on its own/, 'an earlier version cancelled it');
    await x.back();
    t.equal((await x.line()).state, 'none', 'right without an entry');
    const numbers = [x.receipt.name, x.bill.name, x.second.name] as string[];
    for (const number of numbers)
      for (const [amount, side] of [
        [10000, 'debit'],
        [-10000, 'credit'],
      ] as const) {
        const e = await x.entry(amount, Y26, `for ${number}`);
        const said = await x.line();
        const at = `${number}, ${amount}`;
        t.equal(said.state, 'open', at);
        t.deepEqual(said.entries, [e.name], `${at}: the entry is named`);
        t.ok(
          said.en.includes(`10,000 đồng too much on its ${side} side`),
          `${at}: by its amount`
        );
        t.match(said.en, /Make no further entry on 3389/, at);
        t.doesNotMatch(said.en, /the documents left this amount/, at);
        t.doesNotMatch(said.all, /[{}]/, `${at}: all filled in`);
        t.equal(said.count, 1, `${at}: once`);
        // It is taken back, with its number: nothing is left.
        const back = await x.entry(-amount, Y26, `takes back ${e.name}`);
        t.equal((await x.line()).state, 'none', `${at}: taken back`);
        await back.cancel();
        await e.cancel();
      }
    t.equal((await x.line()).state, 'none', 'and nothing without it');
    await closeAll();
  });

test('an entry made before the goods went back', async (t) => {
  for (const method of METHODS) {
    const x = await start(method);
    const e = await x.entry(-10000, '2026-12-08');
    await x.back();
    const said = await x.line();
    t.deepEqual([said.state, ...said.entries], ['open', e.name], method);
    t.match(said.en, /10,000 đồng too much on its credit side/);
    await closeAll();
  }
});

test('right at the end of the year, and off since', async (t) => {
  const x = await start('FIFO');
  await x.back();
  await x.entry(10000);
  t.equal((await x.line()).state, 'open', 'named while nothing is off');
  // A debit note in January, whose goods haven't gone back yet.
  await x.g.noteOf(x.bill, '2027-01-05', { [x.item]: 1 });
  const said = await x.line();
  t.equal(said.state, 'none', `it can be for that: ${said.en}`);
  await closeAll();
});

test('goods out and in, and the entry', async (t) => {
  const x = await start('MovingAverage');
  await x.back();
  for (const [movementType, place, rate] of [
    ['MaterialIssue', 'fromLocation', 110000],
    ['MaterialReceipt', 'toLocation', 100000],
  ] as const)
    await x.g.post('StockMovement', { movementType, date: day('2026-12-20') }, [
      {
        item: x.item,
        [place]: x.g.location,
        quantity: 1,
        rate,
        account: x.g.acc('632'),
      },
    ]);
  const e = await x.entry(10000);
  const said = await x.line();
  t.equal(said.state, 'open');
  t.deepEqual(said.entries, [e.name], 'the entry is named');
  t.match(said.en, /3389 has 10,000 đồng too much on its debit side/);
  t.doesNotMatch(said.en, /too high/, '632 is right with it');
  await closeAll();
});

test('one entry for the old year, its opposite in the new one', async (t) => {
  const x = await start('MovingAverage');
  const [l] = (await wrongAmountList(x.g.fyo, Y26))!.lines;
  const amount = -Number(l.open[0]?.amount ?? 0);
  await x.back('2027-01-06');
  await x.entry(amount || -10000);
  await x.entry(-(amount || -10000), '2027-01-06');
  const old = await x.line(Y26);
  t.comment(`2026: ${old.state} ${old.en}`);
  const said = await x.line(Y27);
  t.comment(`2027: ${said.state} ${said.en}`);
  t.notOk(
    ['open', 'cancelled'].includes(old.state),
    'the old year asks nothing'
  );
  t.notOk(['open', 'cancelled'].includes(said.state), 'nor does the new one');
  t.doesNotMatch(said.en, /too high|too low/);
  await closeAll();
});

test('never for an entry that can be for something else', async (t) => {
  for (const method of METHODS) {
    const x = await start(method);
    await x.back();
    const y = await start(method, x.g);
    // The other one still waits for its goods: 3389 has something for it.
    const e = await x.entry(
      -10000,
      Y26,
      `for ${y.receipt.name as string}, as ${x.receipt.name as string}`
    );
    t.equal((await x.line()).state, 'none', `${method}: it can be the other's`);
    await e.cancel();
    // Another document of its own, that isn't a receipt's.
    const [sale] = (await x.g.fyo.db.getAllRaw('Shipment', {
      fields: ['name'],
    })) as { name: string }[];
    const s = await x.entry(
      -10000,
      Y26,
      `${sale.name}, goods of ${x.receipt.name as string}`
    );
    t.equal((await x.line()).state, 'none', `${method}: a sale's`);
    await s.cancel();
    // Next year's entry doesn't put this year off.
    await x.entry(-10000, '2027-02-01');
    t.equal((await x.line(Y26)).state, 'none', `${method}: made next year`);
    t.equal((await x.line(Y27)).state, 'open', `${method}: named there`);
    await closeAll();
  }
});

test('goods out and in against 3389, and the entry', async (t) => {
  const outAndIn = async (rateIn: number) => {
    const x = await start('FIFO');
    await x.back();
    await x.entry(10000);
    t.equal((await x.line()).state, 'open', 'named before');
    for (const [movementType, place, rate] of [
      ['MaterialIssue', 'fromLocation', 110000],
      ['MaterialReceipt', 'toLocation', rateIn],
    ] as const)
      await x.g.post(
        'StockMovement',
        { movementType, date: day('2026-12-20') },
        [
          {
            item: x.item,
            [place]: x.g.location,
            quantity: 1,
            rate,
            account: x.g.acc('3389'),
          },
        ]
      );
    const said = await x.line();
    await closeAll();
    return said;
  };
  const same = await outAndIn(110000);
  t.equal(same.state, 'none', `it can be for those goods: ${same.en}`);
  // In again for more: the goods are worth too much, and 3389 is even with it.
  const more = await outAndIn(120000);
  t.match(more.en, /worth 120,000 đồng in the books; 110,000 đồng is right/);
  t.match(more.en, /3389 is right for .*: make no further entry on it/);
});

test('one entry for two receipts that are both right', async (t) => {
  const x = await start('FIFO');
  await x.back();
  const y = await start('FIFO', x.g);
  await y.back();
  await x.entry(
    20000,
    Y26,
    `for ${x.receipt.name as string} and ${y.receipt.name as string}`
  );
  const list = await wrongAmountList(x.g.fyo, Y26);
  t.equal(list?.count, 1, 'said once');
  t.deepEqual(list?.lines[0].receipts, [x.receipt.name, y.receipt.name].sort());
  t.match(list!.lines[0].words.en, /20,000 đồng too much on its debit side/);
  await closeAll();
});
