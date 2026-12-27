import test from 'tape';
import { waitingNotes } from 'models/inventory/waitingNotes';
import { periodCloseCheck } from '../tools/periodClose';
import { closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const END = '2026-12-31';
const P = 100_000;
const on = (d: number) => `2026-11-${String(d).padStart(2, '0')}`;

for (const kind of ['household', 'tt133', 2] as Any[])
  for (const method of ['FIFO', 'MovingAverage'] as const)
    test(`379: ${kind}, ${method}: what waits`, async (t) => {
      const g: Any = await goods(method, kind);
      const bill = (receipt: Any, item: string, d: number, quantity: number) =>
        g.post(
          'PurchaseInvoice',
          {
            party: 'NCC',
            date: day(on(d)),
            account: g.acc('331'),
            backReference: receipt.name,
          },
          [{ item, account: g.acc('3389'), rate: P, tax: VAT, quantity }]
        );
      const a = await g.item();
      const r = await g.receive([{ item: a, quantity: 5, rate: P }], on(1));
      const b = await bill(r, a, 2, 5);
      t.deepEqual(await waitingNotes(g.fyo, END), { notes: [], backs: [] });

      const note = await g.noteOf(b, on(5), { [a]: 3 });
      let all: Any = await waitingNotes(g.fyo, END);
      t.equal(all.notes.length, 1, 'the note waits');
      t.equal(all.notes[0].name, note.name);
      t.deepEqual(all.notes[0].goods, [{ item: a, units: 3 }]);
      t.equal(all.backs.length, 0);
      t.deepEqual(
        await waitingNotes(g.fyo, on(4)),
        { notes: [], backs: [] },
        'not before its day'
      );

      const back = await g.sendBack(r, a, on(9), 1, P);
      all = await waitingNotes(g.fyo, on(6));
      t.deepEqual(
        all.notes[0].later.map((x: Any) => x.name),
        [back.name],
        'a return after the period is named'
      );
      all = await waitingNotes(g.fyo, END);
      t.deepEqual(all.notes[0].goods, [{ item: a, units: 2 }], 'two left');
      await g.sendBack(r, a, on(10), 2, P);
      t.deepEqual(
        await waitingNotes(g.fyo, END),
        { notes: [], backs: [] },
        'all went back'
      );

      const second = await g.sendBack(r, a, on(12), 1, P);
      all = await waitingNotes(g.fyo, END);
      t.equal(all.notes.length, 0);
      t.deepEqual(
        all.backs.map((x: Any) => [x.name, x.owed.float, x.isPaid]),
        [[second.name, 110_000, false]],
        'the other way round, with its VAT'
      );
      await g.noteOf(b, on(14), { [a]: 1 });
      t.deepEqual(
        await waitingNotes(g.fyo, END),
        { notes: [], backs: [] },
        'its note came'
      );

      const c = await g.item();
      const r2 = await g.receive([{ item: c, quantity: 4, rate: P }], on(15));
      const b2 = await bill(r2, c, 16, 4);
      await g.ship(c, on(17), 3);
      await g.noteOf(b2, on(18), { [c]: 2 });
      all = await waitingNotes(g.fyo, END);
      t.deepEqual(
        all.notes.map((x: Any) => x.goods),
        [[{ item: c, units: 2, left: 1 }]],
        'fewer in stock than the note is for'
      );
      await closeAll();
      t.end();
    });

// One of them went back at its own price before the note, without a bill: what
// the note moves then has its VAT or discount in it, not only a price.
for (const [kind, discount, amount] of [
  ['household', 0, 210_000],
  ['tt133', 10, 190_000],
  ['tt133', 0, 200_000],
] as Any[])
  for (const method of ['FIFO', 'MovingAverage'] as const)
    for (const other of [85, 95, 101, 115, 120])
      test(`379: ${kind}, ${method}, ${discount}% off, others at ${other}: 2 wait`, async (t) => {
        const g: Any = await goods(method, kind);
        const item = await g.item();
        const lines = [
          { item, quantity: 5, rate: P },
          { item, quantity: 2, rate: other * 1000 },
        ];
        const { name } = await g.receive(lines, on(1));
        const its = (await g.fyo.doc.getDoc('PurchaseReceipt', name)).items;
        const free = async (d: number, at: number, quantity: number) => {
          const { name: draft } = await g.write('draft_stock_return', {
            against: { schemaName: 'PurchaseReceipt', name },
            lines: [{ line: its[at].name, quantity }],
            date: on(d),
          });
          await (await g.fyo.doc.getDoc('PurchaseReceipt', draft)).submit();
          return draft;
        };
        const others = await free(2, 1, 2);
        const bill = await g.post(
          'PurchaseInvoice',
          {
            party: 'NCC',
            date: day(on(3)),
            account: g.acc('331'),
            backReference: name,
          },
          [
            {
              item,
              account: g.acc('3389'),
              rate: P,
              tax: VAT,
              quantity: 4,
              ...(discount ? { itemDiscountPercent: discount } : {}),
            },
          ]
        );
        const same = await free(4, 0, 1);
        const note = await g.noteOf(bill, on(5), { [item]: 2 });
        const { notes }: Any = await waitingNotes(g.fyo, END);
        t.deepEqual(
          notes.map((x: Any) => [x.name, x.goods, x.amount.float]),
          [[note.name, [{ item, units: 2 }], amount]]
        );
        t.deepEqual(
          notes[0].others.map((o: Any) => [o.name, o.units, !!o.isSame]),
          [
            [same, 1, true],
            [others, 2, false],
          ],
          'and both that went back are named in full'
        );
      });

test('379: Month end says it, and stays ready', async (t) => {
  const g: Any = await goods('FIFO', 'household');
  const close = async (from: string, toDate: string) =>
    (await periodCloseCheck({ fyo: g.fyo } as Any, {
      fromDate: from,
      toDate,
    })) as Any;
  const a = await g.item();
  const r = await g.receive([{ item: a, quantity: 5, rate: P }], on(1));
  const b = await g.post(
    'PurchaseInvoice',
    {
      party: 'NCC',
      date: day(on(2)),
      account: g.acc('331'),
      backReference: r.name,
    },
    [{ item: a, account: g.acc('3389'), rate: P, tax: VAT, quantity: 5 }]
  );
  const before = await close('2026-11-01', '2026-11-30');
  t.notOk('waitingNotes' in before || 'backsWithoutNote' in before, 'none');

  const note = await g.noteOf(b, on(5), { [a]: 2 });
  let all = await close('2026-11-01', '2026-11-30');
  t.equal(all.waitingNotes.count, 1);
  const [x] = all.waitingNotes.documents;
  t.deepEqual(
    [x.name, x.receipt, x.goods],
    [note.name, r.name, [{ item: a, units: 2 }]]
  );
  const left = Math.round((await g.balances('3389'))['3389'] ?? 0);
  t.equal(Math.round(Number(x.amount)), Math.abs(left), 'what is on 3389');
  t.equal(all.waitingNotes.account, g.acc('3389'));
  t.deepEqual([all.ready, all.notReady], [before.ready, before.notReady]);

  await g.sendBack(r, a, on(9), 3, P);
  all = await close('2026-11-01', '2026-11-30');
  t.notOk('waitingNotes' in all, 'the goods went back');
  t.deepEqual(
    all.backsWithoutNote.documents.map((d: Any) => [
      d.goods,
      Number(d.owed),
      d.isPaid,
    ]),
    [[[{ item: a, units: 1 }], 110_000, false]],
    'one more than the note is for'
  );
  t.deepEqual([all.ready, all.notReady], [before.ready, before.notReady]);
  await closeAll();
  t.end();
});

test('379: goods back without a note, by what is unpaid of the bill', async (t) => {
  const g: Any = await goods('FIFO', 2);
  const settings = await g.fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync('enablePartialPayment', true);
  const bill = (receipt: Any, item: string, d: number, quantity: number) =>
    g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: day(on(d)),
        account: g.acc('331'),
        backReference: receipt.name,
      },
      [{ item, account: g.acc('3389'), rate: P, tax: VAT, quantity }]
    );
  const pay = async ({ name }: Any, d: number, amount: number) => {
    const fresh = await g.fyo.doc.getDoc('PurchaseInvoice', name);
    const paid = fresh.getPayment();
    await paid.set({
      date: day(on(d)),
      account: g.acc('1111'),
      paymentAccount: g.acc('331'),
      paymentMethod: 'Cash',
      referenceId: 'x',
      clearanceDate: day(on(d)),
    });
    await paid.set('amount', g.fyo.pesa(amount));
    await paid.for[0].set('amount', g.fyo.pesa(amount));
    await paid.sync();
    await paid.submit();
  };
  const said = async () => {
    const { backsWithoutNote } = (await periodCloseCheck(
      { fyo: g.fyo } as Any,
      { fromDate: '2026-11-01', toDate: '2026-11-30' }
    )) as Any;
    const [x] = backsWithoutNote.documents.slice(-1);
    return [Number(x.owed), x.isPaid, x.open ? Number(x.open) : null];
  };
  const a = await g.item();
  const r = await g.receive([{ item: a, quantity: 5, rate: P }], on(1));
  const first = await bill(r, a, 2, 3);
  const second = await bill(r, a, 3, 2);
  await g.sendBack(r, a, on(4), 1, P);
  t.deepEqual(await said(), [110_000, false, null], 'nothing is paid');
  await pay(first, 5, 330_000);
  t.deepEqual(await said(), [110_000, false, null], 'enough is unpaid');
  await pay(second, 6, 170_500);
  t.deepEqual(await said(), [110_000, false, 49_500], 'only a part');
  await pay(second, 7, 49_500);
  t.deepEqual(await said(), [110_000, true, null], 'all is paid');
  await closeAll();
  t.end();
});

for (const [kind, discount, each] of [
  ['household', 0, 110_000],
  ['tt133', 0, 100_000],
  ['tt133', 10, 90_000],
] as Any[])
  for (const method of ['FIFO', 'MovingAverage'] as const)
    test(`379: ${kind}, ${method}, ${discount}% off: billed after they went back`, async (t) => {
      const g: Any = await goods(method, kind);
      const a = await g.item();
      const r = await g.receive([{ item: a, quantity: 5, rate: P }], on(1));
      const back = await g.sendBack(r, a, on(2), 2, P);
      t.deepEqual(await waitingNotes(g.fyo, END), { notes: [], backs: [] });
      const more = discount ? { itemDiscountPercent: discount } : {};
      const bill = await g.post(
        'PurchaseInvoice',
        {
          party: 'NCC',
          date: day(on(3)),
          account: g.acc('331'),
          backReference: r.name,
        },
        [
          {
            item: a,
            account: g.acc('3389'),
            rate: P,
            tax: VAT,
            quantity: 5,
            ...more,
          },
        ]
      );
      const { backs }: Any = await waitingNotes(g.fyo, END);
      t.deepEqual(
        backs.map((x: Any) => [x.name, x.amount.float]),
        [[back.name, 2 * each]],
        'what the bill put on the account for them'
      );
      t.equal((await g.balances('3389'))['3389'], 2 * each);
      await g.noteOf(bill, on(4), { [a]: 2 });
      t.deepEqual(await waitingNotes(g.fyo, END), { notes: [], backs: [] });
      await closeAll();
      t.end();
    });
