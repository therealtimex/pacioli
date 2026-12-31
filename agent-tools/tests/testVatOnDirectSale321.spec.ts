/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call */
/**
 * Issue 321 (task dm1): a sale with VAT in a company that pays VAT as a
 * percentage of revenue. The draft, its approval and its batch say so, with
 * the steps; nothing is refused and what is posted and signed stays. Each
 * step is followed here.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import fs from 'fs';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import path from 'path';
import test from 'tape';
import { decideApproval } from '../approvals';
import { listAgentToolsManifest } from '../registry';
import { serializeInvoice } from '../helpers';
import { priceSale } from '../till/tillWrites';
import {
  Any,
  closeAll,
  Company,
  group,
  make,
  status,
  TOKEN,
} from './vatCompany287';

const SI = 'SalesInvoice';
const S = { item: 'Dịch vụ', quantity: 1, rate: '1000000', tax: 'VAT-10-OUT' };
const direct = (effectiveFrom = '2026-01-01') => ({
  vatMethod: { method: 'direct', effectiveFrom },
});
const sale = (c: Company, more: Any = {}) =>
  c.write('create_draft_sales_invoice', {
    party: 'KH',
    date: '2026-08-05',
    items: [S],
    ...more,
  });
/** The draft as every tool's answer has it. */
const shown = async (c: Company, name: string) =>
  (await serializeInvoice(c.fyo, await c.doc(SI, name))) as Any;
const refused = async (run: () => Promise<Any>) => {
  try {
    await run();
    return null;
  } catch (e) {
    return e as Any;
  }
};
const cup = (c: Company, more: Any = {}) =>
  c.write('create_item', {
    name: 'Cốc',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: c.acc('5113'),
    expenseAccount: c.acc('6422'),
    tax: 'VAT-10-OUT',
    rate: '1000000',
    ...more,
  });

test('#321: every company that pays VAT on revenue is told, by what it is', async (t) => {
  const rows: [string, Any, string, number | null, string][] = [
    ['tt133', direct(), 'direct', null, 'on the direct VAT method'],
    ['micro', group(1), 'micro', 1, "In this company's tax group"],
    ['micro', group(2), 'micro', 2, "In this company's tax group"],
    [
      'household',
      status('revenuePercent'),
      'household',
      null,
      'The owner pays',
    ],
    ['landlord', undefined, 'landlord', null, 'The owner pays'],
  ];
  for (const [type, settings, who, g, words] of rows) {
    const c = await make(type, settings);
    const d = await sale(c);
    const n = d.vatOnDirectSale;
    t.ok(n, `${type}: said`);
    t.deepEqual([n?.who, n?.group, n?.amount], [who, g, '100000.00']);
    t.ok(n?.message.includes(words), n?.message);
    t.ok(n?.message.includes('100000.00 as VAT owed (33311)'));
    const kept = await c.doc(SI, d.name);
    t.equal((kept.grandTotal as Any).float, 1100000, 'the draft is as asked');
  }
  t.end();
});

test('#321: nobody else, and no other sale', async (t) => {
  for (const [what, type, settings] of [
    [
      'deduction',
      'tt133',
      { vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' } },
    ],
    ['no method saved', 'tt133', undefined],
    ['tax group 3', 'micro', group(3)],
    ['no tax group', 'micro', undefined],
  ] as [string, string, Any][])
    t.notOk((await sale(await make(type, settings))).vatOnDirectSale, what);

  const c = await make('tt133', direct('2026-08-01'));
  for (const tax of [null, 'VAT-0-OUT', 'VAT-KCT-OUT', 'VAT-KKKNT-OUT'])
    t.notOk(
      (await sale(c, { items: [{ ...S, tax }] })).vatOnDirectSale,
      String(tax)
    );
  const before = await sale(c, { date: '2026-07-31' });
  t.notOk(before.vatOnDirectSale, 'before the method');
  t.ok(
    (await sale(c, { date: '2026-08-01' })).vatOnDirectSale,
    'its first day'
  );
  await c.post(SI, before.name);
  const note = await c.write('create_draft_credit_note', {
    invoiceType: SI,
    invoice: before.name,
    date: '2026-08-20',
    returnReason: 'Trả lại',
  });
  t.notOk(note.vatOnDirectSale, 'a credit note follows its sale');
  const posted = await sale(c);
  await c.post(SI, posted.name);
  t.notOk(
    (await shown(c, posted.name)).vatOnDirectSale,
    'posted: the list has it'
  );
  t.end();
});

test('#321: the day the goods left decides, and each line by its own', async (t) => {
  const c = await make('tt133', direct('2026-08-01'));
  await c
    .write('create_draft_stock_movement', {
      movementType: 'MaterialReceipt',
      date: '2026-07-01',
      items: [
        { item: 'Hàng', quantity: 10, rate: '500000', toLocation: c.location },
      ],
    })
    .then(
      (m: Any) => c.post('StockMovement', m.name),
      (e: Any) => t.fail(`${String(e.message)} ${JSON.stringify(e.details)}`)
    );
  const ship = async (date: string) => {
    const o = await c.write('create_draft_sales_order', {
      party: 'KH',
      date: '2026-07-15',
      items: [{ ...S, item: 'Hàng' }],
    });
    const order = String(o.draft?.name ?? o.name);
    await c.write('confirm_order', { order });
    const s = await c.write('draft_shipment_from_order', { order, date });
    const name = String(s.draft?.name ?? s.name);
    await c.post('Shipment', name);
    return { order, name };
  };
  const early = await ship('2026-07-30');
  const late = await ship('2026-08-02');
  const from = (shipment: string, more: Any = {}) =>
    c.write('draft_invoice_from_shipment', {
      shipment,
      date: '2026-08-05',
      ...more,
    });
  const other = await refused(() =>
    from(late.name, { deliveredOn: '2026-07-30' })
  );
  t.ok(
    String(other?.details?.issues?.[0]?.message).includes(
      'posted shipment dated 2026-08-02'
    ),
    'a stated day never beats a posted shipment'
  );
  const kept = await from(early.name);
  t.notOk(JSON.stringify(kept).includes('vatOnDirectSale'), 'left before it');
  t.ok(
    kept.deliveredOnReturn?.includes('period of delivery (2026-07-30)'),
    'the shipment says the day: the return is said without a stated one'
  );
  const said = await from(late.name);
  t.ok(JSON.stringify(said).includes('"vatOnDirectSale"'), 'left after it');
  t.equal(said.vatOnDirectSale.since, null, 'the day is known: not asked');
  t.notOk(said.deliveredOnReturn, 'its VAT isn’t owed that way');

  // Part of an order left before the change, and a unit after it that no
  // shipment shows: refused, and no number is offered that is refused again.
  const o = await c.write('create_draft_sales_order', {
    party: 'KH',
    date: '2026-07-15',
    items: [{ ...S, item: 'Hàng', quantity: 3 }],
  });
  const order = String(o.draft?.name ?? o.name);
  await c.write('confirm_order', { order });
  const { orderItem } = (
    (await c.fyo.db.getAllRaw('SalesOrderItem', {
      fields: ['name'],
      filters: { parent: order },
    })) as Any[]
  ).map((r) => ({ orderItem: r.name }))[0];
  const s = await c.write('draft_shipment_from_order', {
    order,
    date: '2026-07-30',
    lines: [{ orderItem, quantity: 1 }],
  });
  await c.post('Shipment', String(s.draft?.name ?? s.name));
  const e = await refused(() =>
    c.write('draft_invoice_from_order', {
      order,
      date: '2026-08-05',
      deliveredOn: '2026-08-01',
      lines: [{ orderItem, quantity: 1 }],
    })
  );
  const message = String(e?.details?.issues?.[0]?.message);
  t.ok(message.includes('Leave deliveredOn out'), message);
  t.notOk(message.includes('Give this draft'), 'no number of units');
  t.end();
});

const DAY = '(Đã giao, hoàn thành ngày ';
/** What each line's description says of the day. */
const daysOf = async (c: Company, name: string) =>
  (((await c.doc(SI, name)) as Any).items as Any[]).map(
    (r) => String(r.description ?? '').split(DAY).length - 1
  );

test('#321: delivered before the change, invoiced after it: the day the agent gives is kept', async (t) => {
  // After the 8% rate too: a line that is both gets the day once.
  for (const [from, date, day, taxes] of [
    ['2027-01-01', '2027-01-02', '2026-12-28', ['VAT-10-OUT', 'VAT-8-OUT']],
    ['2026-08-01', '2026-08-02', '2026-07-30', ['VAT-10-OUT', 'VAT-8-OUT']],
  ] as const) {
    const c = await make('tt133', direct(from));
    const items = [
      { ...S, tax: taxes[0] },
      { ...S, item: 'Hàng', tax: taxes[1] },
    ];
    const given = await sale(c, { date, items, deliveredOn: day });
    t.deepEqual(await daysOf(c, given.name), [1, 1], `${date}: on both lines`);
    t.notOk(given.vatOnDirectSale, 'its VAT is right');
    t.notOk(given.deliveredOnNotKept);
    t.ok(
      given.deliveredOnReturn?.includes(
        `ask their accountant whether it belongs on the return for the period of delivery (${day})`
      ),
      'and which return it belongs on is asked, not said'
    );

    // Saved again without the day, it isn't kept from before.
    const ten = { date, party: 'KH', items: [items[0]] };
    const alone = await c.write('create_draft_sales_invoice', {
      ...ten,
      deliveredOn: day,
    });
    const text = String(
      ((await c.doc(SI, alone.name)) as Any).items[0].description
    );
    const again = (more: Any) =>
      c.write('update_draft_invoice', {
        schemaName: SI,
        name: alone.name,
        ...ten,
        items: [{ ...items[0], description: text }],
        ...more,
      });
    const off = await again({});
    t.deepEqual(await daysOf(c, alone.name), [0]);
    t.deepEqual(
      [off.deliveredOnRemoved?.lines, off.deliveredOnRemoved?.days],
      [[1], [day]],
      'and the answer says it was taken off'
    );
    t.equal(
      off.vatOnDirectSale.steps[0],
      off.deliveredOnRemoved.message,
      'before any step that takes the VAT off'
    );
    t.ok(off.vatOnDirectSale.message.startsWith('The day of delivery'));
    const n = (await shown(c, alone.name)).vatOnDirectSale;
    t.deepEqual(n?.since, { day: from, taxpayer: false }, 'the day is asked');
    t.ok(n.steps[0].includes(`before ${from}`), n.steps[0]);
    t.ok(n.steps[0].includes('deliveredOn'));
    t.ok(n.message.includes('this VAT is right: keep it'), n.message);
    const back = await again({ deliveredOn: day });
    t.deepEqual(await daysOf(c, alone.name), [1], 'the step, followed');
    t.notOk(back.vatOnDirectSale || back.deliveredOnRemoved);
    // An agent that only changes a quantity leaves the description out too.
    const two = await again({ items: [{ ...items[0], quantity: 2 }] });
    t.deepEqual(two.deliveredOnRemoved?.days, [day]);
    t.equal(two.vatOnDirectSale.steps[0], two.deliveredOnRemoved.message);
    t.notOk((await again({})).deliveredOnRemoved, 'said once: it is off now');
  }
  t.end();
});

test('#321: a day that decides nothing is never dropped without a word', async (t) => {
  const c = await make('tt133', direct('2026-08-01'));
  const same = await sale(c, { deliveredOn: '2026-08-03' });
  t.deepEqual(await daysOf(c, same.name), [0]);
  t.deepEqual(same.deliveredOnNotKept?.lines, [1]);
  t.ok(same.deliveredOnNotKept.message.includes("isn't written on this"));
  t.notOk(same.deliveredOnReturn);
  t.ok(same.vatOnDirectSale, 'on revenue on both days');
  t.equal(same.vatOnDirectSale.since?.day, '2026-08-01');
  const part = await sale(c, {
    items: [S, { ...S, item: 'Hàng', tax: null }],
    deliveredOn: '2026-07-30',
  });
  t.deepEqual(await daysOf(c, part.name), [1, 0], 'only a line with VAT');
  t.deepEqual(part.deliveredOnNotKept?.lines, [2]);
  t.ok(part.deliveredOnNotKept.message.includes('line 2'));
  t.notOk((await sale(c)).deliveredOnNotKept, 'none given');
  const always = await make('tt133', direct());
  t.equal(
    (await sale(always)).vatOnDirectSale.since,
    null,
    'on revenue since the books began: nothing to ask'
  );
  const long = await make('tt133', direct('2026-02-01'));
  t.equal(
    (await sale(long, { date: '2027-03-05' })).vatOnDirectSale.since,
    null,
    'more than a year ago'
  );
  t.end();
});

test('#321: delivered on revenue, invoiced after the change to deduction: the accountant says', async (t) => {
  const c = await make('tt133', direct());
  await c.set({
    vatMethod: { method: 'deduction', effectiveFrom: '2026-08-01' },
  });
  await cup(c);
  const d = await sale(c, {
    items: [{ ...S, item: 'Cốc' }],
    deliveredOn: '2026-07-30',
  });
  t.deepEqual(await daysOf(c, d.name), [1]);
  t.notOk(d.deliveredOnReturn);
  const n = d.vatOnDirectSale;
  t.deepEqual(
    [n.ask, n.date, n.invoiceDate, n.since],
    ['askMethod', '2026-07-30', '2026-08-05', null]
  );
  t.deepEqual([n.items, n.steps.length], [[], 1], 'no step changes anything');
  t.ok(n.steps[0].includes('ask the accountant'), n.steps[0]);
  t.notOk(/update_|tax: null|full price/.test(`${n.steps} ${n.message}`));
  t.notOk((await sale(c)).vatOnDirectSale, 'no day given: a sale as any other');
  const none = await refused(() =>
    sale(c, {
      items: [{ ...S, item: 'Cốc', tax: null }],
      deliveredOn: '2026-07-30',
    })
  );
  const issue = none?.details?.issues?.[0];
  t.ok(issue?.message.includes('ask the accountant'), issue?.message);
  t.notOk(issue?.message.includes('update_item'));
  t.end();
});

test('#321: a line without a tax goes by the same day, on each way to a draft', async (t) => {
  const c = await make('tt133', direct('2026-08-01'));
  await cup(c);
  const line = { ...S, item: 'Cốc', tax: null };
  const early = { date: '2026-08-05', deliveredOn: '2026-07-30' };
  const why = async (run: () => Promise<Any>) =>
    String((await refused(run))?.details?.issues?.[0]?.message);
  const saysTax = (m: string, how: string) =>
    t.ok(
      m.includes('VAT-10-OUT') && !m.includes('update_item'),
      `${how}: its VAT is owed: ${m}`
    );
  const saysItem = (m: string, how: string) => {
    t.ok(m.includes('update_item'), `${how}: ${m}`);
    t.ok(m.includes('before 2026-08-01'), `${how}: the day is asked`);
  };
  saysTax(await why(() => sale(c, { items: [line], ...early })), 'invoice');
  saysItem(await why(() => sale(c, { items: [line] })), 'invoice');

  const o = await c.write('create_draft_sales_order', {
    party: 'KH',
    date: '2026-07-15',
    items: [{ ...line, tax: 'VAT-10-OUT' }],
  });
  const order = String(o.draft?.name ?? o.name);
  await c.write('confirm_order', { order });
  const fromOrder = (more: Any) =>
    c.write('draft_invoice_from_order', {
      order,
      date: '2026-08-05',
      ...more,
    });
  const none = { lineTaxes: [{ line: 1, tax: null }] };
  saysTax(await why(() => fromOrder({ ...none, ...early })), 'order');
  saysItem(await why(() => fromOrder(none)), 'order');
  const ordered = await fromOrder(early);
  t.ok(ordered.deliveredOnReturn, 'the order’s answer says the return');
  t.notOk(ordered.vatOnDirectSale);
  t.deepEqual(await daysOf(c, ordered.draft.name), [1]);

  const q = await c.write('create_draft_quote', {
    party: 'KH',
    date: '2026-07-15',
    items: [{ ...line, tax: 'VAT-10-OUT' }],
  });
  const fromQuote = (more: Any) =>
    c.write('convert_quote_to_invoice', {
      quote: String(q.quote?.name ?? q.name),
      date: '2026-08-05',
      ...more,
    });
  saysTax(await why(() => fromQuote({ ...none, ...early })), 'quote');
  saysItem(await why(() => fromQuote(none)), 'quote');
  const quoted = await fromQuote(early);
  t.ok(quoted.deliveredOnReturn, 'the quote’s answer says the return');
  t.deepEqual(await daysOf(c, quoted.invoice.name), [1]);
  t.end();
});

test('#321: two lines, two days: only the later one’s VAT', async (t) => {
  const c = await make('tt133', direct('2026-08-01'));
  const d = await sale(c, {
    items: [S, { ...S, item: 'Hàng', rate: '2000000', tax: 'VAT-5-OUT' }],
  });
  t.equal(d.vatOnDirectSale.amount, '200000.00', 'both rates');
  const doc = (await c.doc(SI, d.name)) as Any;
  await doc.items[0].set(
    'description',
    'Dịch vụ (Đã giao, hoàn thành ngày 30/07/2026)'
  );
  await doc.sync();
  const n = (await shown(c, d.name)).vatOnDirectSale;
  t.equal(n.amount, '100000.00');
  t.deepEqual(
    n.lines.map((l: Any) => [l.line, l.tax, l.fullRate]),
    [[2, 'VAT-5-OUT', '2100000.00']]
  );
  t.end();
});

test('#321: the steps, followed: item, prices, draft', async (t) => {
  const c = await make('tt133', direct());
  await cup(c);
  await cup(c, { name: 'Bánh', tax: 'VAT-8-OUT', rate: '50000' });
  await c.write('create_price_list', {
    name: 'Lẻ',
    for: 'Sales',
    prices: [{ item: 'Cốc', rate: '900000' }],
  });
  await c.fyo.singles.AccountingSettings!.setAndSync({
    enablePricingRule: true,
    enableDiscounting: true,
  } as Any);
  const rule = (title: string, kind: string, value: string) =>
    c.write('create_pricing_rule', {
      title,
      items: [{ item: 'Cốc' }],
      discount: { kind, value },
      minQuantity: 500,
    });
  const off = await rule('Giảm tiền', 'amount', '50000');
  const percent = await rule('Giảm phần trăm', 'percentage', '10');

  const none = await refused(() =>
    sale(c, { items: [{ ...S, item: 'Cốc', tax: null }] })
  );
  const issue = none?.details?.issues?.[0];
  t.equal(issue?.code, 'ITEM_TAX_ON_REVENUE', 'a line without a tax');
  t.ok(issue?.message.includes("Don't name another template"), issue?.message);
  t.ok(/ask the owner/i.test(String(issue?.message)));
  t.ok(issue?.message.includes('tax: null, rate: "1100000.00"'));

  const d = await sale(c, {
    items: [
      { ...S, item: 'Cốc' },
      { ...S, item: 'Bánh', rate: '50000', tax: 'VAT-8-OUT' },
    ],
  });
  const n = d.vatOnDirectSale;
  t.deepEqual(
    n.items.map((i: Any) => [i.item, i.tax, i.rate, i.fullRate]),
    [
      ['Bánh', 'VAT-8-OUT', '50000.00', '54000.00'],
      ['Cốc', 'VAT-10-OUT', '1000000.00', '1100000.00'],
    ]
  );
  const cupOf = n.items.find((i: Any) => i.item === 'Cốc');
  t.deepEqual(cupOf.priceLists, ['Lẻ']);
  t.deepEqual(cupOf.pricingRules, [off.name], `not ${String(percent.name)}`);
  const steps = n.steps.join('\n');
  t.ok(steps.startsWith('Ask the owner first'), 'the question comes first');
  t.ok(
    steps.includes('update_item { name: "Cốc", tax: null, rate: "1100000.00" }')
  );
  t.ok(steps.includes('update_price_list') && steps.includes('"Lẻ"'));
  t.ok(steps.includes('line 1 with tax: null and rate: "1100000.00"'));

  for (const i of n.items)
    await c.write('update_item', { name: i.item, tax: null, rate: i.fullRate });
  const fixed = await c.write('update_draft_invoice', {
    schemaName: SI,
    name: d.name,
    party: 'KH',
    date: '2026-08-05',
    items: n.lines.map((l: Any) => ({
      item: l.item,
      quantity: 1,
      rate: l.fullRate,
      tax: null,
    })),
  });
  t.notOk(JSON.stringify(fixed).includes('vatOnDirectSale'), 'nothing left');
  await c.post(SI, d.name);
  t.deepEqual(await c.balances('3331', '131', '511'), {
    '3331': 0,
    '131': 1154000,
    '511': -1154000,
  });
  t.end();
});

test('#321: an item group with a tax: never the item’s own off, a new item', async (t) => {
  for (const [own, paid] of [
    ['VAT-10-OUT', '1100000.00'],
    ['VAT-8-OUT', '1080000.00'],
    [null, '1100000.00'],
  ]) {
    const c = await make('tt133', direct());
    await cup(c, { tax: own });
    await c.fyo.doc
      .getNewDoc('ItemGroup', { name: 'Đồ uống', tax: 'VAT-10-OUT' })
      .sync();
    await (await c.doc('Item', 'Cốc')).setAndSync('itemGroup', 'Đồ uống');
    await c.write('create_price_list', {
      name: 'Lẻ',
      for: 'Sales',
      prices: [{ item: 'Cốc', rate: '900000' }],
    });
    const { session } = (await openTillSession(c.fyo, {
      cashier: 'Dee',
      openingCount: [{ denomination: 1000, count: 0 }],
    } as Any)) as Any;
    const till = async (item: string) =>
      (
        (await priceSale(c.fyo, session, {
          customer: 'KH',
          lines: [{ item, quantity: 1 }],
        })) as Any
      ).priced.grandTotal;
    t.equal(await till('Cốc'), paid, `${String(own)}: at the till now`);

    const d = await sale(c, {
      items: [{ ...S, item: 'Cốc', tax: own ?? 'VAT-10-OUT' }],
    });
    const [i] = d.vatOnDirectSale.items;
    t.deepEqual([i.group, i.fullRate], ['Đồ uống', paid]);
    const steps = d.vatOnDirectSale.steps.join('\n');
    t.notOk(steps.includes('update_item'), 'the item stays as it is');
    t.ok(
      steps.includes(
        `(create_item), at the full price agreed with the customer, with the same`
      )
    );
    t.ok(steps.includes('line 1 with the new item, tax: null'));
    // Its price can be the full one already: with the tax again it is too much.
    t.notOk(steps.includes(String(i.fullRate)), 'and no price worked out');
    t.ok(steps.includes('grandTotal is the total agreed with the customer.'));
    t.ok(
      steps.includes('"Lẻ" has a price for it too: give the new item one'),
      'the old one keeps its tax, so its price stays'
    );
    const none = await refused(() =>
      sale(c, { items: [{ ...S, item: 'Cốc', tax: null }] })
    );
    t.equal(
      none?.details?.issues?.[0]?.code,
      'ITEM_TAX_ON_REVENUE_GROUP',
      'the same way out where a line without a tax is refused'
    );
    t.ok(
      none?.details?.issues?.[0]?.message.includes('at the full price agreed')
    );

    // Goods: a new item would have none of their stock or cost.
    for (const goods of [
      { itemType: 'Product', trackItem: true, expenseAccount: undefined },
      { itemType: 'Product' },
    ]) {
      const name = goods.trackItem ? 'Kho' : 'Hàng lẻ';
      await cup(c, { ...goods, name, tax: own });
      await (await c.doc('Item', name)).setAndSync('itemGroup', 'Đồ uống');
      const g = (
        await sale(c, {
          items: [
            { ...S, item: name, tax: own ?? 'VAT-10-OUT' },
            { ...S, item: 'Cốc', tax: own ?? 'VAT-10-OUT' },
          ],
        })
      ).vatOnDirectSale.steps.join('\n');
      t.match(g, /Stop before changing the item or selling it, incl/, name);
      t.match(g, /Don't sell existing stock under a new item\./);
      t.match(g, /Leave line 1 of this draft as it is/);
      t.notOk(/line 1 with/.test(g), 'no change to that line');
      t.ok(g.includes('line 2 with the new item, tax: null'), 'the service');
      t.notOk(g.includes('ask again'), 'no approval while a line waits');
    }
    // The service of an order isn't swapped for another item.
    const so = await c.write('create_draft_sales_order', {
      ...{ party: 'KH', date: '2026-08-05' },
      items: [{ ...S, item: 'Cốc', tax: own ?? 'VAT-10-OUT' }],
    });
    await c.write('confirm_order', { order: so.name });
    const { draft: ordered } = await c.write('draft_invoice_from_order', {
      ...{ order: so.name, date: '2026-08-05' },
    });
    const kept = (await shown(c, ordered.name)).vatOnDirectSale.steps.join(
      '\n'
    );
    t.match(kept, /isn't changed that way: if unsure, stop and ask\./);
    t.match(kept, /Leave line 1 of this draft as it is/);
    t.notOk(
      /line 1 with|update_draft_invoice/.test(kept),
      'and no step for it'
    );
    await c.write('discard_draft', { schemaName: SI, name: ordered.name });
    await cup(c, { name: 'Cốc mới', tax: null, rate: i.fullRate });
    t.equal(await till('Cốc mới'), paid, 'and once followed');
    const fixed = await c.write('update_draft_invoice', {
      schemaName: SI,
      name: d.name,
      party: 'KH',
      date: '2026-08-05',
      items: [
        {
          item: 'Cốc mới',
          quantity: 1,
          rate: d.vatOnDirectSale.lines[0].fullRate,
          tax: null,
        },
      ],
    });
    t.notOk(fixed.vatOnDirectSale);
    t.equal(fixed.grandTotal, paid);
  }
  t.end();
});

test('#321: the steps’ prices keep what the customer pays', async (t) => {
  const c = await make('tt133', direct());
  await c.fyo.singles.AccountingSettings!.setAndSync({
    enableDiscounting: true,
    discountAccount: c.acc('5113'),
  } as Any);
  const line = (rate: string, quantity: number, tax = 'VAT-10-OUT') => ({
    ...S,
    rate,
    quantity,
    tax,
  });
  /** The last: what the total becomes, when not what it was. */
  const cases: [Any[], Any, Any, string, string?][] = [
    [[line('12345', 1000)], {}, {}, '13579500.00'],
    [[line('12345', 1000, 'VAT-8-OUT')], {}, {}, '13332600.00'],
    [[line('4545.45', 1000)], {}, {}, '4999995.00'],
    [[line('12', 10000)], {}, {}, '132000.00'],
    [[line('12345', 1)], {}, {}, '13580.00'],
    [
      [line('12345', 1000), { ...line('777', 300, 'VAT-5-OUT'), item: 'Hàng' }],
      {},
      {},
      '13824255.00',
    ],
    [
      [line('1000000', 1)],
      { discountPercent: '5' },
      { discountPercent: '5' },
      '1045000.00',
    ],
    [
      [line('1000000', 1)],
      { discountAmount: '50000' },
      { discountAmount: '55000' },
      '1045000.00',
    ],
  ];
  cases.push([
    [line('5555', 1), { ...line('5555', 1), item: 'Hàng' }],
    {},
    {},
    '12221.00',
    '12222.00', // Each line is rounded: the step says to look.
  ]);
  for (const [items, before, after, paid, now = paid] of cases) {
    const d = await sale(c, { items, ...before });
    t.equal(d.grandTotal, paid, 'with its VAT');
    t.equal(d.vatOnDirectSale.total, paid, 'the note says it');
    const u = await c.write('update_draft_invoice', {
      schemaName: SI,
      name: d.name,
      party: 'KH',
      date: '2026-08-05',
      items: items.map((l, i) => ({
        ...l,
        tax: null,
        rate: d.vatOnDirectSale.lines[i].fullRate,
      })),
      ...after,
    });
    t.equal(u.grandTotal, now, `followed: ${JSON.stringify(items)}`);
    t.ok(
      d.vatOnDirectSale.steps.join(' ').includes(`grandTotal is still ${paid}.`)
    );
  }
  t.end();
});

test('#321: the approval and the batch say it; what is posted and signed stays', async (t) => {
  const c = await make('tt133', direct());
  const d = await sale(c);
  const asked = await c.write('request_approval', {
    schemaName: SI,
    name: d.name,
  });
  const seen = await c.read('get_approval', { id: asked.approval.id });
  t.equal(seen.vatOnDirectSale?.amount, '100000.00');
  t.notOk(JSON.stringify(seen.snapshot).includes('vatOnDirectSale'));
  t.equal(seen.contentHash, d.contentHash, 'what is signed is the content');
  await decideApproval(
    c.fyo,
    asked.approval.id,
    {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'ok',
    },
    TOKEN
  );
  const changed = await c.write('update_draft_invoice', {
    schemaName: SI,
    name: d.name,
    party: 'KH',
    date: '2026-08-05',
    items: [{ ...S, rate: '1100000', tax: null }],
  });
  t.equal(
    changed.approvalsInvalidated?.length,
    1,
    'approved already, it can still be put right'
  );
  const two = [await sale(c), await sale(c, { items: [{ ...S, tax: null }] })];
  const b = await c.write('request_batch_approval', {
    documents: two.map((x) => ({ schemaName: SI, name: x.name })),
  });
  const batch = await c.read('get_batch_approval', { id: b.batch.id });
  t.deepEqual(
    batch.vatsOnDirectSales?.map((x: Any) => [x.name, x.amount]),
    [[two[0].name, '100000.00']]
  );
  await c.post(SI, (await sale(c)).name);
  t.deepEqual(await c.balances('3331', '131', '511'), {
    '3331': -100000,
    '131': 1100000,
    '511': -1000000,
  });
  t.end();
});

test('#321: orders, quotes, recurring sales and both imports carry it', async (t) => {
  const c = await make('tt133', direct());
  await cup(c);
  const nameOf = (d: Any) => String(d.draft?.name ?? d.quote?.name ?? d.name);
  const line = { ...S, item: 'Cốc' };
  const o = nameOf(
    await c.write('create_draft_sales_order', {
      party: 'KH',
      date: '2026-08-02',
      items: [line],
    })
  );
  await c.write('confirm_order', { order: o });
  const refusedOrder = await refused(() =>
    c.write('draft_invoice_from_order', {
      order: o,
      date: '2026-08-06',
      lineTaxes: [{ line: 1, tax: null }],
    })
  );
  t.equal(refusedOrder?.details?.issues?.[0]?.code, 'ITEM_TAX_ON_REVENUE');
  const fromOrder = await c.write('draft_invoice_from_order', {
    order: o,
    date: '2026-08-06',
  });
  t.ok(fromOrder.vatOnDirectSale, 'order');

  const q = nameOf(
    await c.write('create_draft_quote', {
      party: 'KH',
      date: '2026-08-02',
      items: [line],
    })
  );
  const refusedQuote = await refused(() =>
    c.write('convert_quote_to_invoice', {
      quote: q,
      date: '2026-08-06',
      lineTaxes: [{ line: 1, tax: null }],
    })
  );
  t.equal(refusedQuote?.details?.issues?.[0]?.code, 'ITEM_TAX_ON_REVENUE');
  const fromQuote = await c.write('convert_quote_to_invoice', {
    quote: q,
    date: '2026-08-06',
  });
  t.ok(fromQuote.invoice.vatOnDirectSale, 'quote');

  await c.write('create_recurring_template', {
    name: 'Thuê bao',
    documentType: SI,
    body: { party: 'KH', items: [S] },
    frequency: 'monthly',
    dayOfMonth: 1,
    startDate: '2026-09-01',
  });
  const due = await c.write('draft_due_recurring', { asOf: '2026-09-01' });
  t.ok(/as VAT owed \(33311\)/.test(due.drafted[0].warning), 'recurring');
  t.ok(
    due.drafted[0].warning.includes('line 1 with tax: null'),
    'with its steps'
  );
  t.ok(
    (await shown(c, due.drafted[0].name)).vatOnDirectSale.steps.some(
      (x: string) =>
        x.startsWith('update_recurring_template { name: "Thuê bao"')
    ),
    'its template too'
  );

  await c.write('set_csv_mapping', {
    name: 'Ban',
    documentType: SI,
    fields: [
      ['invoice', 'So'],
      ['party', 'Khach'],
      ['date', 'Ngay'],
      ['item', 'Hang'],
      ['quantity', 'SL'],
      ['rate', 'Gia'],
      ['tax', 'Thue'],
    ].map(([field, column]) => ({ field, column })),
  });
  const csv = await c.write('import_csv', {
    mapping: 'Ban',
    content:
      'So,Khach,Ngay,Hang,SL,Gia,Thue\n1,KH,2026-08-05,Dịch vụ,1,1000000,VAT-10-OUT\n2,KH,2026-08-05,Dịch vụ,2,1000000,VAT-10-OUT\n3,KH,2026-08-05,Dịch vụ,1,1000000,VAT-0-OUT',
  });
  t.deepEqual(
    [
      csv.vatOnDirectSale?.amount,
      csv.vatOnDirectSale?.documents.map((d: Any) => d.lines),
    ],
    [
      '300000.00',
      [
        [{ line: 1, item: 'Dịch vụ', fullRate: '1100000.00' }],
        [{ line: 1, item: 'Dịch vụ', fullRate: '1100000.00' }],
      ],
    ],
    'a CSV file, once'
  );

  t.ok(
    csv.vatOnDirectSale?.steps[0].startsWith('Ask the owner first'),
    'the question before the calls'
  );

  const dir = path.join(__dirname, 'fixtures', 'einvoice');
  const xml = await c.write('import_sales_invoices', {
    layout: 'einvoice-xml',
    files: fs
      .readdirSync(dir)
      .sort()
      .map((name) => ({
        name,
        content: fs.readFileSync(path.join(dir, name), 'utf8'),
      })),
    series: ['1C26TXX'],
    account: '5113',
    sellerTaxId: '9900000999',
  });
  t.ok(/already has a VAT invoice/.test(xml.vatOnDirectSale?.message), 'XML');
  const n = (await shown(c, xml.vatOnDirectSale.documents[0].name))
    .vatOnDirectSale;
  t.ok(
    xml.vatOnDirectSale.steps.every((x: string) => !/update_draft/.test(x)),
    'nor from the import'
  );
  t.ok(n.issued, 'the customer has its invoice');
  t.ok(n.steps[0].startsWith('Change nothing on a draft'), n.steps[0]);
  t.notOk(/update_draft_invoice/.test(n.steps.join(' ')));
  t.end();
});

test('#321: each tool that drafts a sale names the note', (t) => {
  const tools = new Map(
    listAgentToolsManifest().tools.map((x: Any) => [x.name, x.description])
  );
  for (const name of [
    'create_draft_sales_invoice',
    'update_draft_invoice',
    'convert_quote_to_invoice',
    'draft_invoice_from_order',
    'draft_invoice_from_shipment',
    'draft_due_recurring',
    'import_csv',
    'import_sales_invoices',
    'request_approval',
    'get_sales_vat_check',
  ])
    t.ok(String(tools.get(name)).includes('vatOnDirectSale'), name);
  t.ok(
    String(tools.get('get_purchase_vat_check')).includes('get_sales_vat_check')
  );
  t.ok(
    String(tools.get('get_sales_vat_check')).includes('get_purchase_vat_check')
  );
  t.end();
});

test('close', closeAll);
