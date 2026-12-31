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
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { vatNotDeclaredNote } from '../fuelVat';
import { Any, closeAll, Company, group, make, TOKEN } from './vatCompany287';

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
      items: [{ item: name, quantity: 80, rate: '9000', location: c.location }],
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
    /line 2, Dầu diesel: order SO-\d+ has it on VAT-KKKNT-OUT, .* the item is on VAT-10-OUT now\..* the day of delivery normally counts.* lineTaxes \{ line: 2, tax \}: no shipment shows when it was delivered \(this sale is dated 2027-01-05\).*Nothing was saved\./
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
  // Line 3 was saved without a tax, and keeps none when it is asked for.
  t.deepEqual(
    asked({ vatNotDeclared: b.batch.vatsNotDeclared?.[0] }).map((l) => l[0]),
    [1, 2, 3],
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

test('dated in December, but a shipment shows that it left in January', async (t) => {
  const c = await company();
  const { ship, order } = c;
  await c.item('Dầu diesel', NONE, true);
  const LAST = '2026-12-31';
  const dated = async (from: string, more: Any = {}) =>
    (await c.invoice(from, { date: LAST, ...more })).draft.name as string;
  const now = async (name: string) => asked(await c.asksNow(name));
  const tenOf = () => order([c.line('Dầu diesel', NONE)]);
  const [all, part, some, right, none] = [
    await tenOf(),
    await tenOf(),
    await tenOf(),
    await tenOf(),
    await tenOf(),
  ];
  const names = {
    all: await dated(all),
    part: await dated(part),
    some: await dated(some),
    right: await dated(right),
    none: await dated(none),
  };
  await ship(part, DEC, 4);
  await ship(some, DEC, 4);
  await ship(right, LAST);
  for (const name of Object.values(names))
    t.deepEqual(await now(name), [], 'nothing left in January yet');

  january();
  await ship(all, '2027-01-04');
  await ship(part, '2027-01-02', 6);
  await ship(some, '2027-01-02', 3);
  const later = [1, NONE, null, 'order', 'none', '2027-01-04', 'shipment'];
  const partly = [1, NONE, null, 'order', 'part', DEC, 'shipment'];
  t.deepEqual(await now(names.all), [later], 'all of it');
  t.deepEqual(await now(names.part), [partly], 'a part of it');
  t.deepEqual(await now(names.some), [partly], 'and some not shipped at all');
  t.deepEqual(await now(names.right), [], 'left on the last day');
  t.deepEqual(await now(names.none), [], 'not shipped');
  const words = async (name: string) =>
    (await c.asksNow(name)).vatNotDeclared!.lines[0].words;
  const said = await words(names.all);
  t.match(
    said.en,
    /These goods left from 04\/01\/2027 on \(posted shipment\), but this sale is dated 31\/12\/2026\. If it isn’t fuel, .* Is it fuel\? When did the buyer take ownership .* ask your accountant first\.$/
  );
  t.match(said.vi, /xuất từ ngày 04\/01\/2027 .* ghi ngày 31\/12\/2026/);
  t.match(said.pl, /wydano od 04\/01\/2027 .* ma datę 31\/12\/2026/);
  t.match(
    (await words(names.part)).en,
    /Part of these goods left on 30\/12\/2026 .*, some left after 31\/12\/2026, but .* Is it fuel\? When did the buyer take ownership/
  );

  // Made now, with December's date: asked, and not refused.
  await c.toTen('Dầu diesel');
  await c.write('discard_draft', { schemaName: SI, name: names.all });
  const made = await c.invoice(all, { date: LAST });
  t.deepEqual(asked(made), [
    [1, NONE, TEN, 'order', 'none', '2027-01-04', 'shipment'],
  ]);
  await c.write('discard_draft', { schemaName: SI, name: made.draft.name });
  const ten = await c.invoice(all, {
    date: LAST,
    lineTaxes: [{ line: 1, tax: TEN }],
  });
  t.notOk(ten.vatNotDeclared, 'at 10% nothing is asked');
  t.end();
});

test('approved before it left: the answer that posts it says so', async (t) => {
  const c = await company();
  await c.item('Dầu diesel', NONE, true);
  const orders = [];
  for (let i = 0; i < 4; i++)
    orders.push(await c.order([c.line('Dầu diesel', NONE)]));
  const names: string[] = [];
  for (const so of orders)
    names.push((await c.invoice(so, { date: '2026-12-31' })).draft.name);
  const approve = async (id: string, isBatch = false) => {
    const said = {
      ...{ decision: 'approve', approverId: 'Chủ', approverKind: 'human' },
      reason: 'ok',
    } as Any;
    await (isBatch ? decideBatch : decideApproval)(c.fyo, id, said, TOKEN);
  };
  for (const name of names.slice(0, 2)) {
    const a = await c.write('request_approval', { schemaName: SI, name });
    t.notOk(a.approval.vatNotDeclared, 'nothing to ask yet');
    await approve(a.approval.id);
  }
  const b = await c.write('request_batch_approval', {
    documents: names.slice(2).map((name) => ({ schemaName: SI, name })),
  });
  await approve(b.batch.id, true);
  january();
  await c.ship(orders[0], '2027-01-04');
  await c.ship(orders[2], '2027-01-04');
  const post = (name: string) =>
    c.write('submit_document', { schemaName: SI, name });
  const { fuelLeftLater } = await post(names[0]);
  t.deepEqual(fuelLeftLater?.lines, [1]);
  t.match(
    fuelLeftLater?.message ?? '',
    /is posted, as approved\. .*left from 04\/01\/2027 on .* Tell the Human, and ask whether any of it is fuel\. If it is, 10% may apply to the part transferred after 31\/12\/2026, unless the relief is extended: their accountant has to check the transfer date, .* Change nothing before they answer\.$/
  );
  t.notOk(
    /don’t approve/.test(fuelLeftLater?.message ?? ''),
    'too late for it'
  );
  t.equal(
    await vatNotDeclaredNote(await c.doc(SI, names[0])),
    null,
    'said once: a posted sale isn’t asked about again'
  );
  t.notOk((await post(names[1])).fuelLeftLater, 'one not shipped');
  const out = await c.write('submit_batch', { batchId: b.batch.id });
  t.deepEqual(
    out.fuelLeftLater?.map((x: Any) => [x.name, x.lines]),
    [[names[2], [1]]],
    'in a batch by its name'
  );
  t.end();
});

test('posted in December, shipped in January: the shipment says so', async (t) => {
  const c = await company();
  await c.item('Dầu diesel', NONE, true);
  await c.item('Dầu nhờn', TEN, true);
  await c.item('Dầu hỏa', NONE, true);
  const LAST = '2026-12-31';
  const typed = async (items: Any[]) => {
    const d = await c.write('create_draft_sales_invoice', {
      party: 'KH',
      date: LAST,
      items,
    });
    await c.post(SI, d.name);
    return d.name as string;
  };
  const billed = async (so: string, quantity?: number) => {
    const { order } = await c.read('get_order', { order: so });
    const lines = [{ orderItem: order.progress.lines[0].orderItem, quantity }];
    const d = await c.invoice(so, {
      date: LAST,
      ...(quantity ? { lines } : {}),
    });
    await c.post(SI, d.draft.name);
    return d.draft.name as string;
  };
  /** The shipment of a sale or an order, posted by the tool or in a batch. */
  const posts = async (docs: Any[], isBatch = false): Promise<Any> => {
    const said = {
      ...{ decision: 'approve', approverId: 'Chủ', approverKind: 'human' },
      reason: 'ok',
    } as Any;
    if (isBatch) {
      const { batch } = await c.write('request_batch_approval', {
        documents: docs,
      });
      await decideBatch(c.fyo, batch.id, said, TOKEN);
      return c.write('submit_batch', { batchId: batch.id });
    }
    const { approval } = await c.write('request_approval', docs[0]);
    await decideApproval(c.fyo, approval.id, said, TOKEN);
    return c.write('submit_document', docs[0]);
  };
  const ofOrder = async (
    so: string,
    date: string,
    quantity?: number,
    line = 1
  ) => {
    const { order } = await c.read('get_order', { order: so });
    const { orderItem } = order.progress.lines[line - 1];
    const lines = [{ orderItem, quantity }];
    const { draft } = await c.write('draft_shipment_from_order', {
      order: so,
      date,
      location: c.location,
      ...(quantity ? { lines } : {}),
    });
    return { schemaName: 'Shipment', name: draft.name as string };
  };
  const ofSale = async (invoice: string, date: string, quantity?: number) => {
    const { name } = await c.write('draft_shipment_from_invoice', {
      invoice,
      date,
      location: c.location,
    });
    if (quantity) {
      const s = await c.doc('Shipment', name);
      await (s.items as Any[])[0].set('quantity', quantity);
      await s.sync();
    }
    return { schemaName: 'Shipment', name: name as string };
  };
  const diesel = c.line('Dầu diesel', NONE);

  const orders = [];
  for (let i = 0; i < 4; i++) orders.push(await c.order([diesel]));
  const [whole, inTime, batch, twice] = orders;
  const sales = [];
  for (const so of [whole, inTime, batch]) sales.push(await billed(so));
  // Only the first 6 are invoiced in December, and they left then.
  await billed(twice, 6);
  await c.ship(twice, DEC, 6);
  const both = await c.order([
    c.line('Dầu diesel', NONE, 2),
    c.line('Dầu hỏa', NONE, 2),
  ]);
  const late = await c.order([c.line('Dầu diesel', NONE, 4)]);
  const [ofBoth, ofLate] = [await billed(both), await billed(late)];
  const three = [c.line('Dầu diesel', NONE, 3)];
  const [credited, partly, less, back] = [
    await c.order(three),
    await c.order(three),
    await c.order(three),
    await c.order(three),
  ];
  const [ofCredited, ofPartly, ofLess, ofBack] = [
    await billed(credited),
    await billed(partly),
    await billed(less),
    await billed(back),
  ];
  await c.ship(partly, DEC, 2);
  await c.ship(back, DEC, 2);
  const five = c.line('Dầu diesel', NONE, 5);
  const own = await typed([c.line('Dầu nhờn', TEN, 2), five]);
  const parts = await typed([five]);
  t.notOk(
    (await posts([await ofOrder(inTime, LAST)])).fuelInvoicedBefore,
    'left on the last day'
  );
  t.notOk(
    (await posts([await ofSale(parts, DEC, 4)])).fuelInvoicedBefore,
    'a part in December: nothing to say'
  );

  january();
  const first = await posts([await ofOrder(whole, '2027-01-04')]);
  t.deepEqual(first.fuelInvoicedBefore?.invoices, [
    { name: sales[0], lines: [1] },
  ]);
  t.match(
    first.fuelInvoicedBefore?.message ?? '',
    /is posted\. SINV-\d+ was posted before\. Pacioli can’t tell: .*left from 04\/01\/2027 on \(posted shipment\), but this sale is dated 31\/12\/2026.*Tell the Human, and ask whether any of it is fuel\./
  );
  const its = await posts([await ofSale(own, '2027-01-05')]);
  t.deepEqual(
    its.fuelInvoicedBefore?.invoices,
    [{ name: own, lines: [2] }],
    'made from the sale itself: its line without VAT'
  );
  const rest = await posts([await ofSale(parts, '2027-01-05')]);
  t.deepEqual(rest.fuelInvoicedBefore?.invoices, [{ name: parts, lines: [1] }]);
  t.match(
    rest.fuelInvoicedBefore?.message ?? '',
    /Part of these goods left on 30\/12\/2026 \(posted shipment\), some left after 31\/12\/2026/
  );
  t.notOk(
    (await posts([await ofOrder(twice, '2027-01-05')])).fuelInvoicedBefore,
    'the units that December’s invoice doesn’t have'
  );
  for (const [line, date] of [
    [1, '2027-01-04'],
    [2, '2027-01-05'],
  ] as const)
    t.deepEqual(
      (await posts([await ofOrder(both, date, 2, line)])).fuelInvoicedBefore
        ?.invoices,
      [{ name: ofBoth, lines: [line] }],
      `only what this shipment delivers: line ${line}`
    );
  t.deepEqual(
    (await posts([await ofOrder(late, '2027-01-05', 3)])).fuelInvoicedBefore
      ?.invoices,
    [{ name: ofLate, lines: [1] }]
  );
  t.notOk(
    (await posts([await ofOrder(late, DEC, 1)])).fuelInvoicedBefore,
    'December’s part, entered after January’s: it left in time'
  );
  // Corrected before the goods leave: credited, and sold again at 10%.
  const credits = async (invoice: string, quantity: number) => {
    const note = await c.write('create_draft_credit_note', {
      ...{ invoiceType: SI, invoice, date: '2027-01-04' },
      lines: [{ item: 'Dầu diesel', quantity }],
      returnReason: 'sai thuế',
    });
    await c.post(SI, note.name);
    return note.name as string;
  };
  await credits(ofCredited, 3);
  await credits(ofPartly, 1);
  await credits(ofLess, 1);
  t.notOk(
    (await posts([await ofOrder(credited, '2027-01-05')])).fuelInvoicedBefore,
    'a sale credited in full'
  );
  t.notOk(
    (await posts([await ofOrder(partly, '2027-01-05', 1)])).fuelInvoicedBefore,
    'January’s part credited: what is still billed left in time'
  );
  t.deepEqual(
    (await posts([await ofOrder(less, '2027-01-05', 2)])).fuelInvoicedBefore
      ?.invoices,
    [{ name: ofLess, lines: [1] }],
    'one unit credited, the others leave in January'
  );
  // One that left in December comes back: 2 are billed, 1 of them left in time.
  const { drafts } = await c.write('draft_stock_return_for_note', {
    ...{ invoiceType: SI, note: await credits(ofBack, 1) },
  });
  for (const d of drafts) await c.post('Shipment', d.name);
  t.deepEqual(
    (await posts([await ofOrder(back, '2027-01-05', 1)])).fuelInvoicedBefore
      ?.invoices,
    [{ name: ofBack, lines: [1] }],
    'December goods that came back hide no January goods'
  );
  const out = await posts([await ofOrder(batch, '2027-01-05')], true);
  t.deepEqual(
    out.fuelInvoicedBefore?.map((x: Any) => x.invoices),
    [[{ name: sales[2], lines: [1] }]],
    'in a batch'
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
        /First confirm how you pay VAT\. If you pay it on revenue, do not add 10% to this line\. .+ If it is fuel/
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
