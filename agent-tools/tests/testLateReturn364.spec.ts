/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 364: goods returns entered late: dated before another return or a bill
 * that is posted already, or for goods that a debit note took off their bill.
 * Every way out that a refusal names is followed to its end. Synthetic (shared
 * rule 9).
 */
import test from 'tape';
import type { Test } from 'tape';
import { company, drafts, P, refused, twoPrices, warned } from './goodsBack364';
import type { Any } from './goodsBack364';
import { closeAll } from './vatCompany287';
import { day, METHODS, VAT } from './vatGoods287';

const PI = 'PurchaseInvoice';
const KINDS = ['household', 'tt133'];
/** VAT is in the goods' cost in a household. */
const withVat = (kind: string, ...amounts: number[]) =>
  amounts.map((x) => Math.round(x * (kind === 'household' ? 1.1 : 1)));

const ask = async (g: Any, name: string) =>
  (await g
    .write('request_approval', { schemaName: P, name })
    .then(() => '')
    .catch((e: Error) => e.message)) as string;
const discard = (g: Any, name: string) =>
  g.write('discard_draft', { schemaName: P, name });

for (const kind of KINDS)
  for (const method of METHODS)
    test(`${kind}, ${method}: dated before a return that is posted`, async (t) => {
      const c = await twoPrices(method, kind, [4, 4]);
      const later = await c.back(c.dear, 2, '2026-12-10');
      // A draft with a later date is in no way.
      const held = await c.back(c.cheap, 1, '2026-12-08');
      await c.post(P, later.name);
      const said = await ask(c.g, held.name);
      const early = await refused(() => c.back(c.cheap, 1, '2026-12-09'));
      t.match(said, /posted since, dated after this return, so an amount/);
      t.match(said, /correct, keep it and ask your accountant/);
      t.notOk(/or later|wentBackOn/.test(said), 'no other day is advised');
      t.equal(early.code, 'DATE', early.message);
      t.equal(early.details.return, later.name);
      t.equal(await drafts(c.g), 1, 'nothing more is drafted');
      await discard(c.g, held.name);
      // The way out that both name.
      const again = await c.back(c.cheap, 1, '2026-12-10', {
        wentBackOn: '2026-12-08',
      });
      t.equal(await ask(c.g, again.name), '');
      await c.post(P, again.name);
      await c.bill(3, 2, '2026-12-12');
      t.deepEqual(
        await c.books('1561', '3389'),
        [...withVat(kind, 540), 0],
        'all is right'
      );
    });

test('dated before a posted return: goods at one price may', async (t) => {
  const { g, post, came, back, bill, books } = await company('FIFO');
  const a = await g.item();
  const receipt = await came([[a, 10, 100]], '2026-12-01');
  await post(P, (await back(receipt, [{ item: a, quantity: 2 }])).name);
  const early = await back(receipt, [{ item: a, quantity: 1 }], {
    date: '2026-12-08',
  });
  t.equal(await ask(g, early.name), '');
  await post(P, early.name);
  await post(PI, (await bill(receipt)).name);
  t.deepEqual(await books('1561', '3389'), [770, 0]);
});

for (const method of METHODS)
  test(`${method}: one price, before a return, a bill with VAT in the cost`, async (t) => {
    const { g, post, came, back, bill, books } = await company(method);
    const a = await g.item();
    const receipt = await came([[a, 6, 100]], '2026-12-01');
    const lines = [{ item: a, quantity: 1 }];
    const { name } = await bill(receipt);
    const doc = (await g.fyo.doc.getDoc(PI, name)) as Any;
    await doc.items[0].set('quantity', 3);
    await doc.sync();
    await post(PI, name);
    // The bill is of 12 December.
    const held = await back(receipt, lines, { date: '2026-12-12' });
    await post(P, (await back(receipt, lines, { date: '2026-12-15' })).name);
    const said = await ask(g, held.name);
    t.match(said, /posted since, dated after this return/);
    t.match(said, /correct, keep it and ask your accountant/);
    t.notOk(/or later|wentBackOn/.test(said), 'no other day is advised');
    const early = await refused(() =>
      back(receipt, lines, { date: '2026-12-13' })
    );
    t.equal(early.code, 'DATE', early.message);
    await discard(g, held.name);
    const its = await back(receipt, lines, {
      date: '2026-12-15',
      wentBackOn: '2026-12-12',
    });
    t.equal(await ask(g, its.name), '');
    await post(P, its.name);
    t.deepEqual(
      await books('1561', '3389'),
      [430, -100],
      'and 1 without a bill'
    );
  });

for (const method of METHODS)
  test(`${method}: a bill for the one that went back, not for the other price`, async (t) => {
    const c = await twoPrices(method, 'household', [4, 3]);
    await c.bill(3, 2, '2026-12-02');
    const held = await c.back(c.dear, 1, '2026-12-03');
    const bill = await c.bill(0, 1, '2026-12-05');
    const said = await ask(c.g, held.name);
    t.match(said, /has these goods too.*enter the note/, 'by price');
    await discard(c.g, held.name);
    const { name: note } = await c.note(bill, 1, '2026-12-06');
    await c.post(PI, note);
    await c.post(P, await c.forNote(note));
    await c.bill(1, 0, '2026-12-12');
    t.deepEqual(await c.books('1561', '3389'), [704, 0], 'all is right');
  });

for (const method of METHODS)
  test(`${method}: several prices, a bill for a part, the later day of two`, async (t) => {
    const c = await twoPrices(method, 'household', [3, 3]);
    const held = await c.back(c.dear, 1, '2026-12-02');
    const later = await c.back(c.cheap, 1, '2026-12-09');
    await c.post(P, later.name);
    await c.bill(1, 0, '2026-12-05');
    const said = await ask(c.g, held.name);
    t.match(said, /correct, keep it and ask your accountant/);
    t.notOk(/or later|wentBackOn/.test(said), 'no other day is advised');
    await discard(c.g, held.name);
    const its = await c.back(c.dear, 1, '2026-12-09', {
      wentBackOn: '2026-12-02',
    });
    t.equal(await ask(c.g, its.name), '');
    await c.post(P, its.name);
    await c.bill(1, 2, '2026-12-12');
    t.deepEqual(await c.books('1561', '3389'), [484, 0], 'all is right');
  });

for (const kind of KINDS)
  for (const method of METHODS)
    for (const isSold of [true, false])
      test(`${kind}, ${method}: a bill for the goods kept came first, ${
        isSold ? 'some sold' : 'none sold'
      }`, async (t) => {
        const { g, post, came, back, bill, books } = await company(
          method,
          kind
        );
        const a = await g.item();
        const receipt = await came([[a, 4, 100]], '2026-12-01');
        if (isSold) await g.ship(a, '2026-12-03', 1);
        const lines = [{ item: a, quantity: 1 }];
        let its = await back(receipt, lines, { date: '2026-12-04' });
        const { name } = await bill(receipt);
        const doc = (await g.fyo.doc.getDoc(PI, name)) as Any;
        await doc.items[0].set('quantity', 3);
        await doc.sync();
        await post(PI, name);
        const said = await ask(g, its.name);
        if (kind === 'household') {
          t.match(said, /so an amount could stay/);
          t.match(said, /correct, keep it and ask your accountant/);
          t.notOk(/or later|wentBackOn/.test(said), 'no other day is advised');
          await discard(g, its.name);
          its = await back(receipt, lines, {
            date: '2026-12-12',
            wentBackOn: '2026-12-04',
          });
          t.equal(await ask(g, its.name), '', 'the way out');
        } else t.equal(said, '', 'nothing is wrong there');
        await post(P, its.name);
        t.deepEqual(
          await books('1561', '632', '3389'),
          [...withVat(kind, isSold ? 200 : 300, isSold ? 100 : 0), 0],
          'all is right'
        );
      });

/** Drafted before the bill, and a debit note for 1 cheaper one since. */
async function noteBetween(t: Test, method: Any, kind: string) {
  const c = await twoPrices(method, kind, [3, 3]);
  const held = await c.back(c.cheap, 1, '2026-12-02');
  const bill = await c.bill(2, 3, '2026-12-03');
  const { name: note } = await c.note(bill, 1);
  await c.post(PI, note);
  const said = await ask(c.g, held.name);
  t.match(said, /took some of these goods off a bill/);
  t.ok(said.includes(note), 'it names the debit note');
  await discard(c.g, held.name);
  return { c, note };
}

for (const kind of KINDS)
  for (const method of METHODS) {
    test(`${kind}, ${method}: a debit note came first, for others`, async (t) => {
      const { c, note } = await noteBetween(t, method, kind);
      const { name: its } = await c.back(c.cheap, 1, '2026-12-03', {
        wentBackOn: '2026-12-02',
      });
      t.equal(await ask(c.g, its), '');
      await c.post(P, its);
      await c.post(P, await c.forNote(note));
      t.deepEqual(await c.books('1561', '3389'), [...withVat(kind, 460), 0]);
    });
  }

test('a debit note came first, for the same goods', async (t) => {
  const { c, note } = await noteBetween(t, 'FIFO', 'household');
  await c.post(P, await c.forNote(note));
  await c.bill(1, 0, '2026-12-12');
  t.deepEqual(await c.books('1561', '3389'), [616, 0]);
});

for (const kind of KINDS)
  for (const method of METHODS)
    test(`${kind}, ${method}: goods that a debit note took off their bill`, async (t) => {
      const c = await twoPrices(method, kind, [3, 4]);
      const bill = await c.bill(2, 4);
      const { name: note } = await c.note(bill, 2, '2026-12-05', 4);
      await c.post(PI, note);
      const { code, message, details } = await refused(() => c.back(c.dear, 1));
      t.equal(code, 'TOO_MANY', message);
      t.match(message, /draft_stock_return_for_note/);
      t.equal(details.most, 0, 'none can go back without the note');
      await c.post(P, await c.forNote(note));
      await c.bill(1, 0, '2026-12-12');
      t.deepEqual(await c.books('1561', '3389'), [...withVat(kind, 300), 0]);
    });

for (const method of METHODS)
  test(`${method}: the goods of the debit note are back already`, async (t) => {
    const c = await twoPrices(method, 'tt133', [3, 4]);
    const bill = await c.bill(2, 4);
    const { name: note } = await c.note(bill, 1);
    await c.post(PI, note);
    await c.post(P, await c.forNote(note));
    const its = await c.back(c.cheap, 1, '2026-12-12');
    t.equal(await ask(c.g, its.name), '', 'this one had no bill');
    await c.post(P, its.name);
    t.deepEqual(await c.books('1561', '3389'), [580, 0]);
  });

test('average cost: a bill for all, some sold: the debit note first', async (t) => {
  const { g, post, came, back, bill, books } = await company('MovingAverage');
  const a = await g.item();
  const receipt = await came([[a, 4, 100]], '2026-12-01');
  await g.ship(a, '2026-12-03', 1);
  const its = await back(receipt, [{ item: a, quantity: 1 }], {
    date: '2026-12-04',
  });
  const { name } = await bill(receipt);
  const doc = (await g.fyo.doc.getDoc(PI, name)) as Any;
  await doc.items[0].set('quantity', 4);
  await doc.sync();
  await post(PI, name);
  t.match(await ask(g, its.name), /has these goods too.*enter the note/);
  await discard(g, its.name);
  const { name: note } = await g.write('create_draft_credit_note', {
    invoiceType: PI,
    invoice: name,
    date: '2026-12-15',
    returnReason: 'trả lại',
    lines: [{ item: a, quantity: 1 }],
  });
  await post(PI, note);
  const gone = await g.write('draft_stock_return_for_note', {
    invoiceType: PI,
    note,
  });
  await post(P, gone.drafts[0].name);
  t.deepEqual(await books('1561', '632', '3389'), [220, 110, 0]);
});

for (const method of METHODS)
  test(`${method}: drafted, then a debit note took those goods off`, async (t) => {
    const c = await twoPrices(method, 'tt133', [3, 4]);
    const held = await c.back(c.dear, 1);
    const bill = await c.bill(2, 4);
    const { name: note } = await c.note(bill, 2, '2026-12-05', 4);
    await c.post(PI, note);
    const said = await ask(c.g, held.name);
    t.match(said, /took 4 off the bill.*draft_stock_return_for_note/);
    await discard(c.g, held.name);
    await c.post(P, await c.forNote(note));
    await c.bill(1, 0, '2026-12-12');
    t.deepEqual(await c.books('1561', '3389'), [300, 0]);
  });

for (const kind of KINDS)
  for (const method of METHODS)
    test(`${kind}, ${method}: what to do when a debit note comes later`, async (t) => {
      const c = await twoPrices(method, kind, [3, 3]);
      const first = await c.back(c.cheap, 1, '2026-12-02');
      const its = first.warnings.filter((w: Any) => w.code === 'NOTE_LATER');
      const isWarned = kind === 'household';
      t.equal(its.length, isWarned ? 1 : 0);
      if (isWarned) t.ok(its[0].message.includes(c.g.acc('3389')));
      // What it says: a note's goods return straight after it, then sell.
      await c.post(P, first.name);
      const bill = await c.bill(2, 3, '2026-12-03');
      for (const line of [1, 2]) {
        const { name: note } = await c.note(bill, line);
        await c.post(PI, note);
        await c.post(P, await c.forNote(note));
      }
      await c.g.ship(c.item, '2026-12-15', 1);
      const [stock, cost, open] = await c.books('1561', '632', '3389');
      t.equal(open, 0, 'nothing stays');
      t.equal(stock + cost, withVat(kind, 340)[0], 'the goods kept');
    });

test('goods at one price: nothing to say about a later debit note', async (t) => {
  const { g, came, back } = await company('FIFO');
  const a = await g.item();
  const receipt = await came([[a, 10, 100]], '2026-12-01');
  t.deepEqual(warned(await back(receipt, [{ item: a, quantity: 1 }])), []);
});

/** One price, and bills that have no VAT or discount, but another amount. */
const OTHER_BILLS: Record<string, Any> = {
  'at a higher price': { rate: 110000 },
  'at a lower price': { rate: 90000 },
  'in another currency, at a higher rate': {
    rate: 4,
    party: 'Abroad',
    currency: 'USD',
    exchangeRate: 26000,
  },
  'in another currency, at a lower rate': {
    rate: 4,
    party: 'Abroad',
    currency: 'USD',
    exchangeRate: 24000,
  },
};
for (const method of METHODS)
  for (const [how, { rate, ...head }] of Object.entries(OTHER_BILLS))
    test(`${method}: a bill ${how}: late is as on time`, async (t) => {
      const ends: number[][] = [];
      for (const isLate of [false, true]) {
        const { g, post, came, back, books } = await company(method, 'tt133');
        await g.fyo.doc
          .getNewDoc('Party', {
            name: 'Abroad',
            role: 'Supplier',
            currency: 'USD',
          })
          .sync();
        const item = await g.item();
        const receipt = await came([[item, 10, 100]], '2026-12-01');
        const goBack = async () => {
          const its = await back(receipt, [{ item, quantity: 2 }], {
            date: '2026-12-02',
          });
          t.equal(await ask(g, its.name), '');
          await post(P, its.name);
        };
        if (!isLate) await goBack();
        await g.ship(item, '2026-12-03', 3);
        await g.post(
          'PurchaseInvoice',
          {
            party: 'NCC',
            date: day('2026-12-05'),
            account: g.acc('331'),
            backReference: receipt,
            ...head,
          },
          [{ item, account: g.acc('3389'), quantity: 8, rate }]
        );
        if (isLate) await goBack();
        ends.push(await books('1561', '3389', '331', '632'));
      }
      t.deepEqual(ends[1], ends[0]);
      t.deepEqual([ends[0][0], ends[0][3]], [500, 300], 'stock and cost');
    });

for (const method of METHODS)
  test(`${method}: a later bill for other goods only is in no way`, async (t) => {
    const { g, post, came, back, books } = await company(method);
    const [item, other] = [await g.item(), await g.item()];
    const receipt = await came(
      [
        [item, 2, 100],
        [item, 2, 120],
        [other, 3, 100],
      ],
      '2026-12-01'
    );
    const bill = (its: [string, number, number][], date: string) =>
      g.post(
        PI,
        {
          party: 'NCC',
          date: day(date),
          account: g.acc('331'),
          backReference: receipt,
        },
        its.map(([name, quantity, rate]) => ({
          item: name,
          account: g.acc('3389'),
          quantity,
          rate,
          tax: VAT,
        }))
      );
    await bill([[other, 3, 100000]], '2026-12-05');
    const doc = await g.fyo.doc.getDoc(P, receipt);
    const its = await back(
      receipt,
      [{ line: doc.items[0].name, quantity: 1 }],
      {
        date: '2026-12-02',
      }
    );
    t.equal(await ask(g, its.name), '');
    await post(P, its.name);
    await bill(
      [
        [item, 1, 100000],
        [item, 2, 120000],
      ],
      '2026-12-06'
    );
    t.deepEqual(await books('1561', '3389'), [704, 0], '640 and its VAT');
  });

test('close', closeAll);
