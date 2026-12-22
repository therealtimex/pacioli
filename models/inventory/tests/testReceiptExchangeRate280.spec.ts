/**
 * Issue 280: a receipt or shipment made from an invoice takes its prices in
 * the company's currency, whatever the invoice's rate. Invoice.getStockTransfer
 * converted only at a rate above 1, so 1,000 USD at 0.79 on GBP books came
 * into stock at 1,000 GBP, and 5,000,000 dong at 0.00004 on USD books at
 * 5,000,000 USD.
 *
 * Four synthetic companies (US, UK, and a Vietnamese one in VND and in USD).
 * The rows at a rate above 1 and at 1 are controls: they pass on the base
 * d4ceab7f too, with the same figures. All names and figures are made up
 * (shared rule 9).
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { draftStockTransferFromInvoice } from 'models/inventory/stockLinks';
import { stockValueTie } from 'models/inventory/stockReads';
import type { StockTransfer } from 'models/inventory/StockTransfer';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';

type Kind = 'PurchaseInvoice' | 'SalesInvoice';
type Books = 'US' | 'UK' | 'VN' | 'VN in USD';
const DAY = new Date('2026-03-10T00:00:00');
const SETUP: Record<Books, DocValueMap> = {
  US: {
    country: 'United States',
    currency: 'USD',
    chartOfAccounts: 'Standard Chart of Accounts',
  },
  UK: {
    country: 'United Kingdom',
    currency: 'GBP',
    chartOfAccounts: 'Standard Chart of Accounts',
  },
  VN: { country: 'Vietnam', currency: 'VND', chartOfAccounts: VN_CHART },
  'VN in USD': {
    country: 'Vietnam',
    currency: 'USD',
    chartOfAccounts: VN_CHART,
  },
};
const companies = new Map<Books, Fyo>();
const accounts = async (fyo: Fyo, accountType: string) =>
  (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountType, isGroup: false },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  )[0].name;

for (const books of Object.keys(SETUP) as Books[])
  test(`setup: ${books} books`, async () => {
    const fyo = getTestFyo();
    companies.set(books, fyo);
    await setupInstance(
      ':memory:',
      {
        ...getTestSetupWizardOptions(),
        ...SETUP[books],
        fiscalYearStart: '2026-01-01',
        fiscalYearEnd: '2026-12-31',
      },
      fyo
    );
    await fyo.doc.getNewDoc('Location', { name: 'Yard' }).sync();
    await fyo.singles.AccountingSettings!.setAndSync('enableDiscounting', true);
    const income = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType: 'Income', isGroup: false },
      })) as { name: string }[]
    )[0].name;
    for (const name of ['Brick', 'Tile', 'Slate'])
      await fyo.doc
        .getNewDoc('Item', {
          name,
          for: 'Both',
          trackItem: true,
          incomeAccount: income,
        })
        .sync();
  });

async function partyIn(fyo: Fyo, kind: Kind, currency: string) {
  const role = kind === 'PurchaseInvoice' ? 'Supplier' : 'Customer';
  const name = `${role} in ${currency}`;
  if (!(await fyo.db.exists('Party', name)))
    await fyo.doc.getNewDoc('Party', { name, role, currency }).sync();
  return name;
}

async function posted(
  fyo: Fyo,
  kind: Kind,
  currency: string,
  exchangeRate: number,
  lines: DocValueMap[],
  head: DocValueMap = {}
): Promise<Invoice> {
  const doc = fyo.doc.getNewDoc(kind, {
    party: await partyIn(fyo, kind, currency),
    date: DAY,
    currency,
    exchangeRate,
    account: await accounts(
      fyo,
      kind === 'PurchaseInvoice' ? 'Payable' : 'Receivable'
    ),
    ...head,
  }) as Invoice;
  for (const line of lines) await doc.append('items', line);
  await doc.sync();
  await doc.submit();
  return doc;
}

async function draftFrom(fyo: Fyo, invoice: Invoice) {
  const made = await draftStockTransferFromInvoice(fyo, {
    invoiceType: invoice.schemaName as Kind,
    invoice: invoice.name!,
    location: 'Yard',
  });
  return (await fyo.doc.getDoc(made.schemaName, made.name)) as StockTransfer;
}
const prices = (doc: Doc) =>
  (doc.items as Doc[]).map((r) =>
    (r.rate as { round: (n: number) => string }).round(11)
  );
/** A document's live rows on stock in hand and on received not billed. */
async function moved(fyo: Fyo, ...names: string[]) {
  const s = fyo.singles.InventorySettings!;
  const sum = async (account: string) =>
    (
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['debit', 'credit'],
        filters: { account, referenceName: ['in', names], reverted: false },
      })) as { debit: string; credit: string }[]
    )
      .reduce(
        (a, r) => a.add(fyo.pesa(r.debit)).sub(fyo.pesa(r.credit)),
        fyo.pesa(0)
      )
      .round(2);
  return [
    await sum(s.stockInHand as string),
    await sum(s.stockReceivedButNotBilled as string),
  ];
}

/** Ten at `price`: the price in the books' currency, and the bill's worth. */
const CASES: {
  books: Books;
  currency: string;
  rate: number;
  price: string;
  unit: string;
  ten: string;
  four: string;
}[] = [
  // Below 1: what issue 280 is about.
  {
    books: 'UK',
    currency: 'USD',
    rate: 0.79,
    price: '10',
    unit: '7.90000000000',
    ten: '79.00',
    four: '31.60',
  },
  {
    books: 'US',
    currency: 'VND',
    rate: 0.00004,
    price: '50000',
    unit: '2.00000000000',
    ten: '20.00',
    four: '8.00',
  },
  {
    books: 'VN in USD',
    currency: 'VND',
    rate: 0.00004,
    price: '50000',
    unit: '2.00000000000',
    ten: '20.00',
    four: '8.00',
  },
  {
    books: 'US',
    currency: 'JPY',
    rate: 0.0064,
    price: '1500',
    unit: '9.60000000000',
    ten: '96.00',
    four: '38.40',
  },
  // A number below 1e-6 is written 9.5e-7, which money refuses.
  {
    books: 'UK',
    currency: 'IRR',
    rate: 0.00000095,
    price: '2000000',
    unit: '1.90000000000',
    ten: '19.00',
    four: '7.60',
  },
  // At 1 and above: as before.
  {
    books: 'US',
    currency: 'USD',
    rate: 1,
    price: '12.34',
    unit: '12.34000000000',
    ten: '123.40',
    four: '49.36',
  },
  {
    books: 'US',
    currency: 'EUR',
    rate: 1.0837,
    price: '10',
    unit: '10.83700000000',
    ten: '108.37',
    four: '43.35',
  },
  {
    books: 'VN',
    currency: 'USD',
    rate: 25432.5,
    price: '10',
    unit: '254325.00000000000',
    ten: '2543250.00',
    four: '1017300.00',
  },
];

for (const c of CASES) {
  const what = `${c.books} books, ${c.currency} at ${c.rate}`;
  test(`${what}: a receipt from the bill, whole`, async (t) => {
    const fyo = companies.get(c.books)!;
    const bill = await posted(fyo, 'PurchaseInvoice', c.currency, c.rate, [
      { item: 'Brick', quantity: 10, rate: fyo.pesa(c.price) },
    ]);
    const receipt = await draftFrom(fyo, bill);
    t.deepEqual(prices(receipt), [c.unit], `the price in the books' currency`);
    await receipt.submit();
    t.deepEqual(
      [
        await moved(fyo, receipt.name!),
        await moved(fyo, bill.name!, receipt.name!),
      ],
      [
        [c.ten, `-${c.ten}`],
        [c.ten, '0.00'],
      ],
      'stock takes what the bill posted, and received not billed is cleared'
    );
  });

  test(`${what}: received in two parts, one part returned`, async (t) => {
    const fyo = companies.get(c.books)!;
    const bill = await posted(fyo, 'PurchaseInvoice', c.currency, c.rate, [
      { item: 'Tile', quantity: 10, rate: fyo.pesa(c.price) },
    ]);
    const first = await draftFrom(fyo, bill);
    await (first.items as Doc[])[0].set('quantity', 4);
    await first.sync();
    await first.submit();
    const second = await draftFrom(fyo, bill);
    t.deepEqual(
      [prices(first), prices(second), (second.items as Doc[])[0].quantity],
      [[c.unit], [c.unit], 6],
      'both parts at the same price'
    );
    t.equal((await moved(fyo, first.name!))[0], c.four, 'four of the ten');
    const back = (await first.getReturnDoc())!;
    back.date = DAY;
    await back.sync();
    await back.submit();
    t.deepEqual(
      await moved(fyo, first.name!, back.name!),
      ['0.00', '0.00'],
      'returned: they go out at what they came in at'
    );
  });

  test(`${what}: a shipment from the sale`, async (t) => {
    const fyo = companies.get(c.books)!;
    const stock = fyo.doc.getNewDoc('PurchaseReceipt', {
      party: await partyIn(fyo, 'PurchaseInvoice', c.currency),
      date: DAY,
    });
    await stock.append('items', {
      item: 'Slate',
      location: 'Yard',
      quantity: 10,
      rate: fyo.pesa(3),
    });
    await stock.sync();
    await stock.submit();
    const sale = await posted(fyo, 'SalesInvoice', c.currency, c.rate, [
      { item: 'Slate', quantity: 10, rate: fyo.pesa(c.price) },
    ]);
    const shipment = await draftFrom(fyo, sale);
    t.deepEqual(prices(shipment), [c.unit], `its price in the books' currency`);
    await shipment.submit();
    t.equal(
      (await moved(fyo, shipment.name!))[0],
      '-30.00',
      'it posts the goods at their cost, not at that price'
    );
  });
}

// core-dev's reading: a bill in the company's currency posts unconverted,
// whatever rate is stored on it, and so must its receipt. Saving one sets the
// rate back to 1, so the row is written as an older file could hold it.
for (const stray of [0.5, 2])
  test(`a bill in the company's currency, its stored rate ${stray}`, async (t) => {
    const fyo = companies.get('US')!;
    const { name } = await posted(fyo, 'PurchaseInvoice', 'USD', 1, [
      { item: 'Brick', quantity: 10, rate: fyo.pesa(12) },
    ]);
    await fyo.db.update('PurchaseInvoice', {
      name: name!,
      exchangeRate: stray,
    });
    fyo.doc.removeFromCache('PurchaseInvoice', name!);
    const bill = (await fyo.doc.getDoc('PurchaseInvoice', name!)) as Invoice;
    t.equal(bill.exchangeRate, stray, 'the bill as loaded holds that rate');
    const receipt = await draftFrom(fyo, bill);
    t.deepEqual(prices(receipt), ['12.00000000000'], 'not converted');
    await receipt.submit();
    t.deepEqual(
      [
        await moved(fyo, receipt.name!),
        await moved(fyo, bill.name!, receipt.name!),
      ],
      [
        ['120.00', '-120.00'],
        ['120.00', '0.00'],
      ],
      'received not billed is cleared'
    );
  });

test('an automatic receipt takes the rate too', async (t) => {
  const fyo = companies.get('UK')!;
  await fyo.singles.AccountingSettings!.setAndSync('enableInventory', true);
  const defaults = await fyo.doc.getDoc('Defaults');
  await defaults.setAndSync('purchaseReceiptLocation', 'Yard');
  // An automatic one is made only where the item has that many in stock.
  const bill = await posted(fyo, 'PurchaseInvoice', 'USD', 0.79, [
    { item: 'Brick', quantity: 5, rate: fyo.pesa(10) },
  ]);
  await defaults.setAndSync('purchaseReceiptLocation', null);
  const [made] = (await fyo.db.getAllRaw('PurchaseReceipt', {
    fields: ['name', 'submitted'],
    filters: { backReference: bill.name! },
  })) as { name: string; submitted: unknown }[];
  t.ok(made && Number(made.submitted), 'made and posted with the bill');
  t.deepEqual(
    [await moved(fyo, made.name), await moved(fyo, bill.name!, made.name)],
    [
      ['39.50', '-39.50'],
      ['39.50', '0.00'],
    ],
    '50 USD at 0.79 comes in at 39.50 GBP'
  );
});

test('a receipt made field by field, as the form does, and a price changed on it', async (t) => {
  const fyo = companies.get('UK')!;
  const bill = await posted(fyo, 'PurchaseInvoice', 'USD', 0.79, [
    { item: 'Tile', quantity: 10, rate: fyo.pesa(10) },
  ]);
  const receipt = fyo.doc.getNewDoc('PurchaseReceipt', {
    date: DAY,
  }) as StockTransfer;
  await receipt.set('party', bill.party as string);
  await receipt.set('backReference', bill.name);
  t.deepEqual(
    prices(receipt),
    ['7.90000000000'],
    'the form gets the same price'
  );
  for (const row of receipt.items as Doc[]) {
    await row.set('location', 'Yard');
    await row.set('rate', fyo.pesa(8));
  }
  await receipt.sync();
  await receipt.submit();
  t.deepEqual(
    [prices(receipt), await moved(fyo, receipt.name!)],
    [['8.00000000000'], ['80.00', '-80.00']],
    'a price given on the draft is kept: it is not converted again'
  );
});

for (const [books, currency, rate, price, unit, ten] of [
  ['VN in USD', 'VND', 0.00004, '50000', '1.80000000000', '18.00'],
  ['VN', 'USD', 25432.5, '10', '228892.50000000000', '2288925.00'],
] as [Books, string, number, string, string, string][])
  for (const [label, line, head] of [
    ["a line's 10%", { itemDiscountPercent: 10 }, {}],
    ["the bill's 10%", {}, { discountPercent: 10 }],
  ] as [string, DocValueMap, DocValueMap][])
    test(`issue 221, ${books} books, ${currency} at ${rate}: ${label} off before tax`, async (t) => {
      const fyo = companies.get(books)!;
      const bill = await posted(
        fyo,
        'PurchaseInvoice',
        currency,
        rate,
        [{ item: 'Brick', quantity: 10, rate: fyo.pesa(price), ...line }],
        head
      );
      const receipt = await draftFrom(fyo, bill);
      t.deepEqual(prices(receipt), [unit], 'the net cost, converted once');
      await receipt.submit();
      t.deepEqual(
        await moved(fyo, bill.name!, receipt.name!),
        [ten, '0.00'],
        'received not billed is cleared'
      );
    });

/**
 * The published way to put a posted receipt right when it can't be cancelled
 * (issue 280's comment, finance-architect's correction): every unit of the
 * item out to the cost of goods sold, each lot back at its own right price,
 * then an entry for the whole overstatement. Goods leave oldest first, so
 * with older stock there, taking out only the receipt's own number leaves
 * some of the wrong ones, and the stock still ties.
 */
for (const [out, label, stock, sold] of [
  [110, 'all of the item out and back', '870.00', '80.00'],
  [100, "only the receipt's number out and back", '890.00', '60.00'],
] as [number, string, string, string][])
  test(`putting a posted receipt right, older stock there: ${label}`, async (t) => {
    const fyo = companies.get('UK')!;
    const s = fyo.singles.InventorySettings!;
    const cogs = s.costOfGoodsSold as string;
    const names: string[] = [];
    const post = async (
      schemaName: string,
      head: DocValueMap,
      table: string,
      rows: DocValueMap[]
    ) => {
      const doc = fyo.doc.getNewDoc(schemaName, { date: DAY, ...head });
      for (const row of rows) await doc.append(table, row);
      await doc.sync();
      await doc.submit();
      names.push(doc.name!);
      return doc;
    };
    const item = `Kerb ${out}`;
    await fyo.doc
      .getNewDoc('Item', {
        name: item,
        for: 'Both',
        trackItem: true,
        incomeAccount: (await fyo.getValue(
          'Item',
          'Brick',
          'incomeAccount'
        )) as string,
      })
      .sync();
    const line = { item, location: 'Yard' };
    const supplier = await partyIn(fyo, 'PurchaseInvoice', 'USD');
    await post('PurchaseReceipt', { party: supplier }, 'items', [
      { ...line, quantity: 20, rate: fyo.pesa(8) },
    ]);
    const bill = await posted(fyo, 'PurchaseInvoice', 'USD', 0.79, [
      { item, quantity: 100, rate: fyo.pesa(10) },
    ]);
    // As posted before the fix: 100 at 10.00, not 7.90.
    const wrong = await draftFrom(fyo, bill);
    await (wrong.items as Doc[])[0].set('rate', fyo.pesa(10));
    await wrong.sync();
    await wrong.submit();
    names.push(bill.name!, wrong.name!);
    await post(
      'Shipment',
      { party: await partyIn(fyo, 'SalesInvoice', 'USD') },
      'items',
      [{ ...line, quantity: 10, rate: fyo.pesa(20) }]
    );

    await post('StockMovement', { movementType: 'MaterialIssue' }, 'items', [
      { item, fromLocation: 'Yard', quantity: out, account: cogs },
    ]);
    const back = (quantity: number, rate: number) =>
      post('StockMovement', { movementType: 'MaterialReceipt' }, 'items', [
        {
          item,
          toLocation: 'Yard',
          quantity,
          rate: fyo.pesa(rate),
          account: cogs,
        },
      ]);
    if (out === 110) await back(10, 8);
    await back(100, 7.9);
    await post('JournalEntry', { entryType: 'Journal Entry' }, 'accounts', [
      {
        account: s.stockReceivedButNotBilled as string,
        debit: fyo.pesa(210),
        credit: fyo.pesa(0),
      },
      { account: cogs, debit: fyo.pesa(0), credit: fyo.pesa(210) },
    ]);

    const [inHand, notBilled] = await moved(fyo, ...names);
    const cost = (
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['debit', 'credit'],
        filters: {
          account: cogs,
          referenceName: ['in', names],
          reverted: false,
        },
      })) as { debit: string; credit: string }[]
    )
      .reduce(
        (a, r) => a.add(fyo.pesa(r.debit)).sub(fyo.pesa(r.credit)),
        fyo.pesa(0)
      )
      .round(2);
    // The older 20 have no bill: their 160.00 stays on not billed.
    t.deepEqual([inHand, cost, notBilled], [stock, sold, '-160.00']);
    t.ok(
      (await stockValueTie(fyo, '2026-12-31')).ties,
      'the stock ties either way: it does not show the mistake'
    );
  });

/**
 * Way 1 of the published repair, with newer stock of the item there
 * (finance-architect's reading). The newer goods cover the sale, so nothing
 * runs short. The receipt's cancel is refused while its shipment stands
 * (issue 281). An older version let it through, and the sale kept the wrong
 * cost: done late, it still comes right.
 */
for (const first of [true, false])
  test(`cancelling a posted receipt, newer stock there: ${
    first ? 'its shipment first' : 'its shipment only afterwards'
  }`, async (t) => {
    const fyo = companies.get('UK')!;
    const s = fyo.singles.InventorySettings!;
    const on = (n: number) => new Date(`2026-03-${n}T00:00:00`);
    const item = `Coping ${first ? 1 : 2}`;
    await fyo.doc
      .getNewDoc('Item', {
        name: item,
        for: 'Both',
        trackItem: true,
        incomeAccount: (await fyo.getValue(
          'Item',
          'Brick',
          'incomeAccount'
        )) as string,
      })
      .sync();
    const names: string[] = [];
    const transfer = async (
      schemaName: 'PurchaseReceipt' | 'Shipment',
      date: Date,
      quantity: number,
      rate: number
    ) => {
      const doc = fyo.doc.getNewDoc(schemaName, {
        party: await partyIn(
          fyo,
          schemaName === 'Shipment' ? 'SalesInvoice' : 'PurchaseInvoice',
          'USD'
        ),
        date,
      });
      await doc.append('items', {
        item,
        location: 'Yard',
        quantity,
        rate: fyo.pesa(rate),
      });
      await doc.sync();
      await doc.submit();
      names.push(doc.name!);
      return doc;
    };
    const cancel = async (doc: Doc) =>
      (await fyo.doc.getDoc(doc.schemaName, doc.name!)).cancel();
    const figures = async () => {
      const sum = async (account: unknown) =>
        (
          (await fyo.db.getAllRaw('AccountingLedgerEntry', {
            fields: ['debit', 'credit'],
            filters: {
              account: account as string,
              referenceName: ['in', names],
              reverted: false,
            },
          })) as { debit: string; credit: string }[]
        )
          .reduce(
            (a, r) => a.add(fyo.pesa(r.debit)).sub(fyo.pesa(r.credit)),
            fyo.pesa(0)
          )
          .round(2);
      return [await sum(s.stockInHand), await sum(s.costOfGoodsSold)];
    };

    const bill = await posted(fyo, 'PurchaseInvoice', 'USD', 0.79, [
      { item, quantity: 100, rate: fyo.pesa(10) },
    ]);
    // As posted before the fix: 100 at 10.00, not 7.90.
    const wrong = await draftFrom(fyo, bill);
    await (wrong.items as Doc[])[0].set('rate', fyo.pesa(10));
    await wrong.sync();
    await wrong.submit();
    names.push(wrong.name!);
    await transfer('PurchaseReceipt', on(12), 100, 8);
    const shipment = await transfer('Shipment', on(15), 40, 20);

    if (first) {
      await cancel(shipment);
      await cancel(wrong);
    } else {
      const said = await cancel(wrong).then(
        () => 'cancelled',
        (e) => (e as Error).message
      );
      t.ok(
        said.includes(`First cancel Shipment ${shipment.name!} (2026-03-15,`),
        said
      );
      const older = await fyo.doc.getDoc('PurchaseReceipt', wrong.name!);
      older.beforeCancel = () => Promise.resolve();
      await older.cancel();
    }
    const again = await draftFrom(fyo, bill);
    await again.submit();
    names.push(again.name!);
    if (!first) {
      t.deepEqual(
        await figures(),
        ['1190.00', '400.00'],
        'an older version: the 40 sold keep the wrong 10.00'
      );
      await cancel(shipment);
    }
    await transfer('Shipment', on(15), 40, 20);
    t.deepEqual(
      await figures(),
      ['1274.00', '316.00'],
      'right: the 40 sold cost 7.90'
    );
  });

test('the stock value ties to the ledger in every company', async (t) => {
  for (const [books, fyo] of companies)
    t.ok((await stockValueTie(fyo, '2026-12-31')).ties, books);
});

test('cleanup', async () => {
  for (const fyo of companies.values()) await fyo.close();
});
