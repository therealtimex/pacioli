/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 330: where the rule applies and where a bill posts as any other; what
 * the note says on the draft, its request and its approval; and that the split
 * is the same before the bill posts, after it, and after a third entry.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import { gonePartsOf } from 'models/inventory/goneGoods';
import { receiptDiscountParts } from 'models/inventory/receiptDiscount';
import { yearMovePlans } from 'models/inventory/yearMove';
import { handleApprovalsRequest } from '../approverHttp';
import { keptVatNote } from '../keptVatNote';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { Goods, goods, METHODS, VAT } from './vatGoods287';

const fresh = async (g: Goods, schemaName: string, name: string) =>
  (await g.fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  })) as Any;
/** A sale with its invoice: it has to stay, and keeps its cost. */
async function invoiced(g: Goods, item: string, date: string, n: number) {
  const sale = await g.ship(item, date, n);
  const d = await draftInvoiceFromStockTransfer(g.fyo, {
    transferType: 'Shipment',
    transfer: sale.name!,
    date,
  });
  await (await fresh(g, 'SalesInvoice', d.name)).submit();
  return sale;
}
const cancel = async (g: Goods, bill: Doc) =>
  await (await fresh(g, 'PurchaseInvoice', bill.name!)).cancel();
/** The receipt's next bill, as a draft. */
async function draft(
  g: Goods,
  receipt: Doc,
  date: string,
  tax: string | null = VAT
) {
  const d = await draftInvoiceFromStockTransfer(g.fyo, {
    transferType: 'PurchaseReceipt',
    transfer: receipt.name!,
    date,
  });
  const bill = await fresh(g, 'PurchaseInvoice', d.name);
  for (const l of bill.items) await l.set('tax', tax);
  await bill.sync();
  return bill;
}
const split = async (g: Goods, name: string) =>
  (await receiptDiscountParts(await fresh(g, 'PurchaseInvoice', name))).map(
    (p) => [
      p.item,
      p.units,
      p.left,
      p.inStock.neg().float,
      p.sold.neg().float,
      p.outs?.map((x) => [x.out.referenceName, x.units, x.amount.float]),
    ]
  );
const again = async (g: Goods, r: Doc) =>
  await fresh(g, 'PurchaseReceipt', r.name!);

for (const m of METHODS) {
  test(`${m}: the same split as a draft, posted, and entered a third time`, async (t) => {
    const g = await goods(m, 'household');
    const [a, b] = [await g.item(), await g.item()];
    const r = await g.receive(
      [
        { item: a, quantity: 10, rate: 100000 },
        { item: b, quantity: 5, rate: 200000 },
      ],
      '2026-12-01'
    );
    const all = { [a]: {}, [b]: {} };
    const first = await g.billOf(r, '2026-12-08', all);
    const kept = await invoiced(g, a, '2026-12-10', 4);
    await cancel(g, first);
    const s = await g.ship(a, '2026-12-11', 3);
    const other = await g.ship(b, '2026-12-11', 2);
    const right = [
      [a, 10, 3, 50000, 50000, [[s.name, 3, 50000]]],
      [b, 5, 3, 60000, 40000, undefined],
    ];
    const d = await draft(g, r, '2026-12-08');
    t.deepEqual(await split(g, d.name), right, 'the draft');
    await d.submit();
    t.deepEqual(await split(g, d.name), right, 'posted');
    const gone = async () =>
      (await gonePartsOf(g.fyo, r.name!)).map((p) => [
        p.referenceName,
        p.out.referenceName,
        p.units,
        p.amount.float,
      ]);
    t.deepEqual(
      await gone(),
      [
        [d.name, s.name, 3, 50000],
        [d.name, other.name, 2, 40000],
      ],
      'by outflow'
    );
    await g.ship(a, '2026-12-20', 1);
    t.deepEqual(await split(g, d.name), right, 'after a later sale');
    await g.ties(t, 'posted');
    t.equal(kept.name === s.name, false);
  });

  test(`${m}: a third entry, after one that posted`, async (t) => {
    const g = await goods(m, 'household');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    const first = await g.billOf(r, '2026-12-08', { [a]: {} });
    await invoiced(g, a, '2026-12-10', 4);
    await cancel(g, first);
    const second = await g.billOf(await again(g, r), '2026-12-08', { [a]: {} });
    const as = await split(g, second.name!);
    t.deepEqual(as, [[a, 10, 6, 100000, 0, []]]);
    await cancel(g, second);
    const d = await draft(g, await again(g, r), '2026-12-08');
    t.deepEqual(await split(g, d.name), as, 'the draft');
    const note = await keptVatNote(d);
    t.deepEqual(note?.bills, [first.name], 'the bill the sale kept');
    await d.submit();
    t.deepEqual(await split(g, d.name), as, 'posted');
  });

  test(`${m}: nothing at another price, or after a discount`, async (t) => {
    for (const [first, rate] of [
      [{}, 95000],
      [{}, 105000],
      [{ itemDiscountPercent: 5 }, 95000],
      [{ itemDiscountPercent: 5 }, 100000],
    ] as [object, number][]) {
      const g = await goods(m, 'household');
      await (g.fyo.singles.AccountingSettings as Doc).setAndSync(
        'enableDiscounting',
        true
      );
      const a = await g.item();
      const r = await g.receive(
        [{ item: a, quantity: 10, rate: 100000 }],
        '2026-12-01'
      );
      const bill = await g.billOf(r, '2026-12-08', { [a]: { ...first } });
      await invoiced(g, a, '2026-12-10', 4);
      await cancel(g, bill);
      const d = await draft(g, await again(g, r), '2026-12-08');
      await d.items[0].set('rate', g.fyo.pesa(rate));
      await d.sync();
      t.equal(await keptVatNote(d), null, JSON.stringify([first, rate]));
      await d.items[0].set('rate', g.fyo.pesa(100000));
      await d.sync();
      const note = await keptVatNote(d);
      t.equal(Boolean(note), !('itemDiscountPercent' in first), 'at the price');
    }
  });

  test(`${m}: by year, a part is the outflow's own`, async (t) => {
    for (const [tax, sale, between, moved] of [
      [VAT, '2027-01-05', 0, []],
      [VAT, '2026-12-20', 3, [50000]],
      ['VAT-8-IN', '2027-01-05', 0, [-8000]],
      // Nothing in all: 40,000 off the kept sale and on those of next year.
      [null, '2026-12-20', 6, [40000]],
    ] as const) {
      const g = await goods(m, 'household');
      const a = await g.item();
      const r = await g.receive(
        [{ item: a, quantity: 10, rate: 100000 }],
        '2026-12-01'
      );
      const first = await g.billOf(r, '2026-12-14', { [a]: {} });
      await invoiced(g, a, sale, 4);
      await cancel(g, first);
      if (between) await g.ship(a, '2027-01-10', between);
      await g.billOf(await again(g, r), '2026-12-14', { [a]: { tax } });
      t.deepEqual(
        (await yearMovePlans(g.fyo)).map((p) => p.amount.float),
        moved,
        `${tax}, sold ${sale}`
      );
    }
  });

  test(`${m}: as any other bill where it can't be told, and it says so`, async (t) => {
    const today = (item: string) => [[item, 10, 6, 60000, 40000, undefined]];
    for (const what of ['another receipt', 'moved goods', 'made goods']) {
      const g = await goods(m, 'household');
      const a = await g.item();
      const lines = [{ item: a, quantity: 10, rate: 100000 }];
      const r = await g.receive(lines, '2026-12-01');
      if (what === 'another receipt') await g.receive(lines, '2026-12-02');
      const first = await g.billOf(r, '2026-12-08', { [a]: {} });
      const sale = await invoiced(g, a, '2026-12-10', 4);
      await cancel(g, first);
      if (what === 'moved goods') await g.move(a, '2026-12-11', 2);
      if (what === 'made goods')
        await g.post(
          'StockMovement',
          { movementType: 'Manufacture', date: new Date('2026-12-11T00:00') },
          [
            { item: a, fromLocation: g.location, quantity: 2, rate: 100000 },
            {
              item: await g.item(),
              toLocation: g.location,
              quantity: 1,
              rate: 200000,
            },
          ]
        );
      const d = await draft(g, await again(g, r), '2026-12-08');
      const note = await keptVatNote(d);
      t.deepEqual(
        [note?.amount, note?.unknown, note?.documents.map((x) => x.name)],
        [null, true, [sale.name]],
        what
      );
      const now = await split(g, d.name);
      t.ok(
        now.every((x) => x[5] === undefined),
        `${what}: posted as before`
      );
      if (what === 'another receipt') t.deepEqual(now, today(a));
      await d.submit();
      t.deepEqual(await split(g, d.name), now, `${what}: read as it posted`);
    }
  });

  test(`${m}: no note, and nothing else posted, without a kept sale`, async (t) => {
    const g = await goods(m, 'household');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    const first = await g.billOf(r, '2026-12-08', { [a]: {} });
    await cancel(g, first);
    await g.ship(a, '2026-12-10', 4);
    const d = await draft(g, await again(g, r), '2026-12-08');
    t.equal(await keptVatNote(d), null);
    t.deepEqual(await split(g, d.name), [[a, 10, 6, 60000, 40000, undefined]]);
  });
}

/** A bill beside another of the receipt: only Frappe Books makes one. */
async function beside(
  g: Goods,
  receipt: Doc,
  tax: string | null,
  quantity: number
): Promise<Doc> {
  const bill = (await (await again(g, receipt)).getInvoice()) as Doc;
  await bill.set('date', new Date('2026-12-08T00:00'));
  const [line] = bill.items as Doc[];
  await line.set('quantity', quantity);
  await line.set('rate', g.fyo.pesa(100000));
  await line.set('tax', tax);
  await bill.sync();
  return bill;
}
/** One company each: what stands in the way, then the bill's next draft. */
const LINE = (item: string, quantity = 10, rate = 100000) => ({
  item,
  quantity,
  rate,
});
const OTHERS: [
  string,
  /** `unknown`: said without an amount; null: no note at all. */
  'unknown' | null,
  (
    g: Goods,
    a: string
  ) => Promise<{ receipt: Doc; rest?: number; bills?: number }>
][] = [
  [
    'two cancelled bills that sales kept',
    'unknown',
    async (g, a) => {
      const r = await g.receive([LINE(a)], '2026-12-01');
      for (const date of ['2026-12-09', '2026-12-10']) {
        const bill = await g.billOf(await again(g, r), '2026-12-08', {
          [a]: {},
        });
        await invoiced(g, a, date, 2);
        await cancel(g, bill);
      }
      return { receipt: r };
    },
  ],
  [
    'another bill of it stands, without VAT',
    'unknown',
    async (g, a) => {
      const r = await g.receive([LINE(a)], '2026-12-01');
      await g.billOf(r, '2026-12-08', { [a]: { quantity: 5, tax: null } });
      const bill = await beside(g, r, VAT, 5);
      await bill.submit();
      await invoiced(g, a, '2026-12-10', 4);
      await cancel(g, bill);
      return { receipt: r, rest: 5 };
    },
  ],
  [
    'another bill, entered since, found it',
    null,
    async (g, a) => {
      const r = await g.receive([LINE(a)], '2026-12-01');
      const bill = await g.billOf(r, '2026-12-08', { [a]: {} });
      await invoiced(g, a, '2026-12-10', 4);
      await cancel(g, bill);
      await g.billOf(await again(g, r), '2026-12-08', { [a]: { quantity: 5 } });
      return { receipt: r, rest: 5 };
    },
  ],
  [
    'a sale dated before the bill took none of its VAT',
    null,
    async (g, a) => {
      const r = await g.receive([LINE(a)], '2026-12-01');
      await g.receive([LINE(a)], '2026-12-02');
      const bill = await g.billOf(r, '2026-12-08', { [a]: {} });
      await invoiced(g, a, '2026-12-05', 4);
      await cancel(g, bill);
      return { receipt: r };
    },
  ],
  [
    'goods the bill put no VAT on',
    null,
    async (g, a) => {
      const b = await g.item();
      const r = await g.receive([LINE(b), LINE(a)], '2026-12-01');
      await g.receive([LINE(a)], '2026-12-02');
      const bill = await g.billOf(r, '2026-12-08', {
        [b]: {},
        [a]: { tax: null },
      });
      await invoiced(g, a, '2026-12-10', 4);
      await cancel(g, bill);
      return { receipt: r };
    },
  ],
  [
    'two lines at two prices',
    'unknown',
    async (g, a) => {
      const r = await g.receive([LINE(a, 5), LINE(a, 5, 120000)], '2026-12-01');
      const bill = await g.billOf(r, '2026-12-08', { [a]: {} });
      await invoiced(g, a, '2026-12-10', 4);
      await cancel(g, bill);
      return { receipt: r };
    },
  ],
  [
    'goods moved before the first bill, then a bill for 5',
    'unknown',
    async (g, a) => {
      const r = await g.receive([LINE(a)], '2026-12-01');
      await g.move(a, '2026-12-02', 2);
      const bill = await g.billOf(r, '2026-12-08', { [a]: {} });
      await invoiced(g, a, '2026-12-10', 4);
      await cancel(g, bill);
      return { receipt: r, bills: 5 };
    },
  ],
  [
    'goods sent back to the supplier',
    'unknown',
    async (g, a) => {
      const r = await g.receive([LINE(a)], '2026-12-01');
      const bill = await g.billOf(r, '2026-12-08', { [a]: {} });
      await invoiced(g, a, '2026-12-10', 4);
      await cancel(g, bill);
      await g.sendBack(await again(g, r), a, '2026-12-11', 2);
      return { receipt: r };
    },
  ],
  [
    'other goods came and went after the kept sale',
    'unknown',
    async (g, a) => {
      const r = await g.receive([LINE(a)], '2026-12-01');
      const bill = await g.billOf(r, '2026-12-08', { [a]: {} });
      await invoiced(g, a, '2026-12-10', 4);
      await cancel(g, bill);
      await g.ship(a, '2026-12-11', 6);
      await g.receive([LINE(a, 2)], '2026-12-12');
      await g.ship(a, '2026-12-13', 2);
      return { receipt: r };
    },
  ],
  [
    'other goods, gone by its day but entered after the kept sale',
    'unknown',
    async (g, a) => {
      const r = await g.receive([LINE(a)], '2026-12-01');
      const bill = await g.billOf(r, '2026-12-08', { [a]: {} });
      await invoiced(g, a, '2026-12-10', 4);
      await cancel(g, bill);
      await g.receive([LINE(a, 2)], '2026-11-20');
      await g.ship(a, '2026-11-25', 2);
      return { receipt: r };
    },
  ],
  [
    'other goods, gone when it was entered but dated after the kept sale',
    'unknown',
    async (g, a) => {
      await g.receive([LINE(a, 2)], '2026-12-20');
      await g.ship(a, '2026-12-25', 2);
      const r = await g.receive([LINE(a)], '2026-12-01');
      const bill = await g.billOf(r, '2026-12-08', { [a]: {} });
      await invoiced(g, a, '2026-12-10', 4);
      await cancel(g, bill);
      return { receipt: r };
    },
  ],
];
for (const m of METHODS)
  test(`${m}: what else stands in the way`, async (t) => {
    for (const [what, said, books] of OTHERS) {
      const g = await goods(m, 'household');
      const a = await g.item();
      const { receipt, rest, bills } = await books(g, a);
      const d = rest
        ? await beside(g, receipt, VAT, rest)
        : await draft(g, await again(g, receipt), '2026-12-08');
      if (bills) {
        await d.items[0].set('quantity', bills);
        await d.items[0].set('rate', g.fyo.pesa(100000));
        await d.sync();
      }
      const note = await keptVatNote(d);
      t.deepEqual(
        note && [note.amount, note.unknown],
        said && [null, true],
        `${what}: ${said ?? 'no note'}`
      );
      await d.submit();
      t.ok(
        (await split(g, d.name!)).every((x) => x[5] === undefined),
        `${what}: posted as before`
      );
      t.ok((await g.tie()).ties, `${what}: it ties`);
    }
  });

for (const m of METHODS)
  test(`${m}: billed beyond what came in: as before, and it says so`, async (t) => {
    const g = await goods(m, 'household');
    const a = await g.item();
    const r = await g.receive([LINE(a)], '2026-12-01');
    const first = await g.billOf(r, '2026-12-08', { [a]: {} });
    await invoiced(g, a, '2026-12-10', 4);
    await cancel(g, first);
    const d = await draft(g, await again(g, r), '2026-12-08');
    await d.items[0].set('quantity', 12);
    await d.items[0].set('rate', g.fyo.pesa(100000));
    await d.sync();
    const note = await keptVatNote(d);
    t.deepEqual([note?.amount, note?.unknown], [null, true]);
    t.ok((await split(g, d.name)).every((x) => x[5] === undefined));
  });

for (const m of METHODS)
  test(`${m}: a bill that an older version posted is read as it posted`, async (t) => {
    const g = await goods(m, 'household');
    const a = await g.item();
    const r = await g.receive([LINE(a)], '2026-12-01');
    const first = await g.billOf(r, '2026-12-08', { [a]: {} });
    await invoiced(g, a, '2026-12-10', 4);
    await cancel(g, first);
    // It didn't look for a cancelled bill's VAT.
    const seen = async (vatPostedTo: string | null) =>
      await g.fyo.db.update('PurchaseInvoice', {
        name: first.name!,
        vatPostedTo,
      });
    await seen(null);
    const old = await g.billOf(await again(g, r), '2026-12-08', { [a]: {} });
    await seen('Cost');
    t.deepEqual(await split(g, old.name!), [
      [a, 10, 6, 60000, 40000, undefined],
    ]);
    t.deepEqual(
      (await gonePartsOf(g.fyo, r.name!)).map((p) => [p.units, p.amount.float]),
      [[4, 40000]]
    );
  });

for (const m of METHODS)
  test(`${m}: no sale is cancelled under a bill that put it right`, async (t) => {
    for (const tax of [VAT, null])
      for (const which of ['kept', 'between'] as const) {
        const g = await goods(m, 'household');
        const a = await g.item();
        const r = await g.receive([LINE(a, 9)], '2026-12-01');
        const first = await g.billOf(r, '2026-12-03', { [a]: {} });
        const kept = await invoiced(g, a, '2026-12-05', 3);
        await cancel(g, first);
        const between = await g.ship(a, '2026-12-06', 2);
        const bill = await g.billOf(await again(g, r), '2026-12-03', {
          [a]: { tax },
        });
        if (which === 'kept') {
          const [i] = (await g.fyo.db.getAllRaw('SalesInvoice', {
            fields: ['name'],
          })) as Any[];
          await (await fresh(g, 'SalesInvoice', i.name)).cancel();
        }
        const name = (which === 'kept' ? kept : between).name!;
        const what = `${tax ?? 'no VAT'}, ${which}`;
        const books = async () =>
          (await g.worth(a)) as unknown as Record<string, unknown>;
        const before = JSON.stringify(await books());
        try {
          await (await fresh(g, 'Shipment', name)).cancel();
          t.fail(`${what}: cancelled`);
        } catch (e) {
          const { message } = e as Error;
          t.ok(
            message.startsWith(
              `${name} can't be cancelled while ${bill.name!} stands: ${
                tax
                  ? "the VAT on it is part of the goods' cost"
                  : `${bill.name!} also corrected a cancelled bill's VAT in the goods' cost, and that correction was put where ${name} says the goods went.`
              }`
            ),
            `${what}: ${message}`
          );
        }
        t.equal(JSON.stringify(await books()), before, `${what}: no change`);
        // The way out: the bill first.
        await cancel(g, bill);
        await (await fresh(g, 'Shipment', name)).cancel();
        t.ok((await g.tie()).ties, `${what}: it ties`);
      }
  });

test('a sale under a bill with VAT and one that corrected it: both are named', async (t) => {
  const g = await goods('FIFO', 'household');
  const [a, b] = [await g.item(), await g.item()];
  const r = await g.receive([LINE(a)], '2026-12-01');
  const other = await g.receive([LINE(b)], '2026-12-01');
  const first = await g.billOf(r, '2026-12-03', { [a]: {} });
  await invoiced(g, a, '2026-12-05', 4);
  await cancel(g, first);
  const sale = await g.post(
    'Shipment',
    { party: 'KH', date: new Date('2026-12-06T00:00') },
    [a, b].map((item) => ({
      item,
      location: g.location,
      quantity: 2,
      rate: 150000,
    }))
  );
  await g.billOf(await again(g, r), '2026-12-03', { [a]: { tax: null } });
  await g.billOf(other, '2026-12-03', { [b]: {} });
  try {
    await (await fresh(g, 'Shipment', sale.name!)).cancel();
    t.fail('cancelled');
  } catch (e) {
    const { message } = e as Error;
    t.ok(
      message.includes(
        "stand: the VAT and correction of a cancelled bill's VAT on them changed the goods' cost, and it was put where"
      ),
      message
    );
  }
});

test('the note: on the draft, its request and its approval', async (t) => {
  const g = await goods('FIFO', 'household');
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  const first = await g.billOf(r, '2026-12-08', { [a]: {} });
  const sale = await invoiced(g, a, '2026-12-10', 4);
  await cancel(g, first);
  const d = await g.write('draft_invoice_from_receipt', {
    receipt: r.name,
    date: '2026-12-08',
    lineTaxes: [{ line: 1, tax: VAT }],
  });
  const { keptVat } = d;
  t.deepEqual(
    { ...keptVat, amount: Number(keptVat.amount), words: undefined },
    {
      bills: [first.name],
      documents: [{ schemaName: 'Shipment', name: sale.name }],
      amount: 40000,
      unknown: false,
      words: undefined,
    }
  );
  t.equal(
    keptVat.words.en,
    `Bill ${first.name!} was cancelled, but ${sale.name!} kept its VAT in their cost. That left the goods in stock 40,000 đồng too low. This bill puts that amount back on them, not in the cost of sales again.`
  );
  for (const lang of ['en', 'vi', 'pl'])
    t.notOk(/[{}]/.test(keptVat.words[lang]), `${lang}: filled`);
  const asked = await g.write('request_approval', {
    schemaName: 'PurchaseInvoice',
    name: d.name,
  });
  const page = (
    (await handleApprovalsRequest(
      {
        method: 'GET',
        id: (asked.approval ?? asked).id,
        headers: { authorization: `Bearer ${TOKEN}` },
        query: { items: '1', snapshots: '1' },
      } as Any,
      { getFyo: () => g.fyo }
    )) as Any
  ).payload.approval;
  t.deepEqual((asked.approval ?? asked).keptVat, keptVat, 'the request');
  t.deepEqual(page.keptVat, keptVat, 'its page');
  t.notOk(
    JSON.stringify(page.snapshot).includes('keptVat'),
    'not in what is signed'
  );
});

for (const m of METHODS)
  test(`${m}: a sale dated before a bill for some of the goods: said once, without a figure`, async (t) => {
    const g = await goods(m, 'household');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    const first = await g.billOf(r, '2026-12-08', { [a]: {} });
    await invoiced(g, a, '2026-12-10', 4);
    await cancel(g, first);
    const second = await g.billOf(await again(g, r), '2026-12-08', {
      [a]: { quantity: 5 },
    });
    const late = await g.write('create_draft_shipment', {
      party: 'KH',
      date: '2026-12-05',
      items: [{ item: a, location: g.location, quantity: 3, rate: '150000' }],
    });
    t.deepEqual(
      (late.beforeItsBill ?? []).map((b: Any) => [b.bill, b.amount]),
      [[second.name, null]]
    );
  });

test('less VAT than the cancelled bill: it says the cost of sales goes down', async (t) => {
  for (const [name, tax, used, less] of [
    ['8% for 10%', 'VAT-8-IN', 0, '8,000'],
    ['the same VAT', VAT, 0, null],
    ['goods used in between', 'VAT-8-IN', 1, null],
    ['goods used in between, no VAT', null, 1, null],
  ] as const) {
    const g = await goods('FIFO', 'household');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    const first = await g.billOf(r, '2026-12-08', { [a]: {} });
    await invoiced(g, a, '2026-12-10', 4);
    await cancel(g, first);
    if (used) await g.issue(a, '2026-12-11', used);
    const d = await draft(g, await again(g, r), '2026-12-08', tax);
    const words = (await keptVatNote(d))!.words;
    t.equal(
      /takes (.*?) đồng off the cost of sales/.exec(words.en)?.[1] ?? null,
      less,
      name
    );
    for (const lang of ['en', 'vi', 'pl'] as const)
      t.notOk(/[{}]/.test(words[lang]), `${name}, ${lang}: filled`);
  }
});

test('close', closeAll);
