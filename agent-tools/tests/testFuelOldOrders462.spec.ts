/**
 * Issue 462: fuel on a sale from 1 January 2027, on every way to an invoice.
 * The day of delivery decides: no VAT declared up to 31/12/2026, 10 % after.
 * A copied tax is refused where the item has VAT by now; everywhere else the
 * owner is asked, since only they know what is fuel.
 * Synthetic companies; every name and figure is made up (shared rule 9).
 */
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { VN_FUEL_VAT_RELIEF } from 'regional/vnFuelVat';
import { vatNotDeclaredNote } from '../fuelVat';
import { Any, Company, closeAll, group, make } from './vatCompany287';

const NONE = 'VAT-KKKNT-OUT';
const KCT = 'VAT-KCT-OUT';
const TEN = 'VAT-10-OUT';
const SI = 'SalesInvoice';
const [DEC, JAN] = ['2026-12-30', '2027-01-05'];
const december = () => pinClock('2026-12-28T10:00:00+07:00');
const january = () => pinClock('2027-01-05T10:00:00+07:00');
december();

const deducts = {
  vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
};
const refusal = async (work: Promise<unknown>) => {
  try {
    await work;
    return null;
  } catch (e) {
    const { details, message } = e as Any;
    return { reason: details?.reason as string, message: message as string };
  }
};

async function company(type = 'tt133', settings: Any = deducts) {
  december();
  const c = await make(type, settings);
  const item = async (name: string, tax: string | null, stock = false) => {
    await c.write('create_item', {
      name,
      for: 'Both',
      itemType: stock ? 'Product' : 'Service',
      ...(stock ? { trackItem: true } : { expenseAccount: c.acc('6422') }),
      incomeAccount: c.acc(stock ? '5111' : '5113'),
      rate: '20000',
      tax,
    });
    if (!stock) return;
    const r = await c.write('create_draft_purchase_receipt', {
      party: 'NCC',
      date: '2026-12-01',
      items: [{ item: name, quantity: 50, rate: '9000', location: c.location }],
    });
    await c.post('PurchaseReceipt', r.name);
  };
  const line = (name: string, tax: string | null, quantity = 10) => ({
    item: name,
    quantity,
    rate: '20000',
    tax,
  });
  const order = async (items: Any[], date = DEC, more: Any = {}) => {
    const so = await c.write('create_draft_sales_order', {
      party: 'KH',
      date,
      items,
      ...more,
    });
    await c.write('confirm_order', { order: so.name });
    return so.name as string;
  };
  const invoice = (from: string, more: Any = {}) =>
    c.write('draft_invoice_from_order', { order: from, date: JAN, ...more });
  const ship = async (from: string, date: string, quantity?: number) => {
    const so = await c.read('get_order', { order: from });
    const s = await c.write('draft_shipment_from_order', {
      order: from,
      date,
      location: c.location,
      ...(quantity
        ? {
            lines: [
              { orderItem: so.order.progress.lines[0].orderItem, quantity },
            ],
          }
        : {}),
    });
    await c.post('Shipment', s.draft.name);
    return s.draft.name as string;
  };
  const toTen = (name: string) => c.write('update_item', { name, tax: TEN });
  const taxes = async (name: string) =>
    ((await c.doc(SI, name)).items as Any[]).map((r) => r.tax ?? null);
  const asksNow = async (name: string) => ({
    vatNotDeclared: await vatNotDeclaredNote(await c.doc(SI, name)),
  });
  const count = async () =>
    (await c.fyo.db.getAllRaw(SI, { fields: ['name'] })).length;
  return {
    ...c,
    item,
    line,
    order,
    invoice,
    ship,
    toTen,
    taxes,
    asksNow,
    count,
  };
}
const asked = (d: Any): Any[] =>
  (d.vatNotDeclared?.lines ?? []).map((l: Any) => [
    l.line,
    l.tax,
    l.itemTax,
    l.from?.kind ?? null,
    l.delivered,
    l.day,
    l.of,
  ]);

test('an order of December, its item on 10% by now: refused, both ways out work', async (t) => {
  const c = await company();
  await c.item('Dầu diesel', NONE);
  await c.item('Nhớt', TEN);
  const so = await c.order([c.line('Nhớt', TEN), c.line('Dầu diesel', NONE)]);
  const inTime = await c.invoice(so, {
    date: '2026-12-31',
    lines: [
      {
        orderItem: (
          await c.read('get_order', { order: so })
        ).order.progress.lines[1].orderItem,
        quantity: 4,
      },
    ],
  });
  t.notOk(inTime.vatNotDeclared, 'dated 31 December: nothing to ask');
  t.deepEqual(await c.taxes(inTime.draft.name), [NONE]);

  january();
  await c.toTen('Dầu diesel');
  const before = await c.count();
  const no = await refusal(c.invoice(so));
  t.equal(no?.reason, 'VAT_NOT_DECLARED');
  t.match(
    no?.message ?? '',
    /line 2, Dầu diesel: order SO-\d+ has it on VAT-KKKNT-OUT, .* the item is on VAT-10-OUT now\..* the day of delivery counts.* lineTaxes \{ line: 2, tax \}: no shipment shows when it was delivered \(this sale is dated 2027-01-05\).*Nothing was saved\./
  );
  t.equal(await c.count(), before, 'nothing is saved');
  const ten = await c.invoice(so, { lineTaxes: [{ line: 2, tax: TEN }] });
  t.deepEqual(await c.taxes(ten.draft.name), [TEN, TEN]);
  t.notOk(ten.vatNotDeclared, 'answered');
  await c.write('discard_draft', { schemaName: SI, name: ten.draft.name });

  const kept = await c.invoice(so, { lineTaxes: [{ line: 2, tax: NONE }] });
  t.deepEqual(await c.taxes(kept.draft.name), [TEN, NONE]);
  t.deepEqual(asked(kept), [[2, NONE, TEN, 'order', 'none', JAN, 'invoice']]);
  t.match(kept.vatNotDeclared.message, /, but the item is on VAT-10-OUT now\./);
  const a = await c.write('request_approval', {
    schemaName: SI,
    name: kept.draft.name,
  });
  t.deepEqual(asked(a.approval), asked(kept), 'the approver is asked');
  const read = await c.read('get_approval', { id: a.approval.id });
  t.deepEqual(asked(read.approval ?? read), asked(kept), 'and reads it again');
  t.end();
});

test('an order of December, its item not changed: asked, never refused', async (t) => {
  const c = await company();
  for (const [name, tax] of [
    ['Dầu diesel', NONE],
    ['Dầu hỏa', KCT],
    ['Jet A1', null],
  ] as const)
    await c.item(name, tax);
  const so = await c.order([
    c.line('Dầu diesel', NONE),
    c.line('Dầu hỏa', KCT),
    c.line('Jet A1', null),
  ]);
  january();
  const d = await c.invoice(so);
  t.deepEqual(
    asked(d),
    [[1, NONE, null, 'order', 'none', JAN, 'invoice']],
    'without a sign, only what fuel had'
  );
  const said = d.vatNotDeclared.lines[0].words;
  t.match(
    said.en,
    /as in order SO-\d+\. This sale is dated 05\/01\/2027, and no shipment/
  );
  t.match(said.vi, /theo đơn hàng SO-\d+\. .* đừng duyệt/);
  t.match(said.pl, /tak jak zamówienie SO-\d+\. .* nie zatwierdzaj/);
  // The other two once their items have VAT: asked, not refused.
  await c.toTen('Dầu hỏa');
  await c.toTen('Jet A1');
  t.deepEqual(asked(await c.asksNow(d.draft.name)), [
    [1, NONE, null, 'order', 'none', JAN, 'invoice'],
    [2, KCT, TEN, 'order', 'none', JAN, 'invoice'],
    [3, null, TEN, 'order', 'none', JAN, 'invoice'],
  ]);
  const b = await c.write('request_batch_approval', {
    documents: [{ schemaName: SI, name: d.draft.name }],
  });
  // Line 3, without a tax, takes its item's when it is asked for.
  t.deepEqual(
    asked({ vatNotDeclared: b.batch.vatsNotDeclared?.[0] })
      .map((l) => l[0])
      .slice(0, 2),
    [1, 2],
    'in a batch'
  );
  // Changed in the draft, and nothing is left to ask.
  await c.write('update_draft_invoice', {
    schemaName: SI,
    name: d.draft.name,
    party: 'KH',
    date: JAN,
    items: ['Dầu diesel', 'Dầu hỏa', 'Jet A1'].map((x) => c.line(x, TEN)),
  });
  t.equal(await vatNotDeclaredNote(await c.doc(SI, d.draft.name)), null);
  t.end();
});

test('a quote, directly and by an order made from it in January', async (t) => {
  const c = await company();
  await c.item('Dầu diesel', NONE);
  const quote = async () =>
    (
      await c.write('create_draft_quote', {
        party: 'KH',
        date: DEC,
        items: [c.line('Dầu diesel', NONE)],
      })
    ).name as string;
  const [one, two] = [await quote(), await quote()];
  january();
  const d = await c.write('convert_quote_to_invoice', {
    quote: one,
    date: JAN,
  });
  t.deepEqual(asked(d.invoice), [
    [1, NONE, null, 'quote', 'none', JAN, 'invoice'],
  ]);
  await c.toTen('Dầu diesel');
  const again = (lineTaxes?: Any) =>
    c.write('convert_quote_to_invoice', {
      quote: two,
      date: JAN,
      ...(lineTaxes ? { lineTaxes } : {}),
    });
  const no = await refusal(again());
  t.equal(no?.reason, 'VAT_NOT_DECLARED');
  t.match(no?.message ?? '', /line 1, Dầu diesel: quote \S+ has it/);
  const ok = await again([{ line: 1, tax: TEN }]);
  t.deepEqual(await c.taxes(ok.invoice.name), [TEN]);
  // An order made in January with the tax of before.
  const late = await c.order([c.line('Dầu diesel', NONE)], '2027-01-02');
  t.equal((await refusal(c.invoice(late)))?.reason, 'VAT_NOT_DECLARED');
  t.end();
});

test('a recurring sale is drafted, and asked about', async (t) => {
  const c = await company();
  await c.item('Dầu diesel', NONE);
  await c.write('create_recurring_template', {
    name: 'Dầu hằng tháng',
    documentType: SI,
    body: { party: 'KH', items: [c.line('Dầu diesel', NONE)] },
    frequency: 'monthly',
    dayOfMonth: 2,
    startDate: '2026-12-02',
  });
  january();
  const run = await c.write('draft_due_recurring', { asOf: JAN });
  const [dec, jan] = run.drafted ?? run.periods ?? run.results;
  t.notOk(dec.warning, 'December is right');
  t.match(jan.warning ?? '', /as in the recurring document Dầu hằng tháng\./);
  const [note] = asked({
    vatNotDeclared: await vatNotDeclaredNote(await c.doc(SI, jan.name)),
  });
  t.deepEqual(note?.slice(0, 5), [1, NONE, null, 'recurring', 'none']);
  t.end();
});

test('delivered in December, invoiced in January: asked in both directions', async (t) => {
  const c = await company();
  await c.item('Dầu diesel', NONE, true);
  const so = await c.order([c.line('Dầu diesel', NONE)]);
  const left = await c.ship(so, DEC, 4);
  const plain = await c.write('create_draft_shipment', {
    party: 'KH',
    date: '2026-12-31',
    items: [
      {
        item: 'Dầu diesel',
        quantity: 3,
        rate: '20000',
        location: c.location,
      },
    ],
  });
  await c.post('Shipment', plain.name);
  january();
  const fromPlain = () =>
    c.write('draft_invoice_from_shipment', { shipment: plain.name, date: JAN });
  const old = await fromPlain();
  t.notOk(old.vatNotDeclared, 'none declared, and it left in December');
  await c.write('discard_draft', { schemaName: SI, name: old.name });
  await c.toTen('Dầu diesel');
  const now = await fromPlain();
  t.deepEqual(
    asked(now),
    [[1, TEN, TEN, null, 'all', '2026-12-31', 'shipment']],
    'the item was on none that day'
  );
  t.match(
    now.vatNotDeclared.message,
    /has VAT \(VAT-10-OUT\), and this item had none declared before\. The goods left on 31\/12\/2026 \(posted shipment\)\..*give this line VAT-KKKNT-OUT\./
  );
  const orderItem = (await c.read('get_order', { order: so })).order.progress
    .lines[0].orderItem;
  const four = (more: Any = {}) =>
    c.invoice(so, { lines: [{ orderItem, quantity: 4 }], ...more });
  const kept = await four();
  t.deepEqual(await c.taxes(kept.draft.name), [NONE]);
  t.notOk(kept.vatNotDeclared, 'right as it is, though the item is on 10% now');
  await c.write('discard_draft', { schemaName: SI, name: kept.draft.name });
  const ten = await four({ lineTaxes: [{ line: 1, tax: TEN }] });
  t.deepEqual(asked(ten), [[1, TEN, TEN, 'order', 'all', DEC, 'shipment']]);
  await c.write('discard_draft', { schemaName: SI, name: ten.draft.name });
  // The rest leaves in January: one line can't have both.
  const later = await c.ship(so, '2027-01-04', 6);
  const no = await refusal(c.invoice(so));
  t.match(no?.message ?? '', /only part of its goods left by 2026-12-31/);
  const both = await c.invoice(so, { lineTaxes: [{ line: 1, tax: NONE }] });
  t.deepEqual(asked(both), [[1, NONE, TEN, 'order', 'part', DEC, 'shipment']]);
  t.match(
    both.vatNotDeclared.message,
    /one invoice from each shipment, first for what left by 31\/12\/2026 .*ask which is right/
  );
  // Right also when January's part is the first.
  await c.write('discard_draft', { schemaName: SI, name: both.draft.name });
  for (const [shipment, tax] of [
    [later, TEN],
    [left, NONE],
  ]) {
    const d = await c.write('draft_invoice_from_shipment', {
      shipment,
      date: JAN,
      lineTaxes: [{ line: 1, tax }],
    });
    t.deepEqual(await c.taxes(d.name), [tax]);
    t.notOk(d.vatNotDeclared, `${tax}: nothing left to ask`);
  }
  // By the drafter's word, with no shipment.
  const said = await c.order([c.line('Dầu diesel', NONE, 2)]);
  const word = await c.invoice(said, { deliveredOn: DEC });
  t.deepEqual(asked(word), [[1, NONE, TEN, 'order', 'all', DEC, 'stated']]);
  t.deepEqual(
    asked(await c.asksNow(word.draft.name)),
    asked(word),
    'the approval says the same as the answer'
  );
  t.end();
});

test('a typed sale is asked about; lubricant, a bill and a credit note are not', async (t) => {
  const c = await company();
  await c.item('Nhớt', TEN, true);
  await c.item('Dầu diesel', NONE);
  await c.write('update_item', { name: 'Dầu diesel', tax: NONE });
  const so = await c.order([c.line('Nhớt', TEN)]);
  await c.ship(so, DEC);
  const bought = await c.write('create_draft_purchase_order', {
    party: 'NCC',
    date: DEC,
    items: [c.line('Dầu diesel', 'VAT-KKKNT-IN')],
  });
  await c
    .write('confirm_order', {
      schemaName: 'PurchaseOrder',
      name: bought.name,
    })
    .catch(() => c.write('confirm_order', { order: bought.name }));
  const sold = await c.write('create_draft_sales_invoice', {
    party: 'KH',
    date: '2026-12-29',
    items: [c.line('Dầu diesel', NONE)],
  });
  await c.post(SI, sold.name);
  january();
  t.notOk((await c.invoice(so)).vatNotDeclared, 'lubricant at 10%');
  await c.toTen('Dầu diesel');
  const bill = await c.write('draft_invoice_from_order', {
    order: bought.name,
    date: JAN,
  });
  t.equal(bill.draft.schemaName, 'PurchaseInvoice');
  t.notOk(bill.vatNotDeclared, 'a bill is kept as issued');
  const back = await c
    .write('create_draft_return', {
      schemaName: SI,
      name: sold.name,
      date: JAN,
    })
    .catch((e: Error) => ({ error: e.message }));
  t.notOk((back as Any).vatNotDeclared, JSON.stringify(back).slice(0, 200));
  const typed = await c.write('create_draft_sales_invoice', {
    party: 'KH',
    date: JAN,
    items: [c.line('Dầu diesel', NONE)],
  });
  t.deepEqual(
    asked(typed),
    [[1, NONE, TEN, null, 'none', JAN, 'invoice']],
    'typed: asked, never refused'
  );
  // Rightly not declared, and no longer asked about once the turn is over.
  pinClock('2027-06-10T10:00:00+07:00');
  await c.item('Bồi thường', NONE);
  const later = await c.write('create_draft_sales_invoice', {
    party: 'KH',
    date: '2027-06-10',
    items: [c.line('Bồi thường', NONE), c.line('Dầu diesel', NONE)],
  });
  t.deepEqual(
    asked(later).map((l) => l[0]),
    [2]
  );
  t.end();
});

test('who pays VAT on revenue is not asked; not known, only asked', async (t) => {
  for (const [name, type, settings, asks] of [
    ['a household', 'household', null, false],
    ['a micro-enterprise on revenue', 'micro', group(1), false],
    [
      'the direct method',
      'tt133',
      { vatMethod: { method: 'direct', effectiveFrom: '2026-01-01' } },
      false,
    ],
    ['nobody said', 'tt133', null, true],
  ] as const) {
    const c = await company(type, settings);
    await c.item('Dầu diesel', NONE);
    const so = await c.order([c.line('Dầu diesel', NONE)]);
    january();
    await c.toTen('Dầu diesel');
    const d = await c.invoice(so);
    t.deepEqual(await c.taxes(d.draft.name), [NONE], name);
    t.equal(Boolean(d.vatNotDeclared), asks, `${name}: asked`);
    if (asks)
      t.match(
        d.vatNotDeclared.message,
        /as a share of its revenue\? Then it adds none/
      );
  }
  t.end();
});

test('an extension moves one date', async (t) => {
  const c = await company();
  await c.item('Dầu diesel', NONE);
  const so = await c.order([c.line('Dầu diesel', NONE)]);
  january();
  await c.toTen('Dầu diesel');
  const was = { ...VN_FUEL_VAT_RELIEF };
  Object.assign(VN_FUEL_VAT_RELIEF, {
    through: '2027-06-30',
    askedThrough: '2027-07-31',
    toldThrough: '2027-10-31',
  });
  const d = await c
    .invoice(so)
    .finally(() => Object.assign(VN_FUEL_VAT_RELIEF, was));
  t.notOk(d.vatNotDeclared, 'neither refused nor asked');
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
