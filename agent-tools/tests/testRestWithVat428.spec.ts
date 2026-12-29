/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
// Issue 428: the goods receipt for the rest of a bill has the VAT that can't be
// deducted in its price. Month end takes its goods for the bill's own all the
// same: a debit note and its goods return leave nothing to ask. Synthetic.
import { onReceipt, waitingNotes } from 'models/inventory/waitingNotes';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { goodsBackNote } from '../goodsBackNote';
import { Any, closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

const { PurchaseReceipt: P, PurchaseInvoice: PI } = ModelNameEnum;
/** Units and price. */
type Line = [number, number];
type Kind = 'household' | 'tt133';
type Method = 'MovingAverage' | 'FIFO';

/** `exchangeRate`: a supplier in dollars, at that rate. */
const start = async (kind: Kind, method: Method, exchangeRate = 0) => {
  const g: Any = await goods(method, kind);
  const item = await g.item();
  const party = exchangeRate ? 'Abroad' : 'NCC';
  if (exchangeRate)
    await g.fyo.doc
      .getNewDoc('Party', {
        ...{ name: party, role: 'Supplier', currency: 'USD' },
        defaultAccount: g.acc('331'),
      })
      .sync();
  await g.fyo.singles.AccountingSettings.setAndSync('enableDiscounting', true);
  const rows = (lines: Line[], sign = 1) =>
    lines.map(([quantity, rate]) => ({
      ...{ item, rate, location: g.location },
      quantity: sign * quantity,
    }));
  const receive = (lines: Line[]) =>
    g.post(P, { party, date: day('2026-08-01') }, rows(lines));
  const back = (receipt: Any, lines: Line[], date: string) =>
    g.post(
      P,
      { party, date: day(date), returnAgainst: receipt.name },
      rows(lines, -1)
    );
  /** `free`: the lines without VAT. */
  const bill = async (
    receipt: Any,
    lines: Line[],
    percent = 0,
    free: number[] = []
  ) => {
    const doc = g.fyo.doc.getNewDoc(PI, {
      ...{ party, date: day('2026-08-05'), account: g.acc('331') },
      ...(exchangeRate ? { currency: 'USD', exchangeRate } : {}),
      backReference: receipt.name,
    });
    for (const [i, [quantity, rate]] of lines.entries())
      await doc.append('items', {
        ...{ item, quantity, rate, account: g.acc('3389') },
        ...(free.includes(i) ? {} : { tax: VAT }),
        ...(percent ? { itemDiscountPercent: percent } : {}),
      });
    await doc.sync();
    await doc.submit();
    return doc;
  };
  /** All that is still to come of the bill. */
  const rest = async (of: Any, date = '2026-08-10') => {
    const doc = await of.getStockTransfer();
    await doc.set('date', day(date));
    for (const l of doc.items) await l.set('location', g.location);
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const note = async (of: Any, line: number, units: number) => {
    const doc = withReturnReason(await of.getReturnDoc()) as Any;
    await doc.set('date', day('2026-08-20'));
    for (let i = doc.items.length - 1; i >= 0; i--)
      if (i !== line) await doc.remove('items', i);
    await doc.items[0].set('quantity', -units);
    await doc.sync();
    return doc;
  };
  const sendFor = async (of: Any) => {
    const { drafts } = await g.write('draft_stock_return_for_note', {
      ...{ invoiceType: PI, note: of.name, date: '2026-08-21' },
    });
    for (const name of new Set<string>(drafts.map((d: Any) => d.name))) {
      const doc = await g.fyo.doc.getDoc(P, name);
      for (const l of doc.items) await l.set('location', g.location);
      await doc.sync();
      await doc.submit();
    }
  };
  /** Month end's two lists: the units of each, and what a note may be for. */
  const lists = async () => {
    const { notes, backs } = await waitingNotes(g.fyo, '2026-12-31');
    const units = (its: { units: number }[]) => its.map((x) => x.units);
    return {
      notes: notes.map((n) => units(n.goods)),
      others: notes.flatMap((n) => n.others.map((o) => [o.units, o.rate])),
      backs: backs.map((b) => units(b.goods)),
    };
  };
  const open = async () =>
    Math.round((await g.balances('3389'))['3389'] ?? 0) || 0;
  return { g, receive, back, bill, rest, note, sendFor, lists, open };
};
const NOTHING = { notes: [], others: [], backs: [] };

test('issue 428: a note for goods of the rest leaves nothing to ask', async (t) => {
  for (const kind of ['household', 'tt133'] as const)
    for (const method of ['MovingAverage', 'FIFO'] as const)
      for (const [what, came, lines, line, units, percent] of [
        ...[3, 12].map((n) => [
          `one price, ${n} back`,
          ...[[[10, 100000]], [[20, 100000]], 0, n],
        ]),
        [
          ...[
            'with free goods',
            [
              [10, 100000],
              [2, 0],
            ],
          ],
          ...[
            [
              [20, 100000],
              [2, 0],
            ],
            0,
            3,
          ],
        ],
        [
          ...[
            'two prices',
            [
              [10, 100000],
              [4, 150000],
            ],
          ],
          ...[
            [
              [10, 100000],
              [10, 150000],
            ],
            1,
            3,
          ],
        ],
        ['not a whole cost', [[4, 33333]], [[11, 33333]], 0, 3],
        ['a discount', [[10, 100000]], [[20, 100000]], 0, 3, 10],
      ] as unknown as [string, Line[], Line[], number, number, number?][]) {
        const c = await start(kind, method);
        const bill = await c.bill(await c.receive(came), lines, percent);
        await c.rest(bill);
        const note = await c.note(bill, line, units);
        t.notOk((await goodsBackNote(note))?.above, `${what}: the draft`);
        await note.submit();
        const waits = await c.lists();
        t.equal(
          waits.notes.flat().reduce((a, n) => a + n, 0),
          units,
          `${kind}, ${method}, ${what}: it waits for its goods`
        );
        await c.sendFor(note);
        t.deepEqual(await c.lists(), NOTHING, 'and then for nothing');
        t.ok(Math.abs(await c.open()) <= 1, `${await c.open()} on 3389`);
        await closeAll();
      }
  t.end();
});

test('issue 428: a goods return drafted beside a waiting note', async (t) => {
  const found = [];
  for (const kind of ['household', 'tt133'] as const) {
    const c = await start(kind, 'MovingAverage');
    const receipt = await c.receive([
      [10, 100000],
      [4, 150000],
    ]);
    const bill = await c.bill(receipt, [
      [10, 100000],
      [10, 150000],
    ]);
    const rest = await c.rest(bill);
    const note = await c.note(bill, 0, 3);
    await note.submit();
    const { item, rate } = rest.items[0];
    const draft = c.g.fyo.doc.getNewDoc(P, {
      ...{ party: 'NCC', date: day('2026-08-22'), returnAgainst: rest.name },
    });
    await draft.append('items', {
      ...{ item, rate, quantity: -2, location: c.g.location },
    });
    await draft.sync();
    const onRest = await onReceipt(c.g.fyo, rest.name);
    found.push([
      onRest!.drafts.backs.map((x) => [x.units, x.key.split('\u0000')[2]]),
      !!(await goodsBackNote(draft))?.waiting,
    ]);
    // The same goods on two returns, then a note for them: all is told.
    await draft.submit();
    const two = await c.lists();
    found[found.length - 1].push(two as Any);
    await closeAll();
  }
  t.deepEqual(found[0], found[1], `${JSON.stringify(found[0])}`);
  t.deepEqual(found[0][0], [[2, '150000']], "it has its bill's price");
  t.end();
});

test('issue 428: other goods that went back are still named', async (t) => {
  const found = [];
  for (const kind of ['household', 'tt133'] as const) {
    const c = await start(kind, 'MovingAverage');
    const receipt = await c.receive([
      [10, 100000],
      [4, 150000],
    ]);
    const bill = await c.bill(receipt, [
      [10, 100000],
      [10, 150000],
    ]);
    const rest = await c.rest(bill);
    const note = await c.note(bill, 0, 3);
    await note.submit();
    // At the price of the rest, so not the note's.
    const price = rest.items[0].rate.float;
    await c.back(rest, [[1, price]], '2026-08-22');
    found.push(await c.lists());
    await closeAll();
  }
  t.deepEqual(found[0], found[1], 'the same, whether VAT can be deducted');
  t.ok(found[0].notes.length, `named: ${JSON.stringify(found[0])}`);
  t.end();
});

test('issue 428: beside goods at another price that no bill was for', async (t) => {
  const found = [];
  for (const kind of ['household', 'tt133'] as const) {
    const c = await start(kind, 'MovingAverage');
    const receipt = await c.receive([
      [10, 100000],
      [4, 150000],
    ]);
    const bill = await c.bill(receipt, [[19, 100000]]);
    const rest = await c.rest(bill);
    await c.back(receipt, [[2, 150000]], '2026-08-15');
    const note = await c.note(bill, 0, 3);
    await note.submit();
    await c.back(rest, [[1, rest.items[0].rate.float]], '2026-08-22');
    found.push(await c.lists());
    await closeAll();
  }
  t.deepEqual(found[0], found[1], 'the same, whether VAT can be deducted');
  t.deepEqual(
    [found[0].notes, found[0].others],
    [[[2]], [[2, 150000]]],
    '2 of the note still wait, and 2 at another price went back'
  );
  t.end();
});

test('issue 428: two lines that cost the same at two prices', async (t) => {
  const c = await start('household', 'MovingAverage');
  const receipt = await c.receive([[1, 100000]]);
  const lines: Line[] = [
    [4, 100000],
    [3, 110000],
  ];
  const bill = await c.bill(receipt, lines, 0, [1]);
  const rest = await c.rest(bill);
  t.deepEqual(
    rest.items.map((l: Any) => [l.quantity, l.rate.float]),
    [
      [3, 110000],
      [3, 110000],
    ],
    'both come at 110,000, one with its VAT'
  );
  const on = await onReceipt(c.g.fyo, rest.name);
  const [item] = [rest.items[0].item];
  t.deepEqual(
    [
      on!.keyOf(item, '', 110000, 1, rest.name)?.split('\u0000')[2],
      on!.keyOf(item, '', 100000, 1)?.split('\u0000')[2],
    ],
    ['110000', '100000'],
    'neither is taken for the other'
  );
  await closeAll();
  t.end();
});

test('issue 428: a note that waits is listed beside goods at another price', async (t) => {
  const c = await start('tt133', 'FIFO');
  const receipt = await c.receive([[2, 45000]]);
  const bill = await c.bill(
    receipt,
    [
      [2, 45000],
      [8, 60000],
    ],
    5
  );
  const month = async () => {
    const said = await c.g.read('get_period_close_check', {
      fromDate: '2026-08-01',
      toDate: '2026-08-31',
    });
    return {
      states: (said.wrongAmounts?.lines ?? []).map((l: Any) => l.state),
      waits: (said.waitingNotes?.documents ?? []).map((n: Any) => [
        n.receipt === receipt.name,
        Number(n.amount),
      ]),
    };
  };
  await c.g.post(
    'StockMovement',
    { movementType: 'MaterialIssue', date: day('2026-08-07') },
    [
      {
        item: receipt.items[0].item,
        fromLocation: c.g.location,
        account: c.g.acc('6422'),
        quantity: 1,
        rate: 1,
      },
    ]
  );
  await c.rest(bill);
  t.deepEqual((await month()).waits, [], 'nothing waits');
  await (await c.note(bill, 0, 2)).submit();
  t.deepEqual(
    await month(),
    { states: ['price'], waits: [[true, 85500]] },
    'the note is listed, with its own goods receipt and amount'
  );
  await closeAll();
  t.end();
});

test('issue 428: goods that went back before a bill with a discount are named', async (t) => {
  for (const kind of ['household', 'tt133'] as const)
    for (const method of ['MovingAverage', 'FIFO'] as const) {
      const c = await start(kind, method);
      const receipt = await c.receive([
        [5, 100000],
        [4, 30000],
      ]);
      await c.back(receipt, [[2, 30000]], '2026-08-03');
      const bill = await c.bill(
        receipt,
        [
          [10, 100000],
          [5, 30000],
          [9, 60000],
        ],
        10
      );
      // Issue 425: their prices can't say whether they are on the bill.
      const asked = async () => [
        ...(await waitingNotes(c.g.fyo, '2026-12-31')).before.keys(),
      ];
      const its = [`${String(bill.name)}\u0000${String(bill.items[0].item)}`];
      t.deepEqual(await asked(), its, `${kind} ${method}: named`);
      // The discount of what came then isn't a part of their amount.
      await c.rest(bill);
      t.deepEqual(await asked(), its, `${kind} ${method}: also once all is in`);
      await closeAll();
    }
  t.end();
});

test('issue 428: a bill in dollars, at a price that isn’t whole in đồng', async (t) => {
  // 99,839.60 and 101,360: the goods receipt has whole đồng.
  for (const [usd, price] of [
    [3.94, 99840],
    [4, 101360],
  ])
    for (const method of ['MovingAverage', 'FIFO'] as const)
      for (const isNoted of [false, true]) {
        const c = await start('household', method, 25340);
        const receipt = await c.receive([[6, price]]);
        const bill = await c.bill(receipt, [[10, usd]]);
        await c.rest(bill);
        await c.back(receipt, [[2, price]], '2026-08-19');
        const what = `${method}, ${usd} dollars`;
        if (isNoted) {
          const note = await c.note(bill, 0, 2);
          const doubt = await goodsBackNote(note);
          t.notOk(doubt?.above, `${what}: its note’s draft doubts nothing`);
          await note.submit();
          t.deepEqual(await c.lists(), NOTHING, `${what}: nothing to ask`);
        } else {
          const { backs } = await c.lists();
          t.deepEqual(backs, [[2]], `${what}: two went back without a note`);
        }
        await closeAll();
      }
  t.end();
});

test('issue 428: a second note’s draft, when what is left is a rest of rounding', async (t) => {
  const c = await start('household', 'MovingAverage');
  const receipt = await c.receive([
    [8, 60056],
    [9, 150013],
  ]);
  const bill = await c.bill(receipt, [
    [11, 60056],
    [9, 150013],
  ]);
  await c.rest(bill);
  const first = await c.note(bill, 0, 2);
  await first.submit();
  await c.sendFor(first);
  await c.back(receipt, [[2, 60056]], '2026-08-23');
  const second = await c.note(bill, 0, 2);
  // v0.4.82: "Cannot convert 29103830456733704e-11 to a BigInt".
  const said = await goodsBackNote(second);
  t.notOk(said?.above, 'it is read, and doubts nothing');
  await second.submit();
  t.deepEqual(await c.lists(), NOTHING, 'nothing to ask');
  await closeAll();
  t.end();
});

test('issue 428: goods that went back before the bill, and a dearer note', async (t) => {
  const { backBeforeLeft } = await import('../backBeforeBill');
  for (const method of ['MovingAverage', 'FIFO'] as const) {
    const c = await start('tt133', method);
    const receipt = await c.receive([
      [2, 30000],
      [3, 40000],
    ]);
    await c.back(receipt, [[2, 40000]], '2026-08-03');
    const bill = await c.bill(
      receipt,
      [
        [2, 30000],
        [3, 40000],
        [7, 120000],
      ],
      10
    );
    await c.rest(bill);
    await (await c.note(bill, 2, 1)).submit();
    const { before } = await waitingNotes(c.g.fyo, '2026-12-31');
    const asked = await backBeforeLeft(c.g.fyo, '2026-12-31', 9, before);
    t.deepEqual(
      asked?.bills.map((b) => [b.kind, b.units]),
      [['untold', 2]],
      `${method}: Month end asks, ${await c.open()} is open`
    );
    await closeAll();
  }
  t.end();
});
