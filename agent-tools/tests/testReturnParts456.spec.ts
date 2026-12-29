/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 456: a line sent back in parts leaves what binary fractions don't add
 * up to (0.3 - 0.2 - 0.1). No later return takes that for a unit: not when the
 * same goods are on another line, and not for goods in batches. Synthetic
 * (shared rule 9).
 */
import test from 'tape';
import type { Any } from './vatCompany287';
import { closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

type Line = {
  item: string;
  quantity: number;
  rate: number;
  batch?: string;
  itemDiscountPercent?: number;
};
type Way = 'agent' | 'document';

/** Without what binary fractions leave: 1.9 - 0.8 is 1.0999999999999999. */
const near = (n: number) => Math.round(n * 1e9) / 1e9;

async function company() {
  const g = (await goods('FIFO', 'tt133')) as Any;
  const { fyo } = g;
  for (const name of ['Dịch vụ A', 'Dịch vụ B'])
    await fyo.doc
      .getNewDoc('Item', {
        ...{ name, rate: 100000, for: 'Both', trackItem: false },
        ...{ itemType: 'Service', incomeAccount: g.acc('5111') },
        expenseAccount: g.acc('6422'),
      })
      .sync();
  const get = async (type: string, name: string) =>
    (await fyo.doc.getDoc(type, name, { skipDocumentCache: true })) as Any;
  const post = async (type: string, lines: Line[]) => {
    const isBill = type === 'PurchaseInvoice';
    const doc = fyo.doc.getNewDoc(type, {
      ...{ party: isBill ? 'NCC' : 'KH', date: day('2026-11-02') },
      account: g.acc(isBill ? '331' : '131'),
    });
    for (const l of lines)
      await doc.append('items', {
        ...l,
        tax: isBill ? VAT : 'VAT-10-OUT',
        account: g.acc(isBill ? '6422' : '5111'),
      });
    await doc.sync();
    await doc.submit();
    return String(doc.name);
  };
  /** `quantity` of line `line` goes back; the note, posted. */
  const back = async (
    type: string,
    name: string,
    way: Way,
    line: number,
    quantity: number
  ) => {
    let note: Any;
    if (way === 'agent') {
      const { items } = await get(type, name);
      const made = await g.write('create_draft_credit_note', {
        ...{ invoiceType: type, invoice: name, date: '2026-11-05' },
        returnReason: 'Trả lại',
        lines: [{ line, item: items[line - 1].item, quantity }],
      });
      note = await get(type, made.name);
    } else {
      // As the till makes one: the document's own return, less the rest.
      const source = await get(type, name);
      note = await source.getReturnDoc();
      const lines = ((await source.getReturnableByLine()) as number[]).flatMap(
        (left, i) => (left > 0 ? [i + 1] : [])
      );
      for (let i = lines.length - 1; i >= 0; i--)
        if (lines[i] === line) await note.items[i].set('quantity', -quantity);
        else await note.remove('items', i);
      await note.set({ returnReason: 'Trả lại', date: day('2026-11-05') });
      await note.sync();
    }
    await note.submit();
    return note;
  };
  const owed = async (account: string) =>
    Math.round((await g.balances(account))[account] ?? 0);
  return { g, get, post, back, owed };
}

test('456: the same goods on two lines, one of them back in parts', async (t) => {
  const SI = 'SalesInvoice';
  for (const last of ['document', 'agent'] as const) {
    const c = await company();
    const sale = await c.post(SI, [
      { item: 'Dịch vụ A', quantity: 0.3, rate: 436000 },
      { item: 'Dịch vụ A', quantity: 3.8, rate: 709000 },
      { item: 'Dịch vụ B', quantity: 1.9, rate: 250000 },
    ]);
    const parts: [Way, number, number][] = [
      ['document', 1, 0.2],
      ['document', 1, 0.1],
      ['document', 2, 3.8],
      ['agent', 3, 0.8],
      [last, 3, 1.1],
    ];
    for (const [way, line, quantity] of parts) {
      const note = await c.back(SI, sale, way, line, quantity);
      t.deepEqual(
        note.items.map((l: Any) => near(l.quantity)),
        [-quantity],
        `${last}: ${quantity} of line ${line} goes back, one line`
      );
    }
    t.equal(await c.owed('131'), 0, `${last}: nothing is owed in the end`);
    await closeAll();
  }
  t.end();
});

test('456: the rest of a line, after parts of the same goods', async (t) => {
  const PI = 'PurchaseInvoice';
  // Before: "gives back 114,167, but only 23,113 is left", or a debit note
  // with a positive amount. The discount is on the second line alone.
  for (const last of ['document', 'agent'] as const) {
    const c = await company();
    const lines = [
      { quantity: 0.03, rate: 436000 },
      { quantity: 0.25, rate: 348000, itemDiscountPercent: 5 },
      { quantity: 0.15, rate: 96000 },
    ].map((l) => ({ item: 'Dịch vụ A', ...l }));
    const bill = await c.post(PI, lines);
    const parts: [Way, number, number, number][] = [
      ['agent', 1, 0.01, 4796],
      ['agent', 2, 0.23, 83642],
      ['document', 1, 0.02, 9592],
      [last, 2, 0.02, 7273],
      ['agent', 3, 0.15, 15840],
    ];
    for (const [way, line, quantity, right] of parts) {
      const note = await c.back(PI, bill, way, line, quantity);
      t.ok(
        Math.abs(note.grandTotal.float + right) <= 1,
        `${last}: ${quantity} of line ${line} gives back ${right}`
      );
    }
    t.equal(await c.owed('331'), 0, `${last}: nothing is owed in the end`);
    await closeAll();
  }
  t.end();
});

test('456: the same goods at one price on three lines, back in parts', async (t) => {
  // What is left of the first line, 1.7e-17, is no unit for the next return.
  const SI = 'SalesInvoice';
  const c = await company();
  const sale = await c.post(
    SI,
    [0.15, 1.3, 0.11].map((quantity) => ({
      ...{ item: 'Dịch vụ A', quantity, rate: 436000 },
    }))
  );
  for (const quantity of [0.05, 0.38, 1, 0.02, null]) {
    const note = await (await c.get(SI, sale)).getReturnDoc();
    if (quantity !== null) {
      const at = note.items.findIndex((l: Any) => -l.quantity >= quantity);
      for (let i = note.items.length - 1; i >= 0; i--)
        if (i !== at) await note.remove('items', i);
      await note.items[0].set('quantity', -quantity);
    }
    await note.set({ returnReason: 'Trả lại', date: day('2026-11-05') });
    await note.sync();
    await note.submit();
    const right = (quantity ?? 0.11) * 436000 * 1.1;
    t.ok(
      Math.abs(note.grandTotal.float + right) <= 1,
      `${quantity ?? 'the rest'} gives back ${note.grandTotal.float}`
    );
  }
  t.equal(await c.owed('131'), 0, 'nothing is owed in the end');
  await closeAll();
  t.end();
});

test('456: goods in batches, one batch back in parts', async (t) => {
  const SI = 'SalesInvoice';
  const c = await company();
  const { fyo } = c.g;
  await (
    await fyo.doc.getDoc('InventorySettings')
  ).setAndSync({ enableBatches: true });
  await fyo.doc
    .getNewDoc('Item', {
      ...{ name: 'Lô hàng', rate: 100000, for: 'Both', trackItem: true },
      ...{ hasBatch: true, incomeAccount: c.g.acc('5111') },
    })
    .sync();
  for (const name of ['L1', 'L2'])
    await fyo.doc.getNewDoc('Batch', { name, item: 'Lô hàng' }).sync();
  const sale = await c.post(SI, [
    { item: 'Lô hàng', batch: 'L1', quantity: 0.8, rate: 100000 },
    { item: 'Lô hàng', batch: 'L2', quantity: 2, rate: 100000 },
  ]);
  for (const [line, quantity] of [
    [1, 0.1],
    [1, 0.7],
    [2, 1],
    [2, 1],
  ]) {
    const note = await c.back(SI, sale, 'agent', line, quantity);
    t.deepEqual(
      note.items.map((l: Any) => [l.batch, near(l.quantity)]),
      [[`L${line}`, -quantity]],
      `${quantity} of L${line} goes back, one line`
    );
  }
  t.equal(await c.owed('131'), 0, 'nothing is owed in the end');
  await closeAll();
  t.end();
});
