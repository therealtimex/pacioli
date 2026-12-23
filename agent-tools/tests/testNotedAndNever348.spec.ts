/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 348: goods of one delivery of which a debit note took some off a bill
 * and others were never billed: what goes back, and what is billed next. 10
 * units at 100,000, 10% VAT that isn't deducted. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { withReceiptDiscount } from '../approvalReceiptDiscount';
import { Any, closeAll } from './vatCompany287';
import { day as goodsDay, goods, METHODS } from './vatGoods287';

type Method = typeof METHODS[number];
type Kind = 'household' | 'tt133';
const NAMES = ['632', '6422', '1561', '3389'];
const VAT = 'VAT-10-IN';

const start = async (
  method: Method,
  kind: Kind = 'household',
  off: Any = {}
) => {
  const g = (await goods(method, kind)) as Any;
  const a = (await g.item()) as string;
  const r = (await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  )) as Doc;
  const bill = (n: number, date: string, line: Any = off) =>
    g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: goodsDay(date),
        account: g.acc('331'),
        backReference: r.name,
      },
      [
        {
          item: a,
          account: g.acc('3389'),
          rate: 100000,
          tax: VAT,
          quantity: n,
          ...line,
        },
      ]
    ) as Promise<Doc>;
  const note = (b: Doc, n: number, date: string) =>
    g.noteOf(b, date, { [a]: n }) as Promise<Doc>;
  const back = (n: number, date: string) =>
    g.sendBack(r, a, date, n) as Promise<Doc>;
  const now = async () => {
    const b = await g.balances(...NAMES);
    return NAMES.map((n) => b[n] ?? 0);
  };
  return { g, a, r, bill, note, back, now };
};
const said = async (f: () => Promise<unknown>) => {
  try {
    await f();
    return '';
  } catch (e) {
    return (e as Error).message;
  }
};

for (const method of METHODS) {
  const fifo = method === 'FIFO';
  test(`${method}: 6 billed, 2 sold, a note for 4, then 8 go back`, async (t) => {
    for (const parts of [[4, 4], [8], [2, 6], [5, 3]]) {
      const x = await start(method);
      const b = await x.bill(6, '2026-12-02');
      await x.g.ship(x.a, '2026-12-03', 2);
      await x.note(b, 4, '2026-12-04');
      for (const n of parts) {
        await x.back(n, '2026-12-05');
        if (parts[0] === 4 && n === 4 && !x.g.first) {
          x.g.first = true;
          t.deepEqual(
            await x.now(),
            fifo ? [200000, 0, 420000, -400000] : [212000, 0, 408000, -400000],
            'the noted ones first, with their VAT'
          );
        }
      }
      t.deepEqual(await x.now(), [220000, 0, 0, 0], `back: ${parts}`);
    }
  });

  test(`${method}: the approval of each return says what it carries`, async (t) => {
    const x = await start(method);
    const b = await x.bill(6, '2026-12-02');
    await x.g.ship(x.a, '2026-12-03', 2);
    await x.note(b, 4, '2026-12-04');
    const said = [];
    for (const date of ['2026-12-05', '2026-12-06']) {
      const back = await x.back(4, date);
      const { receiptDiscount } = await withReceiptDiscount(x.g.fyo, {
        schemaName: 'PurchaseReceipt',
        name: back.name!,
      });
      said.push([receiptDiscount?.kind, receiptDiscount?.carried]);
    }
    t.deepEqual(said, [
      ['return', undefined],
      ['return', fifo ? '20000.00' : '8000.00'],
    ]);
  });

  test(`${method}: the same with a discount, and goods used`, async (t) => {
    const x = await start(method, 'tt133', { itemDiscountPercent: 10 });
    const b = await x.bill(6, '2026-12-02');
    await x.g.issue(x.a, '2026-12-03', 1);
    await x.g.ship(x.a, '2026-12-03', 1);
    await x.note(b, 4, '2026-12-04');
    await x.back(4, '2026-12-05');
    await x.back(4, '2026-12-05');
    t.deepEqual(await x.now(), [90000, 90000, 0, 0]);
  });

  test(`${method}: a note on sold goods, then never-billed ones go back`, async (t) => {
    const x = await start(method);
    const b = await x.bill(6, '2026-12-02');
    await x.g.ship(x.a, '2026-12-03', 8);
    await x.note(b, 6, '2026-12-04');
    // Of the noted ones 2 are here, with their VAT until they go back.
    t.deepEqual(
      await x.now(),
      fifo ? [800000, 0, 220000, -1020000] : [808000, 0, 212000, -1020000]
    );
    if (!fifo) {
      // As before: at average cost they are worth less than they go back at.
      const why = await said(() => x.back(2, '2026-12-05'));
      t.ok(/more than the .* of stock/.test(why), why);
      return;
    }
    await x.back(2, '2026-12-05');
    t.deepEqual(await x.now(), [800000, 0, 0, -800000]);
  });

  test(`${method}: noted and never-billed goods on one new bill`, async (t) => {
    for (const later of [[8], [4, 4], [5, 3], [1, 7]]) {
      const x = await start(method);
      const b = await x.bill(6, '2026-12-02');
      await x.g.ship(x.a, '2026-12-03', 2);
      await x.note(b, 4, '2026-12-04');
      for (const n of later) await x.bill(n, '2026-12-08');
      t.deepEqual(await x.now(), [220000, 0, 880000, 0], `then ${later}`);
      await x.g.ship(x.a, '2026-12-10', 8);
      t.deepEqual(await x.now(), [1100000, 0, 0, 0], 'all sold');
    }
    const x = await start(method);
    const b = await x.bill(6, '2026-12-02');
    await x.g.issue(x.a, '2026-12-03', 2);
    await x.g.ship(x.a, '2026-12-03', 8);
    await x.note(b, 6, '2026-12-04');
    for (const n of [3, 7]) await x.bill(n, '2026-12-08');
    t.deepEqual(await x.now(), [880000, 220000, 0, 0], 'none in stock');
    t.ok(/left|never|bills 1/.test(await said(() => x.bill(1, '2026-12-09'))));
  });

  test(`${method}: billed in part, noted, sold: a bill for fewer`, async (t) => {
    const x = await start(method);
    const b = await x.bill(6, '2026-12-02');
    await x.note(b, 4, '2026-12-03');
    await x.g.ship(x.a, '2026-12-04', 10);
    t.deepEqual(await x.now(), [1060000, 0, 0, -840000]);
    // The 4 never billed have no VAT yet; the noted ones took theirs along.
    await x.bill(4, '2026-12-05');
    t.deepEqual(await x.now(), [1100000, 0, 0, -440000]);
    await x.bill(4, '2026-12-06');
    t.deepEqual(await x.now(), [1100000, 0, 0, 0]);
  });

  test(`${method}: another VAT rate for both is refused`, async (t) => {
    const x = await start(method);
    const b = await x.bill(6, '2026-12-02');
    await x.note(b, 4, '2026-12-03');
    const at8 = { tax: 'VAT-8-IN' };
    const why = await said(() => x.bill(8, '2026-12-05', at8));
    t.ok(/never billed.*another VAT.*without the receipt/.test(why), why);
    t.equal(await said(() => x.bill(4, '2026-12-05', at8)), '', 'only those');
    t.deepEqual(await x.now(), [0, 0, 1092000, -440000]);
  });
}

test('the agent drafts what is open, noted or never billed', async (t) => {
  const x = await start(METHODS[0]);
  const b = await x.bill(6, '2026-12-02');
  await x.g.ship(x.a, '2026-12-03', 2);
  await x.note(b, 4, '2026-12-04');
  await x.back(1, '2026-12-05');
  const d = await x.g.write('draft_invoice_from_receipt', {
    receipt: x.r.name,
    date: '2026-12-08',
    lineTaxes: [{ line: 1, tax: VAT }],
  });
  t.deepEqual(
    (d.items ?? d.lines).map((l: Any) => Number(l.quantity)),
    [7]
  );
  await (await x.g.fyo.doc.getDoc('PurchaseInvoice', d.name)).submit();
  t.deepEqual(await x.now(), [220000, 0, 770000, 0]);
});

for (const method of METHODS)
  test(`${method}: the agent's draft beside a debit note, by the item's VAT`, async (t) => {
    const drafted = async (own: boolean, lineTaxes?: Any[]) => {
      const x = await start(method);
      if (own)
        await (await x.g.fyo.doc.getDoc('Item', x.a)).setAndSync('tax', VAT);
      const b = await x.bill(6, '2026-12-02');
      await x.g.ship(x.a, '2026-12-03', 2);
      await x.note(b, 4, '2026-12-04');
      const d = await x.g.write('draft_invoice_from_receipt', {
        receipt: x.r.name,
        date: '2026-12-08',
        ...(lineTaxes ? { lineTaxes } : {}),
      });
      const doc = (await x.g.fyo.doc.getDoc('PurchaseInvoice', d.name)) as Any;
      return { x, doc };
    };
    const given = [{ line: 1, tax: VAT }];
    for (const [own, taxes] of [
      [false, given],
      [true, given],
      [true, undefined],
      [false, undefined],
    ] as const) {
      const { x, doc } = await drafted(own, taxes && [...taxes]);
      const what = `its own ${own}, given ${Boolean(taxes)}`;
      t.equal(doc.items[0].quantity, 8, `${what}: drafted`);
      if (!own && !taxes) {
        // Without VAT on the draft, the bill's own is entered after.
        await doc.items[0].set('tax', VAT);
        await doc.sync();
      }
      await doc.submit();
      t.deepEqual(await x.now(), [220000, 0, 880000, 0], what);
    }
    for (const own of [false, true]) {
      const why = await said(async () => {
        await drafted(own, [{ line: 1, tax: 'VAT-8-IN' }]);
      });
      t.ok(/another VAT/.test(why), `at 8%: ${why}`);
    }
  });

test('close', closeAll);
