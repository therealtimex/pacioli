/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 379: a bill of 20 August, and then a goods return entered with 12
 * August. Until its debit note is in, the bill's VAT or discount on what went
 * back is on the goods kept. Month end called that wrong, asked for entries that
 * the note then made wrong, and didn't say that the note is missing. By hand:
 * four at 100,000, two back. Made up.
 */
import test from 'tape';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

const PI = 'PurchaseInvoice';
const PR = 'PurchaseReceipt';

interface Life {
  kind: Any;
  /** A discount on the whole bill, in percent. */
  off: number;
  /** What the note is for with VAT, two units. */
  owed: number;
  /** One sold, on this day of August. */
  sold?: string;
  /** The day of the goods return, instead of the 12th. */
  backOn?: string;
  /** Another goods receipt, after the bill. */
  other?: boolean;
  /** And its bill. */
  otherBilled?: boolean;
  /** Credited already, of the two. */
  noted?: number;
}

async function start(method: Any, life: Life) {
  const c = (await goods(method, life.kind)) as Any;
  const item = await c.item();
  const { name: receipt } = await c.receive(
    [{ item, quantity: 4, rate: 100000 }],
    '2026-08-02'
  );
  const { name } = await c.write('draft_invoice_from_receipt', {
    ...{ receipt, date: '2026-08-20' },
  });
  const bill = await c.fyo.doc.getDoc(PI, name);
  await bill.items[0].set('tax', VAT);
  if (life.off) await bill.set('discountPercent', life.off);
  await bill.sync();
  await bill.submit();
  if (life.other) {
    const x = await c.receive(
      [{ item, quantity: 3, rate: 90000 }],
      '2026-08-21'
    );
    if (life.otherBilled) {
      const its = await c.write('draft_invoice_from_receipt', {
        ...{ receipt: x.name, date: '2026-08-21' },
      });
      const second = await c.fyo.doc.getDoc(PI, its.name);
      await second.items[0].set('tax', VAT);
      await second.sync();
      await second.submit();
    }
  }
  const taken = async (
    schemaName: string,
    of: string,
    n: number,
    on: string
  ) => {
    const doc = await (await c.fyo.doc.getDoc(schemaName, of)).getReturnDoc();
    await doc.items[0].set('quantity', -n);
    await doc.set('date', day(on));
    if (schemaName === PI) await doc.set('returnReason', 'Trả hàng');
    await doc.sync();
    await doc.submit();
    return doc.name as string;
  };
  const back = await taken(PR, receipt, 2, life.backOn ?? '2026-08-12');
  if (life.sold) await c.ship(item, life.sold, 1);
  const note = (n: number) => taken(PI, name, n, '2026-08-25');
  if (life.noted) await note(life.noted);
  const seen = async () => {
    const p = await c.read('get_period_close_check', {
      ...{ fromDate: '2026-08-01', toDate: '2026-08-31' },
    });
    return {
      missing: (p.backsWithoutNote?.documents ?? []).map((d: Any) => [
        d.name,
        Number(d.owed),
      ]),
      wrong: (p.wrongAmounts?.lines ?? []).map((l: Any) => ({
        ...{ state: l.state, receipts: l.receipts, words: l.words.en },
        amounts: [...l.open, ...l.cost, ...l.stock].length,
      })),
      open: (await c.balances('3389'))['3389'],
    };
  };
  return { receipt, back, note, seen, balances: c.balances };
}

const LIVES: [string, Life][] = [
  ['a household', { kind: 'household', off: 0, owed: 220000 }],
  ['a small company', { kind: 2, off: 0, owed: 220000 }],
  ['VAT deducted, a discount', { kind: 'tt133', off: 10, owed: 198000 }],
  [
    'one sold since',
    { kind: 'household', off: 0, owed: 220000, sold: '2026-08-23' },
  ],
  ['one credited', { kind: 'household', off: 10, owed: 99000, noted: 1 }],
  ['another receipt', { kind: 'household', off: 0, owed: 220000, other: true }],
  [
    'another receipt, billed',
    { kind: 'household', off: 0, owed: 220000, other: true, otherBilled: true },
  ],
];
for (const method of METHODS)
  for (const [what, life] of LIVES)
    test(`${method}, ${what}: only the debit note is missing`, async (t) => {
      const x = await start(method, life);
      const before = await x.seen();
      t.deepEqual(before.missing, [[x.back, life.owed]], 'it is named');
      // Whose amount it is can't be told: it waits as well.
      if (life.otherBilled)
        t.equal(
          new Set(before.wrong.flatMap((l: Any) => l.receipts)).size,
          2,
          'and so is the other receipt'
        );
      for (const l of before.wrong) {
        t.deepEqual([l.state, l.amounts], ['cantTell', 0], 'no amount');
        t.match(l.words, /make no entry|Make no entry/);
      }
      await x.note(2 - (life.noted ?? 0));
      const after = await x.seen();
      t.deepEqual(after.missing, []);
      // The other receipt's three, where no bill is for them.
      const isOpen = life.other && !life.otherBilled;
      t.equal(after.open, isOpen ? -270000 : 0, '3389 by the note alone');
      if (!life.sold && !life.noted) {
        const { '1561': stock } = await x.balances('1561');
        const each = {
          220000: 110000,
          198000: life.kind === 'tt133' ? 90000 : 99000,
        }[life.owed]!;
        t.equal(
          stock,
          2 * each + (life.otherBilled ? 297000 : life.other ? 270000 : 0),
          'and the stock'
        );
        t.deepEqual(after.wrong, []);
      }
      await closeAll();
      t.end();
    });

test('what is wrong beside the note is named once that is in', async (t) => {
  // One was sold before the return was entered, at the cost with the VAT.
  const x = await start('FIFO', {
    ...{ kind: 'household', off: 0, owed: 220000, sold: '2026-08-10' },
  });
  t.deepEqual((await x.seen()).missing, [[x.back, 220000]]);
  await x.note(2);
  const [line, ...more] = (await x.seen()).wrong;
  t.deepEqual(more, []);
  t.equal(line.state, 'open');
  t.ok(line.amounts > 0, 'with its amounts');
  await closeAll();
  t.end();
});

/** Ordered by four, billed for four, two back, and `came` in their place. */
interface Order {
  /** Units ordered, received and billed. */
  units: number;
  /** What went back: units, day. */
  backs: [number, string][];
}

for (const method of METHODS)
  test(`${method}: a sale entered late, and the debit note is missing`, async (t) => {
    const life = { kind: 'household', off: 0, owed: 220000 };
    const x = await start(method, {
      ...{ ...life, sold: '2026-08-10', backOn: '2026-08-21' },
    });
    const before = await x.seen();
    t.equal(before.open, 220000, 'by hand: two at 110,000 on 3389');
    t.equal(before.wrong.length, 1, 'the cost of the one sold is named');
    t.match(before.wrong[0]?.words, /10,000 đồng too low/, 'without its VAT');
    t.deepEqual(before.missing, [[x.back, life.owed]], 'and the note as well');
    await x.note(2);
    const after = await x.seen();
    t.deepEqual([after.missing, after.open], [[], 0], 'until it is in');
    t.equal(after.wrong.length, 1, 'the cost stays');
    await closeAll();
    t.end();
  });

async function fromOrder(
  method: Any,
  kind: Any,
  off: number,
  came: number,
  { units, backs }: Order = { units: 4, backs: [[2, '2026-08-12']] }
) {
  const c = (await goods(method, kind)) as Any;
  const item = await c.item();
  const { name: order } = await c.write('create_draft_purchase_order', {
    ...{ party: 'NCC', date: '2026-08-01' },
    items: [{ item, quantity: units, rate: '100000', tax: VAT }],
  });
  await c.write('confirm_order', { order });
  const [{ orderItem }] = (await c.read('get_order', { order })).order.lines;
  const receive = async (quantity: number, date: string) => {
    const { draft } = await c.write('draft_receipt_from_order', {
      ...{ order, date, location: c.location },
      lines: [{ orderItem, quantity }],
    });
    await (await c.fyo.doc.getDoc(PR, draft.name)).submit();
    return draft.name as string;
  };
  const receipt = await receive(units, '2026-08-02');
  const { name } = await c.write('draft_invoice_from_receipt', {
    ...{ receipt, date: '2026-08-20' },
  });
  const bill = await c.fyo.doc.getDoc(PI, name);
  await bill.items[0].set('tax', VAT);
  if (off) await bill.set('discountPercent', off);
  await bill.sync();
  await bill.submit();
  for (const [n, on] of backs) {
    const back = await (await c.fyo.doc.getDoc(PR, receipt)).getReturnDoc();
    await back.items[0].set('quantity', -n);
    await back.set('date', day(on));
    await back.sync();
    await back.submit();
  }
  await receive(came, '2026-08-26');
  const seen = async () => {
    const p = await c.read('get_period_close_check', {
      ...{ fromDate: '2026-08-01', toDate: '2026-08-31' },
    });
    return {
      wrong: (p.wrongAmounts?.lines ?? []).map((l: Any) => [
        l.state,
        [...l.open, ...l.cost, ...l.stock].length,
      ]),
      missing: (p.backsWithoutNote?.documents ?? []).map((d: Any) =>
        Number(d.owed)
      ),
      open: (await c.balances('3389'))['3389'],
      stock: (await c.balances('1561'))['1561'],
    };
  };
  const note = async (units: number) => {
    const doc = await bill.getReturnDoc();
    await doc.items[0].set('quantity', -units);
    await doc.set('date', day('2026-08-27'));
    await doc.set('returnReason', 'Trả hàng');
    await doc.sync();
    await doc.submit();
  };
  return { seen, note };
}

for (const method of METHODS)
  for (const [kind, off, each, vat] of [
    ['household', 0, 110000, 1],
    ['household', 10, 99000, 1],
    ['tt133', 10, 90000, 1.1],
  ] as [Any, number, number, number][])
    test(`${method}, ${kind}, ${off}% off: replaced from the order`, async (t) => {
      const all = await (await fromOrder(method, kind, off, 2)).seen();
      t.deepEqual(
        all,
        { wrong: [], missing: [], open: 0, stock: 4 * each },
        'no note comes and nothing is wrong: nothing is said'
      );
      const x = await fromOrder(method, kind, off, 1);
      const one = await x.seen();
      t.deepEqual(one.missing, [Math.round(each * vat)], 'for the other one');
      t.deepEqual(one.wrong, [['cantTell', 0]], 'which waits for its note');
      await x.note(1);
      t.deepEqual(
        await x.seen(),
        { wrong: [], missing: [], open: 0, stock: 3 * each },
        'and with that nothing is said either'
      );
      await closeAll();
      t.end();
    });

for (const [what, kind, off, came, order, owed] of [
  [
    'one of two returns replaced',
    ...['household', 0, 1],
    {
      units: 3,
      backs: [
        [1, '2026-08-10'],
        [1, '2026-08-12'],
      ],
    },
    110000,
  ],
  [
    'one back before the bill, three on its day, three came',
    ...['tt133', 10, 3],
    {
      units: 6,
      backs: [
        [1, '2026-08-05'],
        [3, '2026-08-20'],
      ],
    },
    99000,
  ],
] as [string, Any, number, number, Order, number][])
  test(`FIFO: ${what}`, async (t) => {
    const x = await (await fromOrder('FIFO', kind, off, came, order)).seen();
    t.deepEqual(x.missing, [owed], 'the note for the other one is missing');
    t.deepEqual(x.wrong, [['cantTell', 0]], 'and no amount until it is in');
    await closeAll();
    t.end();
  });
