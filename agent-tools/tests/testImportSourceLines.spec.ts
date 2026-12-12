import { parseBankCsv, parseCsv } from 'models/bank/csv';
import test from 'tape';
import { normalizeStatement } from '../imports/bankLayouts';
import { readCsv } from '../imports/csvImport';
import { parseNkc } from '../imports/nkc';
import { parsePaypal } from '../imports/paymentApps';
import { parseVatList } from '../imports/vatInvoices';

test('CSV: reject extra text after a closing quote on the physical line', (t) => {
  for (const amount of ['"10"0', '"-42"5', '"1"2.34', '"42"   0', '""7']) {
    t.throws(
      () =>
        parseBankCsv('date,amount\n2026-01-10,' + amount, {
          date: 'date',
          amount: 'amount',
        }),
      /row 2: .*closing quote/i,
      amount
    );
  }
  for (const eol of ['\r', '\n', '\r\n']) {
    const text = [
      '\ufeffname;note',
      '',
      'A;"one',
      'two"',
      'B;"three',
      'four" x',
    ].join(eol);
    t.throws(
      () => readCsv(text, ';'),
      /row 6: .*closing quote/i,
      'the line containing the extra text'
    );
    t.deepEqual(
      parseCsv(['A;"one;""two""', 'end"  ;"ok"', 'B;"";last'].join(eol), ';'),
      [
        ['A', 'one;"two"' + eol + 'end  ', 'ok'],
        ['B', '', 'last'],
      ],
      'embedded delimiters, doubled quotes, line breaks and trailing spaces survive'
    );
  }
  t.deepEqual(
    parseCsv('"first"\t"second"  ', '\t'),
    [['first', 'second  ']],
    'tab delimiter'
  );
  t.throws(
    () => parseCsv('x,"unclosed'),
    /not closed/,
    'existing unclosed-field refusal'
  );
  t.end();
});

test('mapped CSV: physical lines include blank lines and quoted line breaks', (t) => {
  for (const eol of ['\n', '\r', '\r\n']) {
    const text = [
      '\ufeff',
      'name;note',
      '',
      'A;"first',
      '""next"""',
      ' ; ',
      'B;last',
    ].join(eol);
    t.deepEqual(
      parseCsv(text, ';'),
      [
        ['name', 'note'],
        ['A', 'first' + eol + '"next"'],
        ['B', 'last'],
      ],
      'same cells and same blank-row filtering'
    );
    t.deepEqual(
      readCsv(text, ';').rows.map((r) => r.line),
      [4, 7],
      JSON.stringify(eol)
    );
  }
  t.end();
});

test('VAT list: multi-rate invoice lines point to the original file', (t) => {
  const grid = parseCsv(
    [
      'Ký hiệu,Số hóa đơn,Ngày lập,MST,Tổng tiền chưa thuế,Tổng tiền thuế,Tên',
      'C26TST,1,01/09/2026,9900000777,100,10,"A',
      'B"',
      '',
      'C26TST,1,01/09/2026,9900000777,200,16,Test',
    ].join('\n')
  );
  t.deepEqual(parseVatList(grid).invoices[0].rows, [2, 5]);
  t.deepEqual(
    parseVatList(grid.map((row) => [...row])).invoices[0].rows,
    [2, 3],
    'plain grid uses its indices'
  );
  t.end();
});

test('NKC: physical lines for vouchers and bad amounts, same import key', (t) => {
  const grid = parseCsv(
    [
      '01/09/2026,V1,,,"A',
      'B",,,,1111,64227,100,',
      '',
      '01/09/2026,V1,,,A B,,,,64227,1111,,100',
      '01/09/2026,V2,,,,,,,1111,64227,oops,',
    ].join('\n')
  );
  const result = parseNkc(grid);
  t.deepEqual(
    result.vouchers[0].rows.map((r) => r.row),
    [1, 4]
  );
  t.equal(result.badRows[0].row, 5);
  t.equal(
    result.vouchers[0].sourceKey,
    parseNkc(grid.map((row) => [...row])).vouchers[0].sourceKey
  );
  t.end();
});

test('mapped bank statement: source lines in previews and refusals', (t) => {
  const content = '\n2026-09-01,10,"A\nB"\n\n2026-09-02,42,Test';
  const mapping = { date: 0, amount: 1, hasHeader: false };
  t.deepEqual(
    parseBankCsv(content, mapping).map((r) => r.row),
    [2, 5]
  );
  t.throws(
    () => parseBankCsv(content.replace('42', 'bad'), mapping),
    /row 5: amount/
  );
  t.end();
});

test('VCB: physical lines for header, footer and malformed transaction', (t) => {
  const text =
    '\nDate,Amount,Reference\n01/09/2026,20,"a\nb"\n\nTotal,20,\n02/09/2026,30,B';
  const layout = (csv: string) =>
    normalizeStatement('vcb', parseCsv(csv), () => 0);
  const result = layout(text);
  if ('error' in result) {
    t.fail(result.error);
    return t.end();
  }
  t.equal(result.headerRow, 2);
  t.deepEqual(result.skippedRows, [6]);
  const bad = layout(text.replace('30', 'oops'));
  t.ok('error' in bad && /row 7: amount/.test(bad.error));
  t.end();
});

test('payment app statement: physical line of invalid payment', (t) => {
  const grid = parseCsv(
    '\nDate,Type,Status,Gross,Fee,Net,Transaction ID\n\nbad,Payment,Completed,20,0,20,T1'
  );
  const result = parsePaypal(grid, { currency: 'USD', decimals: 2 });
  t.ok('error' in result && /row 4:/.test(result.error));
  t.end();
});
