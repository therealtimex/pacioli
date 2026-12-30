/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 457: goods in a batch on the first line, with anything else on the
 * invoice, got no credit note; and with two batches of one item at one price,
 * a second note named the wrong one, so its goods didn't come back into stock.
 * Each note is compared with what was asked, by the agent's own tools.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Any } from './vatCompany287';
import { closeAll } from './vatCompany287';
import { day, goods } from './vatGoods287';

/** Of each on the invoice; `X`, `Y` and `V` are batches of one item. */
const GOODS = {
  X: { item: 'Lô hàng', batch: 'X', quantity: 2, rate: '100000' },
  Y: { item: 'Lô hàng', batch: 'Y', quantity: 3, rate: '100000' },
  V: { item: 'Lô hàng', batch: 'V', quantity: 4, rate: '100000' },
  Z: { item: 'Lô khác', batch: 'Z', quantity: 2, rate: '100000' },
  P: { item: 'Hàng thường', batch: null, quantity: 2, rate: '50000' },
} as const;
type Name = keyof typeof GOODS;
type Units = Partial<Record<Name, number>>;

/** `more`: what else is on a line of the invoice, its discount or tax. */
async function company(
  names: Name[],
  isSale: boolean,
  more: Partial<Record<Name, Any>> = {}
) {
  const g = (await goods('FIFO', 'tt133')) as Any;
  const { fyo, location } = g;
  const [STOCK, INVOICE] = isSale
    ? ['Shipment', 'SalesInvoice']
    : ['PurchaseReceipt', 'PurchaseInvoice'];
  await (
    await fyo.doc.getDoc('InventorySettings')
  ).setAndSync({ enableBatches: true });
  const isIn = new Set<string>();
  for (const { item, batch } of Object.values(GOODS)) {
    if (!isIn.has(item))
      await fyo.doc
        .getNewDoc('Item', {
          ...{ name: item, rate: 100000, for: 'Both', trackItem: true },
          ...{ hasBatch: !!batch, incomeAccount: g.acc('5111') },
        })
        .sync();
    isIn.add(item);
    if (batch) await fyo.doc.getNewDoc('Batch', { name: batch, item }).sync();
  }
  const lines = names.map((n) => ({ ...GOODS[n], location }));
  const post = async (type: string, name: string) => {
    const doc = await fyo.doc.getDoc(type, name, { skipDocumentCache: true });
    await doc.submit();
    return doc as Any;
  };
  if (isSale)
    await g.post(
      'PurchaseReceipt',
      { party: 'NCC', date: day('2026-11-01') },
      lines.map((l) => ({ ...l, quantity: 5, rate: 60000 }))
    );
  const items = lines.map(({ batch, ...l }) => ({
    ...l,
    ...(batch ? { batch } : {}),
  }));
  const moved = isSale
    ? (
        await g.write('create_draft_shipment', {
          ...{ party: 'KH', date: '2026-11-02', items },
        })
      ).name
    : (
        await g.receive(
          items.map((l) => ({ ...l, rate: Number(l.rate) })),
          '2026-11-02'
        )
      ).name;
  if (isSale) await post(STOCK, moved);
  const { name: invoice } = await g.write(
    isSale ? 'draft_invoice_from_shipment' : 'draft_invoice_from_receipt',
    {
      ...{ [isSale ? 'shipment' : 'receipt']: moved, date: '2026-11-03' },
    }
  );
  if (Object.keys(more).length) {
    const draft = (await fyo.doc.getDoc(INVOICE, invoice)) as Any;
    for (const [n, values] of Object.entries(more))
      for (const [field, value] of Object.entries(values))
        await draft.items[names.indexOf(n as Name)].set(field, value);
    await draft.sync();
  }
  await post(INVOICE, invoice);
  /**
   * These units go back, or all that is left: the note, then its goods.
   * `named`: a note from before, with that batch on it instead of its own.
   */
  const back = async (units: Units | null, named?: Name) => {
    const { name } = await g.write('create_draft_credit_note', {
      ...{ invoiceType: INVOICE, invoice, date: '2026-11-05' },
      returnReason: 'Trả lại',
      ...(units
        ? {
            lines: Object.entries(units).map(([n, quantity]) => ({
              ...{ line: names.indexOf(n as Name) + 1, quantity },
              item: GOODS[n as Name].item,
            })),
          }
        : {}),
    });
    if (named) {
      const draft = (await fyo.doc.getDoc(INVOICE, name)) as Any;
      for (const row of draft.items) await row.set('batch', named);
      await draft.sync();
    }
    const note = await post(INVOICE, name);
    if (named) return unitsOf(note);
    const { drafts } = await g.write('draft_stock_return_for_note', {
      ...{ invoiceType: INVOICE, note: name, date: '2026-11-05' },
    });
    for (const d of drafts) await post(STOCK, d.name);
    return unitsOf(note);
  };
  const stock = async () => {
    const out: Units = {};
    for (const n of names) {
      const { item, batch } = GOODS[n];
      const has = await fyo.db.getStockQuantity(
        ...[item, location, undefined, undefined, batch ?? undefined]
      );
      out[n] = Number(has ?? 0);
    }
    return out;
  };
  const own = async () => {
    const doc = await fyo.doc.getDoc(INVOICE, invoice);
    return unitsOf((await doc.getReturnDoc()) as Any);
  };
  const owed = async () => {
    const account = isSale ? '131' : '331';
    return Math.round((await g.balances(account))[account] ?? 0);
  };
  /** A draft that an earlier version made: `units`, but `named` as the batch. */
  const oldDraft = async (units: Units, named: Name) => {
    const [[n, quantity]] = Object.entries(units);
    const { name } = await g.write('create_draft_credit_note', {
      ...{ invoiceType: INVOICE, invoice, date: '2026-11-05' },
      returnReason: 'Trả lại',
      lines: [
        { line: names.indexOf(n as Name) + 1, item: 'Lô hàng', quantity },
      ],
    });
    const draft = (await fyo.doc.getDoc(INVOICE, name)) as Any;
    await draft.items[0].set('batch', named);
    await draft.sync();
    return () => g.write('discard_draft', { schemaName: INVOICE, name });
  };
  /** Of an item, without saying which line. */
  const ofItem = (item: string) =>
    g.write('create_draft_credit_note', {
      ...{ invoiceType: INVOICE, invoice, date: '2026-11-05' },
      ...{ returnReason: 'Trả lại', lines: [{ item, quantity: 1 }] },
    });
  return { back, stock, own, owed, oldDraft, ofItem };
}

/** The units on a note, by batch or item. */
function unitsOf(note: Any): Units {
  const out: Units = {};
  for (const { item, batch, quantity } of note.items) {
    const n = (batch ?? 'P') as Name;
    if (GOODS[n].item !== item) throw new Error(`${batch} of ${item}`);
    out[n] = (out[n] ?? 0) - quantity;
  }
  return out;
}

/** In this order on the invoice, and what goes back; at last, all the rest. */
const CASES: [string, Units[]][] = [
  // The first line's batch had said what was left of every line.
  ['X P', []],
  ['X P', [{ X: 1 }, { P: 1 }]],
  ['X Z', [{ Z: 1 }]],
  ['X P Y', [{ Y: 1 }, { X: 1, P: 1 }]],
  // Two batches at one price: the note took the first line's.
  ['X Y', []],
  ['X Y', [{ X: 1, Y: 1 }]],
  ['X Y', [{ X: 2 }, { Y: 3 }]],
  ['X Y', [{ X: 1 }]],
  ['X Y', [{ Y: 1 }]],
  ['X Y', [{ Y: 1 }, { Y: 1 }]],
  ['X Y', [{ Y: 3 }, { X: 2 }]],
  ['X Y', [{ X: 1 }, { Y: 1 }]],
  ['P X Y', [{ Y: 3 }]],
  ['P X Y', [{ Y: 3 }, { X: 1 }]],
  // Three batches and three notes, the last lines first.
  ['X Y V', [{ V: 3 }, { Y: 2 }]],
  ['P X Y V', [{ V: 4 }, { Y: 3 }]],
  // One batch alone.
  ['X', [{ X: 1 }]],
];

for (const isSale of [true, false])
  test(`457: ${
    isSale ? 'a sale' : 'a bill'
  } with goods in batches`, async (t) => {
    for (const [order, parts] of CASES) {
      const names = order.split(' ') as Name[];
      const c = await company(names, isSale);
      const what = `${order} back ${JSON.stringify(parts)}`;
      const before = await c.stock();
      const left: Units = {};
      for (const n of names) left[n] = GOODS[n].quantity;
      t.deepEqual(await c.own(), left, `${what}: its own return has all`);
      for (const units of parts) {
        t.deepEqual(
          await c.back(units),
          units,
          `${what}: ${JSON.stringify(units)} is on the note`
        );
        for (const [n, q] of Object.entries(units)) left[n as Name]! -= q;
      }
      for (const n of names) if (!left[n]) delete left[n];
      if (Object.keys(left).length)
        t.deepEqual(await c.back(null), left, `${what}: then all the rest`);
      const after = await c.stock();
      for (const n of names) {
        const all = GOODS[n].quantity * (isSale ? 1 : -1);
        t.equal(after[n], before[n]! + all, `${what}: ${n} is back`);
      }
      t.equal(await c.owed(), 0, `${what}: nothing is owed`);
      await closeAll();
    }
    t.end();
  });

for (const isSale of [true, false])
  test(`457: ${
    isSale ? 'a sale' : 'a bill'
  } with a note from before that names the wrong batch`, async (t) => {
    const c = await company(['X', 'Y'], isSale);
    t.deepEqual(await c.back({ Y: 3 }), { Y: 3 }, 'all of Y is back');
    t.deepEqual(await c.back({ X: 1 }, 'Y'), { Y: 1 }, 'one of X, as Y');
    t.deepEqual(await c.own(), { X: 1 }, 'it counts: one is left, not two');
    t.deepEqual(await c.back({ X: 1 }, 'Y'), { Y: 1 }, 'the last, as Y');
    t.equal(await c.owed(), 0, 'nothing is owed');
    for (const units of [{ X: 1 }, null]) {
      const refused = await c.back(units).then(
        () => 'made',
        (e: Error) => e.message
      );
      t.notEqual(refused, 'made', `nothing is left to give back: ${refused}`);
    }
    await closeAll();
    t.end();
  });

for (const isSale of [true, false])
  test(`457: ${
    isSale ? 'a sale' : 'a bill'
  }: which line is which batch, and an old draft`, async (t) => {
    const c = await company(['P', 'X', 'Y'], isSale);
    const why = await c.ofItem('Lô hàng').then(
      () => 'made',
      (e: Error) => e.message
    );
    t.ok(why.includes('on lines 2 (batch X), 3 (batch Y) of'), why);
    const before = await c.stock();
    const discard = await c.oldDraft({ Y: 1 }, 'X');
    await discard();
    t.deepEqual(await c.back({ Y: 1 }), { Y: 1 }, 'drafted again: its own');
    const after = await c.stock();
    t.equal(after.X, before.X, 'none of the other batch came back');
    t.equal(after.Y, before.Y! + (isSale ? 1 : -1), 'one of its own did');
    await closeAll();
    t.end();
  });

/** Two lines alike but for the batch and this. */
const APART = (isSale: boolean): [string, Partial<Record<Name, Any>>][] => [
  [
    'discount',
    { X: { itemDiscountPercent: 10 }, Y: { itemDiscountPercent: 20 } },
  ],
  [
    'tax',
    isSale
      ? { X: { tax: 'VAT-10-OUT' }, Y: { tax: 'VAT-5-OUT' } }
      : { X: { tax: 'VAT-10-IN' }, Y: { tax: 'VAT-5-IN' } },
  ],
];

for (const isSale of [true, false])
  for (const [what, more] of APART(isSale))
    test(`457: ${
      isSale ? 'a sale' : 'a bill'
    }: a line's own ${what} counts before its batch`, async (t) => {
      const c = await company(['X', 'Y'], isSale, more);
      // The notes only. From before, with the other line's batch on it:
      t.deepEqual(await c.back({ X: 1 }, 'Y'), { Y: 1 }, 'one of X, as Y');
      t.deepEqual(await c.own(), { X: 1, Y: 3 }, 'it was one of X');
      t.deepEqual(
        await c.back({ Y: 3 }, 'Y'),
        { Y: 3 },
        'all of Y can go back'
      );
      t.deepEqual(await c.back({ X: 1 }, 'X'), { X: 1 }, 'and the last of X');
      t.equal(await c.owed(), 0, 'nothing is owed');
      await closeAll();
      t.end();
    });
