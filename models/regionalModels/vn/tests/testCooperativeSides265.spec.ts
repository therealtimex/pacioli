/**
 * Issue 265 (task co1 round 2 step 4): the table of sides, row by row, for
 * what nobody marked (models/regionalModels/vn/cooperativeSides.ts).
 */
import test from 'tape';
import { defaultSide, maySharePurpose, SideRow } from '../cooperativeSides';

const row = (
  numbers: string[],
  referenceType: string,
  root: SideRow['root'] = 'Expense'
): SideRow => ({ numbers, referenceType, root });

test('each row of the table', (t) => {
  const cases: [string, SideRow, string][] = [
    ['a sale', row(['5111', '511'], 'SalesInvoice', 'Income'), 'sale'],
    [
      'income by journal entry',
      row(['5111'], 'JournalEntry', 'Income'),
      'others',
    ],
    ['a shipment’s cost', row(['632'], 'Shipment'), 'sale'],
    ['a bill straight to 632', row(['632'], 'PurchaseInvoice'), 'unknown'],
    ['632 by journal entry', row(['632'], 'JournalEntry'), 'unknown'],
    ['a stock movement’s 632', row(['632'], 'StockMovement'), 'unknown'],
    ['642 from a bill', row(['6422', '642'], 'PurchaseInvoice'), 'shared'],
    ['642 by journal entry', row(['642'], 'JournalEntry'), 'shared'],
    ['income tax', row(['8211', '821'], 'JournalEntry'), 'tax'],
    ['interest received', row(['515'], 'JournalEntry', 'Income'), 'others'],
    ['interest paid', row(['635'], 'JournalEntry'), 'others'],
    ['711 from an invoice', row(['711'], 'SalesInvoice', 'Income'), 'others'],
    ['811 from a payment', row(['811'], 'Payment'), 'others'],
    ['a gift', row(['711'], 'JournalEntry', 'Income'), 'confirm'],
    ['811 by journal entry', row(['811'], 'JournalEntry'), 'confirm'],
    ['wages by journal entry', row(['622'], 'JournalEntry'), 'confirm'],
    ['a bill’s other cost', row(['627'], 'PurchaseInvoice'), 'unknown'],
  ];
  for (const [what, r, side] of cases) t.equal(defaultSide(r), side, what);
  t.end();
});

test('a sub-account somebody added goes by its parent', (t) => {
  t.equal(
    defaultSide(row(['642-07', '6422', '642'], 'JournalEntry')),
    'shared'
  );
  t.equal(defaultSide(row(['', '632'], 'Shipment')), 'sale', 'no number');
  t.equal(
    defaultSide(row(['6421'], 'JournalEntry')),
    'confirm',
    'only through the tree: a number that merely looks alike isn’t enough'
  );
  t.end();
});

test('selling an indivisible asset is the fund’s, every row of the entry', (t) => {
  for (const [n, root] of [
    ['711', 'Income'],
    ['811', 'Expense'],
  ] as const)
    t.equal(
      defaultSide({
        ...row([n], 'JournalEntry', root),
        sellsIndivisibleAsset: true,
      }),
      'fund',
      n
    );
  t.end();
});

test('a sale’s discount in a row of its own goes where the sale does', (t) => {
  const discount = row(['811'], 'SalesInvoice');
  t.equal(defaultSide(discount), 'others', 'any other row on 811');
  t.equal(defaultSide({ ...discount, discountsSale: true }), 'sale');
  t.end();
});

test('shared is refused for 711, 811, 632, the tax and any income', (t) => {
  for (const n of ['711', '811', '632', '821'])
    t.equal(maySharePurpose(row(['x', n], 'JournalEntry')), false, n);
  t.equal(maySharePurpose(row(['515'], 'JournalEntry', 'Income')), false);
  t.equal(maySharePurpose(row(['622'], 'JournalEntry')), true, 'wages');
  t.end();
});
