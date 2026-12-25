/**
 * Issue 386: an agent's credit note for the last units of a line with a
 * rounded percentage. Synthetic: all names and figures are made up.
 */
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { gate, gateOfTests } from './pointsBooks';
import { closingTest as test, returnsCompany, seeded } from './returnsWithin';
import type { Any, Country, SaleLine } from './returnsWithin';

async function company(country: Country = 'Vietnam') {
  const c = await returnsCompany(country, { postingGate: gateOfTests });
  const note = (sale: Invoice, lines?: Any[]) =>
    c.call('create_draft_credit_note', {
      invoiceType: sale.schemaName,
      invoice: sale.name,
      date: '2026-11-30',
      returnReason: 'came back',
      ...(lines ? { lines } : {}),
    });
  /** What the note gives back, or the refusal; it is posted. */
  const back = async (sale: Invoice, lines?: Any[]) => {
    let made: Any;
    try {
      made = await note(sale, lines);
    } catch (e) {
      return (e as Error).message;
    }
    const name = made.name ?? made.invoice?.name;
    const doc = (await c.fyo.doc.getDoc(sale.schemaName, name)) as Invoice;
    await doc.submit();
    return -doc.grandTotal!.float;
  };
  const rules = (on: boolean) =>
    c.fyo.singles.AccountingSettings!.setAndSync({
      enablePricingRule: on,
    } as Any);
  return { ...c, note, back, rules };
}

test('issue 386: the last piece of a line with a rounded percentage', async (t) => {
  const c = await company();
  const lines: SaleLine[] = [
    { item: 'One', quantity: 2, rate: 33333, percent: 10 },
    { item: 'Two', quantity: 1, rate: 100000 },
  ];
  const sale = await c.post(lines);
  t.equal(sale.grandTotal!.float, 159999, 'as in the issue');
  const one = [{ item: 'One', quantity: 1 }];
  t.equal(await c.back(sale, one), 30000, 'the first piece');
  t.equal(await c.back(sale, one), 29999, 'the last one: what is left');
  t.equal(await c.back(sale), 100000, 'and the rest');

  // Both drafted before either posts: the core takes what is left at posting.
  const two = await c.post(lines);
  const drafts: Invoice[] = [];
  for (let k = 0; k < 2; k++) {
    const made = await c.note(two, one);
    drafts.push((await c.fyo.doc.getDoc('SalesInvoice', made.name)) as Invoice);
  }
  const gave: number[] = [];
  for (const { name } of drafts) {
    c.fyo.doc.removeFromCache('SalesInvoice', name!);
    const doc = (await c.fyo.doc.getDoc('SalesInvoice', name!)) as Invoice;
    await doc.submit();
    gave.push(-doc.grandTotal!.float);
  }
  t.deepEqual(
    gave,
    [30000, 29999],
    'two drafts: the second takes what is left'
  );
  await c.fyo.close();
  t.end();
});

test('issue 386: the percentage of a price rule, and a bill', async (t) => {
  const c = await company();
  const one = [{ item: 'One', quantity: 1 }];
  const lines = [
    { item: 'One', quantity: 2, rate: 33333 },
    { item: 'Two', quantity: 1, rate: 100000 },
  ];
  await c.fyo.doc
    .getNewDoc('PricingRule', {
      title: 'Ten percent',
      appliedItems: [{ item: 'One' }],
      discountType: 'Price Discount',
      priceDiscountType: 'percentage',
      discountPercentage: 10,
      priority: '1',
      validFrom: new Date(Date.UTC(2026, 0, 1)),
      validTo: new Date(Date.UTC(2026, 11, 31)),
    } as Any)
    .sync();
  await c.rules(true);
  const sale = await c.post(lines);
  t.equal(sale.grandTotal!.float, 159999, 'the rule took ten percent');
  t.equal(await c.back(sale, one), 30000, 'the first piece');
  t.equal(await c.back(sale, one), 29999, 'the last one');
  t.equal(await c.back(sale), 100000, 'and the rest');
  await c.rules(false);
  const bill = await c.post(
    lines.map((l) => (l.item === 'One' ? { ...l, percent: 10 } : l)),
    { purchase: true }
  );
  t.equal(await c.back(bill, one), 30000, 'a bill: the first piece');
  t.equal(await c.back(bill, one), 29999, 'the last one');
  t.equal(await c.back(bill), 100000, 'and the rest');
  await c.fyo.close();
  t.end();
});

test('issue 386: anything but what is left is still refused', async (t) => {
  const c = await company();
  const one = [{ item: 'One', quantity: 1 }];
  const model = Invoice.prototype as Any;
  // The last piece alone, and with everything else that is left.
  for (const [wrong, lines] of [
    [3333, one],
    [3335, one],
    [0, one],
    [3300, undefined],
    [0, undefined],
  ] as [number, Any[] | undefined][]) {
    const sale = await c.post([
      { item: 'One', quantity: 2, rate: 33333, percent: 10 },
      { item: 'Two', quantity: 1, rate: 100000 },
    ]);
    await c.back(sale, one);
    // The step of the core that takes what is left.
    const step = lines ? 'takeLineDiscountsLeft' : 'applyReturnCompletion';
    const its = model[step];
    const spoil = (doc: Invoice) => {
      const [row] = doc.items as Any[];
      if (!row.setItemDiscountAmount) return;
      row.itemDiscountAmount = doc.fyo.pesa(wrong);
      return (doc as Any).refreshDiscountedTotal(row);
    };
    model[step] = lines
      ? async function (this: Invoice) {
          await its.call(this);
          await spoil(this);
        }
      : function (this: Invoice, completion: unknown) {
          its.call(this, completion);
          void spoil(this);
        };
    const said = await c.back(sale, lines);
    model[step] = its;
    t.match(
      String(said),
      /The core changed the requested credit note/,
      `${wrong} off, not 3334${lines ? '' : ', all of it'}`
    );
  }
  await c.fyo.close();
  t.end();
});

for (const country of ['Vietnam', 'United States'] as Country[])
  test(`issue 386: random invoices, returned piece by piece, ${country}`, async (t) => {
    const c = await company(country);
    const r = seeded(386);
    const k = country === 'Vietnam' ? 1 : 100;
    const wrong: string[] = [];
    for (let n = 0; n < 12; n++) {
      const purchase = n % 3 === 2;
      const lines: SaleLine[] = ['One', 'Two', 'Three'].map((item) => ({
        item,
        quantity: r.int(1, 4),
        rate: r.int(1000, 99999) / k,
        tax: r.of(c.taxes),
        ...(r.int(0, 3) ? { percent: r.int(1, 60) } : {}),
      }));
      const doc = await c.post(lines, { purchase });
      let gave = 0;
      for (;;) {
        const still = await doc.getReturnableByLine();
        const open = still
          .map((q, i) => (q > 1e-9 ? i : -1))
          .filter((i) => i >= 0);
        if (!open.length) break;
        const i = r.of(open);
        const quantity = r.int(1, Math.round(still[i]));
        const said = await c.back(doc, [{ item: lines[i].item!, quantity }]);
        if (typeof said !== 'number') {
          wrong.push(`${n}: ${JSON.stringify(lines)}: ${said}`);
          break;
        }
        gave += said;
      }
      if (Math.abs(gave - doc.grandTotal!.float) > 1e-6)
        wrong.push(`${n}: ${gave} of ${doc.grandTotal!.float}`);
    }
    t.deepEqual(wrong, [], 'each is made, and they give back what was charged');
    await c.fyo.close();
    t.end();
  });

test('issue 386: the last units of one of two lines with the same item', async (t) => {
  const c = await company();
  const { call, fyo } = c;
  await call('create_party', {
    name: 'Maker abroad',
    role: 'Supplier',
    currency: 'EUR',
    defaultAccount: (await fyo.getValue(
      'Party',
      'Maker',
      'defaultAccount'
    )) as string,
  });
  // What each return takes ([line, quantity]) and gives; then all the rest.
  type Step = [[number, number][] | undefined, number];
  const vat = 'VAT-8-OUT';
  const cases: [SaleLine[], Any, Step[], number[]][] = [
    [
      [
        { item: 'One', quantity: 7, rate: 9990, amount: 100 },
        { item: 'Two', quantity: 3, rate: 100000 },
        { item: 'One', quantity: 7, rate: 9990, percent: 12.5 },
      ],
      {},
      [
        [
          [
            [1, 5],
            [3, 5],
          ],
          93156,
        ],
        [
          [
            [2, 2],
            [3, 2],
          ],
          217483,
        ],
        [[[2, 1]], 100000],
        [undefined, 19780],
      ],
      [-2, -1],
    ],
    [
      [
        { item: 'One', quantity: 2, rate: 12.35, tax: vat },
        { item: 'Two', quantity: 7, rate: 10, percent: 7.5 },
        { item: 'One', quantity: 4, rate: 12.35, tax: vat, percent: 12.5 },
      ],
      { purchase: true, party: 'Maker abroad', exchangeRate: 27123.45 },
      [
        [
          [
            [2, 3],
            [3, 2],
          ],
          51.09,
        ],
        [[[3, 1]], 11.67],
        [
          [
            [2, 1],
            [3, 1],
          ],
          20.91,
        ],
        [[[2, 1]], 9.25],
        [undefined, 45.18],
      ],
      [-2, -3],
    ],
  ];
  for (const [lines, terms, steps, left] of cases) {
    const sale = await c.post(lines, terms);
    for (const [at, [taken, gives]] of steps.entries()) {
      const wanted = taken?.map(([line, quantity]) => ({
        item: lines[line - 1].item,
        line,
        quantity,
      }));
      t.equal(await c.back(sale, wanted), gives, `return ${at + 1}: ${gives}`);
      // The third line is all back: what the app proposes has none of it.
      if (at === steps.length - 3)
        t.deepEqual(
          (await sale.getReturnDoc())!.items!.map((row) => row.quantity),
          left,
          'the app proposes what is left of the first two lines'
        );
    }
    t.equal(
      steps.reduce((sum, [, gives]) => sum + Math.round(gives * 100), 0),
      Math.round(sale.grandTotal!.float * 100),
      'together what was charged'
    );
  }
  await c.fyo.close();
  t.end();
});
