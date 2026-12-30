/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 253: a bill with a discount, made from a goods receipt that has an item
 * at several prices. Refused when it leaves some of the receipt unbilled at
 * first in, first out, or is in another currency; and what stays allowed is
 * right in the books. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { decideApproval } from '../approvals';
import { invoiceRefusal } from '../invoicePostable';
import { C, company, RECEIPT, refusal } from './billDiscount253';
import { Any, closeAll, PI, TOKEN } from './vatCompany287';
import { day, METHODS, VAT } from './vatGoods287';

const CODE = 'DISCOUNT_PAST_RECEIPT';
const OFF = { discountPercent: '10' };
type Line = [item: string, quantity: number, rate: number];

/** A receipt in the books' currency, from a supplier who bills in dollars. */
async function receive(c: C, lines: Line[], isUsd = false) {
  const party = isUsd ? 'Ngoài' : 'NCC';
  if (isUsd && !(await c.fyo.db.exists('Party', party)))
    await c.fyo.doc
      .getNewDoc('Party', {
        name: party,
        role: 'Supplier',
        currency: 'USD',
        defaultAccount: c.acc('331'),
      })
      .sync();
  return c.made(
    RECEIPT,
    { party, date: day('2026-12-01') },
    lines.map(([item, quantity, rate]) => ({
      item,
      quantity,
      rate,
      location: c.location,
    }))
  );
}
async function draft(c: C, receipt: Doc, rate?: string) {
  const { name } = await c.write('draft_invoice_from_receipt', {
    receipt: receipt.name,
    date: '2026-12-08',
    ...(rate ? { exchangeRate: rate } : {}),
  });
  return name as string;
}
const change = (
  c: C,
  name: string,
  lines: Line[],
  off: Any = OFF,
  rate?: string
) =>
  c.write('update_draft_invoice', {
    schemaName: PI,
    name,
    party: rate ? 'Ngoài' : 'NCC',
    date: '2026-12-08',
    ...(rate ? { exchangeRate: rate } : {}),
    items: lines.map(([item, quantity, price]) => ({
      item,
      quantity,
      rate: String(price),
      tax: VAT,
    })),
    ...off,
  });
/** One unit of the bill's line goes back, with a debit note. */
async function oneBack(c: C, bill: string, item: string, line: number) {
  const note = await c.write('create_draft_credit_note', {
    invoiceType: PI,
    invoice: bill,
    date: '2026-12-15',
    returnReason: 'Trả lại hàng',
    lines: [{ item, line, quantity: 1 }],
  });
  await c.post(PI, note.name);
  const { drafts } = await c.write('draft_stock_return_for_note', {
    invoiceType: PI,
    note: note.name,
    date: '2026-12-15',
  });
  for (const d of drafts) await c.post(RECEIPT, d.name);
}

for (const m of METHODS)
  test(`${m}: some of the receipt left unbilled`, async (t) => {
    const c = await company(m);
    const [a, b] = [await c.item(), await c.item()];
    const all: Line[] = [
      [a, 2, 90000],
      [a, 1, 80000],
      [b, 2, 50000],
    ];
    const receipt = await receive(c, all);
    const name = await draft(c, receipt);
    const parts: [string, Line[]][] = [
      ['one price of two', [all[0], all[2]]],
      ['less of one price', [[a, 1, 90000], all[1], all[2]]],
    ];
    for (const [what, lines] of parts) {
      const no = await refusal(() => change(c, name, lines));
      if (m === 'MovingAverage') {
        t.equal(no, null, `${what}: taken`);
        continue;
      }
      t.equal(no?.code, CODE, what);
      for (const words of [
        `this bill is for only a part of ${receipt.name!}`,
        `has ${a} at several prices. `,
        `If the bill isn't for all of ${receipt.name!}, and something of it has been sold`,
        'The draft is unchanged.',
      ])
        t.ok(no?.message.includes(words), words);
      t.notOk(no?.message.includes(b), 'only the item with several prices');
    }
    // The goods with one price alone don't have the fault.
    t.equal(await refusal(() => change(c, name, [[b, 1, 50000]])), null);
    t.equal(await refusal(() => change(c, name, all)), null, 'all of it');
    // Nor when only another item, with one price, is left in part.
    const left: Line[] = [all[0], all[1], [b, 1, 50000]];
    t.equal(await refusal(() => change(c, name, left)), null, 'b in part');
    t.equal(await refusal(() => change(c, name, left.slice(0, 2))), null);
    // A part first, without a discount; then the rest of it, with one.
    await change(c, name, [all[0]], {});
    await c.post(PI, name);
    const rest = await draft(c, receipt);
    t.equal(await refusal(() => change(c, rest, all.slice(1))), null, 'rest');
    await c.post(PI, rest);
    t.equal((await c.books())[3389], 0);
    await oneBack(c, rest, a, 1);
    const books = await c.books();
    t.deepEqual([books[3389], books[1561]], [0, 180000 + 90000]);
    await c.ties(t, 'the stock');
  });

test('a bill of the rest, and the first one is cancelled while it waits', async (t) => {
  const c = await company();
  const a = await c.item();
  const all: Line[] = [
    [a, 2, 90000],
    [a, 1, 80000],
  ];
  const receipt = await receive(c, all);
  const first = await draft(c, receipt);
  await change(c, first, [all[0]], {});
  await c.post(PI, first);
  const rest = await draft(c, receipt);
  await change(c, rest, [all[1]]);
  const { approval } = await c.write('request_approval', {
    schemaName: PI,
    name: rest,
  });
  await (await c.doc(PI, first)).cancel();
  const no = await refusal(() =>
    decideApproval(
      c.fyo,
      approval.id,
      {
        decision: 'approve',
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'ok',
      },
      TOKEN
    )
  );
  t.ok(no?.message.includes('this bill is for only a part of'), no?.message);
  t.deepEqual(
    (await invoiceRefusal(await c.doc(PI, rest)))?.facts,
    {
      why: 'severalPricesPart',
      receipt: receipt.name,
      item: a,
      currency: 'VND',
    },
    'what the page words itself'
  );
  t.equal((await c.doc(PI, rest)).submitted, false, 'not posted');
});

for (const isOn of [false, true])
  test(`goods that came for free, ${
    isOn ? 'on the bill at 0' : 'left off it'
  }`, async (t) => {
    const c = await company();
    const a = await c.item();
    const paid: Line = [a, 2, 90000];
    const receipt = await receive(c, [paid, [a, 1, 0]]);
    const name = await draft(c, receipt);
    const lines: Line[] = isOn ? [paid, [a, 1, 0]] : [paid];
    t.equal(await refusal(() => change(c, name, lines)), null);
    // A price for free goods isn't another price, also for a part.
    t.equal(await refusal(() => change(c, name, [[a, 1, 90000]])), null);
    await change(c, name, lines);
    await c.post(PI, name);
    await oneBack(c, name, a, 1);
    const books = await c.books();
    t.deepEqual([books[3389], books[1561]], [0, 81000]);
    await c.ties(t, 'the stock');
  });

test('several prices and free goods: the free ones may be left off', async (t) => {
  const c = await company();
  const a = await c.item();
  const paid: Line[] = [
    [a, 2, 90000],
    [a, 1, 80000],
  ];
  const receipt = await receive(c, [...paid, [a, 1, 0]]);
  const name = await draft(c, receipt);
  t.equal(await refusal(() => change(c, name, paid)), null);
  const no = await refusal(() => change(c, name, [paid[0], [a, 1, 0]]));
  t.equal(no?.code, CODE, 'the free one billed, one with a price left');
  await change(c, name, paid);
  await c.post(PI, name);
  await oneBack(c, name, a, 2);
  const books = await c.books();
  t.deepEqual([books[3389], books[1561]], [0, 162000]);
});

for (const m of METHODS)
  test(`${m}: a bill in dollars`, async (t) => {
    const c = await company(m);
    const FX = '25500';
    const [a, b] = [await c.item(), await c.item()];
    const receipt = await receive(
      c,
      [
        [a, 2, 4.5 * 25500],
        [a, 1, 4 * 25500],
        [b, 3, 4 * 25500],
      ],
      true
    );
    const name = await draft(c, receipt, FX);
    const all: Line[] = [
      [a, 2, 4.5],
      [a, 1, 4],
      [b, 3, 4],
    ];
    for (const lines of [all, all.slice(0, 1)]) {
      const no = await refusal(() => change(c, name, lines, OFF, FX));
      t.equal(no?.code, CODE, `${lines.length} lines`);
      t.ok(
        no?.message.includes(
          `is in USD, and ${receipt.name!} has ${a} at several prices`
        ),
        no?.message
      );
    }
    const none = await refusal(() => change(c, name, all, {}, FX));
    t.equal(none, null, 'without a discount: as before');
    // The goods with one price: all or a part.
    for (const n of [3, 2])
      t.equal(
        await refusal(() => change(c, name, [[b, n, 4]], OFF, FX)),
        null,
        `${n} at one price`
      );
    await c.post(PI, name);
    await oneBack(c, name, b, 1);
    // One of b isn't billed yet, and all of a.
    const books = await c.books();
    t.equal(books[3389], -(102000 + 13 * 25500), 'what no bill is for');
  });

for (const m of METHODS)
  test(`${m}: two prices that only the rounding to đồng sets apart`, async (t) => {
    // 8.79 dollars at 25,340 are 222,738.6: 222,739 đồng.
    const [FX, price] = ['25340', 8.79];
    const c = await company(m);
    const made = async (item: string, other: number, off: Any = OFF) => {
      const receipt = await receive(
        c,
        [
          [item, 5, 222739],
          [item, 5, other],
        ],
        true
      );
      const name = await draft(c, receipt, FX);
      const lines: Line[] = [[item, 10, price]];
      return { name, no: await refusal(() => change(c, name, lines, off, FX)) };
    };
    // The same without a discount: what the receipt's own rounding leaves.
    const ends: number[][] = [];
    for (const off of [{}, OFF]) {
      const was = await c.books();
      const { name, no } = await made(await c.item(), 222738.6, off);
      t.equal(no, null, 'one price');
      await c.post(PI, name);
      const item = String(((await c.doc(PI, name)) as Any).items[0].item);
      await oneBack(c, name, item, 1);
      const now = await c.books();
      ends.push([now[3389] - was[3389], now[1561] - was[1561]]);
    }
    t.equal(ends[1][0], ends[0][0], `3389: ${JSON.stringify(ends)}`);
    // 9 units less 10 %, to a cent for each.
    t.ok(
      Math.abs(ends[1][1] - 0.9 * ends[0][1]) < 9 * 0.005 * 25340 + 1,
      'the stock'
    );
    const two = await made(await c.item(), 222740);
    t.equal(two.no?.code, CODE, '1 đồng apart: two prices');
  });

test('a price for each batch: a part of the receipt is taken', async (t) => {
  const c = await company();
  await (
    await c.fyo.doc.getDoc('InventorySettings')
  ).setAndSync({ enableBatches: true });
  const a = await c.item();
  await (await c.fyo.doc.getDoc('Item', a)).setAndSync({ hasBatch: true });
  for (const name of ['L1', 'L2', 'L3'])
    await c.fyo.doc.getNewDoc('Batch', { name, item: a }).sync();
  const bill = async (
    lots: [string, number, number][],
    named?: string | null
  ) => {
    const receipt = await c.made(
      RECEIPT,
      { party: 'NCC', date: day('2026-12-01') },
      lots.map(([batch, quantity, rate]) => ({
        item: a,
        batch,
        quantity,
        rate,
        location: c.location,
      }))
    );
    const draftOf = c.fyo.doc.getNewDoc(PI, {
      party: 'NCC',
      date: day('2026-12-08'),
      account: c.acc('331'),
      backReference: receipt.name,
      ...OFF,
    });
    const [batch, quantity, rate] = lots[0];
    await draftOf.append('items', {
      item: a,
      batch: named === undefined ? batch : named,
      account: c.acc('3389'),
      tax: VAT,
      quantity,
      rate,
    });
    await draftOf.sync();
    return invoiceRefusal(draftOf);
  };
  t.equal(
    await bill([
      ['L1', 2, 90000],
      ['L2', 1, 80000],
    ]),
    null
  );
  const no = await bill([
    ['L1', 2, 90000],
    ['L1', 1, 80000],
  ]);
  t.equal(no?.facts?.why, 'severalPricesPart', 'two prices in one batch');
  // A line that names another batch can be for any of the receipt's; one that
  // names none can't be saved.
  const apart: [string, number, number][] = [
    ['L1', 2, 90000],
    ['L2', 1, 80000],
  ];
  t.equal((await bill(apart, 'L3'))?.facts?.why, 'severalPricesPart');
  const none = await refusal(() => bill(apart, null));
  t.ok(none?.message.includes('Batch not set for row 1'), none?.message);
});

for (const m of METHODS)
  for (const how of ['made into other goods', 'missing at the count'])
    test(`${m}: all billed; one is ${how}, and one goes back`, async (t) => {
      const ends: Record<string, number>[] = [];
      // The same with the prices after the discount, and without one.
      for (const cut of [0.9, 1]) {
        const c = await company(m);
        const a = await c.item();
        const lines: Line[] = [
          [a, 2, 90000 * (cut === 1 ? 0.9 : 1)],
          [a, 1, 80000 * (cut === 1 ? 0.9 : 1)],
        ];
        const name = await draft(c, await receive(c, lines));
        await change(c, name, lines, cut === 1 ? {} : OFF);
        await c.post(PI, name);
        if (how === 'missing at the count') await c.issue(a, '2026-12-10', 1);
        else
          await c.made(
            'StockMovement',
            { movementType: 'Manufacture', date: day('2026-12-10') },
            [
              { item: a, fromLocation: c.location, quantity: 1, rate: 1 },
              {
                item: await c.item(),
                toLocation: c.location,
                quantity: 1,
                rate: m === 'FIFO' ? 81000 : 78000,
              },
            ]
          );
        await oneBack(c, name, a, 2);
        await c.ties(t, 'the stock');
        ends.push(await c.books());
      }
      t.deepEqual(ends[0], ends[1], JSON.stringify(ends[0]));
      t.equal(ends[0][3389], 0);
    });

test('close', closeAll);
