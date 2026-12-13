import { parseBankCsv } from 'models/bank/csv';
import test from 'tape';
import { readCsv } from '../imports/csvImport';

test('mapped CSV rejects shifted columns on the physical line before mapping', (t) => {
  const mapping = { date: 'date', amount: 'amount', reference: 'reference' };
  const text = [
    'date,amount,reference',
    '2025-01-01,20,"first',
    'line"',
    '',
    '2025-01-02,1,234.50,TEST-1',
  ].join('\r\n');
  const problem = /row 5.*expected 3.*found 4.*quote/i;
  t.throws(() => parseBankCsv(text, mapping), problem);
  t.throws(() => readCsv(text, ','), problem);
  const quoted = text.replace('1,234.50', '"1,234.50"') + ',, ';
  t.equal(parseBankCsv(quoted, mapping)[1].amount, '1234.50');
  t.equal(readCsv(quoted, ',').rows[1].cells.reference, 'TEST-1');
  const european = 'date;amount;reference;unused\n2025-01-01;1.234,50;"a;b";ok';
  t.equal(
    parseBankCsv(european, {
      ...mapping,
      delimiter: ';',
      decimalSeparator: ',',
    })[0].amount,
    '1234.50'
  );
  t.equal(readCsv(european, ';').rows[0].cells.amount, '1.234,50');
  t.throws(
    () => readCsv(european + ';;extra', ';'),
    /row 2.*expected 4.*found 6/i
  );
  t.equal(
    parseBankCsv('2025-01-01,42,extra', {
      date: 0,
      amount: 1,
      hasHeader: false,
    })[0].amount,
    '42'
  );
  t.end();
});
