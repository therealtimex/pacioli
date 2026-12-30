/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call */
/**
 * Issue 336: delivered while the company deducted VAT, and invoiced after its
 * change to the direct method. The return for the delivery names it with its
 * figures and counts nothing. Made-up company and figures (shared rule 9).
 */
import test from 'tape';
import type { Any, Company } from './vatCompany287';
import { closeAll, make } from './vatCompany287';

const SI = 'SalesInvoice';
const M = 1e6;
const from = (effectiveFrom: string, method = 'direct') => ({
  vatMethod: { method, effectiveFrom },
});
async function sale(c: Company, date: string, more: Any = {}, millions = 2) {
  const { name } = await c.write('create_draft_sales_invoice', {
    ...{ party: 'KH', date },
    items: [
      {
        ...{ item: 'Dịch vụ', quantity: 1, tax: 'VAT-10-OUT' },
        rate: String(millions * M),
      },
    ],
    ...more,
  });
  await c.post(SI, name);
  return name as string;
}
const back = (c: Company, period: string) =>
  c.read('get_vat_return', { period });
const at = (r: Any, id: string) =>
  r.indicators.find((i: Any) => i.id === id)?.value;
const lists = (r: Any) =>
  Object.keys(r.salesAcross ?? {}).filter((k) => k !== 'message');
const rows = (x: Any) =>
  x.sales.map((s: Any) => [s.name, +s.net / M, +s.vat / M]);

test('336: delivered in July, invoiced in August, direct from August', async (t) => {
  const c = await make('tt133', from('2026-08-01'));
  const name = await sale(c, '2026-08-02', { deliveredOn: '2026-07-30' });
  const july = await back(c, '2026-07');
  t.deepEqual(lists(july), ['beforeDirect']);
  t.deepEqual(rows(july.salesAcross.beforeDirect), [[name, 2, 0.2]]);
  t.equal(at(july, '21'), false, 'something was sold');
  t.deepEqual([at(july, '32'), at(july, '33')].map(Number), [0, 0], 'named');
  const words = july.salesAcross.message;
  t.ok(
    /delivered on 30\/07\/2026, invoiced on 02\/08\/2026/.test(words),
    words
  );
  t.ok(/04\/GTGT/.test(words) && /No figure is changed/.test(words));
  t.notOk(/the return for the invoice's period does/.test(words), 'none does');
  await closeAll();
  t.end();
});

test('336: a quarter, a credit note, and a change inside the quarter', async (t) => {
  const c = await make('tt133', from('2026-10-01'));
  const name = await sale(c, '2026-10-02', {
    deliveredOn: '2026-09-30',
    items: [
      { item: 'Dịch vụ', quantity: 4, tax: 'VAT-10-OUT', rate: '500000' },
    ],
  });
  const note = await c.write('create_draft_credit_note', {
    ...{ invoiceType: SI, invoice: name, date: '2026-10-05' },
    returnReason: 'trả lại',
    lines: [{ item: 'Dịch vụ', quantity: 1 }],
  });
  await c.post(SI, note.name);
  const q3 = await back(c, '2026-Q3');
  t.deepEqual(lists(q3), ['beforeDirect']);
  t.deepEqual(rows(q3.salesAcross.beforeDirect), [[name, 1.5, 0.15]]);
  await closeAll();
  // On one return with its invoice: nothing to say.
  const in3 = await make('tt133', from('2026-08-01'));
  await sale(in3, '2026-08-02', { deliveredOn: '2026-07-30' });
  t.deepEqual(lists(await back(in3, '2026-Q3')), []);
  await closeAll();
  t.end();
});

test('336: nobody said when it was delivered', async (t) => {
  const c = await make('tt133', from('2026-10-01'));
  const near = await sale(c, '2026-10-02');
  await sale(c, '2027-02-02');
  const september = await back(c, '2026-09');
  t.deepEqual(lists(september), ['maybeBeforeDirect']);
  const asked = september.salesAcross.maybeBeforeDirect;
  t.deepEqual(rows(asked), [[near, 2, 0.2]], 'not one of February');
  t.equal(asked.since, '2026-10-01');
  t.equal(at(september, '21'), true, 'a question changes nothing');
  t.deepEqual(lists(await back(c, '2026-08')), [], 'the last return only');
  await closeAll();
  t.end();
});

test('336: delivered on the direct method, invoiced after it', async (t) => {
  const c = await make('tt133', from('2026-01-01'));
  await c.set(from('2026-08-01', 'deduction'));
  const old = await sale(c, '2026-08-05', { deliveredOn: '2026-07-30' });
  const august = await back(c, '2026-08');
  t.deepEqual(lists(august), ['beforeDeduction']);
  t.deepEqual(rows(august.salesAcross.beforeDeduction), [[old, 2, 0.2]]);
  t.equal(Number(at(august, '33')), 0.2 * M, 'counted, as before');
  t.ok(/last 04\/GTGT/.test(august.salesAcross.message));
  await closeAll();
  t.end();
});

/** Goods that left on `shipped`; with their invoice, if it has a day. */
async function goods(c: Company, shipped: string, invoiced?: string) {
  const stock = await c.write('create_draft_stock_movement', {
    ...{ movementType: 'MaterialReceipt', date: '2026-07-01' },
    items: [
      { item: 'Hàng', quantity: 9, rate: '500000', toLocation: c.location },
    ],
  });
  await c.post('StockMovement', stock.name);
  const order = await c.write('create_draft_sales_order', {
    ...{ party: 'KH', date: '2026-07-15' },
    items: [{ item: 'Hàng', quantity: 1, rate: '1000000', tax: 'VAT-10-OUT' }],
  });
  const orderName = String(order.draft?.name ?? order.name);
  await c.write('confirm_order', { order: orderName });
  const sent = await c.write('draft_shipment_from_order', {
    ...{ order: orderName, date: shipped },
  });
  const shipment = String(sent.draft?.name ?? sent.name);
  await c.post('Shipment', shipment);
  if (!invoiced) return shipment;
  const bill = await c.write('draft_invoice_from_shipment', {
    ...{ shipment, date: invoiced },
  });
  const name = String(bill.draft?.name ?? bill.name);
  await c.post(SI, name);
  return name;
}

test('336: goods on a shipment, with and without a change', async (t) => {
  const changed = await make('tt133', from('2026-08-01'));
  const sold = await goods(changed, '2026-07-30', '2026-08-02');
  const its = await back(changed, '2026-07');
  t.deepEqual(lists(its), ['beforeDirect']);
  t.deepEqual(rows(its.salesAcross.beforeDirect), [[sold, 1, 0.1]]);
  await closeAll();
  const usual = await make('tt133');
  const name = await goods(usual, '2026-07-30', '2026-08-02');
  const july = await back(usual, '2026-07');
  t.deepEqual(lists(july), ['invoicedLater'], 'as before');
  t.deepEqual(rows(july.salesAcross.invoicedLater), [[name, 1, 0.1]]);
  t.equal(at(july, '21'), false, 'something was sold');
  await closeAll();
  const none = await make('tt133');
  await goods(none, '2026-07-30');
  const open = await back(none, '2026-07');
  t.deepEqual(lists(open), ['notInvoiced']);
  t.equal(at(open, '21'), false, 'goods left, without an invoice yet');
  await closeAll();
  // Goods received: bought, also without a bill yet; not if it came before.
  const bought = await make('tt133');
  const got = await bought.write('create_draft_purchase_receipt', {
    ...{ party: 'NCC', date: '2026-08-03' },
    items: [
      {
        ...{ item: 'Hàng', quantity: 2, rate: '500000' },
        location: bought.location,
      },
    ],
  });
  t.equal(at(await back(bought, '2026-08'), '21'), true, 'a draft: nothing');
  await bought.post('PurchaseReceipt', got.name);
  t.equal(at(await back(bought, '2026-08'), '21'), false, 'goods came in');
  t.equal(at(await back(bought, '2026-09'), '21'), true, 'nothing then');
  await closeAll();
  t.end();
});

/** An order of goods that leave on two days, invoiced on `date`. */
async function twoParts(
  [first, change]: [string, string],
  days: [string, string],
  date: string,
  /** The units of each invoice; one has them all. */
  invoices: (number | null)[] = [null],
  /** What leaves on the two days, and the price in millions. */
  { out, rate }: { out: number[]; rate: number } = { out: [1, 3], rate: 1 },
  /** Units of the last delivery that come back before the invoice. */
  early?: { quantity: number; date: string }
) {
  const c = await make('tt133', from('2026-07-01', first));
  await c.set(from(change, first === 'direct' ? 'deduction' : 'direct'));
  const stock = await c.write('create_draft_stock_movement', {
    ...{ movementType: 'MaterialReceipt', date: '2026-07-01' },
    items: [
      { item: 'Hàng', quantity: 20, rate: '100000', toLocation: c.location },
    ],
  });
  await c.post('StockMovement', stock.name);
  const o = await c.write('create_draft_sales_order', {
    ...{ party: 'KH', date: '2026-07-15' },
    items: [
      {
        ...{ item: 'Hàng', quantity: out[0] + out[1], tax: 'VAT-10-OUT' },
        rate: String(Math.round(rate * M)),
      },
    ],
  });
  const order = String(o.draft?.name ?? o.name);
  await c.write('confirm_order', { order });
  const [{ name: orderItem }] = (await c.fyo.db.getAllRaw('SalesOrderItem', {
    fields: ['name'],
    filters: { parent: order },
  })) as Any[];
  let last = '';
  for (const [i, day] of days.entries()) {
    const s = await c.write('draft_shipment_from_order', {
      ...{ order, date: day },
      lines: [{ orderItem, quantity: out[i] }],
    });
    last = String(s.draft?.name ?? s.name);
    await c.post('Shipment', last);
  }
  if (early) {
    const r = await c.write('draft_stock_return', {
      against: { schemaName: 'Shipment', name: last },
      lines: [{ item: 'Hàng', quantity: early.quantity }],
      ...{ date: early.date, invoiceSent: false },
    });
    await c.post('Shipment', String(r.draft?.name ?? r.name));
  }
  const names: string[] = [];
  for (const quantity of invoices) {
    const b = await c.write('draft_invoice_from_order', {
      ...{ order, date },
      ...(quantity ? { lines: [{ orderItem, quantity }] } : {}),
    });
    const name = String(b.draft?.name ?? b.name);
    const doc = (await c.doc(SI, name)) as Any;
    if (!doc.taxes?.length) {
      await doc.items[0].set('tax', 'VAT-10-OUT');
      await doc.sync();
    }
    await c.post(SI, name);
    names.push(name);
  }
  return { c, name: names[0], names };
}
const across = (r: Any) =>
  Object.fromEntries(
    lists(r).map((k) => [
      k,
      r.salesAcross[k].sales?.map((s: Any) => [s.delivered, +s.vat / M]),
    ])
  );
const TO_DIRECT = ['deduction', '2026-10-01'] as [string, string];
const IN_QUARTER = ['deduction', '2026-11-01'] as [string, string];
const FROM_DIRECT = ['direct', '2026-10-01'] as [string, string];

test('336: a sale delivered in two parts, one on each side', async (t) => {
  const a = await twoParts(
    TO_DIRECT,
    ['2026-09-20', '2026-10-10'],
    '2026-11-15'
  );
  t.deepEqual(across(await back(a.c, '2026-09')), {
    beforeDirect: [['2026-09-20', 0.1]],
  });
  await closeAll();
  const b = await twoParts(
    IN_QUARTER,
    ['2026-10-20', '2026-11-10'],
    '2027-01-15'
  );
  t.deepEqual(
    across(await back(b.c, '2026-Q4')),
    { beforeDirect: [['2026-10-20', 0.1]] },
    'no return of this form has the rest'
  );
  await closeAll();
  const d = await twoParts(
    FROM_DIRECT,
    ['2026-09-20', '2026-10-10'],
    '2026-11-15'
  );
  t.deepEqual(across(await back(d.c, '2026-11')), {
    deliveredEarlier: [['2026-10-10', 0.3]],
    beforeDeduction: [['2026-09-20', 0.1]],
  });
  t.deepEqual(across(await back(d.c, '2026-10')), {
    invoicedLater: [['2026-10-10', 0.3]],
  });
  await closeAll();
  t.end();
});

test('336: from the direct method, inside a quarter', async (t) => {
  for (const [second, date, delivered, vat] of [
    ['2026-11-10', '2026-11-25', '2026-10-20', 0.1],
    ['2026-10-25', '2026-11-25', '2026-10-25', 0.4],
    // Invoiced before the change, on the direct method too.
    ['2026-10-25', '2026-10-28', null, 0],
  ] as [string, string, string | null, number][]) {
    const { c } = await twoParts(
      ['direct', '2026-11-01'],
      ['2026-10-20', second],
      date
    );
    const said = across(await back(c, '2026-Q4')).beforeDeduction;
    t.deepEqual(said, delivered ? [[delivered, vat]] : undefined, date);
    if (delivered)
      t.deepEqual(
        across(await back(c, '2026-11')).beforeDeduction,
        said,
        'as by the month'
      );
    await closeAll();
  }
  t.end();
});

test('336: delivered before a quarter with the change in it', async (t) => {
  const { c } = await twoParts(
    ['direct', '2026-11-01'],
    ['2026-09-20', '2026-10-20'],
    '2026-11-25'
  );
  t.deepEqual(
    across(await back(c, '2026-Q4')).beforeDeduction,
    [['2026-10-20', 0.4]],
    'once, with both parts'
  );
  await closeAll();
  t.end();
});

/** Units credited, and the goods back for that note, the latest first. */
async function credit(
  c: Company,
  invoice: string,
  units: number,
  goods = true,
  /** Of an invoice that has the item on several lines. */
  line?: number
) {
  const { name: note } = await c.write('create_draft_credit_note', {
    ...{ invoiceType: SI, invoice, date: '2026-11-20' },
    ...{ returnReason: 'trả lại' },
    lines: [{ item: 'Hàng', quantity: units, ...(line ? { line } : {}) }],
  });
  await c.post(SI, note);
  if (!goods) return;
  const { drafts } = await c.write('draft_stock_return_for_note', {
    ...{ invoiceType: SI, note, date: '2026-11-20' },
  });
  for (const d of drafts) await c.post('Shipment', d.name);
}

test('336: goods came back from one of the parts', async (t) => {
  const days = ['2026-09-20', '2026-10-10'] as [string, string];
  for (const [units, goods, first, second] of [
    [1, true, 0.1, 0.2],
    [3, true, 0.1, 0],
    [1, false, 0.075, 0.225],
  ] as [number, boolean, number, number][]) {
    const { c, name } = await twoParts(FROM_DIRECT, days, '2026-11-15');
    await credit(c, name, units, goods);
    t.deepEqual(
      across(await back(c, '2026-11')),
      {
        ...(second ? { deliveredEarlier: [[days[1], second]] } : {}),
        beforeDeduction: [[days[0], first]],
      },
      goods ? `${units} of the second part` : 'nobody says which: alike'
    );
    await closeAll();
  }
  // Two invoices of two units: what came back is the second one's.
  const { c, name } = await twoParts(FROM_DIRECT, days, '2026-11-15', [2, 2]);
  const [, other] = (await back(c, '2026-11')).salesAcross.deliveredEarlier
    .sales;
  await credit(c, other.name, 1);
  await credit(c, name, 1, false);
  const { salesAcross } = await back(c, '2026-11');
  t.deepEqual(rows(salesAcross.beforeDeduction), [[name, 0.5, 0.05]]);
  t.deepEqual(rows(salesAcross.deliveredEarlier), [
    [name, 0.5, 0.05],
    [other.name, 1, 0.1],
  ]);
  await closeAll();
  t.end();
});

/** No change of method between the days: deducting from August on. */
const EARLY = ['direct', '2026-08-01'] as [string, string];

test('336: all of one delivery came back', async (t) => {
  const days = ['2026-09-20', '2026-10-10'] as [string, string];
  // Shares of these leave something next to zero in floating point.
  for (const [first, second, rate] of [
    [1, 2, 1],
    [1, 2, 0.333333],
    [2, 5, 0.777777],
    [3, 4, 1.234567],
    [5, 7, 0.123457],
  ]) {
    const { c, name } = await twoParts(EARLY, days, '2026-11-05', [null], {
      ...{ out: [first, second], rate },
    });
    await credit(c, name, second);
    const september = across(await back(c, '2026-09')).invoicedLater;
    const vat = Math.round(first * rate * 1e5) / M;
    t.equal(september.length, 1);
    t.ok(Math.abs(september[0][1] - vat) < 2 / M, `${second} of them back`);
    t.equal(
      across(await back(c, '2026-10')).invoicedLater,
      undefined,
      'nothing is left of October'
    );
    await closeAll();
  }
  t.end();
});

test('336: goods back to a delivery that the invoice has none of', async (t) => {
  const { c, names } = await twoParts(
    EARLY,
    ['2026-09-20', '2026-10-10'],
    '2026-11-05',
    [2, 2],
    { out: [3, 1], rate: 2 }
  );
  // Drafted against the latest shipment, of which the first invoice has none.
  await credit(c, names[0], 1);
  const vat = async (period: string, list: string) =>
    Object.fromEntries(
      ((await back(c, period)).salesAcross?.[list]?.sales ?? []).map(
        (s: Any) => [names.indexOf(s.name), +s.vat / M]
      )
    );
  t.deepEqual(await vat('2026-09', 'invoicedLater'), { 0: 0.2, 1: 0.2 });
  t.deepEqual(await vat('2026-10', 'invoicedLater'), { 1: 0.2 });
  t.deepEqual(
    await vat('2026-11', 'deliveredEarlier'),
    { 0: 0.2, 1: 0.4 },
    'what is left of each, and the months add up to it'
  );
  await closeAll();
  t.end();
});

test('336: goods back before the invoice aren’t of its credit', async (t) => {
  // Two and two left, one of October's came back; three were invoiced: two of
  // September and one of October. Then one is credited, and no goods come.
  const { c } = await twoParts(
    EARLY,
    ['2026-09-20', '2026-10-10'],
    '2026-11-05',
    [3],
    { out: [2, 2], rate: 1 },
    { quantity: 1, date: '2026-10-20' }
  );
  const [{ name }] = (await back(c, '2026-09')).salesAcross.invoicedLater.sales;
  await credit(c, name, 1, false);
  const vat = async (period: string) =>
    Math.round(+(await back(c, period)).salesAcross.invoicedLater.sales[0].vat);
  t.deepEqual(
    [await vat('2026-09'), await vat('2026-10')],
    [133333, 66667],
    'off both alike'
  );
  await closeAll();
  t.end();
});

test('336: one item on two lines, and one unit of it came back', async (t) => {
  const c = await make('tt133', from('2026-07-01'));
  await c.set(from('2026-08-01', 'deduction'));
  const stock = await c.write('create_draft_stock_movement', {
    ...{ movementType: 'MaterialReceipt', date: '2026-07-01' },
    items: [
      { item: 'Hàng', quantity: 9, rate: '100000', toLocation: c.location },
    ],
  });
  await c.post('StockMovement', stock.name);
  for (const name of ['Miền Bắc', 'Miền Nam'])
    await c.write('create_cost_center', { name });
  const o = await c.write('create_draft_sales_order', {
    ...{ party: 'KH', date: '2026-07-15' },
    // Lines of one item differ by their cost centre.
    items: [3, 1].map((quantity, i) => ({
      costCenter: ['Miền Bắc', 'Miền Nam'][i],
      ...{ item: 'Hàng', quantity, rate: String(M), tax: 'VAT-10-OUT' },
    })),
  });
  const order = String(o.draft?.name ?? o.name);
  await c.write('confirm_order', { order });
  const names = (
    (await c.fyo.db.getAllRaw('SalesOrderItem', {
      fields: ['name', 'idx'],
      filters: { parent: order },
    })) as Any[]
  )
    .sort((a, b) => a.idx - b.idx)
    .map((r) => r.name as string);
  for (const [date, ...units] of [
    ['2026-09-20', 1, 0],
    ['2026-10-10', 2, 1],
  ] as [string, number, number][]) {
    const s = await c.write('draft_shipment_from_order', {
      ...{ order, date },
      lines: units.flatMap((quantity, i) =>
        quantity ? [{ orderItem: names[i], quantity }] : []
      ),
    });
    await c.post('Shipment', String(s.draft?.name ?? s.name));
  }
  const b = await c.write('draft_invoice_from_order', {
    ...{ order, date: '2026-11-05' },
  });
  const name = String(b.draft?.name ?? b.name);
  await c.post(SI, name);
  // One unit with its goods, of October's three; one without.
  await credit(c, name, 1, true, 1);
  await credit(c, name, 1, false, 1);
  const vat = async (period: string) =>
    Math.round(+(await back(c, period)).salesAcross.invoicedLater.sales[0].vat);
  t.deepEqual(
    [await vat('2026-09'), await vat('2026-10')],
    [66667, 133333],
    'one unit off October, the other off all three that are left'
  );
  await closeAll();
  t.end();
});

test('336: the last goods leave on the day of the change itself', async (t) => {
  for (const second of ['2026-10-10', '2026-10-01']) {
    const { c } = await twoParts(
      FROM_DIRECT,
      ['2026-09-20', second],
      '2026-11-15'
    );
    t.deepEqual(
      across(await back(c, '2026-11')),
      {
        deliveredEarlier: [[second, 0.3]],
        beforeDeduction: [['2026-09-20', 0.1]],
      },
      second
    );
    await closeAll();
  }
  t.end();
});

/**
 * Issue 458: three left in September and one in October; A and B have two
 * each, C what is billed again. The VAT of each by the month of delivery.
 */
test('458: another invoice is credited after this one was posted', async (t) => {
  const days = ['2026-09-20', '2026-10-10'] as [string, string];
  const made = async () => {
    const parts = { out: [3, 1], rate: 2 };
    const { c, names } = await twoParts(
      EARLY,
      days,
      '2026-11-05',
      [2, 2],
      parts
    );
    const months = async () => {
      const out: unknown[] = [];
      for (const period of ['2026-09', '2026-10']) {
        const { salesAcross } = await back(c, period);
        const later = salesAcross?.invoicedLater;
        out.push(
          (later ? rows(later) : []).map(
            ([name, , vat]: Any) => `${'ABC'[names.indexOf(name)]} ${vat}`
          )
        );
      }
      return out;
    };
    return { c, names, months };
  };
  const posted = [['A 0.4', 'B 0.2'], ['B 0.2']];
  for (const [units, noted, again] of [
    [1, [['A 0.2', 'B 0.4'], []], [['A 0.2', 'B 0.4'], ['C 0.2']]],
    [2, [['B 0.4'], []], [['B 0.4', 'C 0.2'], ['C 0.2']]],
  ] as [number, unknown, unknown][]) {
    const { c, names, months } = await made();
    t.deepEqual(await months(), posted, 'both posted');
    await credit(c, names[0], units, false);
    t.deepEqual(await months(), noted, `A credited for ${units}, goods kept`);
    const [{ name: orderItem, parent: order }] = (await c.fyo.db.getAllRaw(
      'SalesOrderItem',
      { fields: ['name', 'parent'] }
    )) as Any[];
    const { draft } = await c.write('draft_invoice_from_order', {
      ...{ order, date: '2026-11-25' },
      lines: [{ orderItem, quantity: units }],
      lineTaxes: [{ line: 1, tax: 'VAT-10-OUT' }],
    });
    await c.post(SI, draft.name);
    names.push(draft.name);
    t.deepEqual(await months(), again, 'billed again');
    await closeAll();
  }
  // The goods come back too: October's unit, and B keeps its days.
  const { c, names, months } = await made();
  await credit(c, names[0], 1);
  t.deepEqual(await months(), [['A 0.2', 'B 0.2'], ['B 0.2']], 'goods back');
  await closeAll();
  t.end();
});

test('336: a sale is once in a list', async (t) => {
  const { c } = await twoParts(
    ['direct', '2026-11-01'],
    ['2026-10-20', '2026-11-10'],
    '2027-01-01'
  );
  const q4 = await back(c, '2026-Q4');
  t.deepEqual(across(q4), { invoicedLater: [['2026-11-10', 0.4]] });
  t.equal(q4.salesAcross.invoicedLater.count, 1);
  await closeAll();
  t.end();
});

test('336: a day after the change is said, not asked again', async (t) => {
  const c = await make('tt133', from('2026-10-01'));
  const told = await sale(c, '2026-10-05', { deliveredOn: '2026-10-02' });
  const open = await sale(c, '2026-10-06');
  const r = await back(c, '2026-09');
  t.deepEqual(lists(r), ['maybeBeforeDirect', 'saidAfterDirect']);
  t.deepEqual(rows(r.salesAcross.maybeBeforeDirect), [[open, 2, 0.2]]);
  t.equal(+r.salesAcross.maybeBeforeDirect.vat / M, 0.2, 'not in the amount');
  t.deepEqual(across(r).saidAfterDirect, [['2026-10-02', 0.2]]);
  t.ok(
    r.salesAcross.message.includes(
      `${told}: you gave 02/10/2026 as the day of delivery`
    ),
    r.salesAcross.message
  );
  await closeAll();
  t.end();
});
