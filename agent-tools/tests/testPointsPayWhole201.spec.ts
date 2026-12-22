/**
 * Issue 201 (task cl1): a sale can be paid wholly in points, and never with a
 * point more. Points that pay for all of it take the tax off with them, so no
 * tax row is left; the check then read the goods without their tax, and
 * refused 220 points on 200 of goods and 20 of tax. Synthetic books.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function books(country: string) {
  const fyo = getTestFyo();
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country,
      companyName: 'Whole Points Co (synthetic)',
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  const leaf = async (filters: Any) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    ).map((r) => r.name);
  const make = async (schema: string, data: Any) => {
    const doc = fyo.doc.getNewDoc(schema, data) as Any;
    await doc.sync();
    return doc;
  };
  const own = (n: string) => !/discount|round|521|711|chiết khấu/i.test(n);
  const income = (await leaf({ rootType: 'Income' })).find(own)!;
  const [parent] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Expense', isGroup: true },
  })) as { name: string }[];
  const [owed] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Liability', isGroup: true },
  })) as { name: string }[];
  const account = async (name: string, parentAccount: string, root: string) =>
    (await make('Account', { name, parentAccount, rootType: root })).name;
  const points = await account('Points given', parent.name, 'Expense');
  const discounts = await account('Discounts given', parent.name, 'Expense');
  const tax = await account('Tax owed', owed.name, 'Liability');
  await fyo.singles.AccountingSettings!.setAndSync({
    enableDiscounting: true,
    discountAccount: discounts,
  } as Any);
  for (const rate of [10, 5])
    await make('Tax', { name: `T${rate}`, details: [{ account: tax, rate }] });
  for (const name of ['A', 'B'])
    await make('Item', {
      name,
      rate: fyo.pesa(100),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: income,
    });
  await make('LoyaltyProgram', {
    name: 'Club',
    isEnabled: true,
    fromDate: new Date('2020-01-01'),
    toDate: new Date('2099-12-31'),
    expiryDuration: 3650,
    conversionFactor: 1,
    expenseAccount: points,
    collectionRules: [
      { tierName: 'M', collectionFactor: 1, minimumTotalSpent: 0 },
    ],
  });
  const debtors = (await leaf({ accountType: 'Receivable' }))[0];
  await make('Party', {
    name: 'Member',
    role: 'Customer',
    loyaltyProgram: 'Club',
    defaultAccount: debtors,
  });
  const sale = (items: Any[], extra: Any = {}) =>
    make('SalesInvoice', {
      party: 'Member',
      account: debtors,
      date: new Date('2026-03-10'),
      items: items.map((r) => ({
        rate: fyo.pesa(100),
        account: income,
        ...r,
      })),
      ...extra,
    });
  await (
    await sale([{ item: 'B', quantity: 1, rate: fyo.pesa(20000) }], {
      date: new Date('2026-03-01'),
    })
  ).submit();
  const posted = async (name: string) =>
    (
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit'],
        filters: { referenceName: name },
      })) as Any[]
    )
      .map((r) => [r.account, Number(r.debit) - Number(r.credit)] as const)
      .filter(([, net]) => net)
      .sort(([a], [b]) => (a < b ? -1 : 1));
  return { fyo, sale, posted, income, points, tax, discounts, debtors };
}

const paid = (points: number) => ({
  loyaltyProgram: 'Club',
  redeemLoyaltyPoints: true,
  loyaltyPoints: points,
});
const why = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return '';
  } catch (err) {
    return (err as Error).message;
  }
};

/** Goods, terms, and what they come to with tax: the most points they take. */
const SALES: [string, Any[], Any, number][] = [
  ['one tax rate', [{ item: 'A', quantity: 2, tax: 'T10' }], {}, 220],
  ['no tax', [{ item: 'A', quantity: 2 }], {}, 200],
  [
    'two rates',
    [
      { item: 'A', quantity: 1, tax: 'T10' },
      { item: 'B', quantity: 2, tax: 'T5' },
    ],
    {},
    320,
  ],
  [
    '10% off before tax',
    [{ item: 'A', quantity: 2, tax: 'T10' }],
    { discountPercent: 10 },
    198,
  ],
  [
    '10% off after tax',
    [{ item: 'A', quantity: 2, tax: 'T10' }],
    { discountPercent: 10, discountAfterTax: true },
    198,
  ],
];

for (const country of ['United States', 'India', 'Vietnam', 'Singapore'])
  test(`issue 201: ${country}, a sale paid wholly in points, and not with one more`, async (t) => {
    const b = await books(country);
    for (const [what, items, terms, most] of SALES) {
      let whole: Any;
      t.equal(
        await why(async () => {
          whole = await b.sale(items, { ...terms, ...paid(most) });
          await whole.submit();
        }),
        '',
        `${what}: ${most} points pay for all of it`
      );
      if (whole?.submitted) {
        t.equal(whole.grandTotal.float, 0, `${what}: nothing is left to pay`);
        const rows = await b.posted(whole.name);
        t.equal(
          Math.round(rows.reduce((a, [, net]) => a + net, 0) * 100),
          0,
          `${what}: what it posts balances ${JSON.stringify(rows)}`
        );
      }
      t.equal(
        await why(() => b.sale(items, { ...terms, ...paid(most + 1) })),
        `no need ${most + 1} points to purchase this item`,
        `${what}: one point more is refused`
      );
    }
    await b.fyo.close();
    t.end();
  });

test('issue 201: one point less than the whole sale is worked out and posted as before', async (t) => {
  const b = await books('United States');
  const doc = await b.sale([{ item: 'A', quantity: 2, tax: 'T10' }], paid(219));
  await doc.submit();
  t.deepEqual(
    [doc.grandTotal.float, doc.taxes.map((r: Any) => r.amount.float)],
    [1, [0.09]],
    '1.00 to pay, 0.09 of it tax'
  );
  t.deepEqual(
    await b.posted(doc.name),
    [
      [b.debtors, 1],
      [b.points, 199.09],
      [b.income, -200],
      [b.tax, -0.09],
    ].sort(([x], [y]) => (x < y ? -1 : 1)),
    'the same four rows'
  );
  await b.fyo.close();
  t.end();
});

test('issue 201: a sale that comes to less than nothing takes no points, taxed or not', async (t) => {
  const b = await books('United States');
  const minus = [{ item: 'A', quantity: 1, rate: b.fyo.pesa(-100) }];
  const said = await why(() => b.sale(minus, paid(50)));
  t.ok(said, `refused: ${said}`);
  // The check on its own, whatever refuses such a sale before it.
  const doc = b.fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Member',
    ...paid(50),
  }) as Any;
  doc.netTotal = b.fyo.pesa(-100);
  t.equal(
    await why(() => doc.validations.loyaltyPoints(50)),
    'no need 50 points to purchase this item',
    'and by the check on the points'
  );
  await b.fyo.close();
  t.end();
});
