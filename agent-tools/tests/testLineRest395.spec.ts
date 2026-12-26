/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 395: a return that takes a line's last units takes what that line has
 * left, not a cent or a dong more or less that the invoice's last return then
 * has on another line. Synthetic.
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { invokeAgentTool } from '../invoke';
import { returnNote } from '../returnNote';
import { closingTest as test, returnsCompany, seeded } from './returnsWithin';
import type {
  Any,
  Country,
  ReturnsCompany,
  SaleLine,
  SaleTerms,
} from './returnsWithin';

/** Amounts by line, what comes off the whole, the tax by row, and the total. */
const figures = (doc: Invoice) => ({
  lines: doc.items!.map((i) => i.amount!.abs().float),
  off: doc.getInvoiceDiscountAmount().abs().float,
  tax: (doc.taxes ?? []).map((x) => [x.rate, x.amount!.abs().float]),
  total: doc.grandTotal!.abs().float,
});

async function byAgent(c: ReturnsCompany, sale: Invoice, quantities: number[]) {
  const fresh = (await c.fyo.doc.getDoc(
    sale.schemaName,
    sale.name!
  )) as Invoice;
  const left = await fresh.getReturnableByLine();
  const { name } = await c.call('create_draft_credit_note', {
    invoiceType: sale.schemaName,
    invoice: sale.name,
    date: '2026-11-30',
    returnReason: 'came back',
    lines: quantities.flatMap((quantity, i) =>
      quantity && left[i]
        ? [{ item: sale.items![i].item, quantity, line: i + 1 }]
        : []
    ),
  });
  const doc = (await c.fyo.doc.getDoc(sale.schemaName, name)) as Invoice;
  await doc.submit();
  return doc;
}

for (const agent of [false, true]) {
  const give = (c: ReturnsCompany, sale: Invoice, quantities: number[]) =>
    agent ? byAgent(c, sale, quantities) : c.postReturn(sale, quantities);
  const who = agent ? 'by the agent' : 'in the form';

  test(`issue 395: a price that does not divide, ${who}`, async (t) => {
    const c = await returnsCompany('United States');
    const sale = await c.post([
      { item: 'One', quantity: 2, rate: 33.333 },
      { item: 'Two', quantity: 1, rate: 50 },
    ]);
    t.deepEqual(figures(sale).lines, [66.67, 50]);
    const first = await give(c, sale, [1, 0]);
    const last = await give(c, sale, [1, 0]);
    t.deepEqual(
      [first, last].map((x) => figures(x).lines),
      [[33.33], [33.34]],
      'the last one has the cent'
    );
    t.ok(last.items![0].rate!.eq(first.items![0].rate!), 'at the same price');
    const rest = await c.postReturn(sale, null);
    t.deepEqual(figures(rest).lines, [50], 'and the other line its own');
    t.deepEqual(
      await c.open([sale, first, last, rest].map((x) => x.name!)),
      []
    );
    await c.fyo.close();
    t.end();
  });

  test(`issue 395: 5% off the whole, two rates, ${who}`, async (t) => {
    const c = await returnsCompany('Vietnam');
    const sale = await c.post(
      [
        { item: 'One', quantity: 2, rate: 33333, tax: 'VAT-8-OUT' },
        { item: 'Two', quantity: 1, rate: 10000, tax: 'VAT-10-OUT' },
      ],
      { percent: 5 }
    );
    const notes: Invoice[] = [];
    for (const q of [
      [1, 0],
      [1, 0],
      [0, 1],
    ])
      notes.push(
        q[1] ? await c.postReturn(sale, null) : await give(c, sale, q)
      );
    const sum = (of: (x: ReturnType<typeof figures>) => number) =>
      notes.reduce((a, x) => a + of(figures(x)), 0);
    const all = figures(sale);
    t.equal(
      sum((x) => x.total),
      all.total,
      'together what was charged'
    );
    t.deepEqual(
      figures(notes[2]),
      { lines: [10000], off: 500, tax: [[10, 950]], total: 10450 },
      'the last has nothing of the other line, and no 8% row'
    );
    const at8 = all.tax.find(([rate]) => rate === 8)![1];
    t.equal(
      figures(notes[0]).tax[0][1]! + figures(notes[1]).tax[0][1]!,
      at8,
      'the tax at 8% is all back with its goods'
    );
    t.deepEqual(await c.open([sale, ...notes].map((x) => x.name!)), []);

    const list = (
      await invokeAgentTool(c.fyo, 'get_vat_invoice_list', {
        kind: 'sales',
        fromDate: '2026-01-01',
        toDate: '2026-12-31',
      })
    ).result as Any;
    t.deepEqual(
      list.byRate
        .map((x: Any) => [x.rate, Number(x.net), Number(x.vat)])
        .sort((a: Any, b: Any) => Number(a[0]) - Number(b[0])),
      [
        ['8', 0, 0],
        ['10', 0, 0],
      ].filter(([rate]) => list.byRate.some((x: Any) => x.rate === rate)),
      'nothing is left at either rate in the VAT list'
    );
    const check = (await invokeAgentTool(c.fyo, 'get_sales_vat_check', {}))
      .result as Any;
    t.notOk(
      notes.some((x) => JSON.stringify(check).includes(x.name!)),
      'the check of the VAT has nothing to say'
    );
    // Opened again, a posted note reads as it posted.
    for (const note of notes) {
      const was = figures(note);
      c.fyo.doc.removeFromCache('SalesInvoice', note.name!);
      const again = (await c.fyo.doc.getDoc(
        'SalesInvoice',
        note.name!
      )) as Invoice;
      t.deepEqual(figures(again), was);
      t.deepEqual(
        (await again.postedBases()).map((x) => x.abs().float),
        (await note.postedBases()).map((x) => x.abs().float)
      );
    }
    await c.fyo.close();
    t.end();
  });

  test(`issue 395: ten units one by one, ${who}`, async (t) => {
    const c = await returnsCompany('Vietnam');
    const sale = await c.post([
      { item: 'One', quantity: 10, rate: 33333, tax: 'VAT-8-OUT' },
      { item: 'Two', quantity: 1, rate: 50000, tax: 'VAT-10-OUT' },
    ]);
    const vat: number[] = [];
    for (let k = 0; k < 10; k++)
      vat.push(figures(await give(c, sale, [1, 0])).tax[0][1]!);
    t.deepEqual(vat, [...Array(9).fill(2667), 2663]);
    t.deepEqual(figures(await c.postReturn(sale, null)).tax, [[10, 5000]]);
    await c.fyo.close();
    t.end();
  });
}

test('issue 395: whoever approves it is told of the tax that is left', async (t) => {
  const c = await returnsCompany('Vietnam');
  const sale = await c.post([
    { item: 'One', quantity: 2, rate: 31666.5, tax: 'VAT-8-OUT' },
    { item: 'Two', quantity: 1, rate: 50000, tax: 'VAT-10-OUT' },
  ]);
  const said = async (draft: Invoice) => (await returnNote(draft))?.words;
  const first = await c.draftReturn(sale, [1, 0]);
  t.equal(await said(first), undefined, 'nothing to say of the first');
  await c.postReturn(sale, [1, 0]);
  const draft = await c.draftReturn(sale, [1, 0]);
  const its = figures(draft).tax[0][1]!;
  const words = await said(draft);
  const own = Math.round(figures(draft).lines[0] * 0.08);
  t.equal(
    figures(sale).tax.find(([rate]) => rate === 8)![1],
    its + figures(first).tax[0][1]!,
    'the two have the whole tax'
  );
  if (own === its) t.equal(words, undefined, 'its rate gives the same');
  else {
    t.equal(
      words!.en,
      `One: 31,666. This is what is left of this line on ${sale.name!}; 1 × 31,666.5 would be 31,667. VAT at 8%: 2,534. This is what is left of the VAT on ${sale.name!}; worked out on this note alone it would be 2,533. The electronic invoice should have the same amount.`
    );
    t.match(
      words!.vi,
      /^One: 31\.666\..* 1 × 31\.666,5 thì là 31\.667\. Thuế GTGT 8%: 2\.534\./
    );
    t.match(words!.pl, / VAT 8%: 2534\. /);
  }
  const ten = await c.post([
    { item: 'One', quantity: 2, rate: 33333, tax: 'VAT-8-OUT' },
    { item: 'Two', quantity: 1, rate: 50000, tax: 'VAT-10-OUT' },
  ]);
  await c.postReturn(ten, [1, 0]);
  const last = await c.draftReturn(ten, [1, 0]);
  t.deepEqual(figures(last).tax, [[8, 2666]]);
  t.equal(
    (await said(last))!.en,
    `VAT at 8%: 2,666. This is what is left of the VAT on ${ten.name!}; worked out on this note alone it would be 2,667. The electronic invoice should have the same amount.`
  );
  await c.fyo.close();
  t.end();
});

test('issue 395: a VAT stated from the e-invoice still stands', async (t) => {
  const c = await returnsCompany('Vietnam');
  const sale = await c.post([
    { item: 'One', quantity: 2, rate: 33333, tax: 'VAT-8-OUT' },
    { item: 'Two', quantity: 1, rate: 50000, tax: 'VAT-10-OUT' },
  ]);
  await c.postReturn(sale, [1, 0]);
  const state = (vat: number) => async (doc: Invoice) => {
    await doc.runFormulas();
    await doc.taxes![0].set('statedAmount', c.fyo.pesa(-vat));
  };
  const far = await c.postReturn(sale, [1, 0], state(2670)).then(
    () => null,
    (e: Error) => e.message
  );
  t.ok(far, 'three more than its rate gives is refused as before');
  const note = await c.postReturn(sale, [1, 0], state(2667));
  t.deepEqual(figures(note).tax, [[8, 2667]], 'as stated, not the 2,666 left');
  const rest = await c.postReturn(sale, null);
  t.equal(
    figures(rest).total,
    figures(sale).total - 2 * 36000,
    'the last return has the difference, as before'
  );
  await c.fyo.close();
  t.end();
});

test('issue 395: a return cancelled in between', async (t) => {
  const c = await returnsCompany('Vietnam');
  const sale = await c.post(
    [
      { item: 'One', quantity: 3, rate: 33333, tax: 'VAT-8-OUT' },
      { item: 'Two', quantity: 1, rate: 10000, tax: 'VAT-10-OUT' },
    ],
    { percent: 5 }
  );
  const [first, second, third] = [
    await c.postReturn(sale, [1, 0]),
    await c.postReturn(sale, [1, 0]),
    await c.postReturn(sale, [1, 0]),
  ];
  const was = figures(third);
  await second.cancel();
  const again = await c.postReturn(sale, [1, 0]);
  const last = await c.postReturn(sale, null);
  t.deepEqual(figures(third), was, 'the one after it reads as it posted');
  t.deepEqual(figures(last).tax, [[10, 950]], 'nothing at 8% is left');
  t.equal(
    [first, third, again, last].reduce((sum, x) => sum + figures(x).total, 0),
    figures(sale).total,
    'together what was charged'
  );
  t.deepEqual(
    await c.open([sale, first, third, again, last].map((x) => x.name!)),
    []
  );
  await c.fyo.close();
  t.end();
});

test('issue 395: one item on two lines with other discounts', async (t) => {
  const c = await returnsCompany('Vietnam');
  const sale = await c.post([
    { item: 'One', quantity: 2, rate: 33333, tax: 'VAT-8-OUT' },
    { item: 'One', quantity: 1, rate: 33333, tax: 'VAT-8-OUT', percent: 10 },
    { item: 'Two', quantity: 1, rate: 50000, tax: 'VAT-10-OUT' },
  ]);
  const notes: Invoice[] = [];
  for (const q of [
    [0, 1, 0],
    [1, 0, 0],
    [1, 0, 0],
  ])
    notes.push(await c.postReturn(sale, q));
  const at8 = figures(sale).tax.find(([rate]) => rate === 8)![1]!;
  t.equal(
    notes.reduce((sum, x) => sum + figures(x).tax[0][1]!, 0),
    at8,
    'the tax at 8% ends with the last of the three'
  );
  const last = await c.postReturn(sale, null);
  t.deepEqual(figures(last).tax, [[10, 5000]]);
  t.deepEqual(await c.open([sale, ...notes, last].map((x) => x.name!)), []);
  await c.fyo.close();
  t.end();
});

test('issue 395: the limit has the rest, and no more', async (t) => {
  const c = await returnsCompany('United States');
  const sale = await c.post([
    { item: 'One', quantity: 2, rate: 33.333 },
    { item: 'Two', quantity: 1, rate: 50 },
  ]);
  await c.postReturn(sale, [1, 0]);
  const draft = await c.draftReturn(sale, [1, 0]);
  await draft.validateReturnLimit();
  t.equal(figures(draft).total, 33.34);
  t.equal(
    (await returnNote(draft))!.words.en,
    `One: 33.34. This is what is left of this line on ${sale.name!}; 1 × 33.333 would be 33.33.`,
    'whoever approves it is told'
  );
  t.match((await returnNote(draft))!.words.vi, /1 × 33,333 thì là 33,33\.$/);
  for (const more of [0.05, 1]) {
    const was = draft.grandTotal!;
    draft.grandTotal = was.sub(more);
    const said = await draft.validateReturnLimit().then(
      () => null,
      (e: Error) => e.message
    );
    t.match(String(said), /33\.34 was paid/, `${more} more is refused`);
    draft.grandTotal = was;
  }
  await c.fyo.close();
  t.end();
});

test('issue 395: after a wrong return the figure stays as it is', async (t) => {
  const c = await returnsCompany('Vietnam');
  const sale = await c.post([
    { item: 'One', quantity: 2, rate: 33333, tax: 'VAT-8-OUT' },
    { item: 'Two', quantity: 1, rate: 50000, tax: 'VAT-10-OUT' },
  ]);
  const first = await c.postReturn(sale, [1, 0]);
  // As an older version could post it: 100 too much, and 40 too much VAT.
  await c.fyo.db.update('SalesInvoiceItem', {
    name: first.items![0].name!,
    amount: c.fyo.pesa(-33433),
  });
  await c.fyo.db.update('TaxSummary', {
    name: first.taxes![0].name!,
    amount: c.fyo.pesa(-2707),
  });
  c.fyo.doc.removeFromCache('SalesInvoice', first.name!);
  const draft = await c.draftReturn(sale, [1, 0]);
  t.deepEqual(figures(draft).lines, [33333], 'not 33,233');
  t.deepEqual(figures(draft).tax, [[8, 2667]], 'nor 2,626');
  await c.fyo.close();
  t.end();
});

for (const country of ['Vietnam', 'United States', 'India'] as Country[])
  test(`issue 395: random invoices piece by piece, ${country}`, async (t) => {
    const c = await returnsCompany(country);
    const { int, of } = seeded(395);
    const chance = (percent: number) => int(1, 100) <= percent;
    const vn = country === 'Vietnam';
    const wrong: string[] = [];
    for (let n = 0; n < 14; n++) {
      const lines = ['One', 'Two', 'Three'].slice(0, int(2, 3)).map(
        (item): SaleLine => ({
          item,
          quantity: int(1, 4),
          rate: vn ? of([33333, 7777, 100000]) : of([33.333, 0.355, 12.5]),
          tax: of(c.taxes),
          ...(chance(40) ? { percent: of([10, 7.5, 33]) } : {}),
        })
      );
      const terms: SaleTerms = {
        purchase: chance(30),
        ...(chance(60) ? { percent: of([5, 3.3]) } : {}),
      };
      const sale = await c.post(lines, terms);
      const names = [sale.name!];
      // Line by line: whatever is left of one line is never on another.
      const left = lines.map((l) => l.quantity);
      const took = lines.map(() => 0);
      while (left.some(Boolean)) {
        const at = left.findIndex(Boolean);
        const q = Math.min(left[at], int(1, 2));
        left[at] -= q;
        const last = !left.some(Boolean);
        const note = await c.postReturn(
          sale,
          last ? null : lines.map((_, i) => (i === at ? q : 0))
        );
        names.push(note.name!);
        took[at] += figures(note).lines[0];
        const { details } = lines[at].tax
          ? await sale.getTax(lines[at].tax!)
          : { details: [] };
        const rates = (details as Any[]).map((x) => Number(x.rate));
        // Outside Vietnam an account has one row, for all its rates.
        for (const x of note.taxes ?? [])
          if (vn ? !rates.includes(Number(x.rate)) : !rates.length)
            wrong.push(`${n}: ${note.name!} has tax at ${x.rate!}%`);
      }
      const sold = figures(sale).lines;
      took.forEach((x, i) => {
        if (Math.abs(x - sold[i]) > 0.001)
          wrong.push(`${n}: line ${i + 1} ${x} of ${sold[i]}`);
      });
      if (wrong.length && wrong[wrong.length - 1].startsWith(`${n}:`)) {
        wrong.push(JSON.stringify({ lines, terms }));
        for (const name of names)
          wrong.push(
            JSON.stringify(
              figures(
                (await c.fyo.doc.getDoc(sale.schemaName, name)) as Invoice
              )
            )
          );
      }
      if ((await c.open(names)).length) wrong.push(`${n}: accounts open`);
    }
    t.deepEqual(wrong, [], 'each line whole, nothing left open');
    await c.fyo.close();
    t.end();
  });
