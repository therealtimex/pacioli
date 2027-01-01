/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 337, first in, first out: goods of a receipt with the same goods on
 * two lines go back, and the supplier's debit note is for either line.
 * Synthetic (shared rule 9). HISTORIES=from-to runs other random histories.
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { Valuer } from 'models/inventory/valuation';
import type { LotPart, Took } from 'models/inventory/valuation';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { laterBills } from 'models/inventory/lateOutflow';
import { withReceiptDiscount } from '../approvalReceiptDiscount';
import { line, start, sum } from './noteLines337';
import type { Line, Start } from './noteLines337';
import { Any, closeAll } from './vatCompany287';
import { day } from './vatGoods287';

/** Receipt, the note's units by line; what is right on 632, 1561 and 3389. */
const TABLE: [string, Line[], number[], number[], number[]][] = [
  // finance-architect's rows: nothing sold, then 3 sold.
  [
    'none + 10%, line 2',
    [line(5), line(5, 10)],
    [0, 2],
    [0, 830000],
    [300000, 530000],
  ],
  [
    'none + 10%, line 1',
    [line(5), line(5, 10)],
    [2, 0],
    [0, 850000],
    [300000, 550000],
  ],
  [
    'none + 10%, one of each',
    [line(5), line(5, 10)],
    [1, 1],
    [0, 840000],
    [300000, 540000],
  ],
  [
    '10% + none, line 2',
    [line(5, 10), line(5)],
    [0, 2],
    [0, 850000],
    [330000, 520000],
  ],
  [
    '10% + none, one of each',
    [line(5, 10), line(5)],
    [1, 1],
    [0, 840000],
    [330000, 510000],
  ],
  [
    '10% + 8%, line 2',
    [line(5, 10), line(5, 8)],
    [0, 2],
    [0, 874000],
    [330000, 544000],
  ],
  [
    '10 at 10% + 2 free, the free',
    [line(10, 10), line(2, undefined, 0)],
    [0, 2],
    [0, 1100000],
    [330000, 770000],
  ],
  [
    'two prices, line 2',
    [line(5, 10), line(5, 10, 120000)],
    [0, 2],
    [0, 946000],
    [330000, 616000],
  ],
  [
    'two prices, one of each',
    [line(5, 10), line(5, 10, 120000)],
    [1, 1],
    [0, 968000],
    [330000, 638000],
  ],
];

for (const [label, lines, note, none, three] of TABLE)
  test(`a debit note after the goods: ${label}`, async (t) => {
    for (const [sold, right] of [
      [0, none],
      [3, three],
    ] as const) {
      for (const isFirst of [false, true]) {
        const x = await start(lines);
        const bill = await x.bill();
        if (sold) await x.ship(sold);
        if (isFirst) await x.credit(bill, note);
        await x.send(2);
        if (!isFirst) await x.credit(bill, note);
        const said = `${sold} sold, ${isFirst ? 'note first' : 'goods first'}`;
        t.deepEqual(await x.now(), [right[0], 0, right[1], 0], said);
        // Each unit left goes at its own cost.
        const all = right[0] + right[1];
        const left = sum(lines.map((l) => l.quantity)) - 2 - sold;
        // One by one: units of the first line, then of the second.
        const worth = lines.map((l) => (l.rate * (100 + (l.vat ?? 0))) / 100);
        const first = Math.max(0, lines[0].quantity - note[0] - sold);
        let cost = right[0];
        for (let i = 0; i < left; i++) {
          await x.ship(1);
          cost += Math.round(worth[i < first ? 0 : 1]);
          const its = [cost, 0, all - cost, 0];
          t.deepEqual(await x.now(), its, `${said}, ${i + 1} more sold`);
        }
      }
    }
  });

test('the note names more of a line than it had left', async (t) => {
  const x = await start([line(6, 10), line(6, 8)]);
  const bill = await x.bill();
  await x.ship(3);
  await x.send(4);
  await x.credit(bill, [4, 0]);
  // One of the three sold was of the other line.
  t.deepEqual(await x.now(), [328000, 0, 540000, 0]);
});

test('a goods return posted by v0.4.51 is read in its own order', async (t) => {
  const x = await start(TWO);
  const money = (n: number) => x.g.fyo.pesa(n);
  const costs = (inOrder: boolean) => {
    const v = new Valuer(x.g.fyo);
    const source = 'PurchaseReceipt:R';
    v.apply('k', 8, money(800000), { source });
    // Units 3 and 4 have VAT.
    const at = [{ behind: 4, units: 2 }];
    v.lower(v.state('k'), [{ source, quantity: 2, at }], money(20000), false);
    const took: Took[] = [];
    const lots = [
      { source, quantity: 4, never: 1, ...(inOrder ? { inOrder } : {}) },
    ] as LotPart[];
    v.apply('k', -4, money(inOrder ? -420000 : -400000), {
      lot: source,
      lots,
      took,
    });
    return took.flatMap((l) =>
      Array<number>(l.quantity).fill(Math.round(l.value.float / l.quantity))
    );
  };
  t.deepEqual(costs(false), [100000, 100000, 100000, 100000], 'v0.4.51');
  t.deepEqual(costs(true), [100000, 100000, 110000, 110000], 'by line');
});

const TWO = [line(5), line(5, 10)];

test('two goods returns and a note for each', async (t) => {
  const x = await start(TWO);
  const bill = await x.bill();
  await x.send(1);
  await x.send(1);
  await x.credit(bill, [0, 1]);
  t.deepEqual(await x.now(), [0, 0, 840000, -10000 + 10000 + 100000]);
  // The next unit with VAT, not the one that has changed already.
  await x.credit(bill, [0, 1]);
  t.deepEqual(await x.now(), [0, 0, 830000, 0]);
  await x.ship(5);
  t.deepEqual(await x.now(), [500000, 0, 330000, 0]);
});

test('a changed unit is sold and comes back, before the note and after it', async (t) => {
  for (const isBefore of [false, true]) {
    const x = await start(TWO);
    const bill = await x.bill();
    await x.send(2);
    if (!isBefore) await x.credit(bill, [0, 2]);
    // 3 without VAT, then one that takes the difference.
    const sale = await x.ship(4);
    await x.back(sale, 1);
    if (isBefore) await x.credit(bill, [0, 2]);
    const said = `the note ${isBefore ? 'last' : 'first'}`;
    // A customer's unit comes back at its sale's average cost, here 102,500.
    const off = isBefore ? 7500 : 0;
    t.deepEqual(await x.now(), [300000 + off, 0, 530000 - off, 0], said);
    await x.ship(5);
    t.deepEqual(await x.now(), [830000, 0, 0, 0], said);
  }
});

test('sold, then the note, then a customer brings some back', async (t) => {
  const x = await start(TWO);
  const bill = await x.bill();
  await x.send(2);
  const first = await x.ship(4);
  const sale = await x.ship(3);
  const note = await x.credit(bill, [0, 2]);
  t.deepEqual(await x.now(), [720000, 0, 110000, 0]);
  // The first sale: 3 without VAT, and one that has none now, 400,000. The
  // second: one that has none now, and two with VAT, 320,000.
  await x.back(first, 1);
  t.deepEqual(await x.now(), [620000, 0, 210000, 0], 'the first sale');
  await x.back(sale, 3);
  t.deepEqual(await x.now(), [300000, 0, 530000, 0], 'all of the second');
  t.equal(await x.g.worth(x.a), 530000, 'the ledger ties');
  const why = await note.cancel().then(
    () => '',
    (e: Error) => e.message
  );
  t.ok(why.includes('Shipment'), `they took a part of the note: ${why}`);
  await x.ship(5);
  t.deepEqual(await x.now(), [830000, 0, 0, 0], 'all sold');
});

test('goods with serial numbers: each unit has its own place in the lot', async (t) => {
  for (const [lines, note, costs] of [
    // The note comes first, and says which units go: the return has a row for
    // each serial number.
    [TWO, [1, 1], [100000, 100000, 100000, 100000, 110000]],
    [TWO, [2, 0], [100000, 100000, 100000, 110000, 110000]],
    [
      [TWO[1], TWO[0]],
      [0, 2],
      [110000, 110000, 110000, 110000, 110000],
    ],
  ] as [Line[], number[], number[]][]) {
    const x = await start(lines, true);
    const bill = await x.bill();
    await x.credit(bill, note);
    await x.send(2);
    let cost = 0;
    for (const [i, each] of costs.entries()) {
      await x.ship(1);
      cost += each;
      t.equal((await x.now())[0], cost, `${note.join('/')}: sale ${i + 1}`);
    }
  }
});

test('goods used and sold: the difference goes where they are', async (t) => {
  const x = await start(TWO);
  const bill = await x.bill();
  await x.send(2);
  await x.use(4);
  await x.ship(2);
  await x.credit(bill, [0, 2]);
  // Of the two that change, one was used and one sold.
  t.deepEqual(await x.now(), [210000, 400000, 220000, 0]);
  // core-dev: the difference isn't goods in the wrong place.
  t.notOk((await x.named()).includes('amounts'), 'Month end');
});

test('the note’s cancel takes it back; the goods return waits for it', async (t) => {
  const x = await start(TWO);
  const bill = await x.bill();
  const back = (await x.send(2)) as Doc;
  await x.credit(bill, [0, 2]);
  const [name] = (await x.g.fyo.db.getAllRaw('PurchaseInvoice', {
    fields: ['name'],
    filters: { returnAgainst: bill.name },
  })) as { name: string }[];
  const why = await back.cancel().then(
    () => '',
    (e: Error) => e.message
  );
  t.ok(why.startsWith(`First cancel debit note ${name.name}`), why);
  const note = (await x.g.fyo.doc.getDoc('PurchaseInvoice', name.name)) as Doc;
  await note.cancel();
  t.deepEqual(await x.now(), [0, 0, 850000, 200000], 'as before the note');
  await x.credit(bill, [0, 2]);
  t.deepEqual(await x.now(), [0, 0, 830000, 0], 'entered again');
  const sale = await x.ship(8);
  const [, last] = (await x.g.fyo.db.getAllRaw('PurchaseInvoice', {
    fields: ['name'],
    filters: { returnAgainst: bill.name },
    orderBy: 'created',
    order: 'asc',
  })) as { name: string }[];
  const again = (await x.g.fyo.doc.getDoc('PurchaseInvoice', last.name)) as Doc;
  const refused = await again.cancel().then(
    () => '',
    (e: Error) => e.message
  );
  t.ok(refused.includes(String(sale.name)), `a sale counted it: ${refused}`);
  await sale.cancel();
  await again.cancel();
  await back.cancel();
  t.deepEqual(await x.now(), [0, 0, 1050000, 0], 'only the bill is left');
});

test('units made into other goods: the difference goes on those', async (t) => {
  const x = await start(TWO);
  const bill = await x.bill();
  await x.send(2);
  const other = await x.make(4, 410000);
  await x.credit(bill, [0, 2]);
  // 3 without VAT and the first with it, which now has none.
  t.equal(await x.g.worth(other), 400000, 'the goods made');
  t.equal(await x.g.worth(x.a), 430000, 'and the rest');
  t.deepEqual(await x.now(), [0, 0, 830000, 0]);
});

test('the approval says what the goods kept change by', async (t) => {
  const x = await start(TWO);
  const bill = await x.bill();
  await x.send(2);
  const note = await x.credit(bill, [0, 2]);
  const { receiptDiscount: its } = await withReceiptDiscount(x.g.fyo, {
    schemaName: 'PurchaseInvoice',
    name: note.name!,
  });
  t.equal(its?.kind, 'note');
  t.equal(Number(its?.otherLine), -20000);
  t.equal(its?.receipt, (bill as Invoice).backReference);
  const own = await start([line(5, 10), line(5)]);
  const same = await own.bill();
  await own.send(2);
  const other = await own.credit(same, [2, 0]);
  const its2 = await withReceiptDiscount(own.g.fyo, {
    schemaName: 'PurchaseInvoice',
    name: other.name!,
  });
  t.equal(its2.receiptDiscount?.otherLine, undefined, 'its own line');
});

/**
 * Lines, the note's units, the stock after both, and what the next two sold
 * cost when the note comes first: as v0.4.51 has them.
 */
const BEFORE: [Line[], number[], number, number][] = [
  [[line(5), line(5, 10)], [2, 0], 850000, 200000],
  [[line(5), line(5, 10)], [0, 2], 830000, 200000],
  [[line(5), line(5, 10)], [1, 1], 840000, 202381],
  [[line(5, 10), line(5)], [2, 0], 830000, 200000],
  [[line(5, 10), line(5)], [0, 2], 850000, 200000],
  [[line(5, 10), line(5, 8)], [2, 0], 870000, 203747],
  [[line(5, 10), line(5, 8)], [0, 2], 874000, 204684],
];
const swapsOf = async (x: Start, note: Doc) =>
  (
    (await x.g.fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['lots'],
      filters: { referenceName: note.name! },
    })) as { lots: string | null }[]
  ).filter((r) => String(r.lots).includes('swap')).length;

test('a bill posted before issue 337 has its VAT on other units: as it was', async (t) => {
  for (const [lines, units, stock, two] of BEFORE)
    for (const isFirst of [false, true]) {
      const x = await start(lines);
      const { db } = x.g.fyo;
      const bill = await x.bill();
      // Its VAT was on the units that came in last, whatever line they are of.
      for (const row of (await db.getAllRaw('StockLedgerEntry', {
        fields: ['name', 'lots'],
        filters: { referenceName: bill.name! },
      })) as { name: string; lots: string }[]) {
        const [{ source, quantity }] = JSON.parse(row.lots) as LotPart[];
        const lots = JSON.stringify([{ source, quantity }]);
        await db.update('StockLedgerEntry', { name: row.name, lots });
      }
      if (!isFirst) await x.send(2);
      const note = await x.credit(bill, units);
      if (isFirst) await x.send(2);
      const said = `${lines.map((l) => l.vat ?? 0).join()}: ${units.join()}, ${
        isFirst ? 'note' : 'goods'
      } first`;
      // With the note first, one of each left 10,000 on 3389.
      const off = isFirst && two === 202381 ? 10000 : 0;
      t.deepEqual(await x.now(), [0, 0, stock + off, off ? -off : 0], said);
      t.equal(await x.g.worth(x.a), stock + off, `${said}, the ledger ties`);
      t.equal(await swapsOf(x, note), 0, `${said}, no difference moved`);
      await x.ship(2);
      const [cost] = await x.now();
      t.equal(cost, isFirst ? two : 200000, `${said}, two sold`);
    }
});

test('an older bill for goods that had all left: no difference is moved', async (t) => {
  for (const isOld of [false, true]) {
    const x = await start(TWO);
    await x.use(5);
    const sale = await x.ship(5);
    const bill = x.g.fyo.doc.getNewDoc('PurchaseInvoice', {
      party: 'NCC',
      date: day('2026-12-04'),
      account: x.g.acc('331'),
      backReference: x.receipt.name,
    }) as Any;
    for (const l of TWO)
      await bill.append('items', {
        item: x.a,
        account: x.g.acc('3389'),
        rate: l.rate,
        quantity: l.quantity,
        ...(l.vat ? { tax: `VAT-${l.vat}-IN` } : {}),
      });
    await bill.sync();
    // As it posted before issue 337: half of the VAT on the goods used, which
    // are the line's without VAT.
    const before = bill.beforeSubmit.bind(bill);
    const issued = [
      {
        account: x.g.acc('6422'),
        costCenter: null,
        project: null,
        amount: x.g.fyo.pesa(-25000),
      },
    ];
    if (isOld)
      bill.beforeSubmit = async () => {
        await before();
        bill._receiptParts = bill._receiptParts.map((p: Any) => ({
          ...p,
          issued,
        }));
      };
    await bill.submit();
    const its = isOld ? [525000, 525000, 0, 0] : [550000, 500000, 0, 0];
    t.deepEqual(await x.now(), its, isOld ? 'an older bill' : 'a bill now');
    await x.back(sale, 2);
    await x.g.sendBack(x.receipt, x.a, '2026-12-06', 2);
    // Two with VAT went back; the note says that they had none.
    const note = await x.credit(bill, [2, 0], '2026-12-07');
    const rows = await swapsOf(x, note);
    t.equal(rows > 0, !isOld, `${rows} entries for a difference`);
  }
});

test('units at another place', async (t) => {
  const x = await start(TWO);
  const bill = await x.bill();
  await x.send(2);
  await x.move(4);
  await x.credit(bill, [0, 2]);
  t.equal(await x.g.worth(x.a, 'Kho 2'), 400000, 'one of them moved');
  t.equal(await x.g.worth(x.a), 430000, 'one is where it was');
  t.deepEqual(await x.now(), [0, 0, 830000, 0]);
});

test('a debit note of the next year leaves the old one as it is', async (t) => {
  const x = await start(TWO);
  const bill = await x.bill();
  await x.send(2);
  await x.ship(8);
  const before = await x.named('2026-12-31');
  await x.credit(bill, [0, 2], '2027-01-05');
  t.deepEqual(await x.now(), [830000, 0, 0, 0]);
  t.deepEqual(await x.named('2026-12-31'), before, 'the year before');
  const now = await x.named('2027-01-31');
  t.notOk(now.includes('amounts'), `the next one: ${now.join()}`);
});

test('a sale entered later with a day before the note is named', async (t) => {
  const x = await start(TWO);
  const bill = await x.bill();
  const back = (await x.send(2)) as Doc;
  const note = await x.credit(bill, [0, 2], '2026-12-20');
  const its = await laterBills(x.g.fyo, [x.a], '2026-12-10');
  t.deepEqual([...its], [note.name], `the note, after ${String(back.name)}`);
  t.equal((await laterBills(x.g.fyo, [x.a], '2026-12-20')).size, 0);
});

test('two bills with several lines each: the note changes no other goods', async (t) => {
  const x = await start(TWO);
  await x.bill([line(3), line(2, 10)]);
  const last = await x.bill([line(2), line(3, 10)]);
  await x.send(2);
  const [, , before] = await x.now();
  await x.credit(last, [0, 2]);
  t.equal((await x.now())[2], before, 'the stock as before');
  t.equal(await x.g.worth(x.a), before, 'and the ledger ties');
});

test('a debit note between two bills, and more goods back than it names', async (t) => {
  const off: string[] = [];
  for (const vats of [
    [undefined, 10],
    [10, undefined],
    [10, 8],
  ] as const)
    for (const on of [0, 1])
      for (const extra of [0, 1, 3])
        for (const sold of [0, 2]) {
          const lines = vats.map((v) => line(6, v));
          const said = `${vats.map((v) => v ?? 0).join('+')}, line ${
            on + 1
          }, ${extra} more, ${sold} sold`;
          const x = await start(lines);
          const first = await x.bill(lines.map((l) => ({ ...l, quantity: 3 })));
          if (sold) await x.ship(sold);
          await x.credit(first, on ? [0, 2] : [2, 0]);
          await x.send(2 + extra);
          // The rest: 6 less those that went back unbilled.
          const rest = [3, 3 - extra];
          try {
            await x.bill(
              lines
                .map((l, i) => ({ ...l, quantity: rest[i] }))
                .filter((l) => l.quantity)
            );
          } catch (e) {
            off.push(`${said}: ${(e as Error).message.slice(0, 160)}`);
            continue;
          }
          const worth = vats.map((v) => 100000 + 1000 * (v ?? 0));
          const all =
            sum(worth.map((w, i) => w * (3 + rest[i]))) - 2 * worth[on];
          const [a, b, c, owed] = await x.now();
          const its = (await x.g.worth(x.a)) as number;
          if (
            Math.abs(owed) > 1 ||
            Math.abs(a + b + c - all) > 1 ||
            Math.abs(its - c) > 1
          )
            off.push(
              `${said}: 3389 ${owed}, goods ${
                a + b + c
              } (${all}), stock ${its} / ${c}`
            );
        }
  t.deepEqual(off, []);
});
const [from, to] = (process.env.HISTORIES ?? '1-15').split('-').map(Number);
test('random histories with debit notes for any line', async (t) => {
  for (let seed = from; seed <= to; seed++) await history(t, seed);
});
test('the same, billed in two parts', async (t) => {
  for (let seed = from; seed <= to; seed++) await history(t, seed, true);
  // Goods sold before the bill, and a return that takes billed units.
  await history(t, 209, true);
  // Units without a bill go back, with no part to pass on.
  await history(t, 111, true);
});
test('the same, and customers bring goods back', async (t) => {
  for (let seed = from; seed <= to; seed++)
    await history(t, seed, seed % 2 > 0, true);
});

async function history(
  t: test.Test,
  seed: number,
  inParts = false,
  /** Customers bring goods back. */
  comeBack = false
) {
  let s = seed * 7919 + 23;
  const random = (n: number) => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((s / 2147483648) * n);
  };
  const vats = (
    [
      [undefined, 10],
      [10, undefined],
      [10, 8],
      [8, 10],
    ] as const
  )[random(4)];
  const lines = vats.map((v) => line(3 + random(4), v));
  const worth = lines.map((l) => Math.round(l.rate * (1 + (l.vat ?? 0) / 100)));
  const x: Start = await start(lines);
  const first = lines.map((l) => (inParts ? 1 + random(l.quantity - 1) : 0));
  const bills = [
    await x.bill(
      lines.map((l, i) => ({ ...l, quantity: first[i] || l.quantity }))
    ),
  ];
  /** The second bill comes before this step; debit notes come after it. */
  const second = inParts ? random(3) : -1;
  const told = lines.map((l) => `${l.quantity}+${l.vat ?? 0}`);
  if (inParts) told.push(`bill${first.join('/')}`);
  const here = sum(lines.map((l) => l.quantity));
  let left = here;
  let open = 0;
  const free = inParts
    ? [first, lines.map((l, i) => l.quantity - first[i])]
    : [lines.map((l) => l.quantity)];
  let noted = 0;
  const sales: { doc: Doc; units: number }[] = [];
  const all = sum(lines.map((l, i) => l.quantity * worth[i]));
  for (let i = 0; i < 6; i++) {
    if (i === second) {
      const quantity = free[1];
      bills.push(
        await x.bill(lines.map((l, k) => ({ ...l, quantity: quantity[k] })))
      );
      told.push(`bill${quantity.join('/')}`);
    }
    const kind = random(comeBack ? 5 : 4);
    const n = 1 + random(3);
    if (kind === 0 && n <= left) {
      sales.push({ doc: await x.ship(n), units: n });
      left -= n;
      told.push(`sell${n}`);
    } else if (kind === 4 && sales.length) {
      const at = random(sales.length);
      const units = Math.min(n, sales[at].units);
      if (!units) continue;
      await x.back(sales[at].doc, units);
      sales[at].units -= units;
      left += units;
      told.push(`back${units}of${at + 1}`);
    } else if (kind === 1 && n <= left) {
      await x.use(n);
      left -= n;
      told.push(`use${n}`);
    } else if (kind === 2 && n <= left) {
      await x.send(n);
      left -= n;
      open += n;
      told.push(`send${n}`);
    } else if (kind === 3 && open && i >= second) {
      const units = [0, 0];
      let of = random(bills.length);
      if (sum(free[of]) < open) of = 1 - of;
      if (sum(free[of] ?? []) < open) continue;
      for (let k = 0; k < open; k++) {
        const at = random(2);
        const l = free[of][at] ? at : 1 - at;
        units[l]++;
        free[of][l]--;
      }
      await x.credit(bills[of], units);
      if (inParts) told.push(`of${of + 1}`);
      noted += sum(units.map((u, k) => u * worth[k]));
      open = 0;
      told.push(`note${units.join('/')}`);
    }
    if (open || i < second) continue;
    // All sent back is credited: what is left is what the bill says.
    const [sold, used, stock, owed] = await x.now();
    t.deepEqual(
      [owed, sold + used + stock],
      [0, all - noted],
      `${seed}: ${told.join(' ')}`
    );
    const its = (await x.g.worth(x.a)) as number;
    t.ok(Math.abs(its - stock) < 1, `${seed}: stock ${its} is ${stock}`);
    const max = Math.max(...worth) * (here - left);
    t.ok(sold + used <= max, `${seed}: ${sold} + ${used} for goods gone`);
    if (!left) t.equal(stock, 0, `${seed}: none left`);
    // Month end may say it can't tell, but names no amounts that are right.
    const end = await x.named();
    t.notOk(end.includes('amounts'), `${seed}: Month end ${end.join()}`);
  }
}

test('close', closeAll);
