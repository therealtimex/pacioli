/**
 * Pacioli #141 (task set2b item 5): a statement read with an automatic bank
 * layout (`layout: 'vcb'`) stops when a transaction row has text beyond the
 * header's cells, as a mapped import does (item 4, csvWidthProblem). An
 * unquoted "2,345.67" splits into two cells and used to book a credit of 2.
 * Empty padding cells, a two-row header and footers stay as they were.
 *
 * Synthetic statements (rule 9).
 */
import { parseCsv } from 'models/bank/csv';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { normalizeStatement } from '../imports/bankLayouts';
import { invokeAgentTool } from '../invoke';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const HEAD = 'Transaction Date,Reference No.,Debit,Credit,Balance,Description';
const read = (lines: string[]) =>
  normalizeStatement('vcb', parseCsv(lines.join('\n')), () => 2);

test('an unquoted amount with a comma splits a row: refused, naming the line and counts', (t) => {
  const out = read([
    'Statement (synthetic)',
    HEAD,
    '02/07/2026,REF000,,"1,000.00","1,500.00",Opening transfer',
    '03/07/2026,REF001,,2,345.67,3,845.92,Inward remittance',
  ]);
  t.ok('error' in out, 'refused');
  const error = 'error' in out ? out.error : '';
  t.ok(
    error.includes('row 4: expected 6 cells, found 8'),
    `the line and counts: ${error}`
  );
  t.ok(error.includes('dòng 4: cần 6 ô, có 8 ô'), 'in Vietnamese too');
  t.ok(error.includes('Nothing was imported'), 'nothing imported');
  t.ok(error.startsWith('vcb: '), 'named as the layout’s');
  t.end();
});

test('quoted amounts, empty padding cells, a two-row header and a wide footer still read', (t) => {
  const quoted = read([
    HEAD,
    '03/07/2026,REF001,,"2,345.67","3,845.92",Inward remittance,,',
  ]);
  t.notOk('error' in quoted, 'quoted, with empty padding: read');
  if (!('error' in quoted))
    t.equal(
      quoted.content.split('\n')[1],
      '2026-07-03,2345.67,,Inward remittance,REF001',
      'the whole amount'
    );
  const two = read([
    'Ngày giao dịch,Số tham chiếu,Số tiền,,Số dư,Diễn giải',
    ',,Ghi nợ,Ghi có,,',
    '03/07/2026,REF001,,"2,345.67","3,845.92",Inward remittance',
  ]);
  t.notOk('error' in two, `two-row header: read ${JSON.stringify(two)}`);
  const footer = read([
    HEAD,
    '03/07/2026,REF001,,"2,345.67","3,845.92",Inward remittance',
    'Total,,,"2,345.67",,,,signed by the bank (synthetic)',
  ]);
  t.notOk(
    'error' in footer,
    'a footer wider than the header: skipped as before'
  );
  t.end();
});

test('import_bank_statement with the layout refuses and posts nothing', async (t) => {
  const before = await fyo.db.count('BankStatementLine');
  try {
    await invokeAgentTool(fyo, 'import_bank_statement', {
      idempotencyKey: 'width-141-1',
      agentId: 'bank-agent',
      reason: 'layout width test',
      account: accountName('1121-02'),
      layout: 'vcb',
      content: [HEAD, '03/07/2026,REF001,,2,345.67,3,845.92,Inward'].join('\n'),
    });
    t.fail('imported');
  } catch (e) {
    const err = e as Any;
    t.equal(err.code, 'VALIDATION_ERROR');
    t.equal(err.details?.field, 'content');
    t.ok(String(err.message).includes('expected 6 cells, found 8'));
  }
  const after = await fyo.db.count('BankStatementLine');
  t.equal(after, before, 'nothing imported');
});

closeTestFyo(fyo, __filename);
