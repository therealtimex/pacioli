/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 412: an invoice or a return that Frappe Books posted, whose amounts
 * can't be worked out again as they were posted. A return of it is refused by
 * name, for the agent, at the till and for a draft from before.
 *
 * Synthetic: posted here, and then given the total and taxes that Frappe Books
 * v0.31 and v0.37 stored for the same goods (made with those programs). It
 * isn't a file from Frappe Books.
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { runLedgerMigration } from 'models/posting/ledgerGuard';
import { getGstr3bFigures } from 'reports/in/gstReturns';
import { exemptBooksRule } from 'tests/booksSound';
import { invokeAgentTool } from '../invoke';
import { openSession, recordReturn } from '../till/tillWrites';
import { gate, gateOfTests } from './pointsBooks';
import { closingTest as test, returnsCompany } from './returnsWithin';
import type { Any, Country, SaleTerms } from './returnsWithin';

type Co = Awaited<ReturnType<typeof returnsCompany>>;

/** 4 x 33.33 and 3 x 10.07; one tax of 7.25%, or two of 9%. */
async function company(country: Country = 'United States') {
  const c = await returnsCompany(country, { postingGate: gateOfTests });
  const accounts = (await c.fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Liability', isGroup: false },
    orderBy: 'name',
  })) as Any[];
  for (const [name, rates] of [
    ['ONE', [7.25]],
    ['TWO', [9, 9]],
  ] as [string, number[]][])
    await c.fyo.doc
      .getNewDoc('Tax', {
        name,
        details: rates.map((rate, i) => ({ account: accounts[i].name, rate })),
      })
      .sync();
  return c;
}

const KINDS: Record<string, [SaleTerms, Any]> = {
  nothing: [{}, {}],
  percent: [{ percent: 12.5 }, {}],
  amount: [{ amount: 10.01 }, {}],
  linePercent: [{}, { percent: 7.5 }],
  lineAmount: [{}, { amount: 1.11 }],
  both: [{ percent: 3.3 }, { percent: 7.5 }],
  lineAfterTax: [{ afterTax: true }, { percent: 7.5 }],
};

const post = (c: Co, kind: string, tax: string, purchase = false) =>
  c.post(
    [
      { item: 'One', quantity: 4, rate: 33.33, tax, ...KINDS[kind][1] },
      { item: 'Two', quantity: 3, rate: 10.07, tax },
    ],
    { ...KINDS[kind][0], purchase }
  );

/** `doc` with the total and the taxes that Frappe Books stored. */
async function stored(
  c: Pick<Co, 'fyo'>,
  doc: Invoice,
  total: number,
  taxes: number[],
  ledgerToo = false
) {
  if (!ledgerToo)
    exemptBooksRule(
      c.fyo,
      'R4',
      'issue 412: the stored total is changed, the ledger is not'
    );
  await c.fyo.db.update(doc.schemaName, {
    name: doc.name!,
    grandTotal: c.fyo.pesa(total),
    baseGrandTotal: c.fyo.pesa(total),
    outstandingAmount: c.fyo.pesa(total),
    // It has no such field; what is made here says why.
    ...(doc.isReturn ? { returnReason: null } : {}),
  });
  if (!taxes.length)
    await c.fyo.db.deleteAll('TaxSummary', { parent: doc.name! });
  for (const [i, amount] of taxes.entries())
    await c.fyo.db.update('TaxSummary', {
      name: doc.taxes![i].name!,
      amount: c.fyo.pesa(amount),
    });
  c.fyo.doc.removeFromCache(doc.schemaName, doc.name!);
  return (await c.fyo.doc.getDoc(doc.schemaName, doc.name!)) as Invoice;
}

/** What the agent's note gives back, posted; or why it is refused. */
async function back(c: Co, sale: Invoice, lines?: [string, number][]) {
  try {
    const { name } = await c.call('create_draft_credit_note', {
      invoiceType: sale.schemaName,
      invoice: sale.name,
      date: '2026-11-30',
      returnReason: 'came back',
      ...(lines
        ? { lines: lines.map(([item, quantity]) => ({ item, quantity })) }
        : {}),
    });
    const doc = (await c.fyo.doc.getDoc(sale.schemaName, name)) as Invoice;
    await doc.submit();
    return -doc.grandTotal!.float;
  } catch (e) {
    const { message, details } = e as Any;
    return `${(details?.reason as string) ?? ''}: ${message as string}`;
  }
}

const PART: [string, number][] = [
  ['One', 1],
  ['Two', 1],
];
const SAID =
  /The amounts on [SP]INV-\d+, or on a return of it, can't be worked out again exactly as they were posted, so a return made now could give back a wrong amount\. .*Don't give anything back yet: ask your accountant how much to give back and how to record it\./;
const REFUSED = new RegExp(`^RETURN_UNCLEAR_INVOICE: ${SAID.source}`);
const said = (work: Promise<unknown>) =>
  work.then(
    () => 'done',
    (e: Error) => e.message
  );

for (const purchase of [false, true])
  test(`issue 412: ${
    purchase ? 'a bill' : 'a sale'
  } of Frappe Books`, async (t) => {
    const c = await company();
    // What it stored; null where a return of it is refused.
    for (const [version, kind, tax, total, taxes, part] of [
      ['v0.37', 'nothing', 'TWO', 192.9654, [14.7177, 14.7177], 51.22],
      ['v0.37', 'amount', 'ONE', 165.375925, [11.855925], 43.89],
      ['v0.37', 'linePercent', 'ONE', 164.6619975, [11.1309975], 43.87],
      ['v0.37', 'lineAmount', 'TWO', 187.7262, [14.3181, 14.3181], 49.91],
      // Its tax is on the full price (issue 133).
      ['v0.37', 'percent', 'ONE', 154.944675, [11.855925], 41.12],
      // Its tax can be worked out again, its total can't.
      ['v0.37', 'percent', 'ONE', 150, [10.37], null],
      ['v0.37', 'both', 'TWO', 179.839683, [13.81779, 13.81779], null],
      // Its line's percentage is off the full price; the tax isn't.
      ['v0.31', 'linePercent', 'ONE', 165.386925, [11.855925], null],
      ['v0.31', 'both', 'ONE', 160.320402, [11.855925], null],
      ['v0.31', 'lineAfterTax', 'ONE', 164.6619975, [11.855925], 43.87],
    ] as [string, string, string, number, number[], number | null][]) {
      const what = `${version}, ${kind}, ${tax}`;
      const sale = await stored(
        c,
        await post(c, kind, tax, purchase),
        total,
        taxes
      );
      const got = await back(c, sale, PART);
      if (part === null) {
        t.match(String(got), REFUSED, `${what}: a part`);
        t.match(String(await back(c, sale)), REFUSED, `${what}: all of it`);
        t.match(
          await said(c.draftReturn(sale, [1, 1])),
          SAID,
          `${what}: the core's own`
        );
      } else {
        t.ok(
          Math.abs((got as number) - part) < 0.015,
          `${what}: a part, ${got}`
        );
        const rest = await back(c, sale);
        t.ok(
          Math.abs((got as number) + (rest as number) - total) < 0.0051,
          `${what}: the rest, ${rest}, comes to the total`
        );
        const left = [...taxes];
        for (const note of await sale.getSubmittedReturns())
          for (const [i, row] of note.taxes!.entries())
            left[i] += row.amount!.float;
        t.ok(
          left.every((amount) => Math.abs(amount) < 0.0051),
          `${what}: and to its taxes, ${left}`
        );
      }
    }
    await c.fyo.close();
    t.end();
  });

test('issue 133: what is posted reads as its tax was charged', async (t) => {
  const c = await company();
  for (const [what, kind, total, taxes, bases] of [
    ['on the full price', 'percent', 154.944675, [11.855925], [133.32, 30.21]],
    ['as posted here', 'percent', 153.46, [10.37], [116.66, 26.43]],
    ['no tax, unrounded', 'percent', 143.08875, [], [116.66, 26.43]],
  ] as [string, string, number, number[], number[]][]) {
    const its = await stored(c, await post(c, kind, 'ONE'), total, taxes);
    const got = (await its.postedBases()).map((base) => base.float);
    t.deepEqual(got, bases, `${what}: ${got}`);
  }
  // How it was worked out; `old`: its tax on the full price.
  const after: SaleTerms = { percent: 12.5, afterTax: true };
  for (const [what, terms, total, taxes, way] of [
    [
      'a tax near neither way',
      { percent: 12.5 },
      153.7075,
      [10.6125],
      'spread',
    ],
    // Its total tells only with the tax as it was stored, not rounded.
    ['a tax nearer the full', { percent: 12.5 }, 154.7025, [11.6125], 'old'],
    ['after tax, none posted', after, 143.08875, [], 'old'],
  ] as [string, SaleTerms, number, number[], string][]) {
    const lines = [
      { item: 'One', quantity: 4, rate: 33.33, tax: 'ONE' },
      { item: 'Two', quantity: 3, rate: 10.07, tax: 'ONE' },
    ];
    const its = await stored(c, await c.post(lines, terms), total, taxes);
    t.equal(await its.taxBaseWay(), way, what);
  }
  // A tax near neither way, and a total a rounding off the full price's.
  const near = await stored(
    c,
    await c.post(
      [{ item: 'One', quantity: 4, rate: 33.33, tax: 'ONE' }],
      after
    ),
    1,
    [9.0125]
  );
  const total = 133.32 + 9.0125 - near.getTotalDiscount().float + 0.0075;
  t.equal(
    await (await stored(c, near, total, [9.0125])).taxBaseWay(),
    'spread',
    'neither way, and its total by chance'
  );
  // 0.10 has a tax of 0.01 both ways: a return of it is as its sale.
  const cheap = await stored(
    c,
    await c.post(
      [
        { item: 'One', quantity: 4, rate: 33.33, tax: 'ONE' },
        { item: 'Two', quantity: 3, rate: 0.1, tax: 'ONE' },
      ],
      { percent: 12.5 }
    ),
    126.60495,
    [9.68745]
  );
  const one = await c.postReturn(cheap, [0, 1]);
  t.equal(
    await (await stored(c, one, -0.09475, [-0.00725])).taxBaseWay(),
    'old',
    'a return whose tax is the same both ways, as its sale'
  );
  // All of it, given back by v0.4.71 with the tax after the discount.
  const sale = await post(c, 'percent', 'ONE');
  const all = await c.postReturn(sale, null);
  await stored(c, sale, 154.944675, [11.855925]);
  const note = await stored(c, all, -153.46, [-10.37]);
  const bases = (await note.postedBases()).map((base) => base.float);
  t.deepEqual(bases, [-116.66, -26.43], `a note by its own tax: ${bases}`);
  t.equal(
    await (await stored(c, note, -150, [-11.11])).taxBaseWay(),
    'spread',
    'one that fits neither way: as before'
  );
  // Frappe Books gave one back with fractions, though its sale has none. A
  // later one of the rest reads by its own rows, not by what was left.
  const whole = await post(c, 'percent', 'ONE');
  const early = await c.postReturn(whole, [1, 1]);
  const last = await c.postReturn(whole, null);
  await stored(c, early, -41.1165, [-3.1465]);
  const its = await stored(c, last, -112.35, [-7.63]);
  t.equal(await its.completionContext(), null, 'by its own rows');
  await c.fyo.close();
  t.end();
});

test('issue 133: a discount after tax, and no tax posted: v0.37', async (t) => {
  const c = await company();
  const lines = [
    { item: 'One', quantity: 4, rate: 33.33, tax: 'ONE' },
    { item: 'Two', quantity: 3, rate: 10.07, tax: 'ONE' },
  ];
  const line = [{ ...lines[0], percent: 7.5 }, lines[1]];
  // The discount was worked out on the price with tax, which wasn't added.
  for (const purchase of [false, true])
    for (const [what, items, terms, total] of [
      ['off the whole', lines, { percent: 12.5 }, 141.606759375],
      ['off one line', line, {}, 152.8060725],
      ['no discount', lines, {}, 163.53],
    ] as [string, Any[], SaleTerms, number][]) {
      const its = await stored(
        c,
        await c.post(items, { ...terms, afterTax: true, purchase }),
        total,
        []
      );
      const got = (await its.postedBases()).map((base) => base.float);
      t.deepEqual(got, [133.32, 30.21], `${what}: the full price, ${got}`);
      t.match(
        String(await back(c, its, PART)),
        /^RETURN_UNTAXED_INVOICE: /,
        'a part of it stays refused'
      );
    }
  // Whatever its total is: also in whole cents, or as if its tax was posted.
  for (const total of [143.08875, 141.61, 163.53]) {
    const other = await stored(
      c,
      await c.post(lines, { percent: 12.5, afterTax: true }),
      total,
      []
    );
    t.deepEqual(
      (await other.postedBases()).map((base) => base.float),
      [133.32, 30.21],
      `in full with a total of ${total}`
    );
  }
  await c.fyo.close();
  t.end();
});

const PERIOD = { fromDate: '2026-04-01', toDate: '2026-12-31' };
const LISTS: [Country, string, Any][] = [
  ['United States', 'get_sales_tax_liability', PERIOD],
  ['India', 'get_gst_register', { kind: 'sales', ...PERIOD }],
  ['Singapore', 'get_gst_f5_return', PERIOD],
];
for (const [country, tool, input] of LISTS)
  test(`issue 133: the tax list of ${country} names what it reads anew`, async (t) => {
    const c = await company(country);
    const sale = await stored(
      c,
      await post(c, 'lineAfterTax', 'ONE'),
      164.6619975,
      [11.855925]
    );
    const its = await c.postReturn(sale, [1, 1]);
    const back1 = await stored(c, its, -43.8653, [-3.1465]);
    const percent = await post(c, 'percent', 'ONE');
    const full = await stored(c, percent, 154.944675, [11.855925]);
    // Not these: posted here, no discount, and an amount that fits neither.
    await post(c, 'percent', 'ONE');
    await stored(c, await post(c, 'nothing', 'ONE'), 175.385925, [11.855925]);
    await stored(c, await post(c, 'percent', 'ONE'), 150.0125, [10.6125]);
    // Read by its full price before, too.
    await stored(c, await post(c, 'percent', 'ONE'), 154.7025, [11.6125]);
    // A note whose total is the same both ways: it was read as its invoice was.
    const other = await post(c, 'percent', 'ONE');
    const note = await c.postReturn(other, [1, 1]);
    const sold = await stored(c, other, 154.944675, [11.855925]);
    const back2 = await stored(c, note, -41.1165, [-3.1465]);
    // Frappe Books v0.37: no tax with a discount after tax. Not where the
    // lines have no rate, nor where it read in full before, too.
    const line = { item: 'One', quantity: 4, rate: 33.33, tax: 'ONE' };
    const after = { percent: 12.5, afterTax: true };
    const posted = await c.post([line], after);
    const itsNote = await c.postReturn(posted, [1]);
    const untaxed = await stored(c, posted, 115.4467875, []);
    const back3 = await stored(c, itsNote, -28.861696875, []);
    // Its total isn't rounded either, but no line has a rate, or only a free one.
    await stored(c, await c.post([{ ...line, tax: null }], after), 116.655, []);
    const free = { ...line, rate: 0 };
    await stored(
      c,
      await c.post([{ ...line, tax: null }, free], after),
      116.655,
      []
    );
    // Never lower than now: named too, without a word of what it showed.
    const inFull = await stored(
      c,
      await c.post([line], { amount: 5, afterTax: true }),
      128.32,
      []
    );
    // The option ticked and no discount at all: v0.37 left the tax out, too.
    const ticked = await stored(
      c,
      await c.post([line], { afterTax: true }),
      133.32,
      []
    );
    // A tax that rounds to 0.00: the total, not rounded, says whose it is.
    const small = { ...line, quantity: 1, rate: 0.05 };
    const tiny = await stored(c, await c.post([small], after), 0.04375, []);
    await c.post([small], after);
    // Not one whose discount comes off before its tax.
    const before = await stored(
      c,
      await c.post([line], { percent: 12.5 }),
      116.655,
      []
    );
    t.equal(await before.taxBaseWay(), 'spread', 'before tax: as it was');
    // Nor a sale made here to a customer who is exempt.
    if (country === 'United States') {
      const exempt = await c.fyo.doc.getDoc('Party', 'Buyer');
      await exempt.setAndSync('salesTaxExempt', true);
      const free = await c.post([{ ...line, tax: null }], after);
      t.ok(free.customerTaxExempt && !free.taxes?.length, 'exempt, no tax');
      t.equal(await free.taxBaseWay(), 'spread', 'and reads as before');
    }
    untaxed.submitted = false;
    t.notOk(await untaxed.leftUntaxed(), 'a draft is not');
    untaxed.submitted = true;
    t.ok(await untaxed.leftUntaxed(), 'a posted one is');
    const { issues } = (await invokeAgentTool(c.fyo, tool, input))
      .result as Any;
    const of = (code: string, name: string) =>
      (issues as Any[]).filter(
        (i) => i.code === code && (i.name ?? i.invoice) === name
      );
    t.deepEqual(
      (issues as Any[])
        .filter((i) => i.code === 'TAXABLE_AMOUNT_NO_TAX')
        .map((i) => i.name ?? i.invoice)
        .sort(),
      [untaxed, back3, inFull, ticked, tiny].map((d) => d.name).sort(),
      'each one without tax and its note, by a name of its own'
    );
    t.match(
      String(of('TAXABLE_AMOUNT_NO_TAX', untaxed.name!)[0]?.message),
      /no tax was posted on it, though its lines have a rate/
    );
    const lower = (name: string) =>
      /showed it lower/.test(of('TAXABLE_AMOUNT_NO_TAX', name)[0]?.message);
    t.deepEqual(
      [lower(untaxed.name!), lower(inFull.name!)],
      [true, false],
      'which of them was shown lower'
    );
    t.notOk(
      of('AFTER_TAX_REDUCTION', untaxed.name!).length ||
        of('AFTER_TAX_REDUCTION', inFull.name!).length,
      'nothing of a tax that was charged'
    );
    if (country === 'Singapore')
      t.match(
        String(of('INVOICE_DISCOUNT_GST', untaxed.name!)[0]?.message),
        /but no GST was posted here, and its lines are at the undiscounted amount\. None of them is in Boxes 1 to 7/
      );
    const named = (issues as Any[]).filter(
      (i) => i.code === 'TAXABLE_AMOUNT_READ'
    );
    t.deepEqual(
      named.map((i) => i.name ?? i.invoice).sort(),
      [sale.name, back1.name, full.name, sold.name, back2.name].sort(),
      'by name, and no other'
    );
    t.match(String(named[0]?.message), /showed it lower from v0\.4\.19 on/);
    await c.fyo.close();
    t.end();
  });

for (const [country, tool, input] of LISTS.slice(1))
  test(`issue 133: a bill without tax in ${country}`, async (t) => {
    const c = await company(country);
    const line = { item: 'One', quantity: 4, rate: 33.33, tax: 'ONE' };
    const terms = { percent: 12.5, afterTax: true, purchase: true };
    const bill = await stored(c, await c.post([line], terms), 115.4467875, []);
    const { issues } = (
      await invokeAgentTool(c.fyo, tool, {
        ...input,
        ...(country === 'India' ? { kind: 'purchase' } : {}),
      })
    ).result as Any;
    const [its, more] = (issues as Any[]).filter(
      (i) => i.code === 'TAXABLE_AMOUNT_NO_TAX'
    );
    t.deepEqual([its?.name ?? its?.invoice, more], [bill.name, undefined]);
    t.match(String(its?.message), /this bill .* if the supplier charged tax/);
    t.notOk(/whether tax was due/.test(its?.message), 'not what a sale asks');
    if (country === 'India') {
      t.deepEqual([its.bill, its.wasLower], [true, true], 'for the page');
      const sale = await stored(
        c,
        await c.post([line], { percent: 12.5, afterTax: true }),
        115.4467875,
        []
      );
      const told = (all: Any[]) =>
        all
          .filter((i) => i.code === 'TAXABLE_AMOUNT_NO_TAX')
          .map((i) => [i.invoice, i.bill, i.wasLower]);
      const ours = [sale.name, undefined, true];
      const gstr1 = await invokeAgentTool(c.fyo, 'get_gstr1', PERIOD);
      t.deepEqual(told((gstr1.result as Any).issues), [ours], 'GSTR-1');
      const { warnings } = await getGstr3bFigures(
        c.fyo,
        PERIOD.fromDate,
        PERIOD.toDate
      );
      t.deepEqual(told(warnings), [ours, [bill.name, true, true]], 'GSTR-3B');
    }
    await c.fyo.close();
    t.end();
  });

test("issue 133: Vietnam's list is the ledger's, and reads as before", async (t) => {
  const c = await company('Vietnam');
  const terms = { percent: 12.5 };
  const lines = [
    { item: 'One', quantity: 4, rate: 33333, tax: 'VAT-10-OUT' },
    { item: 'Two', quantity: 3, rate: 10007, tax: null },
  ];
  const sale = await stored(c, await c.post(lines, terms), 156267.075, [
    13333.2,
  ]);
  t.equal(await sale.taxBaseWay(), 'spread', 'its discount in its lines');
  t.notOk(await sale.readsByRounding(), 'and not named');
  const untaxed = await stored(
    c,
    await c.post(lines, { ...terms, afterTax: true }),
    145005.4125,
    []
  );
  t.notOk(await untaxed.leftUntaxed(), 'nor is one without tax');
  await c.fyo.close();
  t.end();
});

test('issue 412: a return that Frappe Books made', async (t) => {
  const c = await company();
  for (const [what, kind, tax, sale, old, right] of [
    // Its share; the whole discount taken off, or added; the wrong sign.
    ['its share', 'amount', 'ONE', [165.38, 11.86], [-43.89, -3.15], true],
    ['all off', 'amount', 'ONE', [165.38, 11.86], [-36.54, -3.15], false],
    ['added', 'amount', 'ONE', [165.38, 11.86], [-56.56, -3.15], false],
    ['raised', 'nothing', 'TWO', [192.97, 14.72], [43.4, -3.91], false],
    ['only the sign', 'nothing', 'TWO', [192.97, 14.72], [51.22, -3.91], false],
    ['share of %', 'percent', 'ONE', [154.95, 11.86], [-41.12, -3.15], true],
  ] as [string, string, string, number[], number[], boolean][]) {
    const taxes = (tax_: number) => (tax === 'ONE' ? [tax_] : [tax_, tax_]);
    const its = await stored(
      c,
      await post(c, kind, tax),
      sale[0],
      taxes(sale[1])
    );
    await stored(c, await c.postReturn(its, [1, 1]), old[0], taxes(old[1]));
    const again = (await c.fyo.doc.getDoc(
      'SalesInvoice',
      its.name!
    )) as Invoice;
    const got = await back(c, again, PART);
    if (right) t.equal(typeof got, 'number', `${what}: ${got}`);
    else t.match(String(got), REFUSED, what);
  }
  await c.fyo.close();
  t.end();
});

test('issue 412: a return at a lower price, on purpose', async (t) => {
  const c = await company();
  for (const [what, kind, taxes, right] of [
    ['its own tax', 'nothing', [-1.93, -1.93], true],
    ['the wrong sign', 'nothing', [-1.93, 1.93], false],
    ['with a discount', 'percent', [-1.93, -1.93], false],
  ] as [string, string, number[], boolean][]) {
    const sale = await post(c, kind, 'TWO');
    // Goods sold at 33.33, taken back at 21.42: no return here can do that.
    const old = await c.postReturn(sale, [1, 0]);
    const lower = c.fyo.pesa(21.42);
    const { name } = old.items![0];
    const line = { name: name!, rate: lower, amount: lower.neg() };
    await c.fyo.db.update('SalesInvoiceItem', line);
    await c.fyo.db.update('SalesInvoice', {
      name: old.name!,
      netTotal: lower.neg(),
    });
    const total = -21.42 + taxes[0] + taxes[1];
    await stored(c, old, total, taxes);
    const again = (await c.fyo.doc.getDoc(
      'SalesInvoice',
      sale.name!
    )) as Invoice;
    const got = await back(c, again, [['Two', 1]]);
    if (!right) {
      t.match(String(got), REFUSED, what);
      continue;
    }
    t.equal(got, 11.89, `${what}: 10.07 and its tax`);
    // 3 x 33.33 and 2 x 10.07 with their tax: not what was kept back, too.
    t.equal(await back(c, again), 141.75, `${what}: the rest`);
  }
  // One posted here says why the goods came back: the next takes the rest.
  const sale = await post(c, 'nothing', 'TWO');
  const mine = await c.postReturn(sale, [1, 0]);
  const rate = c.fyo.pesa(32);
  const { name } = mine.items![0];
  await c.fyo.db.update('SalesInvoiceItem', { name: name!, rate });
  c.fyo.doc.removeFromCache('SalesInvoice', mine.name!);
  t.ok(
    await (await c.draftReturn(sale, null)).completionContext(),
    'as before'
  );
  await c.fyo.close();
  t.end();
});

test('issue 412: discount after tax, and the tax was left out', async (t) => {
  const c = await company();
  /** Without its tax, in the ledger too. */
  const untaxed = async (doc: Invoice, total: number) => {
    const rows = (await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['name', 'account', 'debit', 'credit'],
      filters: { referenceName: doc.name! },
    })) as Any[];
    await runLedgerMigration(
      c.fyo,
      { name: 'untaxed', reason: 'as Frappe Books posted it', by: 'test' },
      async (ledger) => {
        // Goods on one side; the customer and the discount on the other.
        const goods = doc.netTotal!.abs();
        const paid = c.fyo.pesa(Math.abs(total));
        const side = doc.isReturn ? 'credit' : 'debit';
        for (const row of rows) {
          const { name, account } = row;
          if (account === doc.taxes![0].account) await ledger.delete(name);
          else if (Number(row[side]))
            await ledger.update({
              name: name as string,
              [side]: account === doc.account ? paid : goods.sub(paid),
            });
        }
      }
    );
    return await stored(c, doc, total, [], true);
  };
  const sell = () =>
    c.post([{ item: 'One', quantity: 4, rate: 33.33, tax: 'ONE' }], {
      percent: 12.5,
      afterTax: true,
    });
  // 12.5% of 142.99; the tax of 9.67 was never charged.
  const sale = await untaxed(await sell(), 115.45);
  t.match(await said(c.draftReturn(sale, [1])), SAID, 'a part');
  const other = await sell();
  const old = await c.postReturn(other, [1]);
  // Its own share: 33.33 less 12.5% of 35.75.
  await untaxed(old, -28.86);
  const rest = await c.postReturn(await untaxed(other, 115.45), null);
  t.equal(-rest.grandTotal!.float, 86.59, 'the rest after a return of it');
  await c.fyo.close();
  t.end();
});

test('issue 412: a return that Pacioli v0.4.18 posted, its approval gone', async (t) => {
  const c = await company();
  const sale = await c.post(
    [
      { item: 'One', quantity: 4, rate: 33.33, tax: 'ONE', percent: 7.5 },
      { item: 'Two', quantity: 3, rate: 10.07, tax: 'ONE' },
    ],
    { percent: 3.3, afterTax: true }
  );
  const its = await stored(c, sale, 158.88, [11.86]);
  // It took the 3.3% before the line's own 7.5%; now it is taken after.
  await stored(c, await c.postReturn(its, [4, 0]), -127.55, [-9.67]);
  const now = (await c.fyo.doc.getDoc('SalesInvoice', its.name!)) as Invoice;
  t.equal(await said(c.draftReturn(now, [0, 1])), 'done');
  await c.fyo.close();
  t.end();
});

test('issue 412: a draft that Frappe Books left', async (t) => {
  const c = await company();
  const sale = await post(c, 'both', 'TWO');
  const { name } = await c.draftReturn(sale, [1, 1]);
  await stored(c, sale, 179.839683, [13.81779, 13.81779]);
  c.fyo.doc.removeFromCache('SalesInvoice', name!);
  const g = gate({ fyo: c.fyo, write: c.call });
  t.match(await said(g.withGate(() => g.ask(name!))), SAID, 'asked for');
  const draft = (await c.fyo.doc.getDoc('SalesInvoice', name!)) as Invoice;
  t.match(await said(draft.submit()), SAID, 'posted');
  await c.fyo.close();
  t.end();
});

test('issue 412: what an approval posted is not asked', async (t) => {
  const c = await company();
  const g = gate({ fyo: c.fyo, write: c.call });
  const { name } = await c.call('create_draft_sales_invoice', {
    party: 'Buyer',
    date: '2026-11-02',
    discountPercent: '12.5',
    items: [{ item: 'One', quantity: 4, rate: '33.33', tax: 'ONE' }],
  });
  await g.decide(await g.ask(name));
  await g.post(name);
  const sale = (await c.fyo.doc.getDoc('SalesInvoice', name)) as Invoice;
  const its = await stored(c, sale, 126.31, [9.65]);
  t.doesNotMatch(String(await back(c, its, [['One', 1]])), SAID);
  await c.fyo.close();
  t.end();
});

test('issue 412: at the till', async (t) => {
  const c = await returnsCompany('Vietnam', { postingGate: gateOfTests });
  let n = 0;
  const key = () => ({ idempotencyKey: `till-unclear-412-${++n}` });
  const { session } = (await openSession(c.fyo, {
    ...key(),
    openedBy: 'Mai',
    openingCount: [{ denomination: '500000', count: 1 }],
  })) as Any;
  const sell = () =>
    c.post([{ item: 'One', quantity: 3, rate: 100000, tax: 'VAT-10-OUT' }], {
      percent: 10,
    });
  const give = (sale: Invoice) =>
    recordReturn(c.fyo, session.name as string, {
      ...key(),
      draftedBy: 'Mai',
      returnAgainst: sale.name,
      lines: [{ item: 'One', quantity: 1 }],
      refundMethod: 'Cash',
    }) as Promise<Any>;
  // Neither 27,000 nor 30,000: no way of taxing it gives that.
  const unclear = (sale: Invoice) => stored(c, sale, 298500, [28500]);
  const refused = await give(await unclear(await sell())).then(
    () => null,
    (e: Any) => e
  );
  t.equal(
    refused.details?.reason,
    'RETURN_NOT_EXACT',
    'a code that the page has words for'
  );
  t.match(refused.message, SAID);
  t.match(refused.message, /Nothing was recorded\.$/);
  // A look at it leaves the invoice in the cache as it was.
  const held = await sell();
  await give(held);
  t.equal(
    await c.fyo.doc.getDoc('SalesInvoice', held.name!),
    held,
    'the same document'
  );

  // Paid out by a version before: its session can still close.
  const sale = await sell();
  const { sale: paid } = await give(sale);
  await unclear(sale);
  c.fyo.doc.removeFromCache('SalesInvoice', paid.invoice);
  const its = (await c.fyo.doc.getDoc('SalesInvoice', paid.invoice)) as Invoice;
  t.equal(await said(its.submit()), 'done', 'as the till paid it');
  await c.fyo.close();
  t.end();
});

test('issue 192: the review of notes says no amount where it can’t tell', async (t) => {
  for (const purchase of [false, true]) {
    const c = await company();
    // Its terms come to 154.94 here; it charged 170.00.
    const charged = async () => post(c, 'percent', 'ONE', purchase);
    const note = async (sale: Invoice, lines?: [string, number][]) => {
      const { name } = await c.call('create_draft_credit_note', {
        invoiceType: sale.schemaName,
        invoice: sale.name,
        date: '2026-11-30',
        returnReason: 'came back',
        ...(lines
          ? { lines: lines.map(([item, quantity]) => ({ item, quantity })) }
          : {}),
      });
      const doc = (await c.fyo.doc.getDoc(sale.schemaName, name)) as Invoice;
      await doc.submit();
      return doc;
    };
    const [forPart, forAll, tooMuch, sure] = [
      await charged(),
      await charged(),
      await charged(),
      await charged(),
    ];
    const notes = [
      await note(forPart, PART),
      await note(forAll),
      await note(tooMuch),
      await note(sure, PART),
    ];
    for (const sale of [forPart, forAll, tooMuch])
      await stored(c, sale, 170, [10.37]);
    // About what it charged for them, and more than their share here.
    await stored(c, notes[0], -45.1, [-2.75]);
    await stored(c, notes[1], -170, [-10.37]);
    await stored(c, notes[2], -171, [-10.37]);
    await stored(c, notes[3], -45.1, [-2.75]);
    const { result } = await invokeAgentTool(c.fyo, 'get_return_tax_audit', {});
    const said = notes.map(({ name }) => {
      const { categories, gaveBack, paid, tooMuch } =
        ((result as Any).candidates as Any[]).find((x) => x.name === name) ??
        {};
      const its = ((categories ?? []) as string[]).filter((x) =>
        x.includes('GAVE_BACK')
      );
      return [...its, gaveBack, paid, tooMuch];
    });
    const none = undefined;
    t.deepEqual(
      said,
      [
        ['MAYBE_GAVE_BACK_TOO_MUCH', '45.10', none, none],
        [none, none, none],
        ['GAVE_BACK_TOO_MUCH', '171.00', '170.00', '1.00'],
        ['GAVE_BACK_TOO_MUCH', '45.10', '40.72', '4.38'],
      ],
      `${purchase ? 'bill' : 'sale'}: a part can't be judged; all of it can`
    );
    await c.fyo.close();
  }
});
