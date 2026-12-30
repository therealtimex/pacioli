/**
 * Issue 473: a debit note for goods that the supplier billed and never delivered: the
 * books are right, and nothing goes back. Month end can't tell it from a note
 * for goods that still go back, so it says how many it can be, and names only
 * the amount that is on goods received, not yet invoiced.
 */
import { waitingNotes } from 'models/inventory/waitingNotes';
import test from 'tape';
import { company as its, day, nameOf } from './credited472';
import { closeAll } from './vatCompany287';
import { day as dated, goods, METHODS, VAT } from './vatGoods287';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const [PI, PR] = ['PurchaseInvoice', 'PurchaseReceipt'];
const P = 10_000;

async function company() {
  const { c, setLines, setUnits }: Any = await its('bill');
  /** Units and price of each line. */
  const bill = async (d: number, ...lines: [number, number][]) => {
    const name = nameOf(
      await c.write('create_draft_purchase_invoice', {
        party: 'NCC',
        date: day(d),
        items: [{ item: 'Hàng', quantity: 1, rate: String(P), tax: null }],
      })
    );
    await setLines(PI, name, lines);
    await c.post(PI, name);
    return name;
  };
  /** Goods receipt from the bill, with these units on its lines. */
  const come = async (
    invoice: string,
    d: number,
    units: number[] | null,
    more: Record<string, unknown> = {}
  ) => {
    const draft = await c.write('draft_receipt_from_invoice', {
      invoice,
      date: day(d),
      ...more,
    });
    const name = nameOf(draft);
    if (units) await setUnits(name, units);
    await c.post(PR, name);
    return name;
  };
  const debit = async (invoice: string, d: number, ...lines: Any[]) => {
    const name = nameOf(
      await c.write('create_draft_credit_note', {
        invoiceType: PI,
        invoice,
        date: day(d),
        lines,
        returnReason: 'fewer came',
      })
    );
    await c.post(PI, name);
    return name;
  };
  const draftBack = (note: string, d: number) =>
    c.write('draft_stock_return_for_note', {
      ...{ invoiceType: PI, note, date: day(d) },
    });
  const back = async (note: string, d: number) => {
    const { drafts, warnings } = await draftBack(note, d);
    for (const x of drafts) await c.post(PR, x.name);
    return warnings;
  };
  /** What Month end names: units, those that can never have come, amount. */
  const named = async (d = 31) => {
    const { waitingNotes } = await c.read('get_period_close_check', {
      fromDate: day(1),
      toDate: day(d),
    });
    return (waitingNotes?.documents ?? []).map((n: Any) => [
      n.name,
      ...n.goods.map((g: Any) => [g.units, g.never ?? 0]),
      Number(n.amount),
    ]);
  };
  /** What stands on 3389, on its credit side. */
  const open = async () => {
    const all = await c.balances('156', '3389');
    return Math.abs(Number(all['3389']));
  };
  return { c, bill, come, debit, draftBack, back, named, open };
}

for (const first of ['goods', 'note'])
  test(`one of nine never came, ${first} first`, async (t) => {
    const x = await company();
    const bill = await x.bill(3, [9, P]);
    let note = '';
    if (first === 'goods') await x.come(bill, 4, [8]);
    note = await x.debit(bill, 6, { item: 'Hàng', quantity: 1 });
    if (first === 'note')
      await x.come(bill, 8, null, {
        creditedNotSent: [{ item: 'Hàng', units: 1 }],
      });
    t.equal(await x.open(), 0, 'the books are right');
    t.deepEqual(await x.named(), [[note, [1, 1], 0]], 'asked, with no amount');
    t.end();
  });

test('one never came, and one goes back', async (t) => {
  const x = await company();
  const bill = await x.bill(3, [9, P]);
  await x.come(bill, 4, [8]);
  const note = await x.debit(bill, 6, { item: 'Hàng', quantity: 2 });
  t.equal(await x.open(), P, 'one is on the account');
  t.deepEqual(await x.named(), [[note, [2, 1], P]], 'as Month end says');
  t.end();
});

test('the return of a note that is partly for goods that never came', async (t) => {
  const x = await company();
  const bill = await x.bill(3, [9, P]);
  await x.come(bill, 4, [8]);
  const note = await x.debit(bill, 6, { item: 'Hàng', quantity: 3 });
  const { drafts, warnings } = await x.draftBack(note, 7);
  t.equal(drafts[0].items[0].quantity, -3, 'drafted for all of them');
  const [{ code, goods: its, message }] = warnings;
  t.equal(code, 'MAYBE_NEVER_CAME', 'and it is asked');
  t.deepEqual(its, [{ item: 'Hàng', units: 3, never: 1 }]);
  for (const name of [note, drafts[0].name])
    t.ok(message.includes(name), `${name} is named`);

  // One never came and two went back: the way that the message names.
  await x.c.write('discard_draft', { schemaName: PR, name: drafts[0].name });
  await x.c.post(PI, note, 'cancel');
  const never = await x.debit(bill, 6, { item: 'Hàng', quantity: 1 });
  const went = await x.debit(bill, 6, { item: 'Hàng', quantity: 2 });
  await x.back(went, 7);
  const has = await x.c.balances('156', '3389');
  t.deepEqual([has['156'], has['3389']], [6 * P, 0], 'the books are right');
  t.deepEqual(await x.named(), [[never, [1, 1], 0]]);
  t.end();
});

test('goods from the order: the return asks, and Month end is silent', async (t) => {
  const { c, setUnits }: Any = await its('bill');
  const order = nameOf(
    await c.write('create_draft_purchase_order', {
      ...{ party: 'NCC', date: day(2) },
      items: [{ item: 'Hàng', quantity: 9, rate: String(P), tax: null }],
    })
  );
  await c.write('confirm_order', { order, reason: 'ok' });
  const bill = nameOf(
    await c.write('draft_invoice_from_order', { order, date: day(3) })
  );
  await c.post(PI, bill);
  const receipt = nameOf(
    await c.write('draft_receipt_from_order', {
      ...{ order, date: day(4), location: c.location },
    })
  );
  await setUnits(receipt, [8]);
  await c.post(PR, receipt);
  const note = nameOf(
    await c.write('create_draft_credit_note', {
      ...{ invoiceType: PI, invoice: bill, date: day(6) },
      ...{ lines: [{ item: 'Hàng', quantity: 1 }], returnReason: 'fewer came' },
    })
  );
  await c.post(PI, note);
  const { waitingNotes: all } = await c.read('get_period_close_check', {
    ...{ fromDate: day(1), toDate: day(31) },
  });
  t.equal(all, undefined, 'Month end doesn’t name it');
  const { warnings } = await c.write('draft_stock_return_for_note', {
    ...{ invoiceType: PI, note },
  });
  t.deepEqual(
    warnings.map((w: Any) => [w.code, w.goods]),
    [['MAYBE_NEVER_CAME', [{ item: 'Hàng', units: 1, never: 1 }]]]
  );
  t.end();
});

test('two debit notes: only as many as are missing', async (t) => {
  const x = await company();
  const bill = await x.bill(3, [9, P]);
  await x.come(bill, 4, [8]);
  const one = await x.debit(bill, 6, { item: 'Hàng', quantity: 1 });
  const two = await x.debit(bill, 7, { item: 'Hàng', quantity: 1 });
  t.equal(await x.open(), P);
  t.deepEqual(await x.named(), [
    [one, [1, 1], 0],
    [two, [1, 0], P],
  ]);
  t.deepEqual(await x.back(two, 9), [], 'its return doesn’t ask for the first');
  t.equal(await x.open(), 0, 'the second one went back');
  t.deepEqual(await x.named(), [[one, [1, 1], 0]]);
  t.end();
});

test('the missing one comes later: then it is named with its amount', async (t) => {
  const x = await company();
  const bill = await x.bill(3, [9, P]);
  await x.come(bill, 4, [8]);
  const note = await x.debit(bill, 6, { item: 'Hàng', quantity: 1 });
  await x.come(bill, 10, null, {
    creditedNotSent: [{ item: 'Hàng', units: 0 }],
  });
  t.equal(await x.open(), P);
  t.deepEqual(await x.named(), [[note, [1, 0], P]]);
  await x.back(note, 12);
  t.equal(await x.open(), 0);
  t.deepEqual(await x.named(), [], 'and it leaves the list');
  t.end();
});

test('all came: as before', async (t) => {
  const x = await company();
  const bill = await x.bill(3, [9, P]);
  await x.come(bill, 4, null);
  const note = await x.debit(bill, 6, { item: 'Hàng', quantity: 2 });
  t.deepEqual(await x.named(), [[note, [2, 0], 2 * P]]);
  t.deepEqual((await x.draftBack(note, 7)).warnings, [], 'nothing is asked');
  t.end();
});

test('two prices: told by the line that is missing one', async (t) => {
  const x = await company();
  const bill = await x.bill(3, [5, P], [4, 12_000]);
  await x.come(bill, 4, [5, 3]);
  const dear = await x.debit(bill, 6, { item: 'Hàng', line: 2, quantity: 1 });
  const cheap = await x.debit(bill, 7, { item: 'Hàng', line: 1, quantity: 1 });
  t.equal(await x.open(), P);
  t.deepEqual(await x.named(), [
    [dear, [1, 1], 0],
    [cheap, [1, 0], P],
  ]);
  t.end();
});

test('more are missing than debited: as many as the note is for', async (t) => {
  const x = await company();
  const bill = await x.bill(3, [9, P]);
  await x.come(bill, 4, [6]);
  const note = await x.debit(bill, 6, { item: 'Hàng', quantity: 1 });
  t.deepEqual(await x.named(), [[note, [1, 1], 0]]);
  t.end();
});

test('missing on two lines of the bill', async (t) => {
  for (const second of [P, 12_000]) {
    const x = await company();
    const bill = await x.bill(3, [5, P], [4, second]);
    await x.come(bill, 4, [4, 3]);
    const note = await x.debit(
      bill,
      6,
      { item: 'Hàng', line: 1, quantity: 2 },
      { item: 'Hàng', line: 2, quantity: 1 }
    );
    t.equal(await x.open(), P, 'one of the three is on the account');
    t.deepEqual(await x.named(), [[note, [3, 2], P]], `second at ${second}`);
  }
  t.end();
});

test('one line came in part, and the other not at all', async (t) => {
  const x = await company();
  const bill = await x.bill(3, [9, P], [2, P]);
  await x.come(bill, 4, [8]);
  const note = await x.debit(bill, 6, { item: 'Hàng', line: 1, quantity: 3 });
  t.equal(await x.open(), 0);
  t.deepEqual(await x.named(), [[note, [3, 3], 0]]);
  t.end();
});

// One at the lower price went back before the bill, and the bill leaves out one
// at the higher price: it has all goods that stayed, so none of these is short.
for (const method of METHODS)
  test(`${method}: a bill that closes one item, and is short of another`, async (t) => {
    const g: Any = await goods(method, 'tt133');
    const [a, b] = [await g.item(), await g.item()];
    const line = (item: string, quantity: number, rate: number) => ({
      ...{ item, quantity, rate },
    });
    const receipt = await g.receive(
      [line(a, 5, 100_000), line(a, 5, 120_000), line(b, 3, 50_000)],
      day(1)
    );
    await g.sendBack(receipt, a, day(2), 1, 100_000);
    const bill = await g.post(
      PI,
      {
        ...{ party: 'NCC', date: dated(day(3)), account: g.acc('331') },
        backReference: receipt.name,
      },
      [line(a, 5, 100_000), line(a, 4, 120_000), line(b, 4, 50_000)].map(
        (l) => ({ ...l, tax: VAT, account: g.acc('3389') })
      )
    );
    const { name } = await g.write('create_draft_credit_note', {
      ...{ invoiceType: PI, invoice: bill.name, date: day(5) },
      returnReason: 'fewer came',
      lines: [
        { item: a, line: 1, quantity: 1 },
        { item: b, line: 3, quantity: 2 },
      ],
    });
    await (await g.fyo.doc.getDoc(PI, name)).submit();
    const { notes } = await waitingNotes(g.fyo, '2026-12-31');
    t.deepEqual(
      notes.map((n) => [n.name, n.goods, n.amount.float]),
      [
        [
          name,
          [
            { item: a, units: 1 },
            { item: b, units: 2, never: 1 },
          ],
          150_000,
        ],
      ]
    );
    t.end();
  });

// All of the first item came, and nothing of the other: the note's value for
// the other isn't on the account, and it isn't the first one's either.
for (const kind of ['tt133', 'household'] as const)
  test(`${kind}: an item of which nothing came is no one else's`, async (t) => {
    const g: Any = await goods('FIFO', kind);
    const [a, b] = [await g.item(), await g.item()];
    const f = kind === 'household' ? 1.1 : 1;
    const its = async (came: number) => {
      const before = Number((await g.balances('3389'))['3389']);
      const bill = await g.post(
        PI,
        { party: 'NCC', date: dated(day(3)), account: g.acc('331') },
        [
          { item: a, quantity: 9, rate: P },
          { item: b, quantity: 5, rate: 2 * P },
        ].map((l) => ({ ...l, tax: VAT, account: g.acc('3389') }))
      );
      await g.post(
        PR,
        { party: 'NCC', date: dated(day(4)), backReference: bill.name },
        [{ item: a, quantity: came, rate: P * f, location: g.location }]
      );
      const { name } = await g.write('create_draft_credit_note', {
        ...{ invoiceType: PI, invoice: bill.name, date: day(5) },
        returnReason: 'broken, and never came',
        lines: [
          { item: a, quantity: 2 },
          { item: b, quantity: 5 },
        ],
      });
      await (await g.fyo.doc.getDoc(PI, name)).submit();
      const after = Number((await g.balances('3389'))['3389']);
      const list = async () =>
        (await waitingNotes(g.fyo, '2026-12-31')).notes
          .filter((n) => n.name === name)
          .map((n) => [n.goods, Math.round(n.amount.float)]);
      return { name, on: Math.round(Math.abs(after - before)), list };
    };
    const all = await its(9);
    const worth = Math.round(2 * P * f);
    t.equal(all.on, worth, 'on the account');
    t.deepEqual(await all.list(), [[[{ item: a, units: 2 }], worth]]);
    const some = await its(8);
    const one = Math.round(P * f);
    t.equal(some.on, one, 'one of the first item never came either');
    t.deepEqual(await some.list(), [[[{ item: a, units: 2, never: 1 }], one]]);
    const { drafts } = await g.write('draft_stock_return_for_note', {
      ...{ invoiceType: PI, note: all.name, date: day(6) },
    });
    for (const x of drafts) await (await g.fyo.doc.getDoc(PR, x.name)).submit();
    t.deepEqual(await all.list(), [], 'silent once they have gone back');
    t.end();
  });

test('what comes after the last day had not come by then', async (t) => {
  const x = await company();
  const bill = await x.bill(3, [9, P]);
  await x.come(bill, 4, [6]);
  const note = await x.debit(bill, 6, { item: 'Hàng', quantity: 2 });
  await x.come(bill, 10, [2], {
    creditedNotSent: [{ item: 'Hàng', units: 0 }],
  });
  t.deepEqual(await x.named(9), [[note, [2, 2], 0]], 'three were missing');
  t.deepEqual(await x.named(10), [[note, [2, 1], P]], 'one of them still is');
  t.end();
});

test('two prices: the dearer ones come after the last day', async (t) => {
  const x = await company();
  const bill = await x.bill(3, [5, P], [4, 12_000]);
  await x.come(bill, 4, [5, 1]);
  const note = await x.debit(bill, 6, { item: 'Hàng', line: 2, quantity: 2 });
  await x.come(bill, 10, [2], {
    creditedNotSent: [{ item: 'Hàng', units: 0 }],
  });
  t.deepEqual(await x.named(9), [[note, [2, 2], 0]]);
  t.deepEqual(await x.named(10), [[note, [2, 1], 12_000]]);
  t.end();
});

test('nothing had come by the last day', async (t) => {
  const x = await company();
  const bill = await x.bill(3, [9, P]);
  const note = await x.debit(bill, 6, { item: 'Hàng', quantity: 2 });
  await x.come(bill, 10, [9], {
    creditedNotSent: [{ item: 'Hàng', units: 0 }],
  });
  t.deepEqual(await x.named(9), [[note, [2, 2], 0]]);
  t.deepEqual(await x.named(10), [[note, [2, 0], 2 * P]]);
  t.end();
});

test('nothing before the note, and nothing without one', async (t) => {
  const x = await company();
  const bill = await x.bill(3, [9, P]);
  await x.come(bill, 4, [8]);
  t.deepEqual(await x.named(), [], 'fewer came, and no note');
  await x.debit(bill, 6, { item: 'Hàng', quantity: 1 });
  t.deepEqual(await x.named(5), [], 'the day before the note');
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
