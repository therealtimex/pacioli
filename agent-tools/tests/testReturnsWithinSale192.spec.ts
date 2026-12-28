/**
 * Issue 192: returns never give back more than the sale.
 *
 * A return of everything left takes the invoice's remaining amounts. When
 * its line discounts came out a unit too big, they were moved to one amount
 * on the whole return; the next formula pass read that as a discount taken
 * off, and the units were given back at the full price. getReturnDoc builds
 * such a return and callers cut it, so a return in the middle did it too.
 *
 * Pinned: the issue's figures, in parts, for sales and purchases; a draft
 * worked out again after an earlier return is cancelled, or cut after it was
 * opened again; a line discount really taken off stays off. And over random
 * sales and purchases in four countries, with returns cancelled on the way:
 * never more than the document, and at the end every account at 0.
 */
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { overpaidBy } from 'models/baseModels/Invoice/returnLimit';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import {
  Any,
  closingTest as test,
  COUNTRIES,
  returnsCompany,
  ReturnsCompany,
  SaleLine,
  SaleTerms,
  seeded,
  sharedAsBefore,
} from './returnsWithin';

/** More on request: RETURNS_CASES=500. */
const RANDOM_PER_COUNTRY = Number(process.env.RETURNS_CASES) || 12;
const given = (doc: Invoice) => Math.abs(doc.grandTotal!.float);
const total = (docs: Invoice[]) =>
  Number(docs.reduce((a, d) => a + given(d), 0).toFixed(2));

test('the figures of the issue, in parts', async (t) => {
  for (const country of COUNTRIES) {
    const c = await returnsCompany(country);
    const rate = country === 'Vietnam' ? 99999 : 9.99;
    for (const purchase of [false, true])
      for (const tax of c.taxes)
        for (const parts of [
          [1, 1],
          [1, 1, 1, 1],
          [1, 2, 1, 1],
        ].slice(0, tax === c.taxes[1] ? 3 : 1)) {
          const quantity = parts.reduce((a, b) => a + b, 0);
          const sale = await c.post([{ quantity, rate, tax, percent: 50 }], {
            purchase,
          });
          const back: Invoice[] = [];
          for (const q of parts) back.push(await c.postReturn(sale, [q]));
          const each = given(sale) / quantity;
          const what = `${country}, ${purchase ? 'purchase' : 'sale'}, ${String(
            tax
          )}, ${parts.join(' + ')}`;
          t.equal(total(back), given(sale), `${what}: all of it, no more`);
          const unit = country === 'Vietnam' ? 1 : 0.01;
          t.ok(
            back.every(
              (d, i) =>
                Math.abs(given(d) - each * parts[i]) < unit * (quantity + 1)
            ),
            'each part gives back its share'
          );
          t.deepEqual(
            await c.open([sale, ...back].map((d) => d.name!)),
            [],
            'every account at 0'
          );
        }
    await c.fyo.close();
  }
});

/** The draft as it is stored, opened again. */
const opened = async (c: ReturnsCompany, doc: Invoice) =>
  (await c.fyo.doc.getDoc(doc.schemaName, doc.name, {
    skipDocumentCache: true,
  } as Any)) as Invoice;
const terms = (doc: Invoice) =>
  (doc.items ?? []).map((i) => Math.abs(i.itemDiscountPercent ?? 0));

test('a draft return that stops being the last one', async (t) => {
  const c = await returnsCompany('Singapore');
  const tax = c.taxes[1];
  const sell = (quantity: number) =>
    c.post([{ quantity, rate: 9.99, tax, percent: 50 }]);

  const two = await sell(2);
  const first = await c.postReturn(two, [1]);
  const last = await c.draftReturn(two, null);
  t.equal(given(last), 5.45, 'the last of two: 5.45');
  const twice = await opened(c, last);
  for (let i = 0; i < 3; i++) {
    await twice.runFormulas();
    await twice.sync();
  }
  t.equal(given(twice), 5.45, 'saved again, three times: the same');
  await first.cancel();
  const after = await opened(c, last);
  await after.runFormulas();
  await after.sync();
  t.deepEqual(
    [given(after), terms(after), after.setDiscountAmount],
    [5.44, [50], false],
    'the first cancelled: it has its own 50% again, 5.44'
  );

  const five = await sell(5);
  await c.postReturn(five, [1]);
  await c.postReturn(five, [1]);
  const rest = await opened(c, await c.draftReturn(five, null));
  const all = given(rest);
  await rest.items![0].set('quantity', -1);
  await rest.runFormulas();
  await rest.sync();
  t.deepEqual(
    [given(rest), terms(rest)],
    [5.44, [50]],
    `drafted for the 3 left (${all}), opened again and cut to 1: 5.44`
  );
  await c.fyo.close();
});

test('a line discount the owner raised stays; one taken off is refused', async (t) => {
  const c = await returnsCompany('Singapore');
  const tax = c.taxes[1];
  const part = async (percent: number) => {
    const sale = await c.post([
      { quantity: 2, rate: 10, tax, percent: 50 },
      { item: 'Two', quantity: 3, rate: 100, tax },
    ]);
    await c.postReturn(sale, [1, 0]);
    return c.draftReturn(sale, [1, 0], async (d) => {
      await d.items![0].set('itemDiscountPercent', percent);
    });
  };
  const more = await part(75);
  for (const d of [more, await opened(c, more)]) {
    await d.runFormulas();
    t.deepEqual(
      [terms(d), Math.abs(given(d) - 2.725) < 0.01],
      [[75], true],
      '75% off, for goods sold at 50% off: kept, 2.73 at most'
    );
    t.deepEqual(
      await d.getReturnTermsDifferences(),
      ['LINE_DISCOUNT_CHANGED'],
      'and told as changed'
    );
  }
  for (const percent of [0, 25]) {
    try {
      await part(percent);
      t.fail('refused');
    } catch (err) {
      t.match(
        (err as Error).message,
        /gives back .* but .*5\.45 was paid for these goods/,
        `${percent}% off: more than was paid, refused at the draft`
      );
    }
  }
  await c.fyo.close();
});

test('with a percentage off the whole invoice, one taken off is refused too', async (t) => {
  // No tool or page makes such a draft, but a file from Frappe Books can hold
  // one. The most was the goods' price before the 10%: 92.00, not 82.80.
  for (const country of COUNTRIES) {
    const c = await returnsCompany(country);
    const rate = country === 'Vietnam' ? 100000 : 100;
    for (const purchase of [false, true])
      for (const tax of [null, c.taxes[1]]) {
        const what = `${country}, ${purchase ? 'bill' : 'sale'}, ${String(
          tax
        )}`;
        const sale = await c.post(
          [
            { quantity: 2, rate, tax, percent: 8 },
            { item: 'Two', quantity: 1, rate: rate / 2, tax },
          ],
          { purchase, percent: 10 }
        );
        try {
          await c.draftReturn(sale, [1, 0], async (d) => {
            await d.items![0].set('itemDiscountPercent', 0);
          });
          t.fail(`${what}: refused`);
        } catch (err) {
          t.match(
            (err as Error).message,
            /gives back .* but .* was paid for these goods/,
            `${what}: more than was paid, refused at the draft`
          );
        }
        const right = await c.postReturn(sale, [1, 0]);
        if (tax === null)
          t.equal(given(right), rate * 0.828, 'its own share posts');
        t.equal(await overpaidBy(right), null, 'and is not named');
        const last = await c.postReturn(sale, null);
        t.equal(total([right, last]), given(sale), 'then all of it, no more');
      }
    // One that posted before this was seen: the review names it.
    const sale = await c.post([{ quantity: 2, rate, percent: 8 }], {
      percent: 10,
    });
    const model = Invoice.prototype as Any;
    const { getReturnTakes } = model;
    let wrong: Invoice;
    model.getReturnTakes = async () => [[]];
    try {
      wrong = await c.postReturn(sale, [1], async (d) => {
        await d.items![0].set('itemDiscountPercent', 0);
      });
    } finally {
      model.getReturnTakes = getReturnTakes;
    }
    const audit = await invokeAgentTool(c.fyo, 'get_return_tax_audit', {});
    t.deepEqual(
      ((audit.result as Any).candidates as Any[])
        .filter((x) => x.categories.includes('GAVE_BACK_TOO_MUCH'))
        .map((x) => [x.name, Number(x.gaveBack), Number(x.tooMuch)]),
      [[wrong.name, rate * 0.9, Number((rate * 0.072).toFixed(2))]],
      `${country}: a posted one is named, with what was too much`
    );
    await c.fyo.close();
  }
});

test('one return of everything may give back what the invoice charged', async (t) => {
  // An invoice from Frappe Books didn't always charge what its terms come to
  // here. Made so in memory: it charged 1.00 more, and so does the return.
  const c = await returnsCompany('Singapore');
  const sale = await c.post([{ quantity: 2, rate: 100, percent: 8 }], {
    percent: 10,
  });
  const all = await c.postReturn(sale, null);
  const invoice = (await c.fyo.doc.getDoc(sale.schemaName, sale.name)) as Any;
  const note = (await c.fyo.doc.getDoc(all.schemaName, all.name)) as Any;
  const one = c.fyo.pesa(1);
  note.grandTotal = note.grandTotal.sub(one);
  t.ok(await overpaidBy(note), '1.00 more than was charged is too much');
  invoice.grandTotal = invoice.grandTotal.add(one);
  t.equal(await overpaidBy(note), null, 'what was charged is not');
  note.grandTotal = note.grandTotal.sub(one);
  t.ok(await overpaidBy(note), 'and 1.00 more than that is again');
  await c.fyo.close();
});

test('one item on two lines, one without a discount: its right note is not named', async (t) => {
  for (const country of ['Singapore', 'United States'] as const) {
    const c = await returnsCompany(country);
    for (const purchase of [false, true])
      for (const first of [0, 1]) {
        const lines = [
          { quantity: 0.75, rate: 100 },
          { quantity: 1, rate: 7.77, percent: 12.5 },
        ];
        const sale = await c.post(first ? lines : [...lines].reverse(), {
          purchase,
          percent: 7.5,
        });
        const note = await c.postReturn(sale, first ? [0.75, 0] : [0, 0.75]);
        t.equal(given(note), 69.38, `${country}: 75.00 less 7.5%`);
        const posted = await c.fyo.doc.getDoc(note.schemaName, note.name);
        t.equal(await overpaidBy(posted as Invoice), null, 'as was paid');
      }
    await c.fyo.close();
  }
});

test('a return keeps a line’s total before tax; one after tax is worked out', async (t) => {
  const c = await returnsCompany('Singapore');
  for (const afterTax of [false, true]) {
    const field = afterTax ? 'itemTaxedTotal' : 'itemDiscountedTotal';
    const sale = await c.post([{ quantity: 2, rate: 100, percent: 8 }], {
      percent: 10,
      afterTax,
    });
    const note = await c.draftReturn(sale, [1]);
    const [line] = note.items!;
    const right = line[field]!;
    t.ok(right.isNegative(), `${field}: ${right.float}`);
    const other = right.add(1);
    line[field] = other;
    await note.refreshLineTotals();
    t.ok(line[field]!.eq(afterTax ? right : other), 'one that is there');
    line[field] = c.fyo.pesa(0);
    await note.refreshLineTotals();
    t.ok(line[field]!.eq(right), 'none yet: worked out');
  }
  await c.fyo.close();
});

test('an amount off each unit, typed 0.01 higher on the return, stays', async (t) => {
  const c = await returnsCompany('United States');
  for (const before of [0, 1]) {
    const sale = await c.post([{ quantity: 3, rate: 10, amount: 1 }]);
    if (before) await c.postReturn(sale, [before]);
    const note = await c.draftReturn(sale, null, async (d) => {
      await d.items![0].set('setItemDiscountAmount', true);
      await d.items![0].set('itemDiscountAmount', c.fyo.pesa(1.01));
    });
    const again = await opened(c, note);
    await again.runFormulas();
    await again.sync();
    const back = 3 - before;
    t.deepEqual(
      [
        again.items![0].itemDiscountAmount!.abs().float,
        given(again),
        await again.getReturnTermsDifferences(),
      ],
      [1.01, Number((back * 8.99).toFixed(2)), ['LINE_DISCOUNT_CHANGED']],
      `${back} of 3 back at 1.01 off, sold at 1.00 off: kept, and told`
    );
  }
  await c.fyo.close();
});

test('the agent tool makes the last return, for a sale and a purchase', async (t) => {
  for (const country of COUNTRIES) {
    const c = await returnsCompany(country);
    const rate = country === 'Vietnam' ? 99999 : 9.99;
    for (const purchase of [false, true]) {
      const sale = await c.post(
        [{ quantity: 3, rate, tax: c.taxes[1], percent: 50 }],
        { purchase }
      );
      const notes: Invoice[] = [];
      for (const lines of [
        [{ item: 'One', quantity: 1 }],
        [{ item: 'One', quantity: 1 }],
        undefined,
      ]) {
        const note = await c.call('create_draft_credit_note', {
          invoiceType: sale.schemaName,
          invoice: sale.name,
          date: '2026-11-01',
          returnReason: 'Returned (synthetic)',
          ...(lines ? { lines } : {}),
        });
        const doc = (await c.fyo.doc.getDoc(
          sale.schemaName,
          note.name
        )) as Invoice;
        await doc.submit();
        notes.push(doc);
      }
      t.deepEqual(
        [total(notes), await c.open([sale, ...notes].map((d) => d.name!))],
        [given(sale), []],
        `${country}, ${
          purchase ? 'debit' : 'credit'
        } notes of 1, 1 and the rest: all of it, every account at 0`
      );
    }
    await c.fyo.close();
  }
});

/** Goods at half price with tax, a fee without, and an amount off it all. */
const goodsAndFee = (c: ReturnsCompany, purchase: boolean, percent = 50) => {
  const k = c.country === 'Vietnam' ? 1000 : 1;
  return c.post(
    [
      {
        quantity: 2,
        rate: k === 1 ? 999.99 : 999999,
        tax: c.taxes[1],
        percent,
      },
      { item: 'Two', quantity: 1, rate: 50 * k },
    ],
    { purchase, amount: 100 * k }
  );
};

test('the last return takes the tax the shares left over, and nothing an earlier one withheld', async (t) => {
  for (const country of COUNTRIES) {
    const c = await returnsCompany(country);
    for (const purchase of [false, true]) {
      const what = `${country}, ${purchase ? 'purchase' : 'sale'}`;
      const sale = await goodsAndFee(c, purchase);
      const goods = await c.postReturn(sale, [2, 0]);
      const fee = await c.postReturn(sale, null);
      t.deepEqual(
        [
          total([goods, fee]),
          // Issues 195, 196: each line's own account too.
          await c.open([sale, goods, fee].map((d) => d.name!)),
          await overpaidBy(fee),
        ],
        [given(sale), [], null],
        `${what}: ${given(goods)}, then the fee ${given(fee)}: all of it`
      );

      // The goods at 60% off, though they were sold at 50%.
      const other = await goodsAndFee(c, purchase);
      const low = await c.postReturn(other, [2, 0], async (d) => {
        await d.items![0].set('itemDiscountPercent', 60);
      });
      const last = await c.postReturn(other, null);
      const alone = await c.draftReturn(await goodsAndFee(c, purchase), [0, 1]);
      t.deepEqual(
        [given(low) < given(goods), given(last)],
        [true, given(alone)],
        `${what}: ${given(low)} for the goods on purpose, then ${given(
          last
        )}, the fee's own share: what was withheld isn't paid out`
      );
    }
    await c.fyo.close();
  }
});

test('what an earlier return withheld can’t be added to the last one by hand', async (t) => {
  const c = await returnsCompany('United States');
  const sale = await c.post([{ quantity: 2, rate: 100, percent: 50 }]);
  const low = await c.postReturn(sale, [1], async (d) => {
    await d.items![0].set('itemDiscountPercent', 60);
  });
  const last = (percent?: number) =>
    c
      .draftReturn(sale, null, async (d) => {
        if (percent) await d.items![0].set('itemDiscountPercent', percent);
      })
      .then(given, (err: Error) => err.message);
  t.equal(given(low), 40, 'one of two sold at 50.00 gives back 40.00');
  t.match(String(await last(42)), /58\.00, but .*50\.00 was paid/, '58: no');
  t.equal(await last(), 50, 'the last one gives back its own 50.00');
  await c.fyo.close();
});

test('discounts turned off since, or taken after tax on the return: the sale’s terms hold', async (t) => {
  const c = await returnsCompany('Singapore');
  const sell = () =>
    c.post([{ quantity: 2, rate: 100, tax: c.taxes[1], amount: 50 }]);
  const turned = await sell();
  const words = await c
    .draftReturn(turned, [1], async (d) => {
      await d.set('discountAfterTax', true);
    })
    .then(given, (err: Error) => err.message);
  t.match(String(words), /59\.00, but .*54\.50 was paid/, 'after tax: refused');
  const after = await c.post(
    [{ quantity: 2, rate: 100, tax: c.taxes[1], amount: 50 }],
    { afterTax: true }
  );
  const all = await c.postReturn(after, null, async (d) => {
    await d.set('discountAfterTax', false);
  });
  t.deepEqual(
    [given(after), given(all)],
    [118, 118],
    'the other way round, all of it: what was paid, not refused'
  );

  const sale = await sell();
  const settings = await c.fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync('enableDiscounting', false);
  const back = [await c.postReturn(sale, [1]), await c.postReturn(sale, null)];
  t.deepEqual(
    [back.map(given), await c.open([sale, ...back].map((d) => d.name!))],
    [[54.5, 54.5], []],
    'discounts off now: each still gives back 54.50'
  );
  await c.fyo.close();
});

test('a return is saved with the total it posts', async (t) => {
  // Opened for all that is left, then cut: its line has the sale's discount
  // again, and the percentage off the whole note is taken of that.
  const c = await returnsCompany('United States');
  const wrong: string[] = [];
  for (let cents = 1; cents <= 60; cents++) {
    const sale = await c.post(
      [{ quantity: 6, rate: 100 + cents / 100, tax: c.taxes[1], percent: 33 }],
      { percent: 7.5 }
    );
    await c.postReturn(sale, [1]);
    const draft = await c.draftReturn(sale, [2]);
    const saved = given(draft);
    const again = await opened(c, draft);
    await again.runFormulas();
    if (given(again) !== saved) wrong.push(`${saved}, then ${given(again)}`);
  }
  t.deepEqual(wrong, [], 'saved again: the same');
  await c.fyo.close();
});

test('the agent tool makes the last note after part of a unit came back', async (t) => {
  for (const country of COUNTRIES) {
    const c = await returnsCompany(country);
    const k = country === 'Vietnam' ? 1000 : 1;
    for (const percent of [undefined, 7.5, 10])
      for (const [quantity, first] of [
        [3.97, 0.24],
        [4.5, 1.25],
        [7, 3],
      ]) {
        const sale = await c.post(
          [{ quantity, rate: 144.83 * k, amount: 52.14 * k, tax: c.taxes[1] }],
          { percent }
        );
        const notes: Invoice[] = [];
        for (const lines of [[{ item: 'One', quantity: first }], undefined]) {
          const note = await c.call('create_draft_credit_note', {
            invoiceType: 'SalesInvoice',
            invoice: sale.name,
            date: '2026-11-01',
            returnReason: 'Returned (synthetic)',
            ...(lines ? { lines } : {}),
          });
          const doc = (await c.fyo.doc.getDoc(
            'SalesInvoice',
            note.name
          )) as Invoice;
          await doc.submit();
          notes.push(doc);
        }
        t.deepEqual(
          [
            total(notes),
            await c.open([sale, ...notes].map((d) => d.name!)),
            // What is left of the line's amount is no change to it.
            await notes[1].getReturnTermsDifferences(),
          ],
          [given(sale), [], []],
          `${country}, ${
            percent ?? 0
          }% off it all: ${first} of ${quantity}, then the rest`
        );
      }
    await c.fyo.close();
  }
});

test('what is left of an amount after part of a unit: cut, the line has its own again', async (t) => {
  const c = await returnsCompany('United States');
  const sale = await c.post([{ quantity: 3.97, rate: 144.83, amount: 52.14 }]);
  await c.postReturn(sale, [0.24]);
  const rest = await opened(c, await c.draftReturn(sale, null));
  const left = rest.items![0].itemDiscountAmount!.abs().float;
  t.ok(left !== 52.14 && Math.abs(left - 52.14) < 0.01, `${left} is left`);
  await rest.items![0].set('quantity', -1);
  await rest.runFormulas();
  await rest.sync();
  t.deepEqual(
    [rest.items![0].itemDiscountAmount!.abs().float, given(rest)],
    [52.14, 92.69],
    'cut to 1, opened again: 52.14 off, as sold'
  );
  await c.fyo.close();
});

test('a last return that is refused names the way out that works', async (t) => {
  const c = await returnsCompany('United States');
  // A free item beside one at 100, with 20 off the sale (issue 196).
  const sale = await c.post(
    [
      { quantity: 1, rate: 100 },
      { item: 'Two', quantity: 1, rate: 100, percent: 100 },
    ],
    { amount: 20 }
  );
  // An earlier version's: it shared the 20 by prices, so this one charges
  // 10.00 (issue 196), which is refused now (issue 210).
  const { validateReturnGivesBack } = Invoice.prototype;
  Invoice.prototype.validateReturnGivesBack = () => undefined;
  const first = await sharedAsBefore(() => c.postReturn(sale, [0, 1]))
    .catch(() => null)
    .finally(() => {
      Invoice.prototype.validateReturnGivesBack = validateReturnGivesBack;
    });
  if (!first) return t.fail('the free item back');
  const words = await c.draftReturn(sale, null).then(
    () => 'made',
    (err: Error) => err.message
  );
  t.ok(
    words.includes(`Cancel ${first.name!}, then return all of these goods`) &&
      !/Return all that is left/i.test(words),
    words
  );
  await first.cancel();
  const both = await c.postReturn(sale, null);
  t.deepEqual(
    [given(both), await c.open([sale, both].map((d) => d.name!))],
    [given(sale), []],
    'and it does'
  );
  await c.fyo.close();
});

test('a draft that gives back too much: no approval asked for, none given', async (t) => {
  const TOKEN = 'test-approver-token-returns-within-0001';
  const had = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const c = await returnsCompany('United States');
  /** As before this was checked. */
  const asOld = async <T>(call: () => Promise<T>): Promise<T> => {
    const model = Invoice.prototype as Any;
    const { getReturnTakes } = model;
    model.getReturnTakes = async () => [[]];
    try {
      return await call();
    } finally {
      model.getReturnTakes = getReturnTakes;
    }
  };
  const wrong = async () => {
    const sale = await c.post([{ quantity: 2, rate: 100, percent: 50 }]);
    const note = await asOld(() =>
      c.draftReturn(sale, [1], async (d) => {
        await d.items![0].set('itemDiscountPercent', 0);
      })
    );
    t.equal(given(note), 100, 'a draft at 100.00 for goods sold at 50.00');
    return { schemaName: note.schemaName, name: note.name! };
  };
  const reason = (call: () => Promise<unknown>) =>
    call().then(
      () => 'went through',
      (err: Any) => err.details?.reason ?? err.message
    );
  const yes = {
    decision: 'approve' as const,
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'checked',
  };
  const statusOf = async (schema: string, name: string) =>
    (
      (await c.fyo.db.getAllRaw(schema, {
        fields: ['status'],
        filters: { name },
      })) as Any[]
    )[0]?.status;

  const one = await wrong();
  t.equal(
    await reason(() =>
      c.call('request_approval', { ...one, action: 'submit' })
    ),
    'RETURN_OVER_SALE',
    'one approval: not asked for'
  );
  const asked = await asOld(() =>
    c.call('request_approval', { ...one, action: 'submit' })
  );
  const id = asked.approval.id as string;
  t.equal(
    await reason(() => decideApproval(c.fyo, id, yes, TOKEN)),
    'RETURN_OVER_SALE',
    'asked for before: not given'
  );
  t.equal(await statusOf('AgentApproval', id), 'pending', 'it still waits');

  const two = await wrong();
  const { batch } = await asOld(() =>
    c.call('request_batch_approval', { documents: [two] })
  );
  t.equal(
    await reason(() => decideBatch(c.fyo, batch.id, yes, TOKEN)),
    'RETURN_OVER_SALE',
    'nor is a batch that holds one'
  );
  await c.fyo.close();
  if (had === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = had;
});

/** One random document and its returns; null, or what went wrong. */
async function oneCase(c: ReturnsCompany, r: ReturnType<typeof seeded>) {
  const vn = c.country === 'Vietnam';
  const money = (low: number, high: number) =>
    vn ? r.int(low * 1000, high * 1000) : r.int(low * 100, high * 100) / 100;
  // Mostly the form that failed: a percentage off the line, before tax.
  const off = r.of(['percent', 'percent', 'percent', 'amount', 'none']);
  const whole = r.of(['none', 'none', 'none', 'percent', 'amount']);
  const lines: SaleLine[] = [];
  for (let i = r.int(1, 3); i > 0; i--) {
    const rate = money(1, 150);
    lines.push({
      item: r.of(['One', 'Two', 'Three']),
      // One item at one price on two lines is another issue's (#173).
      rate: rate + (vn ? i : i / 100),
      quantity: r.int(1, 5),
      tax: r.of(c.taxes),
      ...(off === 'percent' ? { percent: r.of([5, 10, 12.5, 33, 50]) } : {}),
      ...(off === 'amount' ? { amount: rate / r.of([4, 8]) } : {}),
    });
    if (off === 'amount') {
      const l = lines[lines.length - 1];
      l.amount = vn ? Math.round(l.amount!) : Number(l.amount!.toFixed(2));
    }
  }
  const sum =
    lines.reduce((a, l) => a + l.quantity * l.rate, 0) / r.of([20, 8]);
  const saleTerms: SaleTerms = {
    purchase: r.of([true, false]),
    afterTax: r.of([true, false, false, false]),
    ...(whole === 'percent' ? { percent: r.of([3, 7.5]) } : {}),
    ...(whole === 'amount'
      ? { amount: vn ? Math.round(sum) : Number(sum.toFixed(2)) }
      : {}),
  };
  const sale = await c.post(lines, saleTerms);
  const names = [sale.name!];
  const live: { doc: Invoice; take: number[] }[] = [];
  const left = lines.map((l) => l.quantity);
  const log: string[] = [];
  const fail = (what: string) =>
    `${what}: ${JSON.stringify(lines)} ${JSON.stringify(
      saleTerms
    )} sale ${given(sale)}, returns ${log.join(' ')}`;
  for (let step = 0; left.some((q) => q > 0); step++) {
    const some = left.map((q) => r.int(0, q));
    const take = step > 2 || !some.some((q) => q) ? [...left] : some;
    const draft = await c.draftReturn(sale, take);
    const saved = given(draft);
    const doc = await opened(c, draft);
    await doc.runFormulas();
    if (given(doc) !== saved)
      return fail(`saved again: ${saved}, then ${given(doc)}`);
    await doc.submit();
    names.push(doc.name!);
    take.forEach((q, i) => (left[i] -= q));
    live.push({ doc, take });
    log.push(`${take.join(',')}=${given(doc)}`);
    if (total(live.map((l) => l.doc)) > given(sale)) {
      return fail('more than the document');
    }
    if (step < 2 && r.int(1, 4) === 1) {
      const [gone] = live.splice(r.int(0, live.length - 1), 1);
      await gone.doc.cancel();
      gone.take.forEach((q, i) => (left[i] += q));
      log.push(`cancelled ${gone.take.join(',')}`);
    }
  }
  if (total(live.map((l) => l.doc)) !== given(sale)) return fail('not all');
  let open = await c.open(names);
  if (vn) {
    // A Vietnam company posts the discount to each line's own account
    // (classes 5 and 6). Between them, not in all, a unit of rounding a
    // return can stay.
    const own = open.filter((o) => /^[56]/.test(o));
    const left = own.map((o) => Number(o.split(' ').pop()));
    const most = names.length;
    if (
      left.reduce((a, b) => a + b, 0) === 0 &&
      left.every((v) => Math.abs(v) <= most)
    ) {
      open = open.filter((o) => !own.includes(o));
    }
  }
  return open.length ? fail(`left open ${open.join(', ')}`) : null;
}

test('random sales and purchases: never more back, and all of it at the end', async (t) => {
  for (const [i, country] of COUNTRIES.entries()) {
    const c = await returnsCompany(country);
    const r = seeded(1920 + i);
    const wrong: string[] = [];
    for (let n = 0; n < RANDOM_PER_COUNTRY; n++) {
      const problem = await oneCase(c, r);
      if (problem) wrong.push(problem);
    }
    t.deepEqual(wrong, [], `${country}: ${RANDOM_PER_COUNTRY} documents`);
    await c.fyo.close();
  }
});
