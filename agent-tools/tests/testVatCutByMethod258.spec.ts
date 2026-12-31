/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 258: from 1 January 2027 a sale at 8 % is refused, and what the
 * refusal says to do goes by how the company pays VAT. Only one on the
 * deduction method is sent to VAT-10-OUT: one that pays VAT on its revenue
 * would charge its customer 10 % on top (agent-tools/vatCutMethod.ts). Then
 * the way that works for it: a typed sale, an old order, an old quote and a
 * sale at the till. Synthetic companies (shared rule 9).
 */
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { handleApprovalsRequest } from '../approverHttp';
import { serializeInvoice } from '../helpers';
import { handleTillRequest } from '../till/tillHttp';
import { vatCutNote } from '../vatCut';
import { CONFIRM_METHOD } from '../vatCutMethod';
import { Any, closeAll, group, make, TOKEN } from './vatCompany287';

const DECEMBER = '2026-12-28T10:00:00+07:00';
const LAST = '2026-12-31';
const JANUARY = '2027-01-01T10:00:00+07:00';
const D = '2027-01-01';
const SERVICE = 'Tư vấn mẫu';
const GOODS = 'Kệ mẫu';
const HUMAN = { approverId: 'Chủ', approverKind: 'human' };
const LAW = 'Nghị quyết mẫu 999/2027/QH16';
/** finance-architect's words, 31 December 2026. */
const REVENUE =
  'This business pays VAT on revenue. Do not replace 8% with VAT-10-OUT. Ask the owner to confirm the applicable revenue percentage and any relief with their accountant before changing the draft.';
const ASK = 'Nobody has said yet how this business pays VAT: ask the owner';
const USE = 'Use VAT-10-OUT, the usual rate, or another template.';

const method = (name: string, effectiveFrom = '2026-01-01') => ({
  vatMethod: { method: name, effectiveFrom },
});
type Pays = 'deduction' | 'onRevenue' | 'unknown';
const KINDS: [string, Pays, string | null, Any][] = [
  ['direct method', 'onRevenue', null, method('direct')],
  ['household', 'onRevenue', 'household', undefined],
  ['micro, tax group 1', 'onRevenue', 'micro', group(1)],
  ['not said', 'unknown', null, undefined],
  ['micro, group not said', 'unknown', 'micro', undefined],
  ['deduction', 'deduction', null, method('deduction')],
];

const line = (more: Any = {}) => ({
  ...{ item: SERVICE, quantity: 1, rate: '1000000', tax: 'VAT-8-OUT' },
  ...more,
});

/** A company in December: its items at 8 %, racks in stock, old papers. */
async function company(type: string | null, settings: Any) {
  pinClock(DECEMBER);
  const c = await make(type, settings);
  const { write } = c;
  await write('create_item', {
    ...{ name: SERVICE, for: 'Both', itemType: 'Service' },
    ...{ incomeAccount: c.acc('5113'), expenseAccount: c.acc('6422') },
    ...{ rate: '1000000', tax: 'VAT-8-OUT' },
  });
  await write('create_item', {
    ...{ name: GOODS, for: 'Both', itemType: 'Product', trackItem: true },
    ...{ incomeAccount: c.acc('5111'), rate: '1000000', tax: 'VAT-8-OUT' },
  });
  const r = await write('create_draft_purchase_receipt', {
    ...{ party: 'NCC', date: '2026-12-01' },
    items: [
      { item: GOODS, quantity: 50, rate: '600000', location: c.location },
    ],
  });
  await c.post('PurchaseReceipt', r.name);
  const order = async (its: Any = line()) => {
    const so = await write('create_draft_sales_order', {
      ...{ party: 'KH', date: '2026-12-20', items: [its] },
    });
    await write('confirm_order', { order: so.name });
    return so;
  };
  const ship = async (so: Any, date: string, quantity: number) => {
    const { orderItem } = so.progress.lines[0];
    const s = await write('draft_shipment_from_order', {
      ...{ order: so.name, date, location: c.location },
      lines: [{ orderItem, quantity }],
    });
    await c.post('Shipment', s.draft.name);
    return s.draft.name as string;
  };
  const quote = await write('create_draft_quote', {
    ...{ party: 'KH', date: '2026-12-20', items: [line()] },
  });
  const typed = (its: Any = line(), date = D, more: Any = {}) =>
    write('create_draft_sales_invoice', {
      ...{ party: 'KH', date, items: [its], ...more },
    });
  const fromOrder = (name: string, date = D, more: Any = {}) =>
    write('draft_invoice_from_order', { order: name, date, ...more });
  const fromQuote = (date = D, more: Any = {}) =>
    write('convert_quote_to_invoice', { quote: quote.name, date, ...more });
  /** A saved draft's total, and its first line's quantity and tax. */
  const saved = async (name: string) => {
    const { grandTotal, items } = (await c.doc('SalesInvoice', name)) as Any;
    return [grandTotal.float, items[0].quantity, items[0].tax ?? null];
  };
  return { ...c, saved, order, ship, quote, typed, fromOrder, fromQuote };
}

/** The refusal of 8 %: its text, and its first issue's params. */
async function refusal(work: Promise<unknown>) {
  try {
    await work;
  } catch (e) {
    const { message, details } = e as Any;
    const said = details?.draftCode === 'VAT_CUT_ENDED';
    return { said, message, params: details?.issues?.[0]?.params };
  }
  return { said: false, message: 'not refused', params: null };
}

for (const [kind, pays, type, settings] of KINDS)
  test(`${kind}: what a sale at 8% is told`, async (t) => {
    const c = await company(type, settings);
    const services = await c.order();
    const racks = () => c.order(line({ item: GOODS, quantity: 10 }));
    const split = await racks();
    await c.ship(split, LAST, 4);
    const recurring = await c.write('create_recurring_template', {
      ...{ name: 'Phí tháng', documentType: 'SalesInvoice' },
      ...{ body: { party: 'KH', items: [line()] }, frequency: 'monthly' },
      ...{ dayOfMonth: 1, startDate: '2026-12-01' },
    });
    t.ok(recurring, 'December: set up');
    await c.write('draft_due_recurring', { asOf: LAST });
    const inTime = await c.typed(line(), LAST);
    t.deepEqual(
      await c.saved(inTime.name),
      [1080000, 1, 'VAT-8-OUT'],
      '31 December: 8% is kept'
    );
    const old = await c.fromOrder(services.name, LAST);
    t.equal((await c.saved(old.draft.name))[0], 1080000, 'and from an order');
    for (const { name } of [inTime, old.draft])
      await c.write('discard_draft', { schemaName: 'SalesInvoice', name });

    pinClock(JANUARY);
    await c.ship(split, D, 6);
    const said = {
      typed: await refusal(c.typed()),
      order: await refusal(c.fromOrder(services.name)),
      quote: await refusal(c.fromQuote()),
      'split order': await refusal(c.fromOrder(split.name)),
    };
    for (const [from, r] of Object.entries(said)) {
      t.ok(r.said, `${from}: refused`);
      t.equal(
        r.params?.usual,
        pays === 'onRevenue' ? null : 'VAT-10-OUT',
        `${from}: the template in its params`
      );
      t.equal(
        r.params?.paysVat,
        pays === 'deduction' ? undefined : pays,
        `${from}: how it pays, in its params`
      );
      t.equal(r.message.includes(REVENUE), pays === 'onRevenue', `${from}: 1`);
      t.equal(r.message.includes(ASK), pays === 'unknown', `${from}: 2`);
      t.equal(
        /(use|with|to) VAT-10-OUT, the usual rate/i.test(r.message),
        pays !== 'onRevenue',
        `${from}: a template is named to use`
      );
      const [first, ten] = [
        r.message.indexOf(ASK),
        r.message.indexOf(', the usual rate'),
      ];
      if (pays === 'unknown') t.ok(first < ten, `${from}: the method first`);
      if (pays === 'onRevenue')
        t.notOk(/deliveredOn|at 8%/.test(r.message), `${from}: no way to 8%`);
      t.match(r.message, /Nothing was saved\.$/, `${from}: nothing saved`);
    }
    if (pays === 'deduction')
      t.ok(said.typed.message.includes(USE), 'as before');

    const due = await c.write('draft_due_recurring', { asOf: D });
    const text = JSON.stringify(due);
    t.ok(text.includes('VAT_CUT_ENDED'), 'the recurring sale is skipped');
    t.equal(
      text.includes('Do not replace 8% with VAT-10-OUT'),
      pays === 'onRevenue'
    );
    t.equal(text.includes(ASK), pays === 'unknown');
    t.equal(
      text.includes("the body's tax to VAT-10-OUT"),
      pays !== 'onRevenue'
    );
    t.equal(
      text.includes("If it uses the deduction method, change the body's tax"),
      pays === 'unknown',
      'only on the deduction method'
    );
    t.equal(
      text.includes('draft it by hand with create_draft_sales_invoice'),
      pays !== 'onRevenue',
      'no 8% by hand either'
    );

    const offer = await c.write('create_draft_quote', {
      ...{ party: 'KH', date: D, items: [line()] },
    });
    const made = await c.write('create_item', {
      ...{ name: 'Mới', for: 'Sales', itemType: 'Service' },
      ...{ incomeAccount: c.acc('5113'), expenseAccount: c.acc('6422') },
      tax: 'VAT-8-OUT',
    });
    for (const [what, x] of [
      ['a quote', offer],
      ['an item', made],
    ] as const) {
      const { message } = x.vatCutEnded;
      t.equal(
        message.includes('Do not replace 8% with VAT-10-OUT'),
        pays === 'onRevenue',
        `${what}: on revenue`
      );
      t.equal(message.includes(ASK), pays === 'unknown', `${what}: not said`);
      t.equal(/usual (rate is )?10%/.test(message), pays !== 'onRevenue', what);
    }
    // Before the tax comes off or the price goes up.
    const groupFirst = (said: string) =>
      said.indexOf('stop before changing the item or selling it') <
        said.search(/take the tax off|remove the separate tax/) &&
      said.includes("Don't sell existing stock under a new item.");
    if (pays === 'onRevenue') {
      t.ok(groupFirst(made.vatCutEnded.message), 'an item: its group first');
      t.ok(groupFirst(text), 'a recurring sale: the same');
    }
    if (pays === 'onRevenue') {
      const d = await c.typed(line(), D, { deliveredOn: LAST });
      t.equal(d.vatCut.lines[0].usual, null, 'the note names no template');
      await c.write('discard_draft', {
        ...{ schemaName: 'SalesInvoice', name: d.name },
      });
    }

    const status = await c.read('get_vat_cut_status');
    t.deepEqual(
      [status.onRevenue, status.vatUnknown, status.items[0].usual],
      [
        pays === 'onRevenue',
        pays === 'unknown',
        pays === 'onRevenue' ? null : 'VAT-10-OUT',
      ],
      'get_vat_cut_status'
    );
    t.equal(status.whatToDo.includes(ASK), pays === 'unknown', 'what to do');
    t.equal(/10% is the usual/.test(status.whatToDo), pays !== 'onRevenue');
    t.equal(
      /deliveredOn|unless delivered by/.test(status.whatToDo),
      pays !== 'onRevenue',
      'the way to 8% for December'
    );
    if (pays === 'onRevenue') t.ok(groupFirst(status.whatToDo), 'the group');

    // Recorded by the owner: 8 % goes on, for everybody.
    await c.set({
      vatCutExtensions: {
        cuts: [{ from: D, through: '2027-06-30', basis: LAW }],
      },
    });
    const goesOn = await c.typed();
    t.equal(
      (await c.saved(goesOn.name))[2],
      'VAT-8-OUT',
      'extended: 8% is kept'
    );
    t.end();
  });

test('more at 8% than left in time: by method too', async (t) => {
  for (const [kind, pays, type, settings] of KINDS) {
    const c = await company(type, settings);
    const so = await c.order(line({ item: GOODS, quantity: 10 }));
    await c.ship(so, LAST, 3);
    const second = await c.ship(so, LAST, 3);
    pinClock(JANUARY);
    // Five of the six that left in time are billed, so one is left.
    const { orderItem } = so.progress.lines[0];
    const five = await c.fromOrder(so.name, D, {
      lines: [{ orderItem, quantity: 5 }],
    });
    t.deepEqual(
      await c.saved(five.draft.name),
      [5400000, 5, 'VAT-8-OUT'],
      `${kind}: what left in time keeps 8%`
    );
    const r = await refusal(
      c.write('draft_invoice_from_shipment', { shipment: second, date: D })
    );
    t.ok(r.said, `${kind}: refused`);
    t.equal(r.params?.units, 1, `${kind}: one is left`);
    t.equal(r.message.includes(REVENUE), pays === 'onRevenue', `${kind}: 1`);
    t.equal(r.message.includes(ASK), pays === 'unknown', `${kind}: 2`);
    t.equal(
      r.message.includes('VAT-10-OUT; units that came back'),
      pays === 'deduction',
      `${kind}: as before`
    );
    t.equal(
      r.message.includes('this draft can have 1 at 8%, not 3'),
      pays !== 'onRevenue',
      `${kind}: how many at 8%`
    );
    t.equal(r.params?.usual, pays === 'onRevenue' ? null : 'VAT-10-OUT', kind);
  }
  t.end();
});

test('on revenue: what the refusal says works, at the full price', async (t) => {
  for (const [kind, , type, settings] of KINDS.slice(0, 2)) {
    const c = await company(type, settings);
    const so = await c.order();
    pinClock(JANUARY);
    const no = await c.typed(line({ tax: null })).catch((e: Any) => e);
    t.match(
      no.message,
      /Don't name another template.*update_item \{ name: "Tư vấn mẫu", tax: null/,
      `${kind}: the item's own tax comes first`
    );
    await c.write('update_item', {
      ...{ name: SERVICE, tax: null, rate: '1080000' },
    });
    const paid = async (label: string, name: string) => {
      const before = await c.balances('131', '3331', '511');
      // As every tool's answer has the draft.
      const { vatOnDirectSale, vatCut } = (await serializeInvoice(
        c.fyo,
        await c.doc('SalesInvoice', name)
      )) as Any;
      await c.post('SalesInvoice', name);
      const after = await c.balances('131', '3331', '511');
      t.deepEqual(
        ['131', '3331', '511'].map((k) => after[k] - before[k]),
        [1080000, 0, -1080000],
        `${kind}, ${label}: the customer owes the price agreed, no VAT owed`
      );
      t.notOk(vatOnDirectSale ?? vatCut, `${kind}, ${label}: nothing to say`);
    };
    const full = line({ tax: null, rate: '1080000' });
    await paid('typed', (await c.typed(full)).name);

    // The old papers have the price before tax: it is put in.
    const lineTaxes = [{ line: 1, tax: null }];
    for (const [label, made] of [
      ['an old order', await c.fromOrder(so.name, D, { lineTaxes })],
      ['an old quote', await c.fromQuote(D, { lineTaxes })],
    ] as const) {
      const { name } = made.draft ?? made.invoice;
      t.equal(
        (await c.saved(name))[0],
        1000000,
        `${kind}, ${label}: before tax`
      );
      await c.write('update_draft_invoice', {
        ...{ schemaName: 'SalesInvoice', name, party: 'KH', date: D },
        items: [full],
      });
      t.equal((await c.saved(name))[0], 1080000, `${kind}, ${label}`);
      await paid(label, name);
    }

    // At the till, a sale through to its posting.
    await c.fyo.doc.getNewDoc('Location', { name: 'Quầy' }).sync();
    await c.fyo.doc
      .getNewDoc('POSProfile', { name: 'Quầy 1', inventory: 'Quầy' })
      .sync();
    let n = 0;
    const till = (parts: string[], body: Any) =>
      handleTillRequest(
        {
          ...{ method: 'POST', parts },
          body: {
            idempotencyKey: `cut-by-method-${kind.length}-${++n}`,
            ...body,
          },
          headers: { authorization: `Bearer ${TOKEN}` },
        } as Any,
        { getFyo: () => c.fyo } as Any
      ) as Promise<Any>;
    const opened = await till([], {
      ...{ openedBy: 'Mai', till: 'Quầy 1' },
      openingCount: [{ denomination: '500000', count: 1 }],
    });
    const before = await c.balances('3331', '511');
    const sold = await till([opened.payload.session.name, 'sales'], {
      ...{ customer: 'KH', draftedBy: 'Mai' },
      lines: [{ item: SERVICE, quantity: 1 }],
      payments: [{ method: 'Cash', amount: '1080000' }],
      expectedGrandTotal: '1080000',
    });
    t.equal(
      sold.status,
      200,
      `${kind}, till: ${JSON.stringify(sold.payload).slice(0, 200)}`
    );
    // The closing posts it, as at the end of a day.
    const closed = await till([opened.payload.session.name, 'close'], {
      ...{ closedBy: 'Mai', cashOut: null },
      closingCount: [
        { denomination: '500000', count: 3 },
        { denomination: '20000', count: 4 },
      ],
    });
    t.equal(closed.status, 200, `${kind}, till: closed`);
    for (const [action, body] of [
      ['decide', { ...HUMAN, decision: 'approve', reason: 'ok' }],
      ['post', { postedBy: 'Chủ' }],
    ] as const) {
      const r = (await handleApprovalsRequest(
        {
          ...{ method: 'POST', id: closed.payload.batch.id, action, body },
          headers: { authorization: `Bearer ${TOKEN}` },
        } as Any,
        { getFyo: () => c.fyo } as Any
      )) as Any;
      t.equal(r.status, 200, `${kind}, till: ${action}`);
    }
    const after = await c.balances('3331', '511');
    t.deepEqual(
      ['3331', '511'].map((k) => after[k] - before[k]),
      [0, -1080000],
      `${kind}, till: sold at the full price, no VAT owed`
    );
  }
  t.end();
});

test('a change to VAT on revenue on 1 January keeps the way to 8%', async (t) => {
  const c = await company(null, method('deduction'));
  await c.set(method('direct', D));
  const so = await c.order(line({ item: GOODS, quantity: 10 }));
  await c.ship(so, LAST, 4);
  pinClock(JANUARY);
  await c.ship(so, D, 6);
  const typed = await refusal(c.typed());
  t.ok(typed.message.includes(REVENUE), 'on revenue by now');
  t.match(
    typed.message,
    /by 2026-12-31: On the invoice date this business pays VAT on revenue\..* If they confirm 8%, give deliveredOn/,
    'delivered before: the accountant first'
  );
  const split = await refusal(c.fromOrder(so.name));
  t.match(
    split.message,
    /If part of the line left by 2026-12-31: On the invoice date .* If they confirm 8% for that part, invoice it first, on its own invoice\. For the rest: This business pays VAT on revenue\./
  );
  const kept = await c.typed(line(), D, { deliveredOn: '2026-12-30' });
  t.equal(
    (await c.saved(kept.name))[2],
    'VAT-8-OUT',
    'its December delivery at 8%'
  );
  t.end();
});

test('a change to deduction on 1 January: no 8% for December’s goods', async (t) => {
  const c = await company(null, method('direct'));
  await c.set(method('deduction', D));
  const december = await c.read('get_vat_cut_status');
  t.deepEqual(
    [december.onRevenue, december.items[0].usual],
    [false, 'VAT-10-OUT'],
    'in December the status goes by the method after the rate'
  );
  const so = await c.order(line({ item: GOODS, quantity: 10 }));
  await c.ship(so, LAST, 3);
  const second = await c.ship(so, LAST, 3);
  const { orderItem } = so.progress.lines[0];
  await c.write('create_recurring_template', {
    ...{ name: 'Phí tháng', documentType: 'SalesInvoice' },
    ...{ body: { party: 'KH', items: [line()] }, frequency: 'monthly' },
    ...{ dayOfMonth: 1, startDate: '2026-12-01' },
  });
  await c.write('draft_due_recurring', { asOf: LAST });
  pinClock(JANUARY);
  await c.fromOrder(so.name, D, { lines: [{ orderItem, quantity: 5 }] });
  const r = await refusal(
    c.write('draft_invoice_from_shipment', { shipment: second, date: D })
  );
  t.ok(r.said, 'refused');
  const CHANGED =
    'On 2026-12-31 this business paid VAT on revenue. It uses the deduction method on the invoice date. Stop before changing the draft or requesting approval.';
  t.ok(r.message.includes(CHANGED));
  t.notOk(r.message.includes('This business pays VAT on revenue.'));
  t.equal(r.params?.usual, null, 'and its params name no template');
  const typed = await refusal(c.typed());
  const at = typed.message.indexOf(CHANGED);
  t.ok(
    at > 0 &&
      at < typed.message.indexOf('Otherwise: use VAT-10-OUT, the usual'),
    'December’s goods first, then a new sale at 10%'
  );
  t.notOk(/deliveredOn|at 8%/.test(typed.message), 'no way to 8%');
  await c.ship(so, D, 4);
  const both = await refusal(c.fromOrder(so.name));
  t.ok(
    both.message.includes(
      `left by 2026-12-31, leave that quantity out: ${CHANGED}`
    ),
    'an order shipped on both sides'
  );
  t.notOk(/invoice, at 8%/.test(both.message), 'not at 8%');
  const status = await c.read('get_vat_cut_status');
  t.match(
    status.whatToDo,
    /If it changed or either is uncertain, stop and ask/
  );
  t.notOk(/deliveredOn|no VAT line/.test(status.whatToDo), 'in no direction');
  const due = JSON.stringify(await c.write('draft_due_recurring', { asOf: D }));
  t.ok(
    due.indexOf(CHANGED) > 0 &&
      due.indexOf(CHANGED) < due.indexOf("the body's tax to VAT-10-OUT")
  );
  t.notOk(/deliveredOn/.test(due), 'nor by hand');
  t.end();
});

test('VAT on revenue from 1 January: December’s status names no 10%', async (t) => {
  const c = await company(null, method('deduction'));
  await c.set(method('direct', D));
  const s = await c.read('get_vat_cut_status');
  t.deepEqual([s.inForce, s.onRevenue, s.items[0].usual], [true, true, null]);
  t.match(s.whatToDo, /needs both deliveredOn/, 'December’s goods keep 8%');
  t.match(s.whatToDo, /From 2027-01-01 this business pays VAT on revenue/);
  t.notOk(s.whatToDo.includes('This company pays VAT'), 'not in December');
  t.end();
});

test('a draft sale without a tax says whether the item’s group has one', async (t) => {
  const c = await company('household', undefined);
  await c.fyo.doc
    .getNewDoc('ItemGroup', { name: 'Kệ tủ', tax: 'VAT-8-OUT' })
    .sync();
  await (await c.doc('Item', GOODS)).setAndSync('itemGroup', 'Kệ tủ');
  pinClock(JANUARY);
  const sales = async () =>
    ((await c.fyo.db.getAllRaw('SalesInvoice')) as Any[]).length;
  const before = await sales();
  const probe = async (item: string) => {
    const e = await c.typed(line({ item, tax: null })).catch((x: Any) => x);
    return [e.details?.issues?.[0]?.code, await sales()];
  };
  const { message } = await refusal(c.typed());
  for (const [item, code] of [
    [GOODS, 'ITEM_TAX_ON_REVENUE_GROUP'],
    [SERVICE, 'ITEM_TAX_ON_REVENUE'],
  ]) {
    t.deepEqual(await probe(item), [code, before], `${item}: nothing saved`);
    await c.write('update_item', { name: item, tax: null });
  }
  t.deepEqual(
    (await probe(GOODS))[0],
    'ITEM_TAX_ON_REVENUE_GROUP',
    'and with the tax of its group only'
  );
  // Neither has one: then the draft is saved, and it can be discarded.
  const saved = await c.typed(line({ tax: null }));
  t.equal(await sales(), before + 1, 'no tax at all: a draft is saved');
  await c.write('discard_draft', {
    ...{ schemaName: 'SalesInvoice', name: saved.name },
  });
  t.equal(await sales(), before, 'and discarded');
  t.ok(message.includes(REVENUE), 'on revenue');
  const { whatToDo } = await c.read('get_vat_cut_status');
  for (const code of [
    '_GROUP means that the group has a tax',
    'If a draft is saved instead, neither has a tax: discard that draft',
  ])
    t.ok(whatToDo.includes(code), 'the status says how to look');
  t.end();
});

test('nobody has said how it pays: the note asks before any rate', async (t) => {
  const c = await company(null, undefined);
  pinClock(JANUARY);
  const d = await c.typed(line(), D, { deliveredOn: LAST });
  const doc = await c.doc('SalesInvoice', d.name);
  // A draft from before the check, without a day.
  (doc.items as Any[])[0].description = '';
  const { words } = (await vatCutNote(doc))!.lines[0];
  for (const [lang, ten] of [
    ['en', 'The usual rate is 10%'],
    ['vi', 'Thuế suất thông thường là 10%'],
    ['pl', 'Zwykła stawka to 10%'],
  ] as const) {
    const at = words[lang].indexOf(CONFIRM_METHOD[lang]);
    t.ok(at > 0 && at < words[lang].indexOf(ten), `${lang}: the method first`);
  }
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
