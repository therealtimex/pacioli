/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * What an agent couldn't read: which invoice a shipment or goods receipt
 * belongs to (issue 472), and an item's own price (issue 471). Made-up
 * companies.
 */
import test from 'tape';
import { stockLinksOf } from '../stockLinkView';
import { company, day, nameOf, SIDES } from './credited472';
import { closeAll } from './vatCompany287';

type Any = any;

for (const side of ['sale', 'bill'] as const) {
  const { invoice: invoiceType, transfer } = SIDES[side];
  test(`issue 472: the stock ledger names the invoice, a ${side}`, async (t) => {
    const c = await company(side);
    const rows = async () =>
      (await c.c.read('get_stock_ledger', { toDate: '2026-08-31' }))
        .entries as Any[];
    const of = async (name: string) =>
      (await rows()).find((r) => r.referenceName === name);
    const invoice = (name: string, status = 'Posted') => ({
      ...{ schemaName: invoiceType, name, status },
    });

    const i = await c.invoice(10);
    const sent = await c.move({ invoice: i }, 4);
    t.deepEqual((await of(sent)).invoices, [invoice(i)], 'made from it');

    const draft = await c.goodsFirst(5);
    const first = (await rows()).find((r) =>
      r.invoices?.some((x: Any) => x.name === draft)
    );
    t.deepEqual(first.invoices, [invoice(draft, 'Draft')], 'the other way');
    await c.c.post(invoiceType, draft);
    t.deepEqual((await of(first.referenceName)).invoices, [invoice(draft)]);

    // Cancelled and invoiced again: both, each with its status.
    await c.cancel(draft);
    const isSale = side === 'sale';
    const again = nameOf(
      await c.c.write(
        isSale ? 'draft_invoice_from_shipment' : 'draft_invoice_from_receipt',
        {
          [isSale ? 'shipment' : 'receipt']: first.referenceName,
          date: day(4),
        }
      )
    );
    t.deepEqual((await of(first.referenceName)).invoices, [
      invoice(draft, 'Cancelled'),
      invoice(again, 'Draft'),
    ]);

    const o = await c.order(3);
    const loose = await c.move({ order: o }, 5);
    t.deepEqual((await of(loose)).invoices, [], 'none is an empty list');

    const n = await c.note(i, 4);
    await c.back(n);
    const back = (await rows()).find((r) => r.returnAgainst);
    t.deepEqual(back.returnAgainst, { schemaName: transfer, name: sent });
    t.deepEqual(back.note, { schemaName: invoiceType, name: n });
    t.notOk('invoices' in back, 'a return names what it returns');

    // The page of each says the same.
    for (const r of await rows()) {
      const doc = await c.c.doc(r.referenceType, r.referenceName);
      if (doc.returnAgainst) continue;
      const links = (await stockLinksOf(c.c.fyo, doc)) as Any;
      t.deepEqual(
        r.invoices.map((x: Any) => x.name),
        links.madeFrom
          ? [links.madeFrom.name]
          : (links.invoices ?? []).map((x: Any) => x.name),
        `${r.referenceName as string}: as its page`
      );
    }
    t.end();
  });
}

test('issue 472: other documents have none of these', async (t) => {
  const c = await company('sale');
  const made = await c.c.write('create_draft_stock_movement', {
    ...{ movementType: 'MaterialReceipt', date: day(4) },
    items: [
      { item: 'Hàng', quantity: 2, rate: '10000', toLocation: c.c.location },
    ],
  });
  await c.c.post('StockMovement', nameOf(made));
  const { entries } = await c.c.read('get_stock_ledger', {
    ...{ fromDate: day(4), toDate: day(4) },
  });
  t.equal(entries.length, 1);
  for (const key of ['invoices', 'returnAgainst', 'note'])
    t.notOk(key in entries[0], key);
  t.end();
});

test('issue 471: every item with its own price, as stored', async (t) => {
  const { c } = await company('sale');
  const list = (input: Any = {}) => c.read('list_items', input);
  const all = await list();
  t.equal(all.count, 2);
  t.notOk('more' in all || 'after' in all, 'one page');
  t.deepEqual(
    all.items.map((x: Any) => [x.name, x.itemType, x.trackItem, x.rate]),
    [
      ['Dịch vụ', 'Service', false, null],
      ['Hàng', 'Product', true, null],
    ],
    'a service, and an item never stocked'
  );
  for (const rate of ['1.234', '500.00', '1500000.00']) {
    // Three digits after the dot are asked about (issue 471); four aren't.
    const sent = rate === '1.234' ? '1.2340' : rate;
    await c.write('update_item', { name: 'Dịch vụ', rate: sent });
    const [one] = (await list({ item: 'Dịch vụ' })).items;
    t.equal(one.rate, rate, `${rate}: as it was entered`);
    t.ok(one.modified, 'with when any field changed');
  }

  for (const [name, use] of [
    ['A', 'Sales'],
    ['B', 'Purchases'],
    ['C', 'Both'],
  ])
    await c.write('create_item', {
      ...{ name, for: use, itemType: 'Service', rate: '2.50', tax: null },
      incomeAccount: c.acc('5113'),
      expenseAccount: c.acc('6422'),
    });
  const sales = await list({ for: 'Sales' });
  t.deepEqual([sales.count, sales.items[0].name], [1, 'A']);
  t.equal(sales.items[0].for, 'Sales');

  const seen: string[] = [];
  let after: string | undefined;
  for (let page = 0; page < 9; page++) {
    const p = await list({ limit: 2, ...(after ? { after } : {}) });
    t.equal(p.count, 5, 'the count is of all');
    seen.push(...p.items.map((x: Any) => x.name));
    after = p.after;
    if (!after) break;
  }
  t.deepEqual(seen, ['A', 'B', 'C', 'Dịch vụ', 'Hàng'], 'each once');
  t.deepEqual((await list({ item: 'X' })).items, [], 'an unknown one');
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.pass('closed');
  t.end();
});
