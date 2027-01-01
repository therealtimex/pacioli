/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 337, first in, first out: the supplier's debit note comes first and
 * the goods go back after it. By then those of its line may be sold or used,
 * so others go. Synthetic (shared rule 9). HISTORIES=from-to runs other random
 * histories.
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { withReturnReason } from 'tests/helpers';
import { withReceiptDiscount } from '../approvalReceiptDiscount';
import { line, start, sum } from './noteLines337';
import type { Line, Start } from './noteLines337';
import { closeAll } from './vatCompany287';
import type { Any } from './vatCompany287';
import { day } from './vatGoods287';

const WITH = [line(5, 10), line(5)];
const NONE = [line(5), line(5, 10)];

/** `sell7`, `use2`, `note3/0` (units of each line), `send3`. */
async function run(x: Start, bill: Doc, steps: string): Promise<Doc | null> {
  let last: Doc | null = null;
  for (const step of steps.split(' ')) {
    const [, kind, rest] = /^([a-z]+)(.*)$/.exec(step)!;
    const n = rest.split('/').map(Number);
    if (kind === 'sell') last = await x.ship(n[0]);
    else if (kind === 'use') last = await x.use(n[0]);
    else if (kind === 'send') last = await x.send(n[0]);
    else last = await x.credit(bill, n);
  }
  return last;
}

const why = (cancelled: Promise<unknown>) =>
  cancelled.then(
    () => '',
    (e: Error) => e.message
  );

/** What is on 632, 6422, 1561 and 3389 after the steps. */
const TABLE: [string, Line[], string, number[]][] = [
  [
    'none of its line are left',
    WITH,
    'sell5 note1/0 send1',
    [540000, 0, 400000, 0],
  ],
  [
    'some of its line are left',
    WITH,
    'sell4 note2/0 send2',
    [430000, 0, 400000, 0],
  ],
  ['nothing is left after it', WITH, 'sell7 note3/0 send3', [720000, 0, 0, 0]],
  ['the other has the VAT', NONE, 'note3/0 sell7 send3', [750000, 0, 0, 0]],
  [
    'a note for each line, then a sale',
    WITH,
    'note2/0 note0/2 sell3 send2 send2',
    [330000, 0, 300000, 0],
  ],
  [
    'more go back than the note names, and a note after them',
    WITH,
    'sell5 note2/0 send2 send2 note2/0',
    [510000, 0, 100000, 0],
  ],
  [
    'the note after them is for the other line',
    WITH,
    'note2/0 sell1 send2 send2 note0/2',
    [110000, 0, 520000, 0],
  ],
  [
    'some were used',
    WITH,
    'use3 sell2 note2/0 send2',
    [200000, 330000, 300000, 0],
  ],
  [
    'two prices',
    [line(5, 10), line(5, 10, 120000)],
    'sell6 note2/0 send2',
    [726000, 0, 264000, 0],
  ],
  [
    'free goods go back for others',
    [line(5, 10), line(2, undefined, 0)],
    'sell5 note1/0 send1',
    [440000, 0, 0, 0],
  ],
];

for (const [label, lines, steps, right] of TABLE)
  test(`goods back after the debit note: ${label}`, async (t) => {
    const x = await start(lines);
    const bill = await x.bill();
    await run(x, bill, steps);
    t.deepEqual(await x.now(), right, steps);
    const [sold, used, stock] = right;
    t.ok(Math.abs(((await x.g.worth(x.a)) as number) - stock) < 1, 'stock');
    const notes = steps.match(/note\d\/\d/g)!;
    const back = sum(notes.flatMap((n) => n.slice(4).split('/').map(Number)));
    const gone = sum(
      (steps.match(/(sell|use)\d/g) ?? []).map((s) => +s.slice(-1))
    );
    const left = sum(lines.map((l) => l.quantity)) - back - gone;
    if (left) await x.ship(left);
    t.deepEqual(await x.now(), [sold + stock, used, 0, 0], 'all sold');
  });

test('a bill for some of the goods: noted ones and others go back', async (t) => {
  const x = await start(WITH);
  const first = await x.bill([line(3, 10), line(3)]);
  const sale = await x.ship(5);
  await x.credit(first, [1, 0]);
  await x.send(2);
  await x.bill([line(2, 10), line(1)]);
  // 4 with VAT and 4 without are kept.
  const [sold, , stock, owed] = await x.now();
  t.deepEqual([sold + stock, owed], [840000, 0]);
  t.ok(Math.abs(((await x.g.worth(x.a)) as number) - stock) < 1, 'stock');
  await x.back(sale, 5);
  t.deepEqual(await x.now(), [0, 0, 840000, 0], 'a customer brings all back');
  await x.ship(8);
  t.deepEqual(await x.now(), [840000, 0, 0, 0], 'sold again');
});

test('the note found none of the goods here', async (t) => {
  const x = await start(WITH);
  const bill = await x.bill();
  await x.ship(9);
  const last = await x.ship(1);
  await x.credit(bill, [1, 0]);
  // It took the VAT off goods sold: that isn't done twice.
  t.deepEqual(await x.now(), [1040000, 0, 0, -100000]);
  await x.back(last, 1);
  await x.send(1);
  t.deepEqual(await x.now(), [940000, 0, 0, 0]);
});

test('goods made of them: the difference goes on those', async (t) => {
  const x = await start(WITH);
  const bill = await x.bill();
  const other = await x.make(5, 550000);
  await run(x, bill, 'note1/0 send1');
  t.equal(await x.g.worth(other), 540000, 'the goods made');
  t.equal(await x.g.worth(x.a), 400000, 'and the rest');
  t.deepEqual(await x.now(), [0, 0, 940000, 0]);
});

test('two rows of the same goods on one goods return', async (t) => {
  const x = await start(WITH);
  const bill = await x.bill();
  await run(x, bill, 'sell4 note2/0');
  const row = { item: x.a, location: x.g.location, quantity: -1, rate: 100000 };
  await x.g.post(
    'PurchaseReceipt',
    { party: 'NCC', date: day('2026-12-20'), returnAgainst: x.receipt.name },
    [row, { ...row }]
  );
  // The first is the one of its line that is left, the second is another.
  t.deepEqual(await x.now(), [430000, 0, 400000, 0]);
});

test('a customer brings back what changed when goods went back', async (t) => {
  const x = await start(WITH);
  const bill = await x.bill();
  const sale = await x.ship(5);
  await run(x, bill, 'note1/0 send1');
  t.deepEqual(await x.now(), [540000, 0, 400000, 0]);
  await x.back(sale, 5);
  t.deepEqual(await x.now(), [0, 0, 940000, 0], 'all of the sale');
  await x.ship(9);
  t.deepEqual(await x.now(), [940000, 0, 0, 0], 'sold again');
});

test('cancelled the last first, each as it was before', async (t) => {
  const x = await start(WITH);
  const bill = await x.bill();
  await x.ship(5);
  const before = await x.now();
  const note = await x.credit(bill, [1, 0]);
  const noted = await x.now();
  const back = (await x.send(1)) as Doc;
  const after = await x.now();
  const refused = await why(note.cancel());
  t.ok(refused.startsWith(`First cancel goods return ${back.name!}`), refused);
  t.deepEqual(await x.now(), after, 'nothing changed');
  await back.cancel();
  t.deepEqual(await x.now(), noted, 'without the goods return');
  await x.send(1);
  t.deepEqual(await x.now(), after, 'sent back again');
  const again = (await x.g.fyo.db.getAllRaw('PurchaseReceipt', {
    fields: ['name'],
    filters: { returnAgainst: x.receipt.name, cancelled: false },
  })) as { name: string }[];
  for (const { name } of again)
    await ((await x.g.fyo.doc.getDoc('PurchaseReceipt', name)) as Doc).cancel();
  await note.cancel();
  t.deepEqual(await x.now(), before, 'without both');
});

test('an earlier goods return waits for a later one that counted on it', async (t) => {
  const x = await start(WITH);
  const bill = await x.bill();
  await run(x, bill, 'sell3 note2/0 note1/0');
  const first = (await x.send(2)) as Doc;
  const last = (await x.send(1)) as Doc;
  t.deepEqual(await x.now(), [320000, 0, 400000, 0]);
  const refused = await why(first.cancel());
  t.ok(refused.includes(`goods return ${last.name!}`), refused);
  await last.cancel();
  await first.cancel();
  t.deepEqual(await x.now(), [330000, 0, 720000, -330000]);
});

test('units a customer brought back go first, and the rest is billed', async (t) => {
  const x = await start([line(7), line(5)]);
  const bill = await x.bill([line(3, 10), line(2, 10)]);
  const sale = await x.ship(12);
  await x.back(sale, 2);
  const note = withReturnReason(
    (await (bill as Invoice).getReturnDoc()) as Invoice
  );
  await note.set('date', day('2026-12-06'));
  await note.sync();
  await note.submit();
  await x.send(1);
  await x.bill([line(6, 10), line(5, 10)]);
  // Which of the two went is known: nothing stays on 3389. Rounded by bill.
  t.deepEqual(await x.now(), [1100001, 0, 109999, 0]);
});

// What is kept is worth its bill's lines, less the debit notes.
for (const [lines, billed, steps, kept] of [
  [NONE, [5, 3], 'send3 note0/1', 720000],
  [NONE, [4, 5], 'send3 note0/2', 730000],
  [NONE, [5, 3], 'sell3 send3 note0/1', 720000],
  [WITH, [4, 5], 'sell3 send3 note0/2', 740000],
  [WITH, [4, 5], 'sell3 send1 note0/1 send1', 840000],
  [WITH, [5, 4], 'sell3 send2 note3/0 send2', 620000],
  [WITH, [4, 4], 'sell3 send2 note1/0 send2 note0/1', 630000],
] as [Line[], number[], string, number][])
  for (const isSerial of [false, true])
    test(`a bill for ${billed.join(' and ')}, ${steps}${
      isSerial ? ', by serial number' : ''
    }`, async (t) => {
      const x = await start(lines, isSerial);
      const its = lines.map((l, i) => ({ ...l, quantity: billed[i] }));
      await run(x, await x.bill(its), steps);
      const [sold, , stock, owed] = await x.now();
      t.equal(sold + stock + owed, kept);
      // A sale of three serial numbers has a third of its cost on each.
      t.ok(Math.abs(owed) <= (isSerial ? 1 : 0), `${owed} on 3389`);
      t.ok(Math.abs(((await x.g.worth(x.a)) as number) - stock) < 1, 'stock');
    });

test('noted goods and goods without a bill go back on one return', async (t) => {
  const x = await start([line(7, 10), line(5)]);
  const first = await x.bill([line(3, 10), line(2)]);
  await x.ship(8);
  await x.credit(first, [0, 2]);
  await x.send(3);
  await x.bill([line(4, 10), line(2)]);
  const [sold, , stock, owed] = await x.now();
  t.deepEqual([sold + stock, owed], [970000, 0], 'those of its line are left');
  const y = await start(WITH);
  await y.ship(2);
  const bill = await y.bill([line(1, 10), line(2)]);
  await y.ship(6);
  await y.credit(bill, [1, 0]);
  await y.send(2);
  t.deepEqual(await y.now(), [800000, 0, 0, -600000], 'others go for them');
  await y.bill([line(4, 10), line(2)]);
  t.deepEqual(await y.now(), [840000, 0, 0, 0]);
});

for (const [vats, sold, right] of [
  [[10], 0, 840000],
  [[10, 8], 3, 872000],
] as [(8 | 10)[], number, number][])
  test(`${vats.join()}: the rest is billed after a note for each line`, async (t) => {
    const x = await start([line(5, 10), line(5)]);
    const its = (units: number) => [0, 1].map((i) => line(units, vats[i]));
    const first = await x.bill(its(3));
    if (sold) await x.ship(sold);
    await x.send(2);
    const notes = [
      await x.credit(first, [1, 0]),
      await x.credit(first, [0, 1]),
    ];
    const before = await x.now();
    const refused = await why(x.bill(its(2)));
    // The last first, as they are to be cancelled.
    notes.reverse();
    const names = notes.map((n) => n.name!).join(', ');
    t.ok(refused.includes(`Cancel ${names}, post this bill`), refused);
    t.deepEqual(await x.now(), before, 'nothing posted');
    // What it says to do.
    for (const note of notes) await note.cancel();
    await x.bill(its(2));
    await x.credit(first, [1, 0]);
    await x.credit(first, [0, 1]);
    const [cost, , stock, owed] = await x.now();
    t.deepEqual([cost + stock, owed], [right, 0]);
  });

test('no advice to cancel a note from before the goods went back', async (t) => {
  const x = await start(WITH);
  const first = await x.bill([line(3, 10), line(3)]);
  await x.credit(first, [1, 0]);
  await x.send(2);
  await x.credit(first, [0, 1]);
  const refused = await why(x.bill([line(2, 10), line(2)]));
  t.match(refused, /can't tell which ones this bill is for\. Enter the bill/);
});

for (const [label, sent, again, right] of [
  ['as it was', 0, [1, 2], [0, 0, 1050000, 0]],
  ['in part', 0, [0, 1], null],
  ['when some of them went back', 2, [0, 1], null],
] as [string, number, number[], number[] | null][])
  test(`a note for goods of both lines is billed again ${label}`, async (t) => {
    const x = await start(WITH);
    const bill = await x.bill();
    await x.credit(bill, [1, 2]);
    if (sent) await x.send(sent);
    const before = await x.now();
    const its = [line(again[0], 10), line(again[1])];
    const refused = await why(x.bill(its.filter((l) => l.quantity)));
    if (right) t.deepEqual([refused, await x.now()], ['', right]);
    else {
      t.match(
        refused,
        /can't tell which ones this bill is for\. Enter the bill/
      );
      t.deepEqual(await x.now(), before, 'nothing posted');
    }
  });

test('lines at one VAT rate, each rounded, are not lines with another VAT', async (t) => {
  const of = (units: number) => ({ ...line(units, 10), rate: 33333 });
  const x = await start([of(5), of(5)]);
  const first = await x.bill([of(6)]);
  await x.send(2);
  await x.credit(first, [2]);
  // 10,000 for 3 and 3,333 for 1; of 2 noted and 2 never billed.
  await x.bill([of(3), of(1)]);
  t.deepEqual(await x.now(), [0, 0, 293330, 0]);
});

test('only what came later waits', async (t) => {
  const x = await start(WITH);
  const bill = await x.bill();
  await run(x, bill, 'sell3 note2/0 note1/0 send3');
  const before = await x.now();
  const back = (await x.send(1)) as Doc;
  const note = await x.credit(bill, [0, 1]);
  t.deepEqual(await x.now(), [320000, 0, 300000, 0]);
  await note.cancel();
  await back.cancel();
  t.deepEqual(await x.now(), before, 'neither waits for what came before it');
});

test('a bill for goods that had all gone back, and a note before it', async (t) => {
  const x = await start([line(4, 8), line(3, 10)]);
  await x.send(3);
  await x.ship(2);
  await x.send(2);
  const first = await x.bill([line(2, 8), line(2, 10)]);
  const last = await x.bill([line(2, 8), line(1, 10)]);
  await x.credit(first, [2, 0]);
  await x.credit(first, [0, 2]);
  await x.credit(last, [0, 1]);
  t.deepEqual(await x.now(), [216000, 0, 0, 0]);
});

test('the approval says what changes for the others', async (t) => {
  const x = await start(WITH);
  const bill = await x.bill();
  await run(x, bill, 'sell5 note2/0');
  const draft = (await (x.receipt as Any).getReturnDoc()) as Any;
  await draft.set('date', day('2026-12-20'));
  await draft.items[0].set('quantity', -2);
  await draft.remove('items', 1);
  await draft.sync();
  const { fyo } = x.g;
  const said = async () =>
    (
      await withReceiptDiscount(fyo, {
        schemaName: 'PurchaseReceipt',
        name: draft.name,
      })
    ).receiptDiscount;
  const before = await said();
  t.equal(before?.kind, 'return');
  t.equal(before?.posted, false);
  t.equal(Number(before?.otherLine), -20000);
  t.equal(before?.carried, undefined, 'not what goods carried of a bill');
  t.equal(Number(before?.rows[0].net), 100000, 'what they leave at');
  t.equal(before?.receipt, (bill as Invoice).backReference);
  await draft.submit();
  const after = await said();
  t.equal(after?.posted, true);
  t.equal(after?.otherLine, before?.otherLine, 'the same once posted');
  t.equal(after?.carried, undefined);
  await x.credit(bill, [1, 0]);
  await x.send(1);
  t.equal((await said())?.otherLine, before?.otherLine, 'and later');
  const own = await start(WITH);
  await own.credit(await own.bill(), [2, 0]);
  const back = (await own.send(2)) as Doc;
  const same = await withReceiptDiscount(own.g.fyo, {
    schemaName: 'PurchaseReceipt',
    name: back.name!,
  });
  t.equal(same.receiptDiscount?.otherLine, undefined, 'its own line');
});

const [from, to] = (process.env.HISTORIES ?? '1-24').split('-').map(Number);

test('random histories, the debit notes before the goods or after them', async (t) => {
  for (let seed = from; seed <= to; seed++) await history(t, seed);
});

async function history(t: test.Test, seed: number) {
  let s = seed * 6007 + 41;
  const random = (n: number) => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((s / 2147483648) * n);
  };
  const vats = [
    [10, undefined],
    [undefined, 10],
    [10, 8],
  ] as const;
  const rates = random(3) ? [100000, 100000] : [100000, 120000];
  const lines = vats[random(3)].map((v, i) => line(3 + random(4), v, rates[i]));
  const worth = lines.map((l) => Math.round(l.rate * (1 + (l.vat ?? 0) / 100)));
  const x = await start(lines);
  const bill = await x.bill();
  const free = lines.map((l) => l.quantity);
  const all = sum(free.map((n, i) => n * worth[i]));
  const told = lines.map((l) => `${l.quantity}+${l.vat ?? 0}`);
  let left = sum(free);
  let noted = 0;
  let sent = 0;
  let credited = 0;
  const sales: { doc: Doc; units: number }[] = [];
  /** Sends back, or credits, so that both are for the same units. */
  const settle = async () => {
    const more = Math.min(noted - sent, left);
    if (more > 0) await send(more);
    while (sent > noted) await credit(free[0] ? 0 : 1, 1);
  };
  const send = async (n: number) => {
    await x.send(n);
    left -= n;
    sent += n;
    told.push(`send${n}`);
  };
  const credit = async (of: number, n: number) => {
    await x.credit(bill, of ? [0, n] : [n, 0]);
    free[of] -= n;
    noted += n;
    credited += n * worth[of];
    told.push(`note${n} of ${of + 1}`);
  };
  for (let i = 0; i < 7; i++) {
    const kind = random(6);
    const n = 1 + random(3);
    const of = random(2);
    if (kind < 2 && n <= left) {
      const doc = await x.ship(n);
      // Several units may be of both lines: they come back at their average,
      // and what that differs by stays on 3389 when they go to the supplier.
      if (n === 1) sales.push({ doc, units: n });
      left -= n;
      told.push(`sell${n}`);
    } else if (kind === 2 && n <= left && sent + n <= sum(free) + noted) {
      await send(n);
    } else if (kind === 3 && n <= free[of] && noted + n - sent <= left) {
      await credit(of, n);
    } else if (kind === 4 && n <= left) {
      await x.use(n);
      left -= n;
      told.push(`use${n}`);
    } else if (kind === 5 && sales[0]?.units) {
      await x.back(sales[0].doc, 1);
      sales[0].units--;
      left++;
      told.push('back1');
    }
  }
  await settle();
  if (sent !== noted) return;
  const [sold, used, stock, owed] = await x.now();
  const said = `${seed}: ${told.join(' ')}`;
  const near = (a: number, b: number) => Math.abs(a - b) <= 3;
  t.ok(near(owed, 0) && near(sold + used + stock, all - credited), said);
  const its = (await x.g.worth(x.a)) as number;
  t.ok(near(its, stock), `${seed}: stock ${its} is ${stock}`);
  const end = await x.named();
  t.notOk(end.includes('amounts'), `${seed}: Month end ${end.join()}`);
  if (left) await x.ship(left);
  t.ok(near((await x.now())[2], 0), `${seed}: none left`);
}

test('close', closeAll);
