/**
 * Issue 343: a supplier's new bill for units that a debit note took off: the
 * units counted, and the order in which the three are cancelled. Synthetic
 * (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { EVERY_DAY, receiptBilling } from 'models/inventory/receiptBilling';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

/** 10 received and billed, `sold` of them sold, then a note for `noted`. */
async function noted(method: Any, sold: number, units: number, billed = 10) {
  const g = (await goods(method, 'household')) as Any;
  const a = (await g.item()) as string;
  const r = (await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  )) as Doc;
  const bill = await g.billOf(r, '2026-12-02', { [a]: { quantity: billed } });
  if (sold) await g.ship(a, '2026-12-03', sold);
  const note = units
    ? await g.noteOf(bill, '2026-12-05', { [a]: units })
    : null;
  const again = (quantity: number, date = '2026-12-08') =>
    g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: day(date),
        account: g.acc('331'),
        backReference: r.name,
      },
      [
        {
          item: a,
          account: g.acc('3389'),
          rate: 100000,
          tax: 'VAT-10-IN',
          quantity,
        },
      ]
    ) as Promise<Doc>;
  const count = async () => {
    const s = (await receiptBilling(g.fyo, r.name!, EVERY_DAY)).get(
      `${a}\u0000`
    )!;
    return { unbilled: s.unbilled, noted: s.noted, never: s.never };
  };
  const cancel = async (d: Doc) => {
    const doc = await g.fyo.doc.getDoc('PurchaseInvoice', d.name!, {
      skipDocumentCache: true,
    });
    try {
      await doc.cancel();
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  };
  return { g, a, r, bill, note, again, count, cancel };
}

for (const method of METHODS) {
  test(`billed again, ${method}: the units a new bill can be for`, async (t) => {
    const all = await noted(method, 10, 4);
    t.deepEqual(
      await all.count(),
      { unbilled: 4, noted: 0, never: 0 },
      'sold before the note: open again, and billed once'
    );
    const none = await noted(method, 0, 4);
    t.deepEqual(await none.count(), { unbilled: 0, noted: 4, never: 0 });
    const part = await noted(method, 0, 2, 6);
    const { never } = await part.count();
    t.equal(never, 4, '4 of the 10 were never billed');
    await none.g.sendBack(none.r, none.a, '2026-12-06', 4);
    t.equal((await none.count()).never, 0, 'a return after the note');
  });

  test(`billed again, ${method}: cancelled in one order`, async (t) => {
    for (const sold of [10, 0]) {
      const x = await noted(method, sold, 4);
      const books = () =>
        Promise.all([x.g.balances('632', '1561', '3389'), x.g.worth(x.a)]);
      const before = await books();
      const second = await x.again(4);
      t.equal(
        await x.cancel(x.note),
        `${x.note
          .name!} can't be cancelled while its goods are billed again. Cancel ${second.name!} first.`
      );
      t.ok(await x.cancel(x.bill), 'the first bill has its note');
      t.equal(await x.cancel(second), null);
      t.deepEqual(await books(), before, 'as before the new bill');
      t.equal(await x.cancel(x.note), null);
      await x.g.ties(t, `${sold} sold`);
    }
  });

  test(`billed again, ${method}: a bill for some of the units, and other goods`, async (t) => {
    const x = await noted(method, 10, 4);
    const second = await x.again(2);
    t.ok(/billed again/.test((await x.cancel(x.note)) ?? ''));
    t.equal(await x.cancel(second), null);
    t.equal(await x.cancel(x.note), null, 'nothing is billed again');
  });
}

/** What posting `run` says, or null. */
const refusal = async (run: () => Promise<unknown>) => {
  try {
    await run();
    return null;
  } catch (e) {
    return (e as Error).message;
  }
};

for (const method of METHODS) {
  test(`billed again, ${method}: a delivery billed in parts, without a note`, async (t) => {
    const x = await noted(method, 10, 0, 6);
    await x.again(4);
    t.deepEqual(
      await x.g.balances('632', '1561', '3389'),
      { '632': 1100000, '1561': 0, '3389': 0 },
      'the core posts it as before'
    );
    await x.g.ties(t, 'in parts');
  });

  test(`billed again, ${method}: what a bill of the core may be for`, async (t) => {
    const some = await noted(method, 0, 2, 6);
    t.equal(await refusal(() => some.again(2)), null);
    t.deepEqual(
      await some.g.balances('1561', '3389'),
      { '1561': 1080000, '3389': -420000 },
      'issue 348: 6 of 10 billed: another bill is for 2 of the other 4'
    );
    const all = await noted(method, 10, 4);
    t.ok(
      /bills 5 of .* has 4 left that no bill is for/.test(
        (await refusal(() => all.again(5))) ?? ''
      ),
      'not more than the note took off'
    );
    const mixed = await noted(method, 8, 4);
    t.deepEqual(await mixed.count(), { unbilled: 2, noted: 2, never: 0 });
    t.equal(await refusal(() => mixed.again(3)), null);
    t.deepEqual(
      await mixed.g.balances('632', '1561', '3389'),
      { '632': 880000, '1561': 220000, '3389': -110000 },
      'issue 348: the 2 that are gone, and 1 of those here'
    );
    t.equal(await refusal(() => mixed.again(1)), null);
    await mixed.g.ties(t, 'all 4');
  });

  test(`billed again, ${method}: as if it had been billed once`, async (t) => {
    for (const [sold, units] of [
      [10, 4],
      [0, 4],
      [8, 4],
      [3, 10],
    ]) {
      const once = await noted(method, sold, units);
      const before = await once.g.balances('632', '1561', '3389');
      await once.again(units);
      const g2 = (await goods(method, 'household')) as Any;
      const a = await g2.item();
      const r = await g2.receive(
        [{ item: a, quantity: 10, rate: 100000 }],
        '2026-12-01'
      );
      await g2.billOf(r, '2026-12-02', { [a]: { quantity: 10 } });
      if (sold) await g2.ship(a, '2026-12-03', sold);
      t.deepEqual(
        [
          await once.g.balances('632', '1561', '3389'),
          await once.g.worth(once.a),
        ],
        [await g2.balances('632', '1561', '3389'), await g2.worth(a)],
        `${sold} sold, a note for ${units}: from ${JSON.stringify(before)}`
      );
      await once.g.ties(t, `${sold} sold`);
    }
  });

  test(`billed again, ${method}: a note on the new bill, and a third`, async (t) => {
    for (const sold of [0, 10]) {
      const x = await noted(method, sold, 4);
      const before = await x.g.balances('632', '1561', '3389');
      const second = await x.again(4);
      await x.g.noteOf(second, '2026-12-09', { [x.a]: 3 });
      const { unbilled, noted: here } = await x.count();
      t.equal(unbilled + here, 3, `${sold} sold: open again`);
      await x.again(3, '2026-12-10');
      const { unbilled: u, noted: n } = await x.count();
      t.equal(u + n, 0, 'all billed');
      t.deepEqual(
        await x.g.balances('632', '1561', '3389'),
        sold
          ? { '632': 1100000, '1561': 0, '3389': 0 }
          : { '632': 0, '1561': 1100000, '3389': 0 },
        JSON.stringify(before)
      );
    }
  });

  test(`billed again, ${method}: noted goods used and sold since`, async (t) => {
    // 4 noted while in stock, 3 used, 5 sold, 3 more noted, 7 billed again.
    const x = await noted(method, 0, 4);
    await x.g.issue(x.a, '2026-12-06', 3);
    await x.g.ship(x.a, '2026-12-06', 5);
    await x.g.noteOf(x.bill, '2026-12-07', { [x.a]: 3 });
    await x.again(7);
    t.deepEqual(await x.g.balances('632', '6422', '1561', '3389'), {
      '632': 550000,
      '6422': 330000,
      '1561': 220000,
      '3389': 0,
    });
    await x.g.ties(t, 'used and sold');
  });

  test(`billed again, ${method}: goods used after the note took off a sold one`, async (t) => {
    // 6 sold and 4 left, 5 noted: one of them off the cost of sales. Then the
    // 4 are used: the new bill puts that one back on the cost of sales.
    const x = await noted(method, 6, 5);
    await x.g.issue(x.a, '2026-12-06', 4);
    await x.again(5);
    t.deepEqual(await x.g.balances('632', '6422', '1561', '3389'), {
      '632': 660000,
      '6422': 440000,
      '1561': 0,
      '3389': 0,
    });
    await x.g.ties(t, 'used after the note');
  });

  test(`billed again, ${method}: twice, with goods used`, async (t) => {
    const x = await noted(method, 0, 0);
    await x.g.issue(x.a, '2026-12-03', 2);
    await x.g.ship(x.a, '2026-12-03', 8);
    await x.g.noteOf(x.bill, '2026-12-05', { [x.a]: 3 });
    const second = await x.again(3);
    await x.g.noteOf(second, '2026-12-09', { [x.a]: 3 });
    await x.again(3, '2026-12-10');
    t.deepEqual(await x.g.balances('632', '6422', '3389'), {
      '632': 880000,
      '6422': 220000,
      '3389': 0,
    });
    await x.g.ties(t, 'twice');
  });

  test(`billed again, ${method}: at a lower price, goods used before and after the note`, async (t) => {
    const g = (await goods(method, 'tt133')) as Any;
    const a = (await g.item()) as string;
    const r = (await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    )) as Doc;
    const bill = await g.billOf(r, '2026-12-02', {
      [a]: { itemDiscountPercent: 10 },
    });
    await g.issue(a, '2026-12-03', 2);
    await g.noteOf(bill, '2026-12-05', { [a]: 10 });
    await g.post(
      'StockMovement',
      { movementType: 'MaterialIssue', date: day('2026-12-06') },
      [
        {
          item: a,
          fromLocation: g.location,
          quantity: 3,
          rate: 100000,
          account: g.acc('6421'),
        },
      ]
    );
    await g.ship(a, '2026-12-07', 5);
    await g.billOf(r, '2026-12-08', { [a]: { itemDiscountPercent: 20 } });
    t.deepEqual(await g.balances('632', '6421', '6422', '3389'), {
      '632': 400000,
      '6421': 240000,
      '6422': 160000,
      '3389': 0,
    });
    await g.ties(t, 'a lower price');
  });

  test(`billed again, ${method}: goods sent back between the two`, async (t) => {
    // finance-architect: 7 sold, a note for 4, 1 back, a bill for the other 3.
    const x = await noted(method, 7, 4);
    t.deepEqual(await x.count(), { unbilled: 1, noted: 3, never: 0 });
    await x.g.sendBack(x.r, x.a, '2026-12-06', 1);
    t.deepEqual(await x.count(), { unbilled: 1, noted: 2, never: 0 });
    await x.again(3);
    t.deepEqual(await x.g.balances('632', '1561', '3389'), {
      '632': 770000,
      '1561': 220000,
      '3389': 0,
    });
    await x.g.ties(t, '1 back');
  });
}

test('one bill that puts nothing on the goods, a note and goods sent back: as before', async (t) => {
  for (const method of METHODS) {
    const g = (await goods(method, 'tt133')) as Any;
    const a = (await g.item()) as string;
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    const bill = await g.billOf(r, '2026-12-02', { [a]: {} });
    await g.ship(a, '2026-12-03', 3);
    await g.noteOf(bill, '2026-12-05', { [a]: 5 });
    await g.sendBack(r, a, '2026-12-06', 3);
    await g.noteOf(bill, '2026-12-07', { [a]: 1 });
    await g.ship(a, '2026-12-08', 1);
    t.deepEqual(
      await g.balances('632', '1561', '3389'),
      { 632: 400000, 1561: 300000, 3389: -300000 },
      method
    );
  }
});

test('close', closeAll);
