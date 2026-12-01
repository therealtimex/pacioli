/**
 * Pacioli (#54 item 4, lead core2-task r30): a stock return's lines are
 * negative. A purchase-receipt return built with positive quantities took
 * the stock in again while posting nothing to the books (testStockTransfer
 * PREC-1008, books-sound R5); a shipment return the same, the other way.
 * Both are refused now; the return getReturnDoc makes (negative) posts.
 * Synthetic US company.
 */
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import type { StockTransfer } from '../StockTransfer';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
const refused = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (e) {
    return (e as Error).message;
  }
  return 'not refused';
};
const transfer = async (
  schemaName: string,
  date: string,
  quantity: number,
  returnAgainst?: string
) => {
  const doc = fyo.doc.getNewDoc(schemaName, {
    party: schemaName === ModelNameEnum.Shipment ? 'Cust' : 'Supp',
    date: new Date(date),
    ...(returnAgainst ? { returnAgainst } : {}),
  }) as StockTransfer;
  await doc.append('items', {
    item: 'Pen',
    quantity,
    rate: fyo.pesa(10),
    location: 'Stores',
  });
  return doc;
};

test('setup: a US company, a stocked pen', async () => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'United States',
      currency: 'USD',
      chartOfAccounts: 'Standard Chart of Accounts',
    },
    fyo
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Pen',
      rate: fyo.pesa(10),
      unit: 'Unit',
      for: 'Both',
      trackItem: true,
    })
    .sync();
  for (const [name, role] of [
    ['Cust', 'Customer'],
    ['Supp', 'Supplier'],
  ]) {
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role }).sync();
  }
});

for (const [schemaName, label] of [
  [ModelNameEnum.PurchaseReceipt, 'receipt'],
  [ModelNameEnum.Shipment, 'shipment'],
] as const) {
  test(`a ${label} return: positive lines refused; negative ones post`, async (t) => {
    if (schemaName === ModelNameEnum.Shipment) {
      const stock = await transfer(
        ModelNameEnum.PurchaseReceipt,
        '2026-06-01',
        10
      );
      await stock.sync();
      await stock.submit();
    }
    const source = await transfer(schemaName, '2026-06-02', 5);
    await source.sync();
    await source.submit();

    const wrong = await transfer(schemaName, '2026-06-03', 2, source.name);
    t.match(
      await refused(() => wrong.sync()),
      new RegExp(
        `returns ${source.name!}: each return line's quantity must be negative \\(Pen 2\\)`
      ),
      'positive return line: refused, naming it'
    );

    const right = (await source.getReturnDoc()) as StockTransfer;
    right.date = new Date('2026-06-03');
    await right.items![0].set('quantity', -2);
    await right.sync();
    await right.submit();
    const sle = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
      fields: ['quantity'],
      filters: { referenceName: right.name! },
    })) as Any[];
    t.deepEqual(
      sle.map((r) => Number(r.quantity)),
      [schemaName === ModelNameEnum.PurchaseReceipt ? -2 : 2],
      `the negative return posts: stock ${
        schemaName === ModelNameEnum.PurchaseReceipt ? 'out' : 'back in'
      } 2`
    );
  });
}

test('cleanup', async () => {
  await fyo.close();
});
