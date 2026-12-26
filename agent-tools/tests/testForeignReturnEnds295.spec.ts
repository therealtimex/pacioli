/**
 * Issue 295: whatever stands before it, a return in another currency comes to
 * an end. In v0.4.60 the limit's trial return (returnLimit.ts) asked for the
 * rest that rounding left, for which the posted returns were read, which asked
 * for the trial again: the server answered nothing any more.
 *
 * Going round, it never lets a timer run, so no time limit can stop it here:
 * the readings are counted, and too many of them throw. Synthetic figures.
 */
import { foreignRestText } from 'models/baseModels/Invoice/foreignInvoice';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { fillForeignRest } from 'server/foreignRestOnOpen';
import { books } from './pointsBooks';
import { closingTest as test, returnsCompany } from './returnsWithin';
import type { Any, SaleLine, SaleTerms } from './returnsWithin';

const MOST = 4000;
const proto = Invoice.prototype as Any;

/** `run`, stopped when it reads the tax bases too often. */
async function ends<T>(run: () => Promise<T>): Promise<T | string> {
  const names = ['loadTaxBase', 'loadOwnTaxBase'].filter((n) => proto[n]);
  const its = names.map((n) => proto[n]);
  let count = 0;
  for (const [i, n] of names.entries())
    proto[n] = function (...args: unknown[]) {
      if (++count > MOST) throw new Error('GOES ROUND WITHOUT END');
      return its[i].apply(this, args);
    };
  try {
    return await run();
  } catch (error) {
    // A caller may have put other words around it.
    return count > MOST ? 'GOES ROUND WITHOUT END' : (error as Error).message;
  } finally {
    for (const [i, n] of names.entries()) proto[n] = its[i];
  }
}

/** As versions before issue 192 posted a return: no limit was asked. */
async function unlimited<T>(run: () => Promise<T>): Promise<T> {
  const its = proto.validateReturnLimit;
  proto.validateReturnLimit = async () => undefined;
  try {
    return await run();
  } finally {
    proto.validateReturnLimit = its;
  }
}

async function company(country: 'Vietnam' | 'United States') {
  const c = await returnsCompany(country);
  const currency = 'EUR';
  for (const [name, role, home] of [
    ['Buyer abroad', 'Customer', 'Buyer'],
    ['Maker abroad', 'Supplier', 'Maker'],
  ])
    await c.call('create_party', {
      name,
      role,
      currency,
      defaultAccount: await c.fyo.getValue('Party', home, 'defaultAccount'),
    });
  const exchangeRate = country === 'Vietnam' ? 27123.45 : 1.1115;
  const sell = (lines: SaleLine[], terms: SaleTerms = {}) =>
    c.post(lines, {
      party: terms.purchase ? 'Maker abroad' : 'Buyer abroad',
      exchangeRate,
      ...terms,
    });
  const fresh = async (doc: Invoice) => {
    c.fyo.doc.removeFromCache(doc.schemaName, doc.name!);
    return (await c.fyo.doc.getDoc(doc.schemaName, doc.name!)) as Invoice;
  };
  /** One return of `quantities` (null: all that is left), posted. */
  const back = async (
    sale: Invoice,
    quantities: number[] | null,
    edit?: (doc: Invoice) => Promise<void>
  ) => await c.postReturn(await fresh(sale), quantities, edit);
  /** Everything of `sale`, read anew as pages, reports and an opening do. */
  const read = async (sale: Invoice) => {
    const rows = (await c.fyo.db.getAllRaw(sale.schemaName, {
      fields: ['name'],
      filters: { returnAgainst: sale.name!, submitted: true },
    })) as { name: string }[];
    for (const { name } of rows)
      await c.fyo.db.update(sale.schemaName, { name, foreignRest: null });
    await fillForeignRest(c.fyo);
    for (const name of [sale.name!, ...rows.map((r) => r.name)]) {
      c.fyo.doc.removeFromCache(sale.schemaName, name);
      const doc = (await c.fyo.doc.getDoc(sale.schemaName, name)) as Invoice;
      await doc.loadTaxBase();
      await doc.getReturnCompletion();
      if (!doc.cancelled) (await doc.buildPosting()) as LedgerPosting;
    }
    return 'read';
  };
  return { ...c, sell, back, read, fresh };
}
type Company = Awaited<ReturnType<typeof company>>;

const percent = (value: number) => async (doc: Invoice) => {
  await doc.items![0].set('setItemDiscountAmount', false);
  await doc.items![0].set('itemDiscountPercent', value);
};
const one: SaleLine = {
  item: 'One',
  quantity: 3,
  rate: 10,
  percent: 10,
};

/** Returns before the last, each of one unit: [what, sale, before]. */
type Before = (c: Company, sale: Invoice) => Promise<unknown>;
const CASES: [string, SaleLine[], SaleTerms, Before][] = [
  [
    'less given back on purpose, by another discount on the line',
    [one],
    {},
    (c, sale) => c.back(sale, [1], percent(20)),
  ],
  [
    'its line lost its discount, before issue 192',
    [one],
    {},
    (c, sale) => unlimited(() => c.back(sale, [1], percent(0))),
  ],
  [
    'more was given back than is left',
    [{ ...one, percent: 90 }],
    {},
    (c, sale) => unlimited(() => c.back(sale, [1], percent(0))),
  ],
  [
    'after one that was cancelled',
    [one],
    {},
    async (c, sale) => {
      const gone = await c.back(sale, [1], percent(20));
      await (await c.fresh(gone)).cancel();
      await c.back(sale, [1], percent(20));
    },
  ],
  [
    'two of them',
    [{ ...one, quantity: 4 }],
    {},
    async (c, sale) => {
      await c.back(sale, [1], percent(20));
      await c.back(sale, [1], percent(15));
    },
  ],
  [
    'a discount on the whole',
    [one, { item: 'Two', quantity: 2, rate: 7.77 }],
    { percent: 5 },
    (c, sale) => c.back(sale, [1, 0], percent(20)),
  ],
  [
    'an amount off the whole, after tax',
    [one],
    { afterTax: true, amount: 1.23 },
    (c, sale) => c.back(sale, [1], percent(20)),
  ],
  [
    'the invoice changed after it posted, by an old version',
    [one],
    {},
    async (c, sale) => {
      await c.back(sale, [1]);
      await c.fyo.db.update(`${sale.schemaName}Item`, {
        name: sale.items![0].name!,
        itemDiscountPercent: 20,
      });
    },
  ],
];

for (const country of ['Vietnam', 'United States'] as const)
  for (const purchase of [false, true])
    test(`issue 295: the return of the rest ends, ${country}, ${
      purchase ? 'bills' : 'sales'
    }`, async (t) => {
      const c = await company(country);
      for (const [what, lines, terms, before] of CASES)
        for (const tax of [null, c.taxes[1]]) {
          const label = `${what}${tax ? ', with tax' : ''}`;
          const sale = await c.sell(
            lines.map((l) => ({ ...l, tax })),
            { ...terms, purchase }
          );
          const first = await ends(() => before(c, sale));
          t.notEqual(typeof first, 'string', `${label}: ${String(first)}`);
          const last = await ends(() => c.back(sale, null));
          t.notEqual(last, 'GOES ROUND WITHOUT END', `${label}: the last ends`);
          // It stopped in the middle of a posting: nothing after it counts.
          if (last === 'GOES ROUND WITHOUT END') return t.end();
          if (what.startsWith('less given')) {
            const { grandTotal } = last as Invoice;
            t.ok(grandTotal?.isNegative(), 'and it posts');
          }
          t.equal(await ends(() => c.read(sale)), 'read', `${label}: reading`);
        }
      await c.fyo.close();
      t.end();
    });

test('issue 295: a sale that earned loyalty points', async (t) => {
  const b = await books('United States');
  const buyer = await b.customer(1000);
  const party = await b.fyo.doc.getDoc('Party', buyer);
  await party.setAndSync({ currency: 'EUR' });
  // It earns points; it can't be paid with them (validateForeignInvoice).
  const sale = await b.sell(
    buyer,
    0,
    [b.line(3, { tax: 'T10', itemDiscountPercent: 10 })],
    { exchangeRate: 1.1115, redeemLoyaltyPoints: false }
  );
  t.ok(sale.isMultiCurrency, 'a sale in euros');
  const first = await b.draft(sale, [1]);
  await percent(20)(first);
  await first.sync();
  t.notEqual(typeof (await ends(() => first.submit())), 'string', 'the first');
  const last = await ends(async () => {
    const doc = await b.draft(sale);
    await doc.submit();
    return doc as Invoice;
  });
  t.notEqual(typeof last, 'string', `the last posts: ${String(last)}`);
  b.fyo.doc.removeFromCache('SalesInvoice', sale.name);
  for (const doc of [first, last as Invoice]) {
    b.fyo.doc.removeFromCache('SalesInvoice', doc.name!);
    const again = (await b.fyo.doc.getDoc(
      'SalesInvoice',
      doc.name!
    )) as Invoice;
    t.notEqual(typeof (await ends(() => again.loadTaxBase())), 'string');
  }
  await b.fyo.close();
  t.end();
});

/** An open session, for returns that wait for it. */
const tillSession = async (c: Company, sale: Invoice, name: string) =>
  await c.fyo.doc
    .getNewDoc('TillSession', {
      name,
      cashier: 'Thu Ngân',
      status: 'open',
      cashAccount: sale.account!,
      openedAt: new Date(Date.UTC(2026, 10, 30)),
    })
    .sync();

/**
 * Returns the till holds aren't posted yet, so each one's rest is worked out
 * for the one after it. By name in one session, by time across sessions: here
 * each comes before another one.
 */
test('issue 295: till returns that wait for each other', async (t) => {
  const c = await company('Vietnam');
  const { fyo } = c;
  const sale = await c.sell([{ ...one, quantity: 5 }]);
  await c.back(sale, [1], percent(20));
  const names: string[] = [];
  for (let k = 0; k < 3; k++) {
    const doc = await c.draftReturn(await c.fresh(sale), [1]);
    names.push(doc.name!);
  }
  names.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  for (const name of ['TILL-A', 'TILL-B']) await tillSession(c, sale, name);
  for (const [i, tillSession, hour] of [
    [0, 'TILL-A', 3],
    [1, 'TILL-A', 1],
    [2, 'TILL-B', 2],
  ] as [number, string, number][])
    await fyo.db.update('SalesInvoice', {
      name: names[i],
      tillSession,
      created: new Date(Date.UTC(2026, 10, 30, hour)),
    });
  for (const name of names) {
    for (const n of names) fyo.doc.removeFromCache('SalesInvoice', n);
    const doc = (await fyo.doc.getDoc('SalesInvoice', name)) as Invoice;
    const others = await sale.getSubmittedReturns(doc);
    t.ok(
      others.some((r) => !r.submitted),
      'one that waits is before it'
    );
    const ended = await ends(() => doc.loadTaxBase());
    t.notEqual(typeof ended, 'string', `${name}: ${String(ended)}`);
    if (typeof ended === 'string') return t.end();
  }
  await fyo.close();
  t.end();
});

/**
 * The second brings back the last of an account and takes what rounding left
 * there; the third, the last of all, must count that. Else it would be signed
 * with another figure than it posts.
 */
for (const country of ['Vietnam', 'United States'] as const)
  test(`issue 295, ${country}: a waiting till return counts what the one before it takes`, async (t) => {
    const c = await company(country);
    const { fyo } = c;
    const sale = await c.sell(
      ['One', 'Two'].map((item) => ({ item, quantity: 2, rate: 10.01 }))
    );
    await tillSession(c, sale, 'TILL-A');
    const names: string[] = [];
    for (const quantities of [
      [1, 0],
      [1, 0],
      [0, 2],
    ]) {
      const doc = await c.draftReturn(await c.fresh(sale), quantities);
      await fyo.db.update('SalesInvoice', {
        name: doc.name!,
        tillSession: 'TILL-A',
      });
      names.push(doc.name!);
    }
    const read = async (name: string) => {
      // Cached, the others don't know their session: it was set in the file.
      for (const n of names) fyo.doc.removeFromCache('SalesInvoice', n);
      const doc = await c.fresh({ schemaName: 'SalesInvoice', name } as Any);
      await doc.loadTaxBase();
      return doc;
    };
    const waiting: string[] = [];
    // The last one first: the order asked in changes nothing.
    for (const name of [...names].reverse())
      waiting.unshift(
        String(foreignRestText(fyo, (await read(name))._foreignRest ?? null))
      );
    t.equal(waiting[0], 'null', 'the first takes nothing');
    t.notEqual(waiting[1], 'null', 'the second takes the rest of its account');
    for (const name of names)
      await fyo.db.update('SalesInvoice', { name, tillSession: null });
    for (const [i, name] of names.entries()) {
      const doc = await c.fresh({ schemaName: 'SalesInvoice', name } as Any);
      await doc.submit();
      const posted = await read(name);
      t.ok(posted.submitted, `${name} posted`);
      t.equal(posted.foreignRest || 'null', waiting[i], 'as it waited');
    }
    t.deepEqual(await c.open([sale.name!, ...names]), [], 'nothing stays open');
    await fyo.close();
    t.end();
  });
