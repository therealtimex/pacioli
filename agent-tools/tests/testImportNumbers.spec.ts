import test from 'tape';
import { buildRow, CsvMapping, parseAmount } from '../imports/csvImport';

test('invoice quantities and prices accept only one sign before inversion', (t) => {
  const mapping: CsvMapping = {
    name: 'Test prices',
    documentType: 'SalesInvoice',
    dateFormat: 'YYYY-MM-DD',
    delimiter: ',',
    decimalSeparator: '.',
    fields: [
      { field: 'quantity', column: 'qty' },
      { field: 'rate', column: 'price', invert: true },
    ],
  };
  for (const value of ['(-42)', '-(42)', '(+42)', '(-0)']) {
    t.equal(parseAmount(value, '.'), null, value);
    const row = buildRow(mapping, {
      line: 7,
      cells: { qty: value, price: value },
    });
    t.deepEqual(
      row.issues.map((issue) => issue.field),
      ['quantity', 'rate'],
      value
    );
    t.ok(row.issues.every((issue) => issue.message.includes('line 7')));
  }
  for (const value of ['(42)', '-42']) {
    t.equal(parseAmount(value, '.'), '-42', value);
    const row = buildRow(mapping, {
      line: 8,
      cells: { qty: '1', price: value },
    });
    t.equal(row.input.rate, '42', 'invert once after parsing');
    t.deepEqual(row.issues, []);
  }
  t.end();
});
