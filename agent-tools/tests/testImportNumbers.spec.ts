import test from 'tape';
import { parseBankAmount } from '../imports/bankLayouts';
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

test('space groups in mapped amounts and automatic bank layouts', (t) => {
  for (const space of [' ', '\t', '\u00a0', '\u2009', '\u202f']) {
    for (const bad of [
      '4 2',
      '1234 567',
      '1 234 56',
      '42.1 20',
      '42,0 5',
      '1 23.50',
    ]) {
      const value = bad.replace(/ /g, space);
      t.equal(parseAmount(value, bad.includes(',') ? ',' : '.'), null, value);
      t.equal(parseBankAmount(value, 2), null, value);
    }
    const whole = ['1', '234', '567'].join(space);
    t.equal(parseBankAmount(whole + ' VND', 0), '1234567');
    t.equal(parseAmount(whole, '.'), '1234567');
    for (const decimal of [',', '.'] as const) {
      const price = '1' + space + '234' + decimal + '50';
      t.equal(parseAmount(price, decimal), '1234.50');
      t.equal(parseBankAmount(price, 2), '1234.50');
      t.equal(parseAmount('(' + price + ')', decimal), '-1234.50');
      t.equal(parseBankAmount('- ' + price + ' USD', 2), '-1234.50');
    }
  }
  t.equal(parseAmount('4\n2', '.'), null);
  t.equal(parseBankAmount('4\t2', 2), null);
  t.end();
});
