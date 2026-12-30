/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 472: an invoice with an item in lines that differ. Units that aren't
 * to move come off the lines that the credit note is for; where the books
 * don't say which, the Human is asked. Made-up companies.
 */
import test from 'tape';
import { creditedBeforeSentNote } from '../creditedBeforeSent';
import { company, day, nameOf, SIDES } from './credited472';
import type { ItsLine } from './credited472';
import { closeAll } from './vatCompany287';

type Any = any;
const SOUTH = 'Miền Nam';
const ORDER = { sale: 'SalesOrder', bill: 'PurchaseOrder' };

async function start(side: keyof typeof SIDES) {
  const s = SIDES[side];
  const { transfer, invoice: invoiceType, move, create, party, order } = s;
  const c = await company(side);
  const { write, post, fyo } = c.c;
  const start = [{ item: 'Hàng', quantity: 1, rate: '20000', tax: null }];
  const invoice = async (
    lines: ItsLine[],
    of?: { order: string; lines: string[] },
    before?: (name: string) => Promise<void>
  ) => {
    const name = nameOf(
      await write(create, { party, date: day(3), items: start })
    );
    await c.setLines(invoiceType, name, lines);
    if (of) {
      const doc = (await c.c.doc(invoiceType, name)) as Any;
      await doc.set('order', of.order);
      for (const [k, row] of doc.items.entries())
        await row.set('orderItem', of.lines[k]);
      await doc.sync();
    }
    await before?.(name);
    await post(invoiceType, name);
    return name;
  };
  const call = (of: string, creditedNotSent?: Any[]) =>
    write(move, {
      ...{ invoice: of, date: day(8) },
      ...(creditedNotSent
        ? {
            creditedNotSent: creditedNotSent.map(([units, line]) => ({
              ...{ item: 'Hàng', units },
              ...(line ? { line } : {}),
            })),
          }
        : {}),
    });
  const refused = async (of: string, answers?: Any[]) => {
    const count = async () => (await fyo.db.getAllRaw(transfer)).length;
    const before = await count();
    try {
      await call(of, answers);
    } catch (e) {
      const { linkCode, unclear } = (e as Any).details;
      const drafted = (await count()) - before;
      return { linkCode, unclear, drafted, message: (e as Any).message };
    }
    return { linkCode: 'NOT REFUSED' } as Any;
  };
  const lines = async (made: Any) =>
    ((await c.c.doc(transfer, nameOf(made))).items as Any[]).map((l) => [
      l.quantity,
      l.rate.float,
      ...(l.costCenter ? [l.costCenter] : []),
    ]);
  const setMoved = async (made: Any, units: number[]) => {
    await c.setUnits(nameOf(made), units);
    await post(transfer, nameOf(made));
  };
  /** A confirmed order, and the names of its lines. */
  const orderOf = async (its: ItsLine[]) => {
    const o = nameOf(await write(order, { party, date: day(2), items: start }));
    await c.setLines(ORDER[side], o, its);
    await write('confirm_order', { order: o, reason: 'agreed' });
    const { items } = (await c.c.doc(ORDER[side], o)) as Any;
    return { o, names: items.map((l: Any) => l.name as string) as string[] };
  };
  return { ...c, invoice, call, refused, lines, setMoved, orderOf };
}

test('issue 472: off the line that the debit note is for', async (t) => {
  const c = await start('bill');
  const two: ItsLine[] = [
    [7, 20000],
    [4, 12000],
  ];
  for (const [line, n, left] of [
    [1, 6, [[1, 20000], [4, 12000]]], // prettier-ignore
    [2, 3, [[7, 20000], [1, 12000]]], // prettier-ignore
    [1, 7, [[4, 12000]]],
  ] as const) {
    const i = await c.invoice(two);
    await c.note(i, n, true, line);
    const made = await c.call(i, [[n]]);
    t.deepEqual(await c.lines(made), left, `${n} of line ${line}`);
    t.deepEqual(made.leftOff, [{ item: 'Hàng', units: n, line }]);
    t.notOk('creditedUnits' in made, 'nothing is left to ask');
  }
  // Fewer than the note has: they are of its line all the same.
  const some = await c.invoice(two);
  await c.note(some, 6, true, 1);
  const made = await c.call(some, [[2]]);
  t.deepEqual(await c.lines(made), [
    [5, 20000],
    [4, 12000],
  ]);
  const [rest] = made.creditedUnits.goods;
  t.deepEqual([rest.units, rest.unitsIfForGoods], [9, 5]);

  // And in the books: nothing is left on 3389, nothing is named.
  const i = await c.invoice(two);
  await c.note(i, 6, true, 1);
  const net = async (account: string) => {
    const rows = (await c.c.fyo.db.getAllRaw('AccountingLedgerEntry', {
      ...{ fields: ['debit', 'credit'], filters: { account } },
    })) as Any[];
    return rows.reduce(
      (n: number, r) => n + Number(r.debit) - Number(r.credit),
      0
    );
  };
  const [stock, waits] = [c.c.acc('1561'), c.c.acc('3389')];
  const was = [await net(stock), await net(waits)];
  await c.c.post('PurchaseReceipt', nameOf(await c.call(i, [[6]])));
  t.deepEqual(
    [(await net(stock)) - was[0], (await net(waits)) - was[1]],
    [68000, -68000],
    '1 at 20,000 and 4 at 12,000'
  );
  t.end();
});

test('issue 472: lines at one price, by discount or cost centre', async (t) => {
  const c = await start('sale');
  const i = await c.invoice([
    [10, 20000],
    [10, 20000, SOUTH],
  ]);
  await c.note(i, 4, true, 1);
  const no = await c.refused(i);
  t.deepEqual(no.unclear[0].lines, [
    { line: 1, units: 10, rate: '20000', credited: 4 },
    { line: 2, units: 10, rate: '20000', costCenter: SOUTH, credited: 0 },
  ]);
  t.deepEqual(await c.lines(await c.call(i, [[4]])), [
    [6, 20000],
    [10, 20000, SOUTH],
  ]);
  // At one price, the second with a discount: as the page has it.
  const b = await start('bill');
  const less = await b.invoice([
    [6, 20000],
    [6, 20000, undefined, 10],
  ]);
  await b.note(less, 5, true, 1);
  t.deepEqual(await b.lines(await b.call(less, [[5]])), [
    [1, 20000],
    [6, 18000],
  ]);
  // A shipment costs the same at either price: the note's line if it is
  // known, and no question which where it isn't.
  const priced = async (...notes: number[]) => {
    const i = await c.invoice([
      [5, 20000],
      [5, 15000],
    ]);
    for (const [at, n] of notes.entries())
      if (n) await c.note(i, n, true, at + 1);
    return i;
  };
  t.deepEqual(await c.lines(await c.call(await priced(3), [[3]])), [
    [2, 20000],
    [5, 15000],
  ]);
  t.deepEqual(await c.lines(await c.call(await priced(2, 2), [[1]])), [
    [5, 20000],
    [4, 15000],
  ]);
  // Lines that don't differ: off the last, as nobody can tell them apart.
  const same = await c.invoice([
    [3, 20000],
    [3, 20000],
  ]);
  await c.note(same, 2, true, 1);
  t.notOk('lines' in (await c.refused(same)).unclear[0]);
  t.deepEqual(await c.lines(await c.call(same, [[2]])), [
    [3, 20000],
    [1, 20000],
  ]);
  t.end();
});

test('issue 472: asked which line, where the books don’t say', async (t) => {
  const c = await start('bill');
  const both = async () => {
    const i = await c.invoice([
      [7, 20000],
      [4, 12000],
    ]);
    await c.note(i, 3, true, 1);
    await c.note(i, 2, true, 2);
    return i;
  };
  const i = await both();
  const no = await c.refused(i, [[2]]);
  t.deepEqual([no.linkCode, no.drafted], ['ASK_WHICH_LINE', 0]);
  t.deepEqual(
    no.unclear[0].lines.map((l: Any) => [l.line, l.units, l.credited]),
    [
      [1, 7, 3],
      [2, 4, 2],
    ]
  );
  for (const x of ['a new idempotencyKey', '{ item, units, line }'])
    t.ok(no.message.includes(x), x);
  for (const [answer, code, words] of [
    [[[1, 1], [1, 1]], 'NOT_ON_IT', /twice/], // prettier-ignore
    [[[1, 1], [1]], 'NOT_ON_IT', /each entry of Hàng needs its line/], // prettier-ignore
    [[[1, 3]], 'NOT_ON_IT', /line 3 has no Hàng/],
    [[[5, 2]], 'NOT_ON_IT', /line 2 has only 4/],
    [[[4, 1], [2, 2]], 'ASK_IF_CREDITED', /to 5/], // prettier-ignore
  ] as [Any[], string, RegExp][]) {
    const r = await c.refused(i, answer);
    t.deepEqual([r.linkCode, r.drafted], [code, 0], JSON.stringify(answer));
    t.match(r.message, words);
  }
  const made = await c.call(i, [
    [0, 1],
    [2, 2],
  ]);
  t.deepEqual(await c.lines(made), [
    [7, 20000],
    [2, 12000],
  ]);
  t.deepEqual(made.leftOff, [{ item: 'Hàng', units: 2, line: 2 }]);
  // All that the notes have: no question which.
  t.deepEqual(await c.lines(await c.call(await both(), [[5]])), [
    [4, 20000],
    [2, 12000],
  ]);
  t.end();
});

test('issue 472: goods that were sent and came back', async (t) => {
  const c = await start('sale');
  const i = await c.invoice([
    [5, 20000],
    [5, 20000, SOUTH],
  ]);
  // 2 of the first line go out, are credited and come back.
  await c.setMoved(await c.call(i), [2]);
  await c.back(await c.note(i, 2, true, 1));
  // Then 3 of the other line are credited, which were never sent.
  await c.note(i, 3, true, 2);
  const [{ atMost, notSentYet, lines }] = (await c.refused(i)).unclear;
  t.deepEqual([atMost, notSentYet], [3, 8]);
  t.deepEqual(
    lines.map((l: Any) => l.credited),
    [0, 3]
  );
  t.deepEqual(await c.lines(await c.call(i, [[3]])), [
    [3, 20000],
    [2, 20000, SOUTH],
  ]);
  t.end();
});

for (const side of ['sale', 'bill'] as const)
  test(`issue 472: none of them needs no line, a ${side}`, async (t) => {
    const c = await start(side);
    const its: [number, number][] = [
      [2, 30000],
      [3, 20000],
      [2, 12000],
    ];
    const i = await c.invoice(its);
    await c.note(i, 2, true, 2);
    await c.note(i, 1, true, 3);
    const [u] = (await c.refused(i)).unclear;
    t.deepEqual(
      u.lines.map((l: Any) => l.credited),
      [0, 2, 1]
    );
    // A shipment's lines that only a price tells apart aren't asked about.
    if (side === 'bill')
      t.equal((await c.refused(i, [[1]])).linkCode, 'ASK_WHICH_LINE');
    t.deepEqual(await c.lines(await c.call(i, [[0]])), its);
    t.end();
  });

test('issue 472: credited after it was sent: not off the other line', async (t) => {
  const c = await start('bill');
  const i = await c.invoice([
    [7, 20000],
    [4, 12000],
  ]);
  await c.setMoved(await c.call(i), [7]);
  await c.note(i, 2, true, 1);
  const [u] = (await c.refused(i)).unclear;
  t.notOk('lines' in u, 'only the other line is left');
  t.deepEqual(await c.lines(await c.call(i, [[0]])), [[4, 12000]]);
  t.end();
});

test('issue 472: some of the line moved, the rest was debited', async (t) => {
  const c = await start('bill');
  const i = await c.invoice([
    [7, 20000],
    [4, 12000],
  ]);
  await c.setMoved(await c.call(i), [5]);
  await c.note(i, 2, true, 1);
  const [u] = (await c.refused(i)).unclear;
  t.deepEqual(
    u.lines.map((l: Any) => [l.units, l.credited]),
    [
      [2, 2],
      [4, 0],
    ]
  );
  t.deepEqual(await c.lines(await c.call(i, [[2]])), [[4, 12000]]);
  t.end();
});

test('issue 472: a shipment that went out at another price', async (t) => {
  const c = await start('sale');
  const i = await c.invoice([
    [5, 20000],
    [5, 15000],
  ]);
  const first = nameOf(await c.call(i));
  await c.setUnits(first, [2]);
  const doc = (await c.c.doc('Shipment', first)) as Any;
  await doc.items[0].set('rate', c.c.fyo.pesa(17000));
  await doc.sync();
  await c.c.post('Shipment', first);
  await c.note(i, 1, true, 1);
  // Of which line it was can't be told, and for a shipment needn't be.
  t.notOk('lines' in (await c.refused(i)).unclear[0]);
  const units = (await c.lines(await c.call(i, [[1]]))).map((l) => l[0]);
  t.equal(units.reduce((n: number, u: number) => n + u, 0), 7); // prettier-ignore
  t.end();
});

test('issue 472: a line of the order that is billed at two costs', async (t) => {
  const c = await start('bill');
  const { o, names } = await c.orderOf([
    [12, 20000],
    [8, 12000],
  ]);
  const i = await c.invoice(
    [
      [6, 20000, undefined, 10],
      [6, 20000, undefined, 5],
      [8, 12000],
    ],
    { order: o, lines: [names[0], names[0], names[1]] }
  );
  await c.note(i, 4, true, 1);
  const { creditedUnits } = await c.c.write('draft_receipt_from_order', {
    ...{ order: o, date: day(7), location: c.c.location },
  });
  const [goods] = creditedUnits.goods;
  t.equal(goods.lines.length, 2);
  t.notOk(
    goods.lines.some((l: Any) => 'credited' in l),
    'which of the two it is isn’t guessed'
  );
  t.match(creditedUnits.ask, /ask the Human which line/);
  t.end();
});

for (const side of ['sale', 'bill'] as const)
  test(`issue 472: goods in batches, a ${side}`, async (t) => {
    const { invoice: invoiceType, transfer } = SIDES[side];
    const c = await start(side);
    const lines = async (made: Any) =>
      ((await c.c.doc(transfer, nameOf(made))).items as Any[]).map((l) => [
        l.quantity,
        l.batch,
      ]);
    // The invoice names them: at one price only the batch tells them apart.
    const i = await c.invoice(
      [
        [7, 20000],
        [4, 20000],
      ],
      undefined,
      // The tools draft no invoice of such an item: it has them from here on.
      async (name) => {
        const { fyo } = c.c;
        const item = await c.c.doc('Item', 'Hàng');
        await item.setAndSync({ hasBatch: true });
        const doc = (await c.c.doc(invoiceType, name)) as Any;
        for (const [k, batch] of ['L1', 'L2'].entries()) {
          await fyo.doc
            .getNewDoc('Batch', { name: batch, item: 'Hàng' })
            .sync();
          await doc.items[k].set('batch', batch);
        }
        await doc.sync();
      }
    );
    await c.note(i, 3, true, 1);
    const [u] = (await c.refused(i)).unclear;
    t.deepEqual(
      u.lines.map((l: Any) => [l.batch, l.units, l.credited]),
      [
        ['L1', 7, 3],
        ['L2', 4, 0],
      ]
    );
    t.deepEqual(await lines(await c.call(i, [[3]])), [
      [4, 'L1'],
      [4, 'L2'],
    ]);
    t.end();
  });

for (const side of ['sale', 'bill'] as const)
  test(`issue 472: sent earlier and coming back, a ${side}`, async (t) => {
    const c = await start(side);
    const { transfer, moveOrder } = SIDES[side];
    const { o, names } = await c.orderOf([
      [12, 20000],
      [8, 12000, side === 'sale' ? SOUTH : undefined],
    ]);
    const ask = (on: number) =>
      c.c.write(moveOrder, { order: o, date: day(on), location: c.c.location });
    const i = await c.invoice(
      [
        // The order has its price, the bill what is left of it.
        [12, 20000, undefined, side === 'bill' ? 10 : 0],
        [8, 12000, side === 'sale' ? SOUTH : undefined],
      ],
      { order: o, lines: names }
    );
    await c.note(i, 4, true, 1);
    const first = await ask(7);
    const goods = first.creditedUnits;
    t.deepEqual(
      goods.goods[0].lines.map((l: Any) => [l.line, l.units, l.credited]),
      [
        [1, 12, 4],
        [2, 8, 0],
      ],
      'a draft from the order names the line too'
    );
    t.match(goods.ask, /off the lines with `credited`/);
    t.doesNotMatch(goods.ask, /earlier/, 'nothing has moved');
    const name = nameOf(first);
    const words = async (of: string) =>
      (await creditedBeforeSentNote(await c.c.doc(transfer, of)))!.goods[0]
        .words;
    const EARLIER = { en: /earlier/, vi: /trước đó/, pl: /już wcześniej/ };
    const LANGS = ['en', 'vi', 'pl'] as const;
    for (const l of LANGS) t.doesNotMatch((await words(name))[l], EARLIER[l]);
    await c.setUnits(name, [9, 1]);
    await c.c.post(transfer, name);
    const next = await ask(9);
    t.match(next.creditedUnits.ask, /earlier/, 'some have moved');
    for (const l of LANGS) t.match((await words(nameOf(next)))[l], EARLIER[l]);
    t.end();
  });

test('close', async (t) => {
  await closeAll();
  t.end();
});
