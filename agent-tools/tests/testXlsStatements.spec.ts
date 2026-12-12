/**
 * Vietcombank DigiBiz statements as exported, Excel 97–2003 .xls (Spike 05 /
 * WP2.2): `yarn xlsx:csv` reads them (agent-tools/xlsx-csv.mjs), giving the
 * same cells as the same sheet saved as .xlsx, and import_bank_statement
 * (layout vcb) gets the same lines from either. The .xls fixtures are made by
 * fixtures/vcb/make-xls.py. All data is made up (shared rule 9).
 */
import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { parseCsv } from 'models/bank/csv';
import os from 'os';
import path from 'path';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { accountName, setupVnTestFyo } from './vnFixture';

const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const CONVERTER = path.join(__dirname, '..', 'xlsx-csv.mjs');
const VCB = path.join(__dirname, 'fixtures', 'vcb');
const convert = (file: string) =>
  execFileSync('node', [CONVERTER, path.join(VCB, file)], {
    encoding: 'utf8',
  });
/** Cells, with empty cells at the end of each row dropped. */
const cells = (csv: string) =>
  parseCsv(csv).map((r) => {
    const out = [...r];
    while (out.length && out[out.length - 1] === '') out.pop();
    return out;
  });

const who = { agentId: 'bank-agent', reason: 'xls statement test' };
let seq = 0;
const k = (label: string) => `xls-${label}-${++seq}`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function run(input: Record<string, unknown>): Promise<any> {
  return (
    await invokeAgentTool(fyo, 'import_bank_statement', {
      idempotencyKey: k('imp'),
      ...who,
      layout: 'vcb',
      ...input,
    })
  ).result;
}

test('xlsx:csv keeps ISO dates and distinguishes empty caches from zero', (t) => {
  const rows = cells(convert('cells-synthetic.xlsx'));
  t.deepEqual(
    rows[0],
    ['2026-08-31', '2026-09-01', '2026-09-02 18:45:06'],
    'typed dates use the same format as date-formatted numbers'
  );
  t.deepEqual(
    rows[1],
    ['', '', '', '0', '42', '', '', 'done'],
    'no invented zero or date for an empty value, cached results preserved'
  );
  t.end();
});

test('xlsx:csv reads .xls: the same cells as .xlsx and as the CSV', (t) => {
  const xls = convert('vcb-digibiz-synthetic.xls');
  t.equal(xls, convert('vcb-digibiz-synthetic.xlsx'), 'short: .xls = .xlsx');
  t.deepEqual(
    cells(xls),
    cells(fs.readFileSync(path.join(VCB, 'vcb-digibiz-synthetic.csv'), 'utf8')),
    'short (mini stream): the cells of the CSV fixture'
  );
  const long = convert('vcb-digibiz-long-synthetic.xls');
  t.equal(
    long,
    convert('vcb-digibiz-long-synthetic.xlsx'),
    'long (shared strings over CONTINUE records, RK and MULRK numbers, a date cell): .xls = .xlsx'
  );
  t.equal(
    cells(long).find((r) => /^Ngày thực hiện/.test(r[4] ?? ''))?.[5],
    '2026-09-02',
    'a date-formatted number is written as a date'
  );
  t.equal(
    cells(long).filter((r) => /^\d+$/.test(r[0] ?? '')).length,
    180,
    '180 numbered rows (NUMBER, RK and MULRK)'
  );
  t.end();
});

test('xlsx:csv keeps blank rows and transactions without row numbers', (t) => {
  t.equal(
    convert('vcb-digibiz-sparse-synthetic.xlsx'),
    convert('vcb-digibiz-synthetic.xlsx'),
    'same CSV with a self-closing blank row and implicit transaction rows'
  );
  t.end();
});

test('xlsx:csv: other files are refused with a reason', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-xls-'));
  // The same workbook marked as Excel 5.0/95 (BIFF5).
  const bytes = fs.readFileSync(path.join(VCB, 'vcb-digibiz-synthetic.xls'));
  const bof = Buffer.from([0x09, 0x08, 0x10, 0x00, 0x00, 0x06, 0x05, 0x00]);
  const at = bytes.indexOf(bof);
  t.ok(at > 0, 'the workbook BOF is found');
  bytes[at + 5] = 0x05;
  const biff5 = path.join(tmp, 'old.xls');
  fs.writeFileSync(biff5, bytes);
  const r1 = spawnSync('node', [CONVERTER, biff5], { encoding: 'utf8' });
  t.ok(
    r1.status !== 0 && /Excel 5\.0\/95 .*save it as \.xlsx/.test(r1.stderr),
    'BIFF5: refused, save as .xlsx'
  );
  const notXls = path.join(tmp, 'statement.xls');
  fs.writeFileSync(notXls, '<html><body>not a workbook</body></html>');
  const r2 = spawnSync('node', [CONVERTER, notXls], { encoding: 'utf8' });
  t.ok(
    r2.status !== 0 && /not an \.xlsx or \.xls workbook/.test(r2.stderr),
    'an HTML file named .xls: refused, saying what it is not'
  );
  const cut = path.join(tmp, 'cut.xls');
  const long = fs.readFileSync(
    path.join(VCB, 'vcb-digibiz-long-synthetic.xls')
  );
  fs.writeFileSync(cut, long.subarray(0, 20000));
  const r3 = spawnSync('node', [CONVERTER, cut], { encoding: 'utf8' });
  t.ok(
    r3.status !== 0 && /truncated or damaged/.test(r3.stderr),
    'a truncated .xls: refused as truncated or damaged'
  );
  fs.rmSync(tmp, { recursive: true, force: true });
  t.end();
});

test('import_bank_statement layout vcb: the same lines from .xls, .xlsx and CSV', async (t) => {
  const account = accountName('1121-02');
  const csv = fs.readFileSync(
    path.join(VCB, 'vcb-digibiz-synthetic.csv'),
    'utf8'
  );
  const dry = async (content: string) =>
    run({ account, content, dryRun: true });
  const fromCsv = await dry(csv);
  const fromXls = await dry(convert('vcb-digibiz-synthetic.xls'));
  const fromXlsx = await dry(convert('vcb-digibiz-synthetic.xlsx'));
  t.equal(fromCsv.linesInFile, 3);
  for (const [name, out] of [
    ['.xls', fromXls],
    ['.xlsx', fromXlsx],
  ]) {
    t.deepEqual(
      [out.lines, out.openingBalance, out.closingBalance, out.currency],
      [
        fromCsv.lines,
        fromCsv.openingBalance,
        fromCsv.closingBalance,
        fromCsv.currency,
      ],
      `${name}: the lines and balances of the CSV`
    );
  }

  const imported = await run({
    account,
    content: convert('vcb-digibiz-synthetic.xls'),
    source: 'vcb-digibiz-synthetic.xls',
  });
  t.deepEqual([imported.created, imported.duplicates], [3, 0], '.xls imports');
  const again = await run({
    account,
    content: csv,
    source: 'vcb-digibiz-synthetic.csv',
  });
  t.deepEqual(
    [again.created, again.duplicates],
    [0, 3],
    'the CSV of the same statement: duplicates, nothing new'
  );
});

test('import_bank_statement layout vcb: a long .xls statement', async (t) => {
  const account = (
    await createSubAccount(fyo, {
      parent: '1121',
      code: '1121-03',
      name: 'Ngân hàng C (VND)',
    })
  ).name;
  const out = await run({
    account,
    content: convert('vcb-digibiz-long-synthetic.xls'),
    source: 'vcb-digibiz-long-synthetic.xls',
  });
  t.deepEqual(
    [out.linesInFile, out.created, out.currency, out.accountNumber],
    [180, 180, 'VND', '0011223344557'],
    '180 lines'
  );
  const moved = (
    (await fyo.db.getAllRaw('BankStatementLine', {
      fields: ['amount'],
      filters: { account },
    })) as { amount: string }[]
  ).reduce((a, r) => a + Number(r.amount), 0);
  t.equal(
    Number(out.openingBalance) + moved,
    Number(out.closingBalance),
    'opening + lines = closing'
  );
  const again = await run({
    account,
    content: convert('vcb-digibiz-long-synthetic.xlsx'),
  });
  t.deepEqual(
    [again.created, again.duplicates],
    [0, 180],
    'the .xlsx of it: nothing new'
  );
});

closeTestFyo(fyo, __filename);
