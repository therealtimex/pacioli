/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 388: returns up to v0.4.65 that took off a discount which was stored
 * on the invoice's line, but never charged. The audit names them and what is
 * missing, which is what stays open in the ledger. Three units at 100,000;
 * every figure is worked by hand. Synthetic: an old return's line is written
 * as v0.4.65 stored it; it isn't a file from Frappe Books.
 */
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { invokeAgentTool } from '../invoke';
import { openSession, recordReturn } from '../till/tillWrites';
import { gate, gateOfTests } from './pointsBooks';
import { closingTest as test, returnsCompany } from './returnsWithin';
import type { Any, ReturnsCompany, SaleLine } from './returnsWithin';

const VAT = 'VAT-10-OUT';
const company = () => returnsCompany('Vietnam', { postingGate: gateOfTests });
const again = async (c: ReturnsCompany, doc: Invoice) => {
  c.fyo.doc.removeFromCache(doc.schemaName, doc.name!);
  return (await c.fyo.doc.getDoc(doc.schemaName, doc.name!)) as Invoice;
};

/** `stored`: 10 % beside the tick for an amount, or an amount without it. */
async function invoiceOf(
  c: ReturnsCompany,
  stored: 'percent' | number,
  line: Partial<SaleLine> = {},
  more: Any = {}
) {
  const invoice = await c.post(
    [{ item: 'One', quantity: 3, rate: 100000, ...line }],
    more
  );
  await c.fyo.db.update(`${invoice.schemaName}Item`, {
    name: invoice.items![0].name!,
    ...(stored === 'percent'
      ? {
          setItemDiscountAmount: true,
          itemDiscountAmount: c.fyo.pesa(0),
          itemDiscountPercent: 10,
        }
      : {
          setItemDiscountAmount: false,
          itemDiscountAmount: c.fyo.pesa(stored),
        }),
  });
  return again(c, invoice);
}

/** A return as v0.4.65 made it with price rules on, or as it is made now. */
async function back(
  c: ReturnsCompany,
  invoice: Invoice,
  quantity: number,
  old?: 'percent' | number,
  /** Which line, where two have the item. */
  line?: number
) {
  const { name } = await c.call('create_draft_credit_note', {
    invoiceType: invoice.schemaName,
    invoice: invoice.name,
    date: '2026-12-15',
    returnReason: 'came back',
    lines: [{ item: 'One', quantity, ...(line ? { line } : {}) }],
  });
  const ret = (await c.fyo.doc.getDoc(invoice.schemaName, name)) as Invoice;
  if (old !== undefined) {
    const [its] = ret.items!;
    await its.set('setItemDiscountAmount', old !== 'percent');
    if (old !== 'percent') await its.set('itemDiscountAmount', c.fyo.pesa(old));
    await ret.sync();
  }
  await ret.submit();
  return ret;
}

const named = async (c: ReturnsCompany, invoice: Invoice) =>
  (
    (await invokeAgentTool(c.fyo, 'get_line_discount_audit', {})).result as Any
  ).candidates.filter((x: Any) => x.name === invoice.name) as Any[];
const brief = (x: Any) => [
  x.category,
  x.chargedPerUnit,
  (x.returns ?? []).map((r: Any) => [r.name, r.quantity, r.gaveBackPerUnit]),
  x.short,
];
/** What stays open on the customer or supplier, without a sign. */
const owed = async (c: ReturnsCompany, ...docs: Invoice[]) => {
  const rows = await c.open(docs.map((d) => d.name!));
  const its = rows.find((row) => /^(131|331) /.test(row));
  return its ? Math.abs(Number(its.split(' ').pop())) : 0;
};

for (const purchase of [false, true])
  test(`388: ${
    purchase ? 'a bill' : 'a sale'
  }, a percentage nobody was given`, async (t) => {
    const c = await company();
    const of = (line: Partial<SaleLine> = {}, more: Any = {}) =>
      invoiceOf(c, 'percent', line, { purchase, ...more });

    const right = await of();
    await back(c, right, 1);
    t.deepEqual(await named(c, right), [], 'every return right: not named');

    // 10,000 a unit is missing. The rest comes back now, and is right.
    for (const [tax, percent, left] of [
      [undefined, 0, 20000],
      [purchase ? undefined : VAT, 10, purchase ? 18000 : 19800],
    ] as [string | undefined, number, number][]) {
      const invoice = await of({ tax }, percent ? { percent } : {});
      const a = await back(c, invoice, 1, 'percent');
      const b = await back(c, invoice, 1, 'percent');
      const last = await back(c, invoice, 1);
      t.deepEqual(
        (await named(c, invoice)).map(brief),
        [
          [
            'LEFTOVER_PERCENT',
            '100000.00',
            [
              [a.name, 1, '90000.00'],
              [b.name, 1, '90000.00'],
            ],
            '20000.00',
          ],
        ],
        `named with everything back; ${percent} % off the whole`
      );
      t.equal(
        await owed(c, invoice, a, b, last),
        left,
        'the last one doesn’t make up for it: that stays open, with its VAT'
      );
    }

    const undone = await of();
    const gone = await back(c, undone, 2, 'percent');
    t.equal((await named(c, undone))[0].short, '20000.00', 'two units');
    await (await again(c, gone)).cancel();
    t.deepEqual(await named(c, undone), [], 'a cancelled return isn’t named');
    await c.fyo.close();
  });

test('388: an amount nobody was given', async (t) => {
  const c = await company();
  for (const [stored, percent, charged, gave, short] of [
    [5000, 0, '100000.00', '95000.00', '10000.00'],
    [15000, 10, '90000.00', '85000.00', '10000.00'],
  ] as [number, number, string, string, string][]) {
    const invoice = await invoiceOf(c, stored, { percent, tax: VAT });
    t.deepEqual(
      (await named(c, invoice)).map(brief),
      [['LEFTOVER_AMOUNT', charged, [], undefined]],
      'named without a return, and nothing is missing'
    );
    const a = await back(c, invoice, 2, stored);
    const last = await back(c, invoice, 1);
    t.deepEqual(
      (await named(c, invoice)).map(brief),
      [['LEFTOVER_AMOUNT', charged, [[a.name, 2, gave]], short]],
      `${stored} stored beside ${percent} %`
    );
    t.equal(await owed(c, invoice, a, last), 11000, 'open, with its VAT');
  }
  await c.fyo.close();
});

test('388: one that gave back too much isn’t named, and the note says to compare', async (t) => {
  const c = await company();
  const invoice = await invoiceOf(c, 5000, { percent: 10 }, { percent: 10 });
  // As v0.4.65 let it post: now the limit refuses it (issue 192).
  const model = Invoice.prototype as Any;
  const { validateReturnLimit } = model;
  model.validateReturnLimit = async () => undefined;
  let ret: Invoice;
  try {
    ret = await back(c, invoice, 1, 5000);
  } finally {
    model.validateReturnLimit = validateReturnLimit;
  }
  t.equal(-ret.grandTotal!.float, 85500, 'for goods charged at 81,000');
  t.deepEqual(
    (await named(c, invoice)).map(brief),
    [['LEFTOVER_AMOUNT', '90000.00', [], undefined]],
    'nothing is missing'
  );
  const { note, noteVi } = (
    await invokeAgentTool(c.fyo, 'get_line_discount_audit', {})
  ).result as Any;
  t.match(note, /readsWrong false: .*compare each such return .*too much/);
  t.match(noteVi, /readsWrong false: .*hãy so từng phiếu đó .*trả lại thừa/);
  t.notOk(/Without returns, nothing/.test(note as string));
  await c.fyo.close();
});

test('388: the tick came back on the invoice after the return', async (t) => {
  const c = await company();
  const invoice = await invoiceOf(c, 5000);
  const ret = await back(c, invoice, 1, 5000);
  await c.fyo.db.update('SalesInvoiceItem', {
    name: invoice.items![0].name!,
    setItemDiscountAmount: true,
  });
  const [its] = await named(c, await again(c, invoice));
  t.equal(its.readsWrong, true);
  t.deepEqual(brief(its), [
    'LEFTOVER_AMOUNT',
    '100000.00',
    [[ret.name, 1, '95000.00']],
    '5000.00',
  ]);
  await c.fyo.close();
});

test('388: not where an older version changed the lines', async (t) => {
  const c = await company();
  const g = gate({ fyo: c.fyo, write: c.call });
  const { name } = await c.call('create_draft_sales_invoice', {
    party: 'Buyer',
    date: '2026-11-02',
    items: [{ item: 'One', quantity: 3, rate: '100000', tax: null }],
  });
  const line = async () =>
    ((await c.fyo.doc.getDoc('SalesInvoice', name)) as Invoice).items![0].name!;
  const store = async (values: Any) => {
    await c.fyo.db.update('SalesInvoiceItem', {
      name: await line(),
      ...values,
    });
    c.fyo.doc.removeFromCache('SalesInvoice', name);
    return (await c.fyo.doc.getDoc('SalesInvoice', name)) as Invoice;
  };
  await store({
    setItemDiscountAmount: true,
    itemDiscountAmount: c.fyo.pesa(0),
    itemDiscountPercent: 10,
  });
  await g.decide(await g.ask(name));
  await g.post(name);
  const invoice = (await c.fyo.doc.getDoc('SalesInvoice', name)) as Invoice;
  await back(c, invoice, 1, 'percent');
  t.equal((await named(c, invoice))[0].short, '10000.00', 'as approved');
  const changed = await store({ rate: c.fyo.pesa(110000) });
  t.deepEqual(
    await named(c, changed),
    [],
    'its price isn’t what was charged: list_changed_invoices has it'
  );
  await c.fyo.close();
});

test('388: a return the till has paid out, its session still open', async (t) => {
  const c = await company();
  const { session } = (await openSession(c.fyo, {
    idempotencyKey: 'short-returns-388-session',
    openedBy: 'Mai',
    openingCount: [{ denomination: '500000', count: 1 }],
  })) as Any;
  const invoice = await invoiceOf(c, 'percent');
  const { sale } = (await recordReturn(c.fyo, session.name as string, {
    idempotencyKey: 'short-returns-388-return',
    draftedBy: 'Mai',
    returnAgainst: invoice.name,
    lines: [{ item: 'One', quantity: 1 }],
    refundMethod: 'Cash',
  })) as Any;
  t.deepEqual(await named(c, invoice), [], 'paid out right');
  const [line] = (await c.fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['name'],
    filters: { parent: sale.invoice },
  })) as { name: string }[];
  await c.fyo.db.update('SalesInvoiceItem', {
    name: line.name,
    setItemDiscountAmount: false,
  });
  t.deepEqual(
    (await named(c, invoice)).map(brief),
    [
      [
        'LEFTOVER_PERCENT',
        '100000.00',
        [[sale.invoice, 1, '90000.00']],
        '10000.00',
      ],
    ],
    'as v0.4.65 paid it: named before it is posted'
  );
  await c.fyo.close();
});

test('388: only the line that a return took', async (t) => {
  const c = await company();
  const invoice = await c.post([
    { item: 'One', quantity: 1, rate: 120000 },
    { item: 'One', quantity: 2, rate: 100000 },
  ]);
  for (const { name } of invoice.items!)
    await c.fyo.db.update('SalesInvoiceItem', {
      name: name!,
      setItemDiscountAmount: true,
      itemDiscountAmount: c.fyo.pesa(0),
      itemDiscountPercent: 10,
    });
  await back(c, await again(c, invoice), 1, 'percent', 2);
  t.deepEqual(
    (await named(c, invoice)).map((x) => [x.line, x.short]),
    [[2, '10000.00']],
    'the line at 100,000, not the one at 120,000'
  );
  await c.fyo.close();
});
