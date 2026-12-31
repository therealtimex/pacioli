/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
/**
 * Issues 312, 323, 324: the same books in whatever order the documents of one
 * receipt are entered. Made up: 10 units come at 100,000; the bill adds 10%
 * VAT that can't be deducted (110,000 each), or takes 10% off (90,000).
 *
 * - A debit note leaves goods still in stock at their value until they go
 *   back to the supplier.
 * - A bill and a note go by what is entered, not by its date.
 * - What a customer sends back has what bills put on it since its sale.
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { invokeAgentTool } from '../invoke';
import { asBefore323 } from 'models/inventory/tests/noteBefore323';
import { noteBackParts, receiptBilling } from 'models/inventory/receiptBilling';
import { receiptDiscountParts } from 'models/inventory/receiptDiscount';
import { withReturnReason } from 'tests/helpers';
import { Any, closeAll } from './vatCompany287';
import { day, Goods, goods, METHODS } from './vatGoods287';

const OFF = { tax: null, itemDiscountPercent: 10 };
type Kind = 'bill' | 'note' | 'back' | 'sale' | 'cust';

/** Every order in which these can be entered. */
const orders = (xs: Kind[]): Kind[][] =>
  xs.length < 2
    ? [xs]
    : xs.flatMap((x, i) =>
        orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])
      );
const ORDERS = orders(['bill', 'note', 'back', 'sale', 'cust']).filter(
  (p) =>
    p.indexOf('bill') < p.indexOf('note') &&
    p.indexOf('sale') < p.indexOf('cust')
);

const customerReturn = (
  g: Goods,
  sale: Doc,
  item: string,
  date: string,
  n: number
) =>
  g.post(
    'Shipment',
    { party: 'KH', date: day(date), returnAgainst: sale.name },
    [{ item, location: g.location, quantity: -n, rate: 150000 }]
  );

/** One receipt and its documents, entered in `order`, each on its day. */
async function enter(
  g: Goods,
  order: Kind[],
  dates: Record<Kind, string>,
  opts: { off?: boolean; sold?: number } = {}
) {
  const { off = false, sold = 4 } = opts;
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  const docs: Doc[] = [r];
  const by: Partial<Record<Kind, Doc>> = {};
  for (const k of order) {
    const date = dates[k];
    const doc =
      k === 'bill'
        ? await g.billOf(r, date, { [a]: off ? OFF : {} })
        : k === 'note'
        ? await g.noteOf(await fresh(g, by.bill!), date, { [a]: 2 })
        : k === 'back'
        ? await g.sendBack(r, a, date, 2)
        : k === 'sale'
        ? await g.ship(a, date, sold)
        : await customerReturn(g, by.sale!, a, date, 1);
    by[k] = doc;
    docs.push(doc);
  }
  return { a, r, docs, by };
}
const fresh = async (g: Goods, d: Doc) =>
  (await g.fyo.doc.getDoc(d.schemaName, d.name!)) as Invoice;

/** Another bill of the same receipt, made by hand. */
const billAgain = async (
  g: Goods,
  receipt: Doc,
  item: string,
  date: string,
  line: Any
) =>
  (await g.post(
    'PurchaseInvoice',
    {
      party: 'NCC',
      date: day(date),
      account: g.acc('331'),
      backReference: receipt.name,
    },
    [
      {
        item,
        account: g.acc('3389'),
        rate: 100000,
        tax: 'VAT-10-IN',
        ...line,
      },
    ]
  )) as Invoice;

/** The note's goods' return, as an agent drafts it. */
const returnFor = async (g: Goods, note: Doc, date: string): Promise<Doc> => {
  const { drafts } = (await g.write('draft_stock_return_for_note', {
    invoiceType: 'PurchaseInvoice',
    note: note.name!,
    date,
  })) as Any;
  return await g.fyo.doc.getDoc('PurchaseReceipt', drafts[0].name);
};

const inTurn = (order: Kind[]) =>
  Object.fromEntries(
    order.map((k, i) => [k, `2026-12-${String(5 + i * 3).padStart(2, '0')}`])
  ) as Record<Kind, string>;

/** 10 in, 2 back to the supplier, `sold` less 1 with the customer. */
const right = (each: number, sold = 4) => ({
  '1561': each * (9 - sold),
  '632': each * (sold - 1),
  '331': -8 * each,
});

for (const method of METHODS)
  for (const off of [false, true])
    test(`${method}, ${off ? 'a discount' : 'VAT'}: all ${
      ORDERS.length
    } orders give the same books`, async (t) => {
      const g = await goods(method, 'household');
      const all: Doc[][] = [];
      for (const [i, order] of ORDERS.entries()) {
        const sold = i % 2 ? 8 : 4;
        const { docs } = await enter(g, order, inTurn(order), { off, sold });
        all.push(docs);
        t.deepEqual(
          await g.gl(...docs),
          Object.fromEntries(Object.entries(right(off ? 90000 : 110000, sold))),
          `${order.join(', ')}; ${sold} sold`
        );
      }
      await g.ties(t, 'at the end');
    });

for (const method of METHODS) {
  test(`${method}: the dates of the bill and the note don't matter`, async (t) => {
    const g = await goods(method, 'household');
    const later = {
      back: '2026-12-12',
      sale: '2026-12-20',
      cust: '2026-12-24',
    };
    // Issue 324: a bill dated on or before the day the goods went back,
    // entered after; and a note dated before that day.
    for (const [bill, note] of [
      ['2026-12-08', '2026-12-10'],
      ['2026-12-08', '2026-12-16'],
      ['2026-12-12', '2026-12-12'],
      // Dated before their bill's day, they went back at the receipt's price:
      // the note takes the bill's part off the goods left. (Entered after
      // the note, or with first in, first out after the bill, a later sale
      // is still off by it: issue 326.)
      ['2026-12-14', '2026-12-16'],
    ])
      for (const order of [
        ['back', 'bill', 'note', 'sale', 'cust'],
        ['bill', 'back', 'note', 'sale', 'cust'],
        ['bill', 'note', 'back', 'sale', 'cust'],
        ['back', 'sale', 'cust', 'bill', 'note'],
        ['sale', 'back', 'bill', 'note', 'cust'],
      ] as Kind[][])
        for (const off of [false, true]) {
          const first = order.indexOf('back') < order.indexOf('note');
          const late = order.indexOf('bill') < order.indexOf('back');
          if (bill > later.back && (!first || (late && method === 'FIFO')))
            continue;
          const { docs, by } = await enter(
            g,
            order,
            { bill, note, ...later },
            { off }
          );
          t.deepEqual(
            await g.gl(...docs),
            right(off ? 90000 : 110000),
            `bill ${bill}, note ${note}${
              off ? ', a discount' : ''
            }: ${order.join(', ')}`
          );
          const marked = (await noteBackParts(await fresh(g, by.note!))).reduce(
            (n, p) => n + (p.noted ?? 0),
            0
          );
          t.equal(marked, first ? 0 : 2, 'marks only what was still in stock');
        }
    await g.ties(t, 'at the end');
  });

  test(`${method}: a bill in December and the goods back in January, both before the note`, async (t) => {
    const g = await goods(method, 'household');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    const back = await g.sendBack(r, a, '2027-01-03', 2);
    const bill = await g.billOf(r, '2026-12-28', { [a]: { quantity: 10 } });
    t.deepEqual(
      await g.gl(r, bill),
      { '1561': 1080000, '3389': 20000, '331': -1100000 },
      '31 December: the 20,000 of the 2 that went back is on 3389, not in stock; profit has none of it'
    );
    const note = await g.noteOf(bill, '2027-01-05', { [a]: 2 });
    t.deepEqual(await g.gl(r, back, bill, note), {
      '1561': 880000,
      '331': -880000,
    });
  });

  test(`${method}: the supplier bills noted units again`, async (t) => {
    const g = await goods(method, 'household');
    const again = async (noted: number, units: number, line: Any, sell = 0) => {
      const a = await g.item();
      const r = await g.receive(
        [{ item: a, quantity: 10, rate: 100000 }],
        '2026-12-01'
      );
      const bill = await g.billOf(r, '2026-12-05', { [a]: {} });
      const note = await g.noteOf(bill, '2026-12-06', { [a]: noted });
      t.deepEqual(
        await g.gl(note),
        { '331': 110000 * noted, '3389': -110000 * noted },
        'the note leaves them their value'
      );
      const out = sell ? [await g.ship(a, '2026-12-07', sell)] : [];
      const one = await billAgain(g, r, a, '2026-12-08', {
        quantity: units,
        ...line,
      });
      return { all: await g.gl(r, bill, note, ...out, one), one, a, r };
    };
    t.deepEqual(
      (await again(2, 2, {})).all,
      { '1561': 1100000, '331': -1100000 },
      'the same price: as if there were no note'
    );
    t.deepEqual(
      (await again(2, 1, {})).all,
      { '1561': 1100000, '3389': -110000, '331': -990000 },
      '1 of the 2: the other one is still open at 110,000'
    );
    t.deepEqual(
      (await again(2, 2, { itemDiscountPercent: 5 })).all,
      { '1561': 1089000, '331': -1089000 },
      '5% off this time (95,000 and 9,500 of VAT): the goods take the difference'
    );
    t.deepEqual(
      (await again(2, 2, { rate: 105000 })).all,
      { '1561': 1100000, '3389': 11000, '331': -1111000 },
      'dearer: the difference in price stays on 3389, as for any bill'
    );
    // 10, a note for 2, 9 sold: 1 of the 2 can't go back any more.
    const sold = await again(2, 2, {}, 9);
    t.deepEqual(sold.all, {
      '1561': 110000,
      '632': 990000,
      '331': -1100000,
    });
    await g.ties(t, 'at the end');
  });

  test(`${method}: which units go back first, and two notes`, async (t) => {
    const g = await goods(method, 'household');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    const bill = await g.billOf(r, '2026-12-05', { [a]: { quantity: 8 } });
    const note = await g.noteOf(bill, '2026-12-06', { [a]: 2 });
    const back = await g.sendBack(r, a, '2026-12-07', 3);
    t.deepEqual(
      await g.gl(back),
      { '1561': -320000, '3389': 320000 },
      'the 2 noted at 110,000, then 1 not billed at 100,000'
    );
    t.deepEqual(await g.gl(r, bill, note, back), {
      '1561': 760000,
      '3389': -100000,
      '331': -660000,
    });
    const second = await g.noteOf(await fresh(g, bill), '2026-12-08', {
      [a]: 1,
    });
    const last = await g.sendBack(r, a, '2026-12-09', 1);
    t.deepEqual(
      await g.gl(second, last),
      { '331': 110000, '1561': -110000 },
      'a second note and its unit'
    );
    // What the replay says after it all.
    const s = (await receiptBilling(g.fyo, r.name!, '9999-12-31')).get(
      `${a}\u0000`
    )!;
    t.deepEqual([s.unbilled, s.atNet, s.noted, s.notedOff.float], [1, 0, 0, 0]);
    await g.ties(t, 'at the end');
  });

  test(`${method}: goods moved elsewhere, and more noted than are left`, async (t) => {
    const g = await goods(method, 'household');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    await g.move(a, '2026-12-02', 3);
    await g.ship(a, '2026-12-03', 4);
    const bill = await g.billOf(r, '2026-12-05', { [a]: {} });
    const worth = [await g.worth(a), await g.worth(a, 'Kho 2')];
    t.deepEqual(worth, [330000, 330000]);
    const note = await g.noteOf(bill, '2026-12-06', { [a]: 8 });
    t.deepEqual(
      await g.gl(note),
      { '331': 880000, '3389': -860000, '632': -20000 },
      '6 are here, 3 of them moved: they stay; the VAT of 2 sold leaves the cost'
    );
    t.deepEqual(
      (await noteBackParts(note))
        .map((p) => [p.location, p.noted ?? 0, p.rated, p.toSales.float])
        // The places come in no fixed order.
        .sort((x, y) => (String(x[0]) < String(y[0]) ? 1 : -1)),
      [
        [g.location, 3, 2, 0],
        ['Kho 2', 3, 2, 0],
        ['', 0, 2, -20000],
      ],
      'read back as it posted'
    );
    t.deepEqual([await g.worth(a), await g.worth(a, 'Kho 2')], worth);
    await g.ties(t, 'at the end');
  });

  test(`${method}: a customer's return after the bill, a part at a time`, async (t) => {
    const g = await goods(method, 'household');
    const a = await g.item();
    // 3 units with 10,000 of VAT in all: 3,333, 3,333 and 3,334.
    const r = await g.receive(
      [{ item: a, quantity: 3, rate: 33333 }],
      '2026-12-01'
    );
    const sale = await g.ship(a, '2026-12-03', 3);
    const bill = await g.billOf(r, '2026-12-05', { [a]: {} });
    const vat = 10000;
    const backs: Doc[] = [];
    for (const d of ['2026-12-07', '2026-12-08', '2026-12-09'])
      backs.push(await customerReturn(g, sale, a, d, 1));
    t.deepEqual(
      await g.gl(r, sale, bill, ...backs),
      { '1561': 99999 + vat, '331': -(99999 + vat) },
      'nothing is left on the cost of goods sold'
    );
    await g.ties(t, 'at the end');
    // The bill's part is in them: they go first.
    let said = '';
    try {
      await (await fresh(g, bill)).cancel();
    } catch (e) {
      said = (e as Error).message;
    }
    t.ok(
      backs.every((b) => said.includes(b.name!)),
      `the bill isn't cancelled under them: ${said}`
    );
    for (const b of [...backs].reverse())
      await (await g.doc('Shipment', b.name!)).cancel();
    await (await fresh(g, bill)).cancel();
    t.deepEqual(
      await g.gl(r, sale),
      { '632': 99999, '3389': -99999 },
      'and then it is'
    );
  });

  for (const old of [false, true])
    test(`${method}: a bill entered after the goods went back, ${
      old ? 'as v0.4.46 posted it' : 'read back'
    }`, async (t) => {
      const g = await goods(method, 'household');
      const [a, b] = [await g.item(), await g.item()];
      const r = await g.receive(
        [a, b].map((item) => ({ item, quantity: 10, rate: 100000 })),
        '2026-12-01'
      );
      const others = [
        await g.ship(b, '2026-12-03', 1),
        await g.sendBack(r, a, '2026-12-12', 2),
        await g.sendBack(r, b, '2026-12-12', 2),
      ];
      // It went by its own day until issue 324, when they weren't back yet:
      // what they had of the bill went to the cost of goods sold.
      const proto = Object.getPrototypeOf(
        g.fyo.doc.getNewDoc('PurchaseInvoice')
      ) as { beforeSubmit: () => Promise<void> };
      const before = proto.beforeSubmit;
      if (old)
        proto.beforeSubmit = async function (this: Any) {
          await before.call(this);
          for (const p of this._receiptParts) {
            p.sold = p.sold.add(p.back);
            p.back = p.back.sub(p.back);
          }
        };
      let bill: Invoice;
      try {
        bill = await g.billOf(r, '2026-12-08', {
          [a]: { quantity: 10 },
          [b]: { quantity: 10 },
        });
      } finally {
        proto.beforeSubmit = before;
      }
      t.deepEqual(await g.gl(bill), {
        '331': -2200000,
        '3389': old ? 2000000 : 2040000,
        '1561': 150000,
        '632': old ? 50000 : 10000,
      });
      const parts = await receiptDiscountParts(await fresh(g, bill));
      t.deepEqual(
        parts.map((p) => [p.item, p.sold.float, p.back.float]),
        old
          ? [
              [a, -20000, 0],
              [b, -30000, 0],
            ]
          : [
              [a, 0, -20000],
              [b, -10000, -20000],
            ],
        'read back as it posted, item by item'
      );
      const note = await g.noteOf(await fresh(g, bill), '2026-12-16', {
        [a]: 2,
        [b]: 2,
      });
      t.deepEqual(
        await g.gl(note),
        old
          ? { '331': 440000, '3389': -400000, '632': -40000 }
          : { '331': 440000, '3389': -440000 },
        'its note takes that off again'
      );
      t.deepEqual(
        await g.gl(r, ...others, bill, note),
        { '1561': 1650000, '632': 110000, '331': -1760000 },
        'and the books are right'
      );
      const state = await receiptBilling(g.fyo, r.name!, '9999-12-31');
      t.deepEqual(
        [a, b].map((x) => {
          const u = state.get(`${x}\u0000`)!;
          return [u.unbilled, u.atNet, u.noted];
        }),
        [
          [0, 0, 0],
          [0, 0, 0],
        ],
        'and nothing is left to bill'
      );
      await g.ties(t, 'at the end');
    });

  test(`${method}: a customer's return that v0.4.46 posted took no part of the bill`, async (t) => {
    const g = await goods(method, 'household');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 2, rate: 100000 }],
      '2026-12-01'
    );
    const sale = await g.ship(a, '2026-12-03', 2);
    const bill = await g.billOf(r, '2026-12-05', { [a]: {} });
    // As it posted before issue 312: at what the sale did.
    const settings = g.fyo.singles.InventorySettings as Any;
    const account = settings.stockReceivedButNotBilled;
    settings.stockReceivedButNotBilled = null;
    const back = await customerReturn(g, sale, a, '2026-12-07', 1);
    settings.stockReceivedButNotBilled = account;
    t.deepEqual(await g.gl(back), { '1561': 100000, '632': -100000 });
    const later = await customerReturn(g, sale, a, '2026-12-08', 1);
    t.deepEqual(
      await g.gl(later),
      { '1561': 110000, '632': -110000 },
      'the next one has its own part'
    );
    await (await g.doc('Shipment', later.name!)).cancel();
    await (await fresh(g, bill)).cancel();
    t.deepEqual(
      await g.gl(r, sale, back),
      { '1561': 100000, '632': 100000, '3389': -200000 },
      'the older one doesn’t hold the bill'
    );
  });

  test(`${method}: a note cancelled after its goods went back, and entered again`, async (t) => {
    const g = await goods(method, 'household');
    const { a, r, docs, by } = await enter(
      g,
      ['bill', 'note', 'back'],
      inTurn(['bill', 'note', 'back'])
    );
    await (await fresh(g, by.note!)).cancel();
    const note = await g.noteOf(await fresh(g, by.bill!), '2026-12-20', {
      [a]: 2,
    });
    t.deepEqual(await g.gl(note), { '331': 220000, '3389': -220000 });
    t.deepEqual(await g.gl(r, by.bill!, by.back!, note), {
      '1561': 880000,
      '331': -880000,
    });
    t.equal(docs.length, 4);
    await g.ties(t, 'at the end');
  });

  test(`${method}: a note posted by v0.4.46, and one now, on one receipt`, async (t) => {
    const g = await goods(method, 'household');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    const bill = await g.billOf(r, '2026-12-05', { [a]: {} });
    const old = withReturnReason((await bill.getReturnDoc()) as Invoice);
    await old.set('date', day('2026-12-06'));
    await (old.items as Doc[])[0].set('quantity', -2);
    await old.sync();
    await asBefore323(old).submit();
    t.deepEqual(
      await g.gl(old),
      { '331': 220000, '3389': -200000, '1561': -20000 },
      'the old one took the VAT off the goods'
    );
    const now = await g.noteOf(await fresh(g, bill), '2026-12-07', { [a]: 3 });
    t.deepEqual(await g.gl(now), { '331': 330000, '3389': -330000 });
    const s = (await receiptBilling(g.fyo, r.name!, '9999-12-31')).get(
      `${a}\u0000`
    )!;
    t.deepEqual(
      [s.unbilled, s.atNet, s.noted, s.notedOff.float],
      [2, 0, 3, -30000],
      'each is read as it posted'
    );
    const back = await g.sendBack(r, a, '2026-12-08', 5);
    t.deepEqual(await g.gl(back), { '1561': -530000, '3389': 530000 });
    t.deepEqual(await g.gl(r, bill, old, now, back), {
      '1561': 550000,
      '331': -550000,
    });
    await g.ties(t, 'at the end');
  });

  test(`${method}: in the order an agent has: the note, then its goods' return`, async (t) => {
    const g = await goods(method, 'household');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    const bill = await g.billOf(r, '2026-12-05', { [a]: {} });
    const sale = await g.ship(a, '2026-12-06', 4);
    const note = await g.noteOf(bill, '2026-12-12', { [a]: 2 });
    const back = await returnFor(g, note, '2026-12-12');
    await back.submit();
    t.deepEqual(await g.gl(back), { '1561': -220000, '3389': 220000 });
    const cust = await customerReturn(g, sale, a, '2026-12-14', 2);
    t.deepEqual(
      await g.gl(cust),
      { '1561': 220000, '632': -220000 },
      'what the customer sends back is at what it cost, 200,000 until issue 312'
    );
    t.deepEqual(await g.gl(r, bill, sale, note, back, cust), {
      '1561': 660000,
      '632': 220000,
      '331': -880000,
    });
    await g.ties(t, 'at the end');
  });

  for (const sold of ['2026-12-06', '2026-12-13'])
    test(`${method}: goods back before their bill, and none left, sold on ${sold}`, async (t) => {
      // The bill's VAT isn't on the goods yet that day, so there is nothing to
      // take it from.
      const g = await goods(method, 'household');
      const a = await g.item();
      const r = await g.receive(
        [{ item: a, quantity: 10, rate: 100000 }],
        '2026-12-01'
      );
      const sale = await g.ship(a, sold, 8);
      const bill = await g.billOf(r, '2026-12-14', { [a]: {} });
      const note = await g.noteOf(bill, '2026-12-16', { [a]: 2 });
      let said = '';
      try {
        await (await returnFor(g, note, '2026-12-12')).submit();
      } catch (e) {
        said = (e as Error).message;
      }
      t.ok(
        said.includes(
          `Units on debit note ${note.name!} go back with what bill ${bill.name!} put on them`
        ) &&
          said.includes(
            'If the goods went back on 2026-12-12, keep that date and ask'
          ) &&
          !said.includes('2026-12-14'),
        `refused, with the way out: ${said}`
      );
      t.notOk(/[Ff]irst cancel/.test(said), 'and no other');
      // The way out, by the agent's tools. With a first draft still there, its
      // units count as returned, and there is no second one. At average cost
      // the draft itself can be refused, and then nothing is left to discard.
      const drafts = (
        (await g.fyo.db.getAllRaw('PurchaseReceipt', {
          fields: ['name', 'submitted'],
        })) as Any[]
      ).filter((x) => !x.submitted);
      const atDraft = method !== 'FIFO' && sold < '2026-12-12';
      t.equal(drafts.length, atDraft ? 0 : 1);
      for (const { name } of drafts)
        await g.write('discard_draft', { schemaName: 'PurchaseReceipt', name });
      const back = await returnFor(g, note, '2026-12-14');
      await back.submit();
      t.deepEqual(await g.gl(r, sale, bill, note, back), {
        '632': 880000,
        '331': -880000,
      });
      t.equal(await g.worth(a), 0);
      await g.ties(t, 'at the end');
    });

  test(`${method}: the stock ledger tells a noted row from a discount`, async (t) => {
    const g = await goods(method, 'household');
    const rowsOf = async (doc: Doc) => {
      const { result } = await invokeAgentTool(g.fyo, 'get_stock_ledger', {
        toDate: '2026-12-31',
      });
      return (result as Any).entries
        .filter((e: Any) => e.referenceName === doc.name)
        .map((e: Any) => [e.quantity, Number(e.valueChange), e.what]);
    };
    const a = await g.item(110000);
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 110000 }],
      '2026-12-01'
    );
    // 10,000 off each and 10,000 of VAT: its entry has a value of 0 too.
    const even = await g.billOf(r, '2026-12-05', {
      [a]: {
        setItemDiscountAmount: true,
        itemDiscountAmount: g.fyo.pesa(10000),
      },
    });
    t.deepEqual(await rowsOf(even), [[0, 0, 'discountInStock']]);
    const note = await g.noteOf(even, '2026-12-06', { [a]: 2 });
    t.deepEqual(await rowsOf(note), [[0, 0, 'notedInStock']]);
    const back = await returnFor(g, note, '2026-12-07');
    await back.submit();
    t.deepEqual(await rowsOf(back), [[-2, -220000, undefined]]);
  });

  test(`${method}: a second note when only some are left, and a new bill for moved goods`, async (t) => {
    const g = await goods(method, 'household');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    const bill = await g.billOf(r, '2026-12-05', { [a]: {} });
    await g.ship(a, '2026-12-06', 5);
    const notes = [
      await g.noteOf(bill, '2026-12-07', { [a]: 3 }),
      await g.noteOf(await fresh(g, bill), '2026-12-08', { [a]: 4 }),
    ];
    t.deepEqual(
      [await g.gl(notes[0]), await g.gl(notes[1])],
      [
        { '331': 330000, '3389': -330000 },
        { '331': 440000, '3389': -420000, '632': -20000 },
      ],
      '5 are left, 3 of them noted: 2 of the 4 are here, 2 were sold'
    );
    t.equal(await g.worth(a), 550000);

    const b = await g.item();
    const from = await g.receive(
      [{ item: b, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    const first = await g.billOf(from, '2026-12-05', { [b]: {} });
    await g.move(b, '2026-12-06', 10);
    const note = await g.noteOf(first, '2026-12-07', { [b]: 2 });
    const again = await billAgain(g, from, b, '2026-12-08', { quantity: 2 });
    t.deepEqual(
      await g.gl(from, first, note, again),
      { '1561': 1100000, '331': -1100000 },
      'billed again, wherever they are'
    );
    t.equal(await g.worth(b, 'Kho 2'), 1100000);
    await g.ties(t, 'at the end');
  });

  test(`${method}: noted units and others in one return, to the đồng`, async (t) => {
    const g = await goods(method, 'household');
    const a = await g.item();
    // 3 units for 109,999 with their VAT, so not all cost the same.
    const r = await g.receive(
      [{ item: a, quantity: 3, rate: 33333 }],
      '2026-12-01'
    );
    const bill = await g.billOf(r, '2026-12-05', { [a]: {} });
    t.equal(await g.worth(a), 109999);
    const note = await g.noteOf(bill, '2026-12-06', { [a]: 1 });
    const back = await g.sendBack(r, a, '2026-12-07', 2);
    const rest = [
      await g.noteOf(await fresh(g, bill), '2026-12-08', { [a]: 2 }),
      await g.sendBack(r, a, '2026-12-08', 1),
    ];
    t.deepEqual(await g.gl(r, bill, note, back, ...rest), {}, 'all is back');
    await g.ties(t, 'at the end');
  });

  test(`${method}: an agent enters the supplier's new bill for goods it keeps`, async (t) => {
    // Pacioli drafts one bill for a receipt, so this one isn't linked to it.
    const g = await goods(method, 'household');
    for (const sold of [0, 9]) {
      const a = await g.item();
      const r = await g.receive(
        [{ item: a, quantity: 10, rate: 100000 }],
        '2026-12-01'
      );
      const bill = await g.billOf(r, '2026-12-05', { [a]: {} });
      const docs: Doc[] = [r, bill];
      docs.push(await g.noteOf(bill, '2026-12-06', { [a]: 2 }));
      if (sold) docs.push(await g.ship(a, '2026-12-07', sold));
      t.equal((await g.gl(...docs))['3389'], -220000, 'open until then');
      const { name } = await g.write('create_draft_purchase_invoice', {
        party: 'NCC',
        date: '2026-12-08',
        items: [{ item: a, quantity: 2, rate: '100000', tax: 'VAT-10-IN' }],
      });
      const again = await g.fyo.doc.getDoc('PurchaseInvoice', name as string);
      await again.submit();
      t.deepEqual(await g.gl(...docs, again), {
        ...(sold ? { '632': 110000 * sold } : {}),
        '1561': 110000 * (10 - sold),
        '331': -1100000,
      });
    }
    await g.ties(t, 'at the end');
  });

  for (const posted of [false, true])
    test(`${method}: a sale's cancel names the note's goods' return first, ${
      posted ? 'posted' : 'a draft'
    }`, async (t) => {
      const g = await goods(method, 'household');
      const a = await g.item();
      const r = await g.receive(
        [{ item: a, quantity: 10, rate: 100000 }],
        '2026-12-01'
      );
      const bill = await g.billOf(r, '2026-12-05', { [a]: {} });
      const sale = await g.ship(a, '2026-12-20', 8);
      const note = await g.noteOf(bill, '2026-12-10', { [a]: 2 });
      const back = await returnFor(g, note, '2026-12-12');
      if (posted) await back.submit();
      const cancel = async (d: Doc) =>
        (await g.doc(d.schemaName, d.name!)).cancel();
      let said = '';
      try {
        await cancel(sale);
      } catch (e) {
        said = (e as Error).message;
      }
      t.ok(
        said.includes(
          `First ${posted ? 'cancel' : 'discard the draft'} ${back.name!}, ` +
            `then cancel ${note.name!}, then this one. If this one did ` +
            `happen, make it again first. Then make the debit note again, ` +
            `and its goods' return right after it, each with its own date.`
        ),
        said
      );
      t.notOk(said.includes('found no steps'), 'there are steps');
      // As it says, by the agent's tool for the draft.
      if (posted) await cancel(back);
      else
        await g.write('discard_draft', {
          schemaName: 'PurchaseReceipt',
          name: back.name!,
        });
      await cancel(note);
      await cancel(sale);
      t.deepEqual(await g.gl(r, bill), { '1561': 1100000, '331': -1100000 });
      await g.ties(t, 'at the end');
    });

  test(`${method}: noted units on two lines of a return`, async (t) => {
    const g = await goods(method, 'household');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    const bill = await g.billOf(r, '2026-12-05', { [a]: { quantity: 8 } });
    await g.noteOf(bill, '2026-12-06', { [a]: 2 });
    const back = await g.post(
      'PurchaseReceipt',
      { party: 'NCC', date: day('2026-12-07'), returnAgainst: r.name },
      [1, 2].map((n) => ({
        item: a,
        location: g.location,
        quantity: -n,
        rate: 100000,
      }))
    );
    const rows = (
      (await g.fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['quantity', 'value', 'lots'],
        filters: { referenceName: back.name! },
      })) as Any[]
    )
      .map((x) => [
        x.quantity,
        Number(x.value),
        (JSON.parse(x.lots ?? '[]') as Any[]).reduce(
          (n, l) => n + (l.noted ?? 0),
          0
        ),
      ])
      .sort((x, y) => y[0] - x[0]);
    t.deepEqual(
      rows,
      [
        [-1, -110000, 1],
        [-2, -210000, 1],
      ],
      'each of the 2 once'
    );
    await g.ties(t, 'at the end');
  });
}

test('close', closeAll);
