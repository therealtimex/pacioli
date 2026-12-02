/**
 * Pacioli (#21, lead core2-task r41): the read-only report of items sharing
 * a barcode, in either spelling. An old file's case is made as the old code
 * allowed it (written straight to the file: the core now refuses it). The
 * report names each pair by key, leaves a unique barcode out, and never
 * writes the file; the second item of a pair can't be saved again until one
 * barcode changes, and then it can. Synthetic test company (rule 9).
 */
import BetterSQLite3 from 'better-sqlite3';
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';
import { ModelNameEnum } from 'models/types';
import os from 'os';
import path from 'path';
import { initializeInstance } from 'setup/initialization';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { duplicateBarcodes } from '../duplicateBarcodes';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const ROOT = path.join(__dirname, '..', '..', '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-barcodes-'));
const file = path.join(dir, 'barcodes.books.db');
const sha = () =>
  createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const ITEMS: [string, string | null][] = [
  ['Hàng UPC', '036000291452'],
  ['Hàng EAN cùng mã', '8934567890123'],
  ['Hàng riêng', '8930000000017'],
  ['Hàng không mã', null],
  // Saved with codes of their own, then given their twin's as an old file
  // could have them (below).
  ['Hàng EAN của UPC', '8930000000024'],
  ['Hàng EAN trùng', '8930000000031'],
];

test('a company file whose items share barcodes, as an old file can', async () => {
  const fyo = getTestFyo();
  await setupInstance(file, getTestSetupWizardOptions(), fyo);
  const leaf = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { isGroup: false, ...filters },
        limit: 1,
      })) as Any[]
    )[0].name as string;
  const income = await leaf({ rootType: 'Income' });
  const expense = await leaf({ rootType: 'Expense' });
  for (const [name, barcode] of ITEMS) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        for: 'Both',
        incomeAccount: income,
        expenseAccount: expense,
        rate: fyo.pesa(1000),
        ...(barcode ? { barcode } : {}),
      })
      .sync();
  }
  // verifier-2 r65 note 1 (lead r57): one item whose own barcode and item
  // code are one code in two spellings. The model allows it; the report
  // counts distinct items, so it isn't listed.
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Hàng hai cách viết',
      for: 'Both',
      incomeAccount: income,
      expenseAccount: expense,
      rate: fyo.pesa(1000),
      barcode: '0099887766554',
      itemCode: '099887766554',
    })
    .sync();
  await fyo.close();
  const db = new BetterSQLite3(file);
  const set = db.prepare(`update "Item" set barcode = ? where name = ?`);
  set.run('0036000291452', 'Hàng EAN của UPC');
  set.run('8934567890123', 'Hàng EAN trùng');
  // lead r51: an item code that is another item's barcode.
  db.prepare(`update "Item" set itemCode = ? where name = ?`).run(
    '8930000000017',
    'Hàng không mã'
  );
  db.close();
});

test('the report names each shared barcode by key, and writes nothing', (t) => {
  const before = sha();
  t.deepEqual(
    duplicateBarcodes(file),
    [
      {
        key: '00036000291452',
        items: [
          {
            name: 'Hàng EAN của UPC',
            column: 'barcode',
            code: '0036000291452',
          },
          { name: 'Hàng UPC', column: 'barcode', code: '036000291452' },
        ],
      },
      {
        key: '08930000000017',
        items: [
          { name: 'Hàng riêng', column: 'barcode', code: '8930000000017' },
          { name: 'Hàng không mã', column: 'itemCode', code: '8930000000017' },
        ],
      },
      {
        key: '08934567890123',
        items: [
          {
            name: 'Hàng EAN cùng mã',
            column: 'barcode',
            code: '8934567890123',
          },
          { name: 'Hàng EAN trùng', column: 'barcode', code: '8934567890123' },
        ],
      },
    ],
    "by key (a GTIN as 14 digits): the UPC-A and its EAN-13; a barcode that is another item's item code (lead r51); the same EAN-13 twice; not the unique ones"
  );
  t.notOk(
    duplicateBarcodes(file).some((d) => d.key === '00099887766554'),
    "one item's own barcode and item code, one code in two spellings: not listed (distinct items, verifier-2 r65)"
  );
  t.equal(sha(), before, 'the file is byte for byte unchanged');
  t.end();
});

test('yarn books:duplicate-barcodes: the pairs, what to do, exit 1', (t) => {
  const before = sha();
  const run = spawnSync(
    path.join(ROOT, 'scripts', 'runner.sh'),
    [path.join(ROOT, 'scripts', 'books', 'barcodes.ts'), '--db', file],
    { cwd: ROOT, encoding: 'utf8', timeout: 120_000 }
  );
  t.equal(run.status, 1, 'exit 1: there are some');
  t.deepEqual(
    run.stdout.trim().split('\n'),
    [
      '00036000291452: "Hàng EAN của UPC" (barcode 0036000291452), "Hàng UPC" (barcode 036000291452)',
      '08930000000017: "Hàng riêng" (barcode 8930000000017), "Hàng không mã" (item code 8930000000017)',
      '08934567890123: "Hàng EAN cùng mã" (barcode 8934567890123), "Hàng EAN trùng" (barcode 8934567890123)',
      '3 code(s) shared by more than one item: change all but one of each, then save the item again.',
    ],
    'its lines'
  );
  const usage = spawnSync(
    path.join(ROOT, 'scripts', 'runner.sh'),
    [path.join(ROOT, 'scripts', 'books', 'barcodes.ts')],
    { cwd: ROOT, encoding: 'utf8', timeout: 120_000 }
  );
  t.equal(usage.status, 2, 'no --db: usage, exit 2');
  t.equal(sha(), before, 'the file is unchanged');
  t.end();
});

test("the remedy: the item can't be saved until one barcode changes; then it can", async (t) => {
  const fyo = getTestFyo();
  await initializeInstance(file, false, '', fyo);
  const doc = await fyo.doc.getDoc(ModelNameEnum.Item, 'Hàng EAN trùng', {
    skipDocumentCache: true,
  });
  let refused = '';
  try {
    await doc.setAndSync({ description: 'saved again' });
  } catch (e) {
    refused = (e as Error).message;
  }
  t.equal(
    refused,
    "Barcode 8934567890123 is item Hàng EAN cùng mã's barcode.",
    'refused, naming the other item'
  );
  const fresh = await fyo.doc.getDoc(ModelNameEnum.Item, 'Hàng EAN trùng', {
    skipDocumentCache: true,
  });
  await fresh.setAndSync({
    barcode: '8930000000048',
    description: 'saved again',
  });
  const back = (
    (await fyo.db.getAllRaw(ModelNameEnum.Item, {
      fields: ['barcode', 'description'],
      filters: { name: 'Hàng EAN trùng' },
    })) as Any[]
  )[0];
  t.deepEqual(
    [back.barcode, back.description],
    ['8930000000048', 'saved again'],
    'its barcode changed: saved'
  );
  await fyo.close();
  t.deepEqual(
    duplicateBarcodes(file).map((d) => d.key),
    ['00036000291452', '08930000000017'],
    'the report: the other two left'
  );
});

test('a file without items: nothing', (t) => {
  const empty = path.join(dir, 'empty.db');
  new BetterSQLite3(empty).close();
  t.deepEqual(duplicateBarcodes(empty), [], 'no Item table: empty');
  t.end();
});

test('cleanup', (t) => {
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
