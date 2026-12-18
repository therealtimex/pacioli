/**
 * Issues 195 and 196: an amount off a whole document is shared over its
 * lines by what they come to after their own discounts. A return takes each
 * of its lines' own part of that share, so it gives back what was paid for
 * its goods, and once everything is back every account is at 0.
 * Synthetic, in four countries; all names and figures are made up (rule 9).
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  closingTest as test,
  COUNTRIES,
  returnsCompany,
  seeded,
} from './returnsWithin';
import type { ReturnsCompany, SaleLine } from './returnsWithin';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
const given = (doc: Invoice) => Math.abs(doc.grandTotal!.float);
const cents = (n: number) => Math.round(n * 100) / 100;
const total = (docs: Invoice[]) =>
  cents(docs.reduce((sum, d) => sum + given(d), 0));
/** Đồng in thousands, other money in units. */
const unitOf = (c: ReturnsCompany) => (c.country === 'Vietnam' ? 1000 : 1);

/** The issue's sale: 1 at 1,000 on one account, 2 less 20% on another. */
const issueSale = (
  c: ReturnsCompany,
  purchase = false,
  afterTax = false,
  off: { amount: number } | { percent: number } = { amount: 300 * unitOf(c) }
) =>
  c.post(
    [
      { item: 'One', quantity: 1, rate: 1000 * unitOf(c) },
      { item: 'Two', quantity: 2, rate: 1000 * unitOf(c), percent: 20 },
    ],
    { purchase, afterTax, ...off }
  );

test('an amount off the whole document: any order of returns ends at 0', async (t) => {
  for (const country of ['Vietnam', 'United States'] as const) {
    const c = await returnsCompany(country);
    for (const purchase of [false, true])
      for (const afterTax of [false, true])
        for (const orders of [
          [[1, 1], null],
          [[1, 0], null],
          [[0, 2], null],
          [[0, 1], [0, 1], null],
          [[1, 0], [0, 1], null],
        ] as (number[] | null)[][]) {
          const sale = await issueSale(c, purchase, afterTax);
          const notes: Invoice[] = [];
          for (const q of orders) notes.push(await c.postReturn(sale, q));
          t.deepEqual(
            [total(notes), await c.open([sale, ...notes].map((d) => d.name!))],
            [given(sale), []],
            `${country}, ${purchase ? 'purchase' : 'sale'}, ${
              afterTax ? 'after' : 'before'
            } tax, ${JSON.stringify(orders)}`
          );
        }
    await c.fyo.close();
  }
});

test('a return gives back what was paid for its goods, in either order', async (t) => {
  const paid = { Vietnam: [884615, 1415385], other: [884.62, 1415.38] };
  for (const country of COUNTRIES) {
    const c = await returnsCompany(country);
    const [one, two] = country === 'Vietnam' ? paid.Vietnam : paid.other;
    for (const purchase of [false, true]) {
      const a = await issueSale(c, purchase);
      t.equal(given(await c.postReturn(a, [1, 0])), one, `${country}: One`);
      t.equal(given(await c.postReturn(a, null)), two, `${country}: the rest`);
      const b = await issueSale(c, purchase);
      t.equal(given(await c.postReturn(b, [0, 2])), two, `${country}: Two`);
      t.equal(given(await c.postReturn(b, null)), one, `${country}: the rest`);
    }
    await c.fyo.close();
  }
});

test('a percentage off the whole after tax is shared so too', async (t) => {
  for (const country of COUNTRIES) {
    const c = await returnsCompany(country);
    const k = unitOf(c);
    for (const purchase of [false, true])
      for (const oneFirst of [true, false]) {
        // 10% of 3,000: the same 300 as the amount above, and shared the same.
        const sale = await issueSale(c, purchase, true, { percent: 10 });
        const first = await c.postReturn(sale, oneFirst ? [1, 0] : [0, 2]);
        const last = await c.postReturn(sale, null);
        const want = k === 1 ? [884.62, 1415.38] : [884615, 1415385];
        t.deepEqual(
          [
            [first, last].map(given),
            await c.open([sale, first, last].map((d) => d.name!)),
          ],
          [oneFirst ? want : want.reverse(), []],
          `${country}, ${purchase ? 'purchase' : 'sale'}, ${
            oneFirst ? 'One' : 'Two'
          } first`
        );
      }
    await c.fyo.close();
  }
});

test('a free line beside a discount on the whole document gives back nothing', async (t) => {
  for (const country of COUNTRIES) {
    const c = await returnsCompany(country);
    const k = unitOf(c);
    for (const afterTax of [false, true])
      for (const tax of [null, c.taxes[1]])
        for (const freeFirst of [true, false]) {
          const sale = await c.post(
            [
              { item: 'One', quantity: 1, rate: 100 * k, tax },
              { item: 'Two', quantity: 1, rate: 100 * k, tax, percent: 100 },
            ],
            { amount: 20 * k, afterTax }
          );
          const first = await c.postReturn(sale, freeFirst ? [0, 1] : [1, 0]);
          const last = await c.postReturn(sale, null);
          const [free, goods] = freeFirst ? [first, last] : [last, first];
          t.deepEqual(
            [
              given(free),
              given(goods),
              free.taxes!.filter((x) => !x.amount!.isZero()).length,
              // Its full price and its own discount of as much are undone, as
              // the sale posted them; the customer's account isn't touched.
              (await c.open([free.name!])).filter((o) =>
                o.startsWith(`${free.account!} `)
              ),
              await c.open([sale, first, last].map((d) => d.name!)),
            ],
            [0, given(sale), 0, [], []],
            `${country}, ${afterTax ? 'after' : 'before'} tax, ${
              tax ?? 'no tax'
            }, ${freeFirst ? 'free' : 'paid'} one first`
          );
        }
    await c.fyo.close();
  }
});

test('each tax code’s taxable value is back at 0', async (t) => {
  for (const country of COUNTRIES) {
    const c = await returnsCompany(country);
    const k = unitOf(c);
    for (const purchase of [false, true])
      for (const afterTax of [false, true]) {
        const lines: SaleLine[] = [
          { item: 'One', quantity: 3, rate: 333 * k, tax: c.taxes[1] },
          {
            item: 'Two',
            quantity: 2,
            rate: 777 * k,
            tax: c.taxes[2],
            percent: 35,
          },
          { item: 'Three', quantity: 1, rate: 50 * k },
        ];
        const sale = await c.post(lines, {
          purchase,
          afterTax,
          amount: 123 * k,
        });
        const docs = [sale];
        for (const q of [[1, 1, 0], [1, 0, 1], null])
          docs.push(await c.postReturn(sale, q));
        const left = new Map<string, number>();
        for (const doc of docs) {
          const bases = await doc.postedBases();
          doc.items!.forEach((item, i) => {
            const key = item.tax ?? 'none';
            left.set(key, cents((left.get(key) ?? 0) + bases[i].float));
          });
        }
        t.deepEqual(
          [[...left.values()], await c.open(docs.map((d) => d.name!))],
          [[0, 0, 0], []],
          `${country}, ${purchase ? 'purchase' : 'sale'}, ${
            afterTax ? 'after' : 'before'
          } tax`
        );
      }
    await c.fyo.close();
  }
});

test('a percentage off the whole document, and none, are as before', async (t) => {
  const c = await returnsCompany('Vietnam');
  const lines: SaleLine[] = [
    { item: 'One', quantity: 1, rate: 1000000 },
    { item: 'Two', quantity: 2, rate: 1000000, percent: 20 },
  ];
  for (const [percent, want] of [
    [10, [900000, 720000, 720000]],
    [0, [1000000, 800000, 800000]],
  ] as [number, number[]][]) {
    const sale = await c.post(lines, { percent });
    const notes: Invoice[] = [];
    for (const q of [[1, 0], [0, 1], null])
      notes.push(await c.postReturn(sale, q));
    t.deepEqual(
      [notes.map(given), await c.open([sale, ...notes].map((d) => d.name!))],
      [want, []],
      `${percent}%`
    );
  }
  await c.fyo.close();
});

test('random documents with an amount off them all: every account at 0', async (t) => {
  for (const [i, country] of COUNTRIES.entries()) {
    const c = await returnsCompany(country);
    const k = unitOf(c);
    const r = seeded(1950 + i);
    const wrong: string[] = [];
    for (let n = 0; n < 15; n++) {
      const lines: SaleLine[] = ['One', 'Two', 'Three'].map((item) => ({
        item,
        quantity: r.int(1, 5),
        rate: r.int(1000, 99999) * (k === 1 ? 0.01 : 10),
        tax: r.of(c.taxes),
        percent: r.of([0, 0, 15, 33, 100]),
      }));
      if (lines.every((l) => l.percent === 100)) lines[0].percent = 0;
      const worth = lines.reduce(
        (sum, l) => sum + l.quantity * l.rate * (1 - (l.percent ?? 0) / 100),
        0
      );
      const amount =
        k === 1
          ? cents((worth * r.int(1, 60)) / 100)
          : Math.round((worth * r.int(1, 60)) / 100);
      const terms = {
        purchase: r.int(0, 1) === 1,
        afterTax: r.int(0, 1) === 1,
      };
      const sale = await c.post(lines, { ...terms, amount });
      const docs = [sale];
      const left = lines.map((l) => l.quantity);
      const takes: string[] = [];
      try {
        for (let step = 0; step < 2; step++) {
          const take = left.map((q) => r.int(0, q));
          const rest = left.map((q, j) => q - take[j]);
          if (!take.some(Boolean) || !rest.some(Boolean)) continue;
          takes.push(take.join(','));
          docs.push(await c.postReturn(sale, take));
          rest.forEach((q, j) => (left[j] = q));
        }
        docs.push(await c.postReturn(sale, null));
      } catch (err) {
        wrong.push(`${n}: ${takes.join(' ')}: ${(err as Error).message}`);
        continue;
      }
      const open = await c.open(docs.map((d) => d.name!));
      if (open.length || total(docs.slice(1)) !== given(sale))
        wrong.push(
          `${n} ${JSON.stringify({ lines, amount, ...terms })} ${takes.join(
            ' '
          )}: ${open.join('; ')}`
        );
    }
    t.deepEqual(wrong, [], `${country}: 15 documents`);
    await c.fyo.close();
  }
});

test('a note posts the shares its lines took, not its total split again', async (t) => {
  for (const country of COUNTRIES) {
    const c = await returnsCompany(country);
    const unit = country === 'Vietnam' ? 1 : 0.01;
    for (const purchase of [false, true])
      for (const afterTax of [false, true]) {
        // 11 units of money over four equal lines: 3, 3, 3, 2. The second note
        // takes the last of three lines, and the sale isn't all back with it.
        const sale = await c.post(
          ['One', 'Two', 'Three', 'One'].map((item, i) => ({
            item,
            quantity: i < 3 ? 2 : 1,
            rate: (i < 3 ? 1000 : 2000) * unit,
          })),
          { purchase, afterTax, amount: 11 * unit }
        );
        const docs = [sale];
        for (const q of [[1, 1, 1, 0], [1, 1, 1, 0], null])
          docs.push(await c.postReturn(sale, q));
        t.deepEqual(
          [total(docs.slice(1)), await c.open(docs.map((d) => d.name!))],
          [given(sale), []],
          `${country}, ${purchase ? 'purchase' : 'sale'}, ${
            afterTax ? 'after' : 'before'
          } tax: each account at 0`
        );
      }
    await c.fyo.close();
  }
});

test('goods returned at other terms take as much less of the discount', async (t) => {
  for (const country of COUNTRIES) {
    const c = await returnsCompany(country);
    const k = unitOf(c);
    for (const purchase of [false, true])
      for (const afterTax of [false, true]) {
        // 100 and 100, less 20: each came to 90. At half price, 45 goes back.
        const sale = await c.post(
          [
            { item: 'One', quantity: 1, rate: 100 * k },
            { item: 'Two', quantity: 1, rate: 100 * k },
          ],
          { purchase, afterTax, amount: 20 * k }
        );
        const half = await c.postReturn(sale, [1, 0], async (doc) => {
          await doc.items![0].set('itemDiscountPercent', 50);
        });
        t.deepEqual(
          [given(half), half.discountAmount!.float],
          [45 * k, 5 * k],
          `${country}, ${purchase ? 'purchase' : 'sale'}, ${
            afterTax ? 'after' : 'before'
          } tax`
        );
      }
    await c.fyo.close();
  }
});

test('a return cancelled between others: each still takes its own, every account at 0', async (t) => {
  for (const [i, country] of COUNTRIES.entries()) {
    const c = await returnsCompany(country);
    const k = unitOf(c);
    const r = seeded(1960 + i);
    const wrong: string[] = [];
    for (let n = 0; n < 12; n++) {
      const lines: SaleLine[] = ['One', 'Two', 'Three'].map((item) => ({
        item,
        quantity: r.int(3, 7),
        rate: r.int(1000, 99999) * (k === 1 ? 0.01 : 10),
        tax: r.of(c.taxes),
        percent: r.of([0, 15, 33]),
      }));
      const amount = r.int(1, 997) * (k === 1 ? 0.07 : 70);
      const terms = {
        purchase: r.int(0, 1) === 1,
        afterTax: r.int(0, 1) === 1,
      };
      const sale = await c.post(lines, { ...terms, amount });
      // One unit of each, then the rest but one of each: the second takes
      // each line's last but one unit, after the first. Then the first goes.
      const docs: Invoice[] = [sale];
      const steps: string[] = [];
      try {
        const first = await c.postReturn(
          sale,
          lines.map(() => 1)
        );
        const second = await c.postReturn(
          sale,
          lines.map((l) => l.quantity - 2)
        );
        await first.cancel();
        steps.push(`${given(first)} ${given(second)}`);
        const third = await c.postReturn(
          sale,
          lines.map(() => 1)
        );
        const last = await c.postReturn(sale, null);
        docs.push(second, third, last);
      } catch (err) {
        wrong.push(`${n}: ${(err as Error).message}`);
        continue;
      }
      const open = await c.open(docs.map((d) => d.name!));
      if (open.length || total(docs.slice(1)) !== given(sale))
        wrong.push(
          `${n} ${JSON.stringify({
            lines,
            amount,
            ...terms,
          })} ${steps}: ${open.join('; ')}`
        );
    }
    t.deepEqual(wrong, [], `${country}: 12 documents`);
    await c.fyo.close();
  }
});

test('a return reads as it posted, also once one before it is cancelled', async (t) => {
  for (const country of ['Vietnam', 'United States'] as const) {
    const c = await returnsCompany(country);
    const unit = country === 'Vietnam' ? 1 : 0.01;
    // 2 units off two equal lines: 1 each. One of each back is 1, rounded to
    // One. The last of One then takes 0 of its share: what was left.
    const sale = await c.post(
      [
        { item: 'One', quantity: 2, rate: 1000 * unit },
        { item: 'Two', quantity: 2, rate: 1000 * unit },
      ],
      { amount: 2 * unit }
    );
    const first = await c.postReturn(sale, [1, 1]);
    const second = await c.postReturn(sale, [1, 0]);
    const shares = async () =>
      (await second.returnDiscountShares(sale)).map(Number);
    t.deepEqual(
      [await shares(), second.discountAmount!.float],
      [[0], 0],
      `${country}: the last of One takes what was left of its share`
    );
    await first.cancel();
    const third = await c.draftReturn(sale, [0, 1]);
    t.deepEqual(
      [await shares(), third.discountAmount!.float],
      [[0], unit],
      `${country}: as it posted, after the first is cancelled`
    );
    await c.fyo.close();
  }
});

test('how a share was worked out is never the caller’s to say', async (t) => {
  for (const country of ['Vietnam', 'United States'] as const) {
    const c = await returnsCompany(country);
    const stored = async (doc: Invoice) =>
      (
        (await c.fyo.db.getAllRaw(doc.schemaName, {
          fields: ['returnDiscountSplit'],
          filters: { name: doc.name as string },
        })) as { returnDiscountSplit: string | null }[]
      )[0].returnDiscountSplit ?? null;
    for (const said of ['ByLine', null] as const) {
      const set = (doc: Invoice) => {
        doc.returnDiscountSplit = said;
      };
      const sale = await issueSale(c);
      const ret = await c.draftReturn(sale, [1, 0], async (doc) => set(doc));
      const right = given(ret);
      set(ret);
      await ret.sync();
      t.deepEqual(
        [given(ret), await stored(ret)],
        [right, 'ByLine'],
        `${country}: a return told ${String(said)} is worked out as any other`
      );
      const plain = c.fyo.doc.getNewDoc('SalesInvoice', {
        party: 'Buyer',
        returnDiscountSplit: said,
        items: [{ item: 'One', quantity: 1, rate: c.fyo.pesa(1000) }],
      }) as Invoice;
      await plain.sync();
      t.equal(await stored(plain), null, `${country}: a sale keeps none`);
    }
    for (const tool of [
      'create_draft_sales_invoice',
      'create_draft_credit_note',
    ])
      try {
        await c.call(tool, { returnDiscountSplit: 'ByLine' });
        t.fail(`${tool} took it`);
      } catch (err) {
        t.match(
          JSON.stringify([
            (err as Error).message,
            (err as any).issues ?? (err as any).details,
          ]),
          /returnDiscountSplit/,
          `${tool} doesn't know the field`
        );
      }
    await c.fyo.close();
  }
});
