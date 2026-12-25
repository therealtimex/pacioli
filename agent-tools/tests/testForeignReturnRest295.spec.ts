/**
 * Issue 295: an invoice in another currency, returned in parts. The return
 * that brings back the last goods of an account takes what rounding left
 * there (models/baseModels/Invoice/foreignRest.ts), so nothing stays on any
 * account. Synthetic; the expected figures are worked out here, in whole
 * units, not by the code under test.
 */
import { runLedgerMigration } from 'models/posting/ledgerGuard';
import type { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { atStoredRate, toBooks } from 'models/baseModels/Invoice/bookRate';
import { postedAtPrintedRate } from 'models/baseModels/Invoice/foreignInvoice';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { fillForeignRest } from 'server/foreignRestOnOpen';
import {
  closingTest as test,
  Country,
  returnsCompany,
  SaleLine,
  SaleTerms,
  seeded,
} from './returnsWithin';
import type { Any } from './returnsWithin';

/** More on request: PT1_ROUNDS=60, PT1_SEED=5; PT1_BOOKS=dong for one. */
const ROUNDS = Number(process.env.PT1_ROUNDS ?? 10);
const BOOKS: Record<string, [Country, string, number, number[]]> = {
  // country, the invoices' currency, decimals of the books, rates
  dollars: ['United States', 'EUR', 2, [1.1115, 1.0837, 1.1234]],
  dong: ['Vietnam', 'USD', 0, [26055, 25413, 26377.5]],
  singapore: ['Singapore', 'USD', 2, [1.2875, 1.3391]],
  // The bank prints 25,400 dong for a dollar: kept as 1 / 25400 (issue 276).
  printed: ['United States', 'VND', 2, [1 / 25400, 1 / 26055]],
};

async function company(books: string) {
  const [country, currency, decimals, rates] = BOOKS[books];
  const c = await returnsCompany(country);
  for (const [name, role, home] of [
    ['Buyer abroad', 'Customer', 'Buyer'],
    ['Maker abroad', 'Supplier', 'Maker'],
  ]) {
    const defaultAccount = await c.fyo.getValue(
      'Party',
      home,
      'defaultAccount'
    );
    await c.call('create_party', { name, role, currency, defaultAccount });
  }
  const sell = (
    lines: SaleLine[],
    exchangeRate = rates[0],
    terms: SaleTerms = {}
  ) =>
    c.post(lines, {
      party: terms.purchase ? 'Maker abroad' : 'Buyer abroad',
      exchangeRate,
      ...terms,
    });
  const unit = 10 ** decimals;
  const units = (m: Any) => Math.round(Number(m?.float ?? m ?? 0) * unit);
  /** The document's ledger rows, net debit in whole units, by account. */
  const ledger = async (names: string[]) => {
    const net: Record<string, number> = {};
    for (const r of (await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: ['in', names], reverted: false },
    })) as Any[])
      net[r.account] = (net[r.account] ?? 0) + units(r.debit) - units(r.credit);
    return net;
  };
  const left = async (names: string[]) =>
    Object.fromEntries(
      Object.entries(await ledger(names)).filter(([, net]) => net)
    );
  return { ...c, sell, units, unit, ledger, left, rates };
}
type Company = Awaited<ReturnType<typeof company>>;

const names = (docs: Invoice[]) => docs.map((d) => d.name as string);
/** What a document, read from the database, says it posts; as `ledger`. */
async function readBack(c: Company, doc: Invoice) {
  const fresh = (await c.fyo.doc.getDoc(doc.schemaName, doc.name, {
    skipDocumentCache: true,
  } as Any)) as Invoice;
  const net: Record<string, number> = {};
  for (const e of ((await fresh.buildPosting()) as LedgerPosting).entries)
    net[e.account!] =
      (net[e.account!] ?? 0) + c.units(e.debit) - c.units(e.credit);
  return net;
}
const sorted = (net: Record<string, number>) =>
  JSON.stringify(
    Object.entries(net)
      .filter(([, v]) => v)
      .sort(([a], [b]) => (a < b ? -1 : 1))
  );
const roundOff = (c: Company) =>
  c.fyo.singles.AccountingSettings?.roundOffAccount as string;

for (const purchase of [false, true])
  test(`issue 295: its example, ${
    purchase ? 'a bill' : 'a sale'
  }`, async (t) => {
    const c = await company('dollars');
    const sale = await c.sell([{ quantity: 3, rate: 10 }], 1.1115, {
      purchase,
    });
    const back: Invoice[] = [];
    for (let i = 0; i < 3; i++) back.push(await c.postReturn(sale, [1]));
    t.deepEqual(
      [sale, ...back].map((d) => c.units(d.baseGrandTotal)),
      [3335, -1112, -1112, -1111],
      'the last takes 11.11'
    );
    t.deepEqual(await c.left(names([sale, ...back])), {}, 'nothing is left');
    t.deepEqual(
      back.map((d) => d.foreignRest ?? null),
      ['', '', '{"lines":{"0":"0.01"},"taxes":{}}'],
      'only the last one kept anything'
    );
    const open = [sale, ...back].map(async (d) =>
      c.units(await c.fyo.getValue(d.schemaName, d.name!, 'outstandingAmount'))
    );
    t.deepEqual(await Promise.all(open), [0, 0, 0, 0], 'and nothing is open');
    // Opening the file looks at these together, and opens none of them.
    const model = c.fyo.doc as Any;
    const getDoc = model.getDoc;
    let opened = 0;
    model.getDoc = (...args: unknown[]) => {
      opened++;
      return getDoc.apply(model, args);
    };
    t.deepEqual(await fillForeignRest(c.fyo), []);
    model.getDoc = getDoc;
    t.equal(opened, 0, 'the two that took nothing are told by their rows');
    await c.fyo.close();
    t.end();
  });

for (const purchase of [false, true])
  test(`issue 295: the goods of one VAT rate come back first, ${
    purchase ? 'a bill' : 'a sale'
  }`, async (t) => {
    const c = await company('dong');
    const sale = await c.sell(
      [
        { item: 'One', quantity: 3, rate: 10.1, tax: 'VAT-10-OUT' },
        { item: 'One', quantity: 1, rate: 10.1, tax: 'VAT-8-OUT' },
      ],
      26055,
      { purchase }
    );
    const docs = [sale];
    for (let i = 0; i < 3; i++) docs.push(await c.postReturn(sale, [1, 0]));
    const third = JSON.parse(docs[3].foreignRest ?? '{}');
    t.deepEqual(
      third,
      { lines: { 0: '1' }, taxes: { 0: '1' } },
      'the third takes a đồng of the goods and one of their 10% VAT'
    );
    docs.push(await c.postReturn(sale, null));
    t.equal(docs[4].foreignRest, '', 'the 8% goods leave nothing');
    t.deepEqual(await c.left(names(docs)), {}, 'every account is at zero');
    await c.fyo.close();
    t.end();
  });

/** Stands in for rows that an older version, or a hand, left. */
const writeRow = (c: Company, row: Any) =>
  runLedgerMigration(
    c.fyo,
    { name: 'test-foreign-rest', reason: 'made-up rows', by: 'test' },
    async (writer) => await writer.update(row)
  );

test('issue 295: an invoice converted the other way takes nothing', async (t) => {
  const c = await company('printed');
  // At the bank's printed rate a cent away from the stored one (issue 276).
  const rate = 1 / 25400;
  const convert = (price: number, way: typeof toBooks) =>
    way(c.fyo.pesa(price * 3), rate, 2);
  let price = 2800000000;
  const gap = () =>
    c.units(convert(price, atStoredRate)) - c.units(convert(price, toBooks));
  for (let tries = 0; gap() !== 1 && tries < 5000; tries++) price += 1111;
  t.equal(gap(), 1, 'a cent apart');
  const old = convert(price, atStoredRate);
  const asOld = async (yes: boolean) => {
    const sale = await c.sell([{ quantity: 3, rate: price }], rate);
    if (yes) {
      // As a version before issue 276 posted it.
      await c.fyo.db.update(sale.schemaName, {
        name: sale.name!,
        baseGrandTotal: old.store,
        outstandingAmount: old.store,
      });
      for (const r of (await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['name', 'debit'],
        filters: { referenceName: sale.name! },
      })) as Any[])
        await writeRow(c, {
          name: r.name,
          [Number(r.debit) ? 'debit' : 'credit']: old,
        });
      c.fyo.doc.removeFromCache(sale.schemaName, sale.name!);
    }
    const doc = (await c.fyo.doc.getDoc(sale.schemaName, sale.name)) as Invoice;
    await doc.loadTaxBase();
    t.equal(postedAtPrintedRate(doc), !yes, yes ? 'the old way' : 'as now');
    const back: Invoice[] = [];
    for (let k = 0; k < 3; k++) back.push(await c.postReturn(doc, [1]));
    return [sale, ...back];
  };
  const docs = await asOld(true);
  t.ok(
    docs.every((d) => !d.foreignRest),
    'it can’t be told from a fault: every return posts as its rows are'
  );
  const now = await asOld(false);
  t.deepEqual(await c.left(names(now)), {}, 'one at the printed rate: at zero');
  await c.fyo.close();
  t.end();
});

test('issue 295: the opening fills only what rounding explains', async (t) => {
  const c = await company('dollars');
  const sale = await c.sell([{ quantity: 3, rate: 10, tax: 'Test 9' }]);
  const docs = [sale];
  for (let k = 0; k < 3; k++) docs.push(await c.postReturn(sale, [1]));
  const last = docs[3];
  const kept = last.foreignRest!;
  t.ok(kept);
  const lose = () =>
    c.fyo.db.update(last.schemaName, { name: last.name!, foreignRest: null });
  // 0.50 of the goods on the tax account, by a hand outside Pacioli.
  const shift = async (by: number) => {
    for (const [account, amount] of [
      [last.items![0].account, by],
      [last.taxes![0].account, -by],
    ] as [string, number][]) {
      const [row] = (await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['name', 'debit'],
        filters: { referenceName: last.name!, account },
      })) as Any[];
      await writeRow(c, {
        name: row.name,
        debit: c.fyo.pesa(String(row.debit)).add(amount),
      });
    }
  };
  // Which returns' ledger rows an opening reads.
  const looksAt = async () => {
    const read = c.fyo.db.getAllRaw.bind(c.fyo.db);
    const looked = new Set<string>();
    c.fyo.db.getAllRaw = ((table: string, options: Any) => {
      if (table === 'AccountingLedgerEntry')
        for (const name of [options.filters.referenceName].flat(2))
          if (name !== 'in') looked.add(name);
      return read(table, options);
    }) as Any;
    try {
      const filled = await fillForeignRest(c.fyo);
      return { filled, looked: [...looked].sort() };
    } finally {
      c.fyo.db.getAllRaw = read as Any;
    }
  };
  const all = names(docs.slice(1));
  t.deepEqual(await looksAt(), { filled: [], looked: [] }, 'posted here: told');
  for (const name of all)
    await c.fyo.db.update(last.schemaName, { name, foreignRest: null });
  t.deepEqual(
    await looksAt(),
    { filled: [last.name], looked: [...all].sort() },
    'from an older version: each once'
  );
  t.deepEqual(await looksAt(), { filled: [], looked: [] }, 'and not again');
  await lose();
  await shift(0.5);
  for (const what of ['left empty, not hidden', 'and looked at again']) {
    const { filled, looked } = await looksAt();
    t.deepEqual([filled, looked.includes(last.name!)], [[], true], what);
  }
  await shift(-0.5);
  t.deepEqual(await fillForeignRest(c.fyo), [last.name], 'put right: filled');
  await c.fyo.close();
  t.end();
});

for (const purchase of [false, true])
  test(`issue 295: more is left than the last return comes to, ${
    purchase ? 'a bill' : 'a sale'
  }`, async (t) => {
    const c = await company('dollars');
    // By hand, at 1.1115: 20 x 0.05 is 1.11; one is 0.06, so after nineteen
    // -0.03 is left: taking it, the last would charge the buyer 0.03.
    const small = await c.sell([{ quantity: 20, rate: 0.05 }], 1.1115, {
      purchase,
    });
    const back: Invoice[] = [];
    for (let i = 0; i < 20; i++) back.push(await c.postReturn(small, [1]));
    t.deepEqual(
      back.map((d) => c.units(d.baseGrandTotal)),
      back.map(() => -6),
      'each gives back 0.06, the last one too'
    );
    t.equal(back[19].foreignRest, '', 'it takes nothing');
    // Ten: 0.56 less 9 x 0.06 is 0.02, which the last one can be.
    const ten = await c.sell([{ quantity: 10, rate: 0.05 }], 1.1115, {
      purchase,
    });
    const all: Invoice[] = [];
    for (let i = 0; i < 10; i++) all.push(await c.postReturn(ten, [1]));
    t.equal(c.units(all[9].baseGrandTotal), -2, 'of ten the last is 0.02');
    t.deepEqual(await c.left(names([ten, ...all])), {}, 'nothing is left');
    // Thirteen: 0.72 less 12 x 0.06 is nothing at all. A return of 0.00 for
    // goods that came back is none, so this one too posts as the others.
    const thirteen = await c.sell([{ quantity: 13, rate: 0.05 }], 1.1115, {
      purchase,
    });
    let last13 = thirteen;
    for (let i = 0; i < 13; i++) last13 = await c.postReturn(thirteen, [1]);
    t.deepEqual(
      [c.units(last13.baseGrandTotal), last13.foreignRest],
      [-6, ''],
      'of thirteen the last is 0.06 too, not 0.00'
    );
    // Beside another line: the small one can't, so neither line does.
    const two = await c.sell(
      [
        { quantity: 20, rate: 0.05 },
        { quantity: 20, rate: 10, tax: 'Test 9' },
      ],
      1.1115,
      { purchase }
    );
    const both: Invoice[] = [];
    for (let i = 0; i < 20; i++) both.push(await c.postReturn(two, [1, 1]));
    t.equal(both[19].foreignRest, '', 'all or nothing');
    t.deepEqual(
      sorted(await c.ledger(names([both[19]]))),
      sorted(await c.ledger(names([both[0]]))),
      'the last posts as the first did'
    );
    await c.fyo.close();
    t.end();
  });

test('issue 295: opposite cents on one account, lost by an older version', async (t) => {
  const c = await company('dollars');
  // By hand, at 1.1115: 3 x 10.00 is 33.35, one by one 33.36; 3 x 0.40 is
  // 1.33, one by one 1.32. Both on one account, with and without tax.
  const sale = await c.sell([
    { quantity: 3, rate: 10, tax: 'Test 9' },
    { quantity: 3, rate: 0.4 },
  ]);
  const docs = [sale];
  for (let k = 0; k < 3; k++) docs.push(await c.postReturn(sale, [1, 1]));
  const last = docs[3];
  t.equal(last.foreignRest, '{"lines":{"0":"0.01","1":"-0.01"},"taxes":{}}');
  t.deepEqual(await c.left(names(docs)), {}, 'every account is at zero');
  await c.fyo.db.update(last.schemaName, {
    name: last.name!,
    foreignRest: null,
  });
  t.deepEqual(
    await fillForeignRest(c.fyo),
    [],
    'the ledger has them as one amount: not guessed'
  );
  t.equal(
    sorted(await readBack(c, last)),
    sorted(await c.ledger([last.name!])),
    'and each account still reads as it posted'
  );
  await c.fyo.close();
  t.end();
});

test('issue 295: a discount that Vietnam nets, read before and after', async (t) => {
  const c = await company('dong');
  for (const purchase of [false, true]) {
    const sale = await c.sell([{ quantity: 3, rate: 10.1 }], 26055, {
      purchase,
      percent: 7,
    });
    const docs = [sale];
    for (let k = 0; k < 3; k++) docs.push(await c.postReturn(sale, [1]));
    const last = docs[3];
    t.ok(last.foreignRest, 'the last takes some');
    const own = sorted(await c.ledger([last.name!]));
    await c.fyo.db.update(last.schemaName, {
      name: last.name!,
      foreignRest: null,
    });
    t.notEqual(sorted(await readBack(c, last)), own, 'lost: it reads apart');
    t.deepEqual(await fillForeignRest(c.fyo), [last.name]);
    t.equal(sorted(await readBack(c, last)), own, 'filled: as it posted');
  }
  await c.fyo.close();
  t.end();
});

const isSmall = (units: number) => Math.abs(units) <= 3;

/** Invoices at random; what they and their returns leave. */
for (const books of process.env.PT1_BOOKS?.split(',') ?? Object.keys(BOOKS))
  test(`issue 295: at random, ${books}`, async (t) => {
    const c = await company(books);
    const r = seeded(Number(process.env.PT1_SEED ?? 295));
    const wrong: string[] = [];
    const all: Invoice[] = [];
    const count = {
      invoices: 0,
      returns: 0,
      took: 0,
      earlier: 0,
      ownCent: 0,
      noRow: 0,
    };
    for (let n = 0; n < ROUNDS * 2; n++) {
      const purchase = n % 2 === 1;
      const large = books === 'printed' ? 1000 : 1;
      const lines: SaleLine[] = Array.from({ length: r.int(2, 4) }, () => ({
        item: r.of(['One', 'Two', 'Three']),
        quantity: r.int(1, 5),
        rate:
          books === 'printed' ? r.int(1, 9999) * large : r.int(100, 9999) / 100,
        tax: r.of(c.taxes),
        ...(r.int(0, 3) ? {} : { percent: r.of([5, 7.5, 12]) }),
      }));
      const terms: SaleTerms = {
        purchase,
        ...(r.int(0, 3) ? {} : { percent: r.of([3, 5, 10]) }),
        ...(r.int(0, 4) ? {} : { afterTax: true }),
      };
      const label = `#${n} ${purchase ? 'bill' : 'sale'} ${JSON.stringify([
        lines,
        terms,
      ])}`;
      const sale = await c.sell(lines, r.of(c.rates), terms);
      const docs = [sale];
      const parts = r.int(2, 5);
      for (;;) {
        const still = await sale.getReturnableByLine();
        if (!still.some((q) => q > 1e-9)) break;
        const take =
          docs.length >= parts
            ? null
            : still.map((q) => r.int(0, Math.round(q)));
        if (take && !take.some(Boolean)) continue;
        docs.push(await c.postReturn(sale, take));
      }
      count.invoices++;
      count.returns += docs.length - 1;
      const took = docs.filter((d) => d.foreignRest);
      count.took += took.length;
      if (took.some((d) => d !== docs[docs.length - 1])) count.earlier++;

      const left = await c.left(names(docs));
      // The party: at zero, as nothing is left in the invoice's currency.
      if (left[sale.account!])
        wrong.push(`${label}: party ${left[sale.account!]}`);
      const off = roundOff(c);
      const ledgers = await Promise.all(names(docs).map((d) => c.ledger([d])));
      if (ledgers.some((l) => off in l))
        wrong.push(`${label}: a round-off row`);
      for (const [k, doc] of docs.entries())
        if (sorted(await readBack(c, doc)) !== sorted(ledgers[k]))
          wrong.push(`${label}: ${doc.name!} doesn't read as it posted`);
      all.push(...docs);
      // Any other account: only what the invoice's own currency leaves there.
      const own: Record<string, number> = {};
      for (const doc of docs) {
        await doc.loadTaxBase();
        const posted = doc.getPostedLineAmounts();
        const add = (account: Any, m: Any) =>
          (own[account] = (own[account] ?? 0) + Math.round(m.float * 100));
        doc.items!.forEach((i, k) => add(i.account, posted.lines[k]));
        doc.taxes!.forEach((x: Any) => add(x.account, x.amount));
        add(doc.discountAccount, posted.discount.neg());
      }
      const kept = Object.values(own).some(Boolean);
      // Or an account the last return has no row for, a discount of 0.00 with
      // it: what is left there is on its last line instead.
      const last = Object.keys(ledgers[ledgers.length - 1]);
      const noRow = Object.keys(left).some((a) => !last.includes(a));
      const sum = Object.values(left).reduce((x, y) => x + y, 0);
      if (kept) count.ownCent++;
      else if (noRow && sum === 0 && Object.values(left).every(isSmall))
        count.noRow++;
      else if (Object.keys(left).length)
        wrong.push(`${label}: ${JSON.stringify(left)}`);
    }
    t.deepEqual(wrong, [], JSON.stringify(count));

    // As an older Pacioli leaves them: without the field.
    const took = all.filter((d) => d.foreignRest);
    for (const d of took)
      await c.fyo.db.update(d.schemaName, { name: d.name!, foreignRest: null });
    const filled = await fillForeignRest(c.fyo);
    const names295 = new Set(took.map((d) => d.name));
    t.ok(
      filled.length && filled.every((name) => names295.has(name)),
      `${filled.length} of ${took.length} filled again, and no other`
    );
    const amiss: string[] = [];
    for (const doc of all)
      if (
        sorted(await readBack(c, doc)) !== sorted(await c.ledger([doc.name!]))
      )
        amiss.push(doc.name!);
    t.deepEqual(amiss, [], 'and each reads as it posted again');
    t.deepEqual(await fillForeignRest(c.fyo), [], 'a second time: nothing');
    t.ok(count.took > ROUNDS / 2, 'often enough there was something to take');
    t.ok(count.noRow <= ROUNDS / 5, 'and seldom no row to put it on');
    await c.fyo.close();
    t.end();
  });
