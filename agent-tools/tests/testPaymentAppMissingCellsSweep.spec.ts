import fs from 'fs';
import path from 'path';
import test from 'tape';
import { parseCsv } from 'models/bank/csv';
import { parsePaymentApp, PaymentAppLayout } from '../imports/paymentApps';

const fixture = (name: string) =>
  parseCsv(
    fs.readFileSync(path.join(__dirname, 'fixtures/payment-apps', name), 'utf8')
  );

for (const [layout, file, rowIndex] of [
  ['venmo', 'venmo-synthetic.csv', 5],
  ['eventbrite', 'eventbrite-synthetic.csv', 1],
] as const) {
  test(`${layout}: a transaction missing its last empty cell is refused`, (t) => {
    const grid = fixture(file);
    const headerIndex = layout === 'venmo' ? 2 : 0;
    const expected = grid[headerIndex].length;
    grid[rowIndex].pop();
    const out = parsePaymentApp(layout as PaymentAppLayout, grid, {
      currency: 'USD',
      decimals: 2,
    });
    t.ok('error' in out, 'the file is refused');
    if ('error' in out) {
      t.ok(out.error.includes(`row ${rowIndex + 1}`), 'the row is named');
      t.ok(
        out.error.includes(`column ${expected} or earlier`),
        'the missing column range is named'
      );
      t.ok(
        out.error.includes(`expected ${expected} cells, found ${expected - 1}`),
        'the missing column is named by count'
      );
      t.ok(
        out.error.includes('Compare each cell with its header'),
        'the way out is given'
      );
    }
    t.end();
  });
}

test('eventbrite: a dropped order ID cell does not turn the row into a skipped note', (t) => {
  const grid = fixture('eventbrite-synthetic.csv');
  grid[1].splice(1, 1);
  const out = parsePaymentApp('eventbrite', grid, {
    currency: 'USD',
    decimals: 2,
  });
  t.ok('error' in out, 'the file is refused');
  if ('error' in out) {
    t.ok(out.error.includes('row 2'), 'the row is named');
    t.ok(
      out.error.includes('expected 17 cells, found 16'),
      'the missing cell is named'
    );
  }
  t.end();
});
