/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 380: a goods return is cancelled and entered again after others of the
 * goods were sold. No value stays where no goods are left, the day that a
 * refusal names posts, and the document entered later is cancelled first.
 * Synthetic (shared rule 9).
 */
import { sourceOf } from 'models/inventory/valuation';
import { setPeriodLock } from 'models/closing/periodLock';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { twoPrices as pair } from './goodsBack364';
import { decideApproval } from '../approvals';
import { WORTH_ALONE_SAID } from '../draftedBefore';
import { cancelBackNote } from '../enteredAgain';
import { goodsBackNote } from '../goodsBackNote';
import { approvalsPostingGate } from '../postingGate';
import { closeAll, TOKEN } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

type Any = any;
const P = 'PurchaseReceipt';
const PI = 'PurchaseInvoice';
const K = 1000;
const BACK = '2026-12-06';
const FLAT = /\s+/g;
const LINES = [
  [4, 100],
  [3, 130],
];

/** `lines`: quantity and price; `n` of the first go back by a debit note. */
async function start(
  method: Any,
  kind: Any,
  lines: number[][],
  n: number,
  sales: number[],
  gate?: Any,
  /** So many are sold before the debit note. */
  before = 0
) {
  const g: Any = await goods(method, kind, gate);
  const item = await g.item();
  const row = ([quantity, price]: number[]) => ({
    item,
    location: g.location,
    quantity,
    rate: price * K,
  });
  const came = await g.post(
    P,
    { party: 'NCC', date: day('2026-12-01') },
    lines.map(row)
  );
  const bill = await g.post(
    PI,
    {
      party: 'NCC',
      date: day('2026-12-02'),
      account: g.acc('331'),
      backReference: came.name,
    },
    lines
      .filter(([, price]) => price)
      .map(([quantity, price]) => ({
        item,
        account: g.acc('3389'),
        quantity,
        rate: price * K,
        tax: VAT,
      }))
  );
  const early = before ? await g.ship(item, '2026-12-04', before) : null;
  const note: Any = withReturnReason((await bill.getReturnDoc()) as Any);
  await note.set('date', day('2026-12-05'));
  await note.items[0].set('quantity', -n);
  for (const l of note.items.slice(1)) await note.remove('items', l.idx ?? 1);
  await note.sync();
  await note.submit();
  const back = (date: string, quantity = n) =>
    g.post(
      P,
      {
        party: 'NCC',
        date: day(date),
        returnAgainst: came.name,
        backReference: note.name,
      },
      [row([-quantity, lines[0][1]])]
    );
  const first = await back(BACK);
  const sell = async () => {
    const out: string[] = [];
    for (const [i, q] of sales.entries())
      out.push((await g.ship(item, `2026-12-${10 + i}`, q)).name);
    return out;
  };
  const sold = await sell();
  const cancel = async (schemaName: string, name: string) =>
    (
      await g.fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true })
    ).cancel();
  const books = async () => {
    const b = await g.balances('1561', '3389', '632');
    return ['1561', '3389', '632'].map((k) => Math.round(Number(b[k] ?? 0)));
  };
  const its = { g, item, came, bill, note, back, first, sold, early };
  return { ...its, sell, cancel, books };
}

/** A goods return without a debit note, as a draft. */
async function returnOf(
  g: Any,
  returnAgainst: string,
  item: string,
  quantity: number,
  date: string,
  backReference?: string
): Promise<Any> {
  const doc: Any = g.fyo.doc.getNewDoc(P, {
    party: 'NCC',
    date: day(date),
    returnAgainst,
    backReference,
  });
  const its = { item, location: g.location, rate: 100 * K };
  await doc.append('items', { ...its, quantity: -quantity });
  await doc.sync();
  return doc;
}

/** What the page of a value without goods says puts it right. */
async function inAndOut(g: Any, item: string, date: string) {
  for (const type of ['MaterialReceipt', 'MaterialIssue']) {
    const m: Any = g.fyo.doc.getNewDoc('StockMovement', {
      date: day(date),
      movementType: type,
    });
    const at = type === 'MaterialReceipt' ? 'toLocation' : 'fromLocation';
    const its = { item, quantity: 1, rate: 100 * K, account: g.acc('632') };
    await m.append('items', { ...its, [at]: g.location });
    await m.sync();
    await m.submit();
  }
}

const said = async (run: () => Promise<unknown>): Promise<string> =>
  run().then(
    () => 'posted',
    (e: Error) => e.message.replace(FLAT, ' ')
  );

for (const kind of ['tt133', 'household'])
  for (const method of METHODS)
    test(`${kind}, ${method}: all sold, the return is entered again`, async (t) => {
      const c = await start(
        method,
        kind,
        [
          [4, 100],
          [3, 130],
        ],
        2,
        [3, 2]
      );
      const once = await c.books();
      await c.cancel(P, c.first.name);
      const why = await said(() => c.back(BACK));
      t.match(why, /would leave no .* but a value of/, 'not on its old day');
      t.match(why, /is correct, keep that date/, 'no other date is advised');
      // The accountant's way, when they choose that day: it posts there.
      await c.back('2026-12-11');
      const now = await c.books();
      t.equal(now[0], 0, 'no value without goods');
      const sum = (x: number[]) => x.reduce((a, b) => a + b, 0);
      t.equal(sum(now), sum(once), 'what is off is on 3389 and in the cost');
      if (method === 'MovingAverage') t.deepEqual(now, once, 'and it is right');
    });

for (const kind of ['tt133', 'household'])
  for (const method of METHODS)
    test(`${kind}, ${method}: some left, it posts on its old day`, async (t) => {
      const c = await start(
        method,
        kind,
        [
          [4, 100],
          [3, 130],
        ],
        2,
        [2, 1]
      );
      const rest = async (x: typeof c) => {
        await x.g.ship(x.item, '2026-12-24', 2);
        return x.books();
      };
      await c.cancel(P, c.first.name);
      await c.back(BACK);
      const now = await rest(c);
      const twin = await start(method, kind, LINES, 2, [2, 1]);
      const once = await rest(twin);
      // Until the rest is sold, stock and cost can be apart by one amount.
      t.equal(now[0], 0, 'no value once the rest is sold');
      if (method === 'MovingAverage' || kind === 'tt133')
        t.deepEqual(now, once, 'and the books are right');
    });

test('a household, a part free, all sold: only with the sales entered again', async (t) => {
  const c = await start(
    'FIFO',
    'household',
    [
      [3, 100],
      [2, 0],
    ],
    3,
    [2]
  );
  const once = await c.books();
  await c.cancel(P, c.first.name);
  const why = await said(() => c.back('2026-12-20'));
  t.match(
    why,
    /The goods went out before it, at a cost that didn't count on it/
  );
  t.ok(why.includes(`First cancel Shipment ${c.sold[0]}.`), why);
  for (const name of [...c.sold].reverse()) await c.cancel('Shipment', name);
  await c.back(BACK);
  await c.sell();
  t.deepEqual(await c.books(), once, 'then the books are as they were');
});

test('a sale from before it went back is not named', async (t) => {
  const lines = [
    [4, 100],
    [2, 0],
  ];
  const c = await start('FIFO', 'household', lines, 3, [2], undefined, 1);
  await c.cancel(P, c.first.name);
  const why = await said(() => c.back('2026-12-20'));
  t.ok(why.includes(`First cancel Shipment ${c.sold[0]}.`), why);
  t.notOk(why.includes(String(c.early.name)), 'that one was right');
});

test('in two parts: enter it in one', async (t) => {
  const c = await start(
    'FIFO',
    'household',
    [
      [4, 100],
      [5, 0],
    ],
    2,
    [3]
  );
  await c.cancel(P, c.first.name);
  const part = await c.back('2026-12-20', 1);
  const why = await said(() => c.back('2026-12-20', 1));
  t.ok(why.includes(`goods return ${String(part.name)}`), why);
  t.match(why, /Then enter all that went back in one goods return\.$/);
  await c.cancel(P, part.name);
  t.equal(await said(() => c.back('2026-12-20')), 'posted', 'in one it posts');
});

test('a day of a closed month is not named', async (t) => {
  const c = await start(
    'FIFO',
    'tt133',
    [
      [4, 100],
      [3, 130],
    ],
    2,
    [3, 2]
  );
  await c.cancel(P, c.first.name);
  await setPeriodLock(c.g.fyo, {
    lockDate: '2026-12-11',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'made up',
  });
  const why = await said(() => c.back(BACK));
  t.notEqual(why, 'posted', why);
  t.notOk(/keep that date/.test(why), 'nor is that day named');
  t.equal(await said(() => c.back('2026-12-20')), 'posted', 'an open day');
});

// Entered later and against the receipt: which goods it took counted on the
// note. One entered before the note doesn't stop its cancel.
for (const kind of ['tt133', 'household'])
  for (const method of METHODS)
    test(`${kind}, ${method}: which is cancelled first`, async (t) => {
      const c = (await pair(method, kind, [8, 1])) as Any;
      const bill = await c.bill(4, 1);
      const cancel = (schemaName: string, name: string) =>
        said(async () =>
          (
            await c.g.fyo.doc.getDoc(schemaName, name, {
              skipDocumentCache: true,
            })
          ).cancel()
        );
      const { name: note } = await c.note(bill, 1);
      await c.post(PI, note);
      const { name: back } = await c.back(c.cheap, 1);
      await c.post(P, back);
      const why = await cancel(PI, note);
      // VAT that is deducted and no discount: the return fits without it.
      if (kind === 'tt133' && method === 'FIFO')
        return t.equal(why, 'posted', 'nothing goes first');
      t.ok(why.includes(`goods return ${String(back)}`), why);
      t.match(why, /First cancel/, 'refused, with what goes first');
      const stands = new Set([sourceOf(P, String(back))]);
      const doc = await c.g.fyo.doc.getDoc(PI, note);
      const steps = said(() => doc.assertNothingStands(stands));
      t.equal(await steps, 'posted', 'not as a step after it');
      t.equal(await cancel(P, back), 'posted', 'that one goes');
      t.equal(await cancel(PI, note), 'posted', 'then the note');

      const { name: early } = await c.back(c.cheap, 1);
      await c.post(P, early);
      const { name: late } = await c.note(bill, 1, '2026-12-11');
      await c.post(PI, late);
      t.equal(await cancel(PI, late), 'posted', 'a return before it stays');
      t.equal(await cancel(P, early), 'posted', 'and can go after it');
    });

test('goods at another price went back: the debit note can go', async (t) => {
  const c = (await pair('FIFO', 'household', [4, 3])) as Any;
  const { name: note } = await c.note(await c.bill(3, 0), 1);
  await c.post(PI, note);
  await c.post(P, (await c.back(c.dear, 1)).name);
  const doc = await c.g.fyo.doc.getDoc(PI, note, { skipDocumentCache: true });
  t.equal(await said(() => doc.cancel()), 'posted');
});

// The day after the sales doesn't help here, and those sales are in a closed
// month: no way around it.
async function noWay() {
  // The books are made without approvals; the return needs one.
  let isOn = false;
  const c = await start(
    'FIFO',
    'household',
    [
      [3, 100],
      [2, 0],
    ],
    3,
    [2],
    {
      ...approvalsPostingGate,
      check: (r: Any, f: Any) =>
        isOn
          ? approvalsPostingGate.check(r, f)
          : Promise.resolve({ allow: true, ref: 'setup' }),
    } as Any
  );
  await c.cancel(P, c.first.name);
  await setPeriodLock(c.g.fyo, {
    lockDate: '2026-12-15',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'made up',
  });
  const draft = async () => {
    const { drafts, warnings } = await c.g.write(
      'draft_stock_return_for_note',
      {
        invoiceType: PI,
        note: c.note.name,
        date: '2026-12-20',
      }
    );
    return { name: drafts[0].name, warnings };
  };
  const ask = async (name: string) =>
    (await c.g.write('request_approval', { schemaName: P, name })).approval.id;
  const page = async (id: string) =>
    (await c.g.read('get_approval', { id })).goodsBack;
  const approve = (id: string) =>
    decideApproval(c.g.fyo, id, { ...HUMAN, decision: 'approve' }, TOKEN);
  const post = async (name: string) => {
    isOn = true;
    const why = await said(() =>
      c.g.write('submit_document', { schemaName: P, name })
    );
    isOn = false;
    return why;
  };
  return { ...c, draft, ask, page, approve, post };
}
const HUMAN = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'made up',
};

for (const kind of ['tt133', 'household'] as const)
  test(`${kind}: in its true order, with goods in another warehouse, it posts`, async (t) => {
    const g: Any = await goods('MovingAverage', kind);
    const item = await g.item();
    const its = { item, location: g.location };
    const receive = (date: string, price: number) =>
      g.receive([{ item, quantity: 10, rate: price * K }], date);
    const came = await receive('2026-12-01', 100);
    await receive('2026-12-02', 120);
    await g.move(item, '2026-12-03', 5);
    await g.ship(item, '2026-12-05', 5);
    const draft: Any = g.fyo.doc.getNewDoc(P, {
      party: 'NCC',
      date: day('2026-12-10'),
      returnAgainst: came.name,
    });
    await draft.append('items', { ...its, quantity: -10, rate: 100 * K });
    await draft.sync();
    // Cancelling the sale and entering all again would leave the same value.
    const page = await goodsBackNote(draft);
    const stays = page?.stays?.find((x) => x.kind === 'stock');
    t.equal(Number(stays?.amount), 100 * K, 'the page has the amount');
    t.match(
      stays?.words.en ?? '',
      /both against account 632/,
      'moved, not used'
    );
    t.equal(await said(() => draft.submit()), 'posted');
    t.equal(await g.worth(item), 100 * K, 'as it said');
  });

for (const kind of ['tt133', 'household'] as const)
  for (const method of METHODS)
    test(`${kind}, ${method}: a debit note's cancel while its goods return stands`, async (t) => {
      const line = kind === 'tt133' ? { itemDiscountPercent: 10 } : {};
      const each = kind === 'tt133' ? 90 : 110;
      const make = async (billed: number) => {
        const g: Any = await goods(method, kind);
        const item = await g.item();
        const came = await g.receive(
          [{ item, quantity: 10, rate: 100 * K }],
          '2026-12-01'
        );
        const its = (quantity: number) => ({ [item]: { quantity, ...line } });
        const bill = await g.billOf(came, '2026-12-02', its(billed));
        const note = await g.noteOf(bill, '2026-12-05', { [item]: 2 });
        const back = () => g.sendBack(came, item, '2026-12-06', 2);
        const first = await back();
        const cancel = async (d: Any) =>
          (
            await g.fyo.doc.getDoc(d.schemaName, d.name, {
              skipDocumentCache: true,
            })
          ).cancel();
        const books = async () => {
          const b = await g.balances('1561', '3389');
          return ['1561', '3389'].map((k) => Math.round(Number(b[k] ?? 0)) / K);
        };
        return { g, came, its, bill, note, back, first, cancel, books };
      };
      // Everything is billed: right as it is, and the supplier owes the goods.
      const all = await make(10);
      t.equal(await said(() => all.cancel(all.note)), 'posted');
      t.deepEqual(await all.books(), [8 * each, 2 * each]);
      // The return would be for goods without a bill: the next bill can't fit.
      const part = await make(6);
      const why = await said(() => part.cancel(part.note));
      t.ok(why.includes(`goods return ${String(part.first.name)}, then`), why);
      await part.cancel(part.first);
      await part.cancel(part.note);
      await part.back();
      await part.g.billOf(part.came, '2026-12-20', part.its(2));
      t.deepEqual(await part.books(), [8 * each, 0], 'by the way it names');
    });

// The bill is dated after the goods were gone, and its VAT is part of their
// cost. Entered again after it, the sale would leave the same amount.
for (const [order, went] of [
  ['bill first', BACK],
  ['bill first', '2026-12-04'],
  ['sale first', BACK],
  ['sale first', '2026-12-04'],
])
  test(`a household, billed after all were gone, ${order}, back ${went}`, async (t) => {
    const g: Any = await goods('FIFO', 'household');
    const item = await g.item();
    const its = { item, quantity: 10, rate: 100 * K };
    const came = await g.receive([its], '2026-12-01');
    const bill = () => g.billOf(came, '2026-12-14', { [item]: 10 });
    const sale = () => g.ship(item, '2026-12-05', 8);
    for (const enter of order === 'bill first' ? [bill, sale] : [sale, bill])
      await enter();
    const back = (date: string) => returnOf(g, came.name, item, 2, date);
    const draft = await back(went);
    const page = await goodsBackNote(draft);
    const stays = page?.stays?.find((x) => x.kind === 'stock');
    const why = await said(() => draft.submit());
    if (order === 'sale first') {
      t.match(why, /is correct, keep that date/, why);
      const on = () => back('2026-12-14');
      t.equal(await said(async () => (await on()).submit()), 'posted');
      t.equal(await g.worth(item), 0, 'posted on that day, it is right');
      return;
    }
    t.equal(why, 'posted', 'no sale is named that would not help');
    t.equal(Number(stays?.amount), await g.worth(item), 'the page has it');
    t.ok(Number(stays?.amount) > 0, String(stays?.amount));
    // The value comes with the bill: before that day there is none to move.
    t.match(stays?.words.en ?? '', /same day, 14 Dec 2026 or later/);

    // What was there before isn't because of the next return.
    const next = await g.receive([{ ...its, quantity: 3 }], '2026-12-16');
    const other = await returnOf(g, next.name, item, 3, '2026-12-17');
    const later = (await goodsBackNote(other))?.stays ?? [];
    t.notOk(
      later.some((x) => x.kind === 'stock'),
      'its page says nothing of it'
    );
    t.equal(await said(() => other.submit()), 'posted');
    const left = await g.worth(item);
    await inAndOut(g, item, BACK);
    t.equal(await g.worth(item), left, 'too early, it changes nothing');
    await inAndOut(g, item, '2026-12-14');
    t.equal(await g.worth(item), 0, 'from that day on it does');
  });

// 40,000 lay there without goods before others came in and took a part of it
// along. A return of those isn't refused for it, and its page doesn't name it.
for (const method of METHODS)
  for (const since of ['nothing', 'two more', 'five more, sold'] as const)
    test(`${method}: a value from before the goods came, ${since} since`, async (t) => {
      const g: Any = await goods(method, 'household');
      const item = await g.item();
      const receive = (date: string, quantity: number) =>
        g.receive([{ item, quantity, rate: 100 * K }], date);
      const old = await receive('2026-12-02', 4);
      await g.billOf(old, '2026-12-09', { [item]: 4 });
      await g.ship(item, '2026-12-05', 4);
      t.equal(await g.worth(item), 40 * K, 'it stays, as before issue 380');
      const came = await receive('2026-12-10', 4);
      await g.ship(item, '2026-12-11', 1);
      const more = { nothing: 0, 'two more': 2, 'five more, sold': 5 }[since];
      if (more) await receive('2026-12-15', more);
      const back = await returnOf(g, came.name, item, 3, '2026-12-12');
      const stays = (await goodsBackNote(back))?.stays ?? [];
      t.notOk(
        stays.some((x) => x.kind === 'stock'),
        JSON.stringify(stays)
      );
      t.equal(await said(() => back.submit()), 'posted');
      if (more !== 5) return;
      await g.ship(item, '2026-12-18', 5);
      t.equal(await g.worth(item), 0, 'nothing stays');
    });

test('a return adds to a value from before: its page names all of it', async (t) => {
  const g: Any = await goods('FIFO', 'household');
  const item = await g.item();
  const receive = (date: string, quantity: number) =>
    g.receive([{ item, quantity, rate: 100 * K }], date);
  const old = await receive('2026-12-01', 4);
  await g.billOf(old, '2026-12-04', { [item]: 4 });
  await g.ship(item, '2026-12-03', 4);
  t.equal(await g.worth(item), 40 * K, 'from before');
  const came = await receive('2026-12-05', 10);
  await g.billOf(came, '2026-12-14', { [item]: 10 });
  await g.ship(item, '2026-12-06', 8);
  const back = await returnOf(g, came.name, item, 2, '2026-12-07');
  const page = await goodsBackNote(back);
  const stays = page?.stays?.find((x) => x.kind === 'stock');
  t.equal(await said(() => back.submit()), 'posted');
  const left = await g.worth(item);
  t.ok(left > 40 * K, `${left} is more than before`);
  t.equal(Number(stays?.amount), left, 'the page has all of it');
  await inAndOut(g, item, '2026-12-14');
  t.equal(await g.worth(item), 0, 'one entry clears both');
});

test('a return put on an earlier day: no sale after it is named', async (t) => {
  const g: Any = await goods('FIFO', 'household');
  const item = await g.item();
  const its = { item, quantity: 10, rate: 100 * K };
  const came = await g.receive([its], '2026-12-01');
  await g.billOf(came, '2026-12-14', { [item]: 10 });
  await g.ship(item, '2026-12-05', 8);
  const first = await returnOf(g, came.name, item, 2, '2026-12-16');
  await first.submit();
  const load = () =>
    g.fyo.doc.getDoc(P, first.name, { skipDocumentCache: true });
  await g.receive([{ ...its, quantity: 2 }], '2026-12-17');
  // A day in the next year isn't named, so it isn't the way here.
  await g.ship(item, '2027-01-10', 2);
  // Cancelled only now: that sale took the goods that came the day before.
  await (await load()).cancel();
  const again = await returnOf(g, came.name, item, 2, BACK);
  const why = await said(() => again.submit());
  t.equal(why, 'posted', 'none of them would help');
});

test('a sale of its batch takes the rest: asked for by itself', async (t) => {
  const g: Any = await goods('FIFO', 'household');
  const item = await g.item();
  const came = await g.receive(
    [{ item, quantity: 10, rate: 100 * K }],
    '2026-12-01'
  );
  await g.billOf(came, '2026-12-14', { [item]: 10 });
  const sale: Any = g.fyo.doc.getNewDoc('Shipment', {
    party: 'KH',
    date: day('2026-12-05'),
  });
  await sale.append('items', {
    item,
    location: g.location,
    quantity: 8,
    rate: 200 * K,
  });
  await sale.sync();
  const back = await returnOf(g, came.name, item, 2, BACK);
  const why = await said(() =>
    g.write('request_batch_approval', {
      documents: [
        { schemaName: 'Shipment', name: sale.name },
        { schemaName: P, name: back.name },
      ],
    })
  );
  t.ok(why.includes(`${String(sale.name)} in the same batch. Take`), why);
});

test('up to ten sales are named to cancel first, not more', async (t) => {
  for (const n of [10, 11]) {
    const lines = [
      [13, 100],
      [2, 0],
    ];
    const sales = [14 - n, ...Array.from({ length: n - 1 }, () => 1)];
    const c = await start('FIFO', 'household', lines, 2, sales);
    await c.cancel(P, c.first.name);
    const why = await said(() => c.back('2026-12-20'));
    if (n === 11) t.equal(why, 'posted', 'too many: it posts');
    else t.match(why, /First cancel Shipment/, 'ten are');
  }
});

test('a day of the next year is not named', async (t) => {
  const lines = [
    [4, 130],
    [3, 100],
  ];
  const c = await start('FIFO', 'tt133', lines, 2, []);
  const { name } = await c.g.ship(c.item, '2027-01-10', 5);
  await c.cancel(P, c.first.name);
  const why = await said(() => c.back(BACK));
  t.notOk(/keep that date/.test(why), why);
  t.ok(why.includes(`First cancel Shipment ${String(name)}`), why);
});

test("the cancel's page names a day that the return can have", async (t) => {
  const c = await start('FIFO', 'tt133', LINES, 2, [3, 2]);
  const page = async (g: Any, name: string) =>
    (await cancelBackNote(await g.fyo.doc.getDoc(P, name)))?.words.en ?? '';
  t.match(await page(c.g, c.first.name), /11 Dec/, 'an open day');
  await setPeriodLock(c.g.fyo, {
    lockDate: '2026-12-11',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'made up',
  });
  t.notOk(/11 Dec/.test(await page(c.g, c.first.name)), 'a closed one');

  // Its receipt was billed after it: none can be drafted before that bill.
  const g: Any = await goods('FIFO', 'tt133');
  const item = await g.item();
  const came = await g.receive(
    LINES.map(([quantity, price]) => ({ item, quantity, rate: price * K })),
    '2026-12-01'
  );
  const back = await returnOf(g, came.name, item, 2, BACK);
  await back.submit();
  await g.ship(item, '2026-12-08', 3);
  await g.billOf(came, '2026-12-14', { [item]: 2 });
  t.match(await page(g, back.name), /14 Dec/, "the bill's day");
  const load = () =>
    g.fyo.doc.getDoc(P, back.name, { skipDocumentCache: true });
  await (await load()).cancel();
  const again = await returnOf(g, came.name, item, 2, '2026-12-14');
  t.equal(await said(() => again.submit()), 'posted', 'and it posts on it');
});

test('no way around it, so it posts and says the amount', async (t) => {
  const c = await noWay();
  const d = await c.draft();
  const warning = d.warnings.find(
    (w: Any) => w.code === 'AMOUNT_STAYS' && w.kind === 'stock'
  );
  t.ok(warning, JSON.stringify(d.warnings));
  const id = await c.ask(d.name);
  const page = await c.page(id);
  t.equal(page?.stays?.[0]?.amount, warning?.amount, 'the page has the amount');
  for (const lang of ['en', 'vi', 'pl'])
    for (const words of [page?.stays?.[0]?.words[lang], page?.above?.[lang]])
      t.ok(words && !/[{}]|undefined|NaN/.test(words), String(words));
  await c.approve(id);
  t.equal(await c.post(d.name), 'posted');
  const [stock] = await c.books();
  t.equal(stock, Math.round(Number(warning?.amount)), 'what the page said');
  t.ok(stock > 0, String(stock));
  // What the page says puts it right: both, on one account.
  const left = page?.stays?.find((x: Any) => x.kind === 'account');
  t.match(left?.words.en, /Do both on the same day and on the same cost/);
  t.notOk(/the cost is too/.test(left?.words.en), 'the cost is right as it is');
  const cost = (await c.books())[2];
  await inAndOut(c.g, c.item, '2026-12-21');
  const pesa = c.g.fyo.pesa(Math.abs(Number(left?.amount)));
  const entry: Any = c.g.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: day('2026-12-21'),
  });
  await entry.append('accounts', { account: c.g.acc('3389'), debit: pesa });
  await entry.append('accounts', { account: c.g.acc('632'), credit: pesa });
  await entry.sync();
  await entry.submit();
  t.deepEqual(
    await c.books(),
    [0, 0, cost],
    'nothing stays, the cost as before'
  );
});

test('goods used, not sold: both texts name the account of their cost', async (t) => {
  const c = await start(
    'FIFO',
    'household',
    [
      [3, 100],
      [2, 0],
    ],
    3,
    []
  );
  await c.g.issue(c.item, '2026-12-10', 2);
  await c.cancel(P, c.first.name);
  await setPeriodLock(c.g.fyo, {
    lockDate: '2026-12-15',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'made up',
  });
  const d = c.g.fyo.doc.getNewDoc(P, {
    party: 'NCC',
    date: day('2026-12-20'),
    returnAgainst: c.came.name,
    backReference: c.note.name,
  }) as Any;
  await d.append('items', {
    item: c.item,
    location: c.g.location,
    quantity: -3,
    rate: 100 * K,
  });
  await d.sync();
  const stays = ((await goodsBackNote(d)) as Any)?.stays ?? [];
  t.deepEqual(stays.map((x: Any) => x.kind).slice(0, 2), ['stock', 'account']);
  for (const { words } of stays.slice(0, 2)) {
    t.match(words.en, /the account that has the cost of the goods/);
    t.notOk(/632/.test(words.en), words.en);
  }
});

// Goods of one price: the VAT is in the cost of the second receipt only.
for (const sold of [4, 2])
  test(`another receipt with other VAT, ${sold} sold: at most is enough`, async (t) => {
    const run = async (isAgain: boolean) => {
      const g: Any = await goods('MovingAverage', 'household');
      const item = await g.item();
      const came = async (n: number, on: number, tax?: null) => {
        const receipt = await g.receive(
          [{ item, quantity: n, rate: 100 * K }],
          `2026-12-0${on}`
        );
        const line = { quantity: n, ...(tax === null ? { tax } : {}) };
        const bill = await g.billOf(receipt, `2026-12-0${on + 1}`, {
          [item]: line,
        });
        return { receipt, bill };
      };
      const one = await came(4, 1, null);
      await came(3, 3);
      const note = await g.noteOf(one.bill, '2026-12-05', { [item]: 2 });
      const make = async () => {
        const d = g.fyo.doc.getNewDoc(P, {
          party: 'NCC',
          date: day(BACK),
          returnAgainst: one.receipt.name,
          backReference: note.name,
        });
        await d.append('items', {
          item,
          location: g.location,
          quantity: -2,
          rate: 100 * K,
        });
        await d.sync();
        return d;
      };
      const stock = async () => Number((await g.balances('1561'))['1561'] ?? 0);
      const first = await make();
      await first.submit();
      if (isAgain) await first.cancel();
      await g.ship(item, '2026-12-10', sold);
      if (!isAgain)
        return { stock: await stock(), page: await cancelBackNote(first) };
      const again = await make();
      const page = (await goodsBackNote(again)) as Any;
      await again.submit();
      return { stock: await stock(), page };
    };
    const once = await run(false);
    const now = await run(true);
    const off = Math.abs(now.stock - once.stock);
    t.ok(off > 3000, `it is off by ${off}`);
    const until = now.page?.stays?.find((x: Any) => x.kind === 'untilSold');
    t.ok(Number(until?.amount) >= off, `the page: ${until?.amount}`);
    t.match(once.page?.words.en ?? '', /up to 20,000/, "the cancel's page");
  });

test('refused as the books are now: its page still answers', async (t) => {
  const c = await start('FIFO', 'tt133', LINES, 2, [3, 2]);
  await c.cancel(P, c.first.name);
  const d = c.g.fyo.doc.getNewDoc(P, {
    party: 'NCC',
    date: day(BACK),
    returnAgainst: c.came.name,
    backReference: c.note.name,
  }) as Any;
  await d.append('items', {
    item: c.item,
    location: c.g.location,
    quantity: -2,
    rate: 100 * K,
  });
  await d.sync();
  const left = (await goodsBackNote(d))?.stays ?? [];
  t.notOk(
    left.some((x) => x.kind !== 'untilSold'),
    'no amount of a posting that is refused'
  );
  t.match(await said(() => d.submit()), /would leave no .* but a value of/);
  await d.delete();
  // A draft of the note's tool: said when its approval is asked for.
  const { drafts } = await c.g.write('draft_stock_return_for_note', {
    invoiceType: PI,
    note: c.note.name,
    date: BACK,
  });
  const why = await said(() =>
    c.g.write('request_approval', { schemaName: P, name: drafts[0].name })
  );
  t.match(why, /would leave no .* but a value of/, 'the request is refused');
  t.match(why, /No approval was requested/, 'before a person sees it');
  // Nor does it stop the page when no goods are there any more.
  await c.g.ship(c.item, '2026-12-12', 2);
  const draft = await c.g.fyo.doc.getDoc(P, drafts[0].name);
  t.equal(
    await said(() => goodsBackNote(draft)),
    'posted',
    'its page can be read'
  );
});

test('a debit note at another price waits: its own return is entered', async (t) => {
  const c = (await pair('FIFO', 'tt133', [8, 3])) as Any;
  const bill = await c.bill(4, 2);
  const { name: note } = await c.note(bill, 2);
  await c.post(PI, note);
  const { name: back } = await c.back(c.cheap, 1);
  await c.post(P, back);
  await c.g.ship(c.item, '2026-12-12', 2);
  const words =
    (await cancelBackNote(await c.g.fyo.doc.getDoc(P, back)))?.words.en ?? '';
  t.ok(words.includes(`Debit note ${String(note)} waits`), words);
  t.match(words, /Don't enter this return again afterwards, but the one for/);
  t.notOk(/entered again with the date|Cancel nothing/.test(words), 'no day');
});

test('approved without the amount, or with another one: asked again', async (t) => {
  const c = await noWay();
  const old = await c.draft();
  const id = await c.ask(old.name);
  await c.approve(id);
  const name = WORTH_ALONE_SAID;
  if (await c.g.fyo.db.exists('PatchRun', name))
    await c.g.fyo.db.delete('PatchRun', name);
  const at = new Date(Date.now() + 1000).toISOString();
  await c.g.fyo.db.insert('PatchRun', {
    name,
    created: at,
    modified: at,
    createdBy: 'test',
    modifiedBy: 'test',
  });
  await new Promise((r) => setTimeout(r, 1100));
  const why = await c.post(old.name);
  t.match(why, /approved before the update/, 'one from before the update');
  t.equal(
    await said(() =>
      c.g.write('discard_draft', { schemaName: P, name: old.name })
    ),
    'posted',
    'it can be discarded'
  );
  const again = await c.draft();
  await c.approve(await c.ask(again.name));
  // One more comes in and goes back after that draft was made.
  const more = await c.g.receive(
    [{ item: c.item, quantity: 1, rate: 110 * K }],
    '2026-12-16'
  );
  await c.g.sendBack(more, c.item, '2026-12-17', 1, 110 * K);
  const moved = await c.post(again.name);
  t.match(
    moved,
    /moved, or were billed, after it was approved/,
    'or goods moved'
  );
  await c.g.write('discard_draft', { schemaName: P, name: again.name });
  // A sale and its like between the draft and the approval: its page has them.
  const last = await c.draft();
  const asked = await c.ask(last.name);
  const other = await c.g.receive(
    [{ item: c.item, quantity: 1, rate: 110 * K }],
    '2026-12-18'
  );
  await c.g.sendBack(other, c.item, '2026-12-19', 1, 110 * K);
  await c.approve(asked);
  t.equal(await c.post(last.name), 'posted', 'drafted again, it posts');
});

for (const kind of ['tt133', 'household'])
  for (const method of METHODS)
    test(`${kind}, ${method}: the cancel's page, then the new return's`, async (t) => {
      const c = await start(
        method,
        kind,
        [
          [2, 100],
          [2, 120],
        ],
        2,
        [2]
      );
      const cancel = await cancelBackNote(
        await c.g.fyo.doc.getDoc(P, c.first.name)
      );
      const words = cancel?.words.en ?? '';
      t.match(words, /^Did the goods go back, and are the goods and the price/);
      for (const name of c.sold) t.ok(words.includes(name), `names ${name}`);
      const on = /with the date (\d+) Dec 2026/.exec(words)?.[1];
      t.ok(on, words);
      for (const said of [cancel?.words, cancel?.above])
        for (const lang of ['en', 'vi', 'pl'] as const)
          t.notOk(/[{}]|undefined|NaN/.test(said?.[lang] ?? '{'), said?.[lang]);
      const right = await c.books();
      await c.cancel(P, c.first.name);
      const draft: Any = c.g.fyo.doc.getNewDoc(P, {
        party: 'NCC',
        date: day(`2026-12-${String(on).padStart(2, '0')}`),
        returnAgainst: c.came.name,
        backReference: c.note.name,
      });
      await draft.append('items', {
        item: c.item,
        location: c.g.location,
        quantity: -2,
        rate: 100 * K,
      });
      await draft.sync();
      const page = await goodsBackNote(draft);
      const of = (its: string) =>
        Number(page?.stays?.find((x) => x.kind === its)?.amount ?? 0);
      await draft.submit();
      const now = await c.books();
      t.equal(of('account'), now[1], 'the page has what is on 3389');
      t.equal(of('account') !== 0, method === 'FIFO', String(of('account')));
      t.ok(of('untilSold') >= Math.abs(now[0] - right[0]), 'at most');
      t.equal(of('stock'), 0, 'no value without goods');
    });

test("a return that isn't entered late says nothing, and so its cancel", async (t) => {
  const c = await start('FIFO', 'household', LINES, 2, []);
  const cancel = await cancelBackNote(
    await c.g.fyo.doc.getDoc(P, c.first.name)
  );
  t.notOk(cancel?.above, 'nothing took the goods since');
  t.notOk(/wrong place/.test(cancel?.words.en ?? ''), cancel?.words.en);
});

test('no day to enter it again: cancel nothing yet', async (t) => {
  const c = await start(
    'FIFO',
    'household',
    [
      [3, 100],
      [2, 0],
    ],
    3,
    [2]
  );
  const { approval } = await c.g.write('request_approval', {
    schemaName: P,
    name: c.first.name,
    action: 'cancel',
  });
  const page = (await c.g.read('get_approval', { id: approval.id })).goodsBack;
  t.equal(page?.kind, 'cancel', 'the page of the request has it');
  t.match(page?.words.en ?? '', /Cancel nothing yet\. As the books are now/);
  t.deepEqual(
    page?.since?.map((x: Any) => x.name),
    c.sold
  );
});

test('sold after it, with an invoice: both entries from that day on', async (t) => {
  const lines = [
    [3, 100],
    [2, 0],
  ];
  const c = await start('FIFO', 'household', lines, 3, [2]);
  const { fyo } = c.g;
  const { name } = await draftInvoiceFromStockTransfer(fyo, {
    transferType: 'Shipment',
    transfer: c.sold[0],
    date: '2026-12-10',
  });
  await (await fyo.doc.getDoc('SalesInvoice', name)).submit();
  await c.cancel(P, c.first.name);
  const page = await goodsBackNote(
    await returnOf(c.g, c.came.name, c.item, 3, BACK, c.note.name)
  );
  const words = (kind: string) =>
    page?.stays?.find((x) => x.kind === kind)?.words.en ?? '';
  t.match(words('stock'), /same day, 10 Dec 2026 or later/);
  t.match(words('account'), /book it on 10 Dec 2026/);
});

test('others of its batch move these goods: asked for by itself', async (t) => {
  const c = await noWay();
  const more = await c.g.receive(
    [{ item: c.item, quantity: 1, rate: 110 * K }],
    '2026-12-16'
  );
  const lines = (await c.g.fyo.doc.getDoc(P, more.name)).items as Any[];
  const one = await c.g.write('draft_stock_return', {
    against: { schemaName: P, name: more.name },
    lines: [{ line: lines[0].name, quantity: 1 }],
    date: '2026-12-17',
  });
  const back = await c.draft();
  t.deepEqual(
    back.warnings.map((w: Any) => w.kind),
    ['account', 'untilSold'],
    'one is left there'
  );
  const why = await said(() =>
    c.g.write('request_batch_approval', {
      documents: [one, back].map(({ name }) => ({ schemaName: P, name })),
    })
  );
  t.ok(
    why.includes(`${one.name} in the same batch. Take ${back.name} out`),
    why
  );
  // By itself, once the other is posted.
  await c.approve(await c.ask(one.name));
  t.equal(await c.post(one.name), 'posted');
  const id = await c.ask(back.name);
  t.equal((await c.page(id))?.stays?.[0]?.kind, 'stock', 'its page says it');
  await c.approve(id);
  t.equal(await c.post(back.name), 'posted');
});

test('close', closeAll);
