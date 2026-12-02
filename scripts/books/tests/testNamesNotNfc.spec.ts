/**
 * Lead agent-task r77: the read-only report of record names not in NFC
 * (books:non-nfc). A company file with names stored decomposed, as before
 * NFC at the tools' boundary (written through the models, which keep text
 * as given): the report names them, marks one whose composed form is also
 * stored, leaves composed names and child tables out, and never writes the
 * file. The CLI counts, lists escaped, and exits 1. Synthetic test company
 * (rule 9).
 */
import BetterSQLite3 from 'better-sqlite3';
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';
import { ModelNameEnum } from 'models/types';
import os from 'os';
import path from 'path';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { countsOf, namesNotNfc } from '../namesNotNfc';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-non-nfc-'));
const file = path.join(dir, 'non-nfc.books.db');
const sha = () =>
  createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// Synthetic names, each typed both ways.
const COFFEE = 'Cà phê Thử';
const SUPPLIER = 'Công ty Mẫu Đặt';
const nfd = (s: string) => s.normalize('NFD');
const ITEM_CODE = 'MÃ-01';
const BARCODE = 'Ố-0001';

test('a company file: names stored composed and decomposed', async (t) => {
  const fyo = getTestFyo();
  await setupInstance(file, getTestSetupWizardOptions(), fyo);
  const item = (name: string) =>
    fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        rate: fyo.pesa(10),
        itemType: 'Service',
      })
      .sync();
  await item(COFFEE); // composed
  await item(nfd(COFFEE)); // the same name decomposed: two records
  await item(nfd('Trà Đá')); // decomposed only
  // NFC, though not NFKC (① is a compatibility character): not reported.
  await item('Bút ①');
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: nfd(SUPPLIER), role: 'Supplier' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Khách Lẻ', role: 'Customer' })
    .sync();
  t.notEqual(
    nfd(COFFEE),
    COFFEE,
    'the decomposed form differs from the composed'
  );
  await fyo.close();

  // verifier-2 r80 note 1, lead r84: the name-like columns too (Party's
  // taxId is regional, not in this company). The core
  // takes only 8/12/13/14-digit barcodes now, so a decomposed one is what an
  // older file holds: written as one would hold it, with SQLite directly.
  const db = new BetterSQLite3(file);
  db.prepare(`update Item set itemCode = ?, barcode = ? where name = ?`).run(
    nfd(ITEM_CODE),
    nfd(BARCODE),
    'Bút ①'
  );
  db.close();
});

test('the report: decomposed names only, one marked as colliding, the file unchanged', (t) => {
  const before = sha();
  const found = namesNotNfc(file);
  t.deepEqual(
    found
      .map((f) => [f.table, f.column, f.value.normalize('NFC'), f.collides])
      .sort(),
    [
      ['Item', 'name', COFFEE, true],
      ['Item', 'name', 'Trà Đá', false],
      ['Item', 'itemCode', ITEM_CODE, false],
      ['Item', 'barcode', BARCODE, false],
      ['Party', 'name', SUPPLIER, false],
    ].sort(),
    'the decomposed names and name-like values (itemCode, barcode); the coffee also stored composed'
  );
  t.ok(
    found.every((f) => f.value !== f.value.normalize('NFC')),
    'each value as stored (decomposed), not composed'
  );
  t.deepEqual(
    countsOf(found).map((c) => [c.table, c.column, c.count, c.collides]),
    [
      ['Item', 'name', 2, 1],
      ['Item', 'itemCode', 1, 0],
      ['Item', 'barcode', 1, 0],
      ['Party', 'name', 1, 0],
    ],
    'counts per table and column'
  );
  t.equal(sha(), before, 'the file is byte for byte unchanged');
  t.end();
});

test('the CLI: counts by default, escaped names with --list, exit 1', (t) => {
  const run = (...extra: string[]) => {
    try {
      return {
        // As scripts/runner.sh runs it (that script is zsh; not every test
        // host has zsh), under this Node.
        out: execFileSync(
          process.execPath,
          [
            '--require',
            'ts-node/register',
            '--require',
            'tsconfig-paths/register',
            path.join('scripts', 'books', 'nonNfc.ts'),
            '--db',
            file,
            ...extra,
          ],
          {
            encoding: 'utf8',
            env: {
              ...process.env,
              TS_NODE_COMPILER_OPTIONS: '{"module":"commonjs"}',
            },
          }
        ),
        code: 0,
      };
    } catch (e) {
      const err = e as { stdout?: string; status?: number };
      return { out: String(err.stdout ?? ''), code: err.status ?? -1 };
    }
  };
  const counts = run();
  t.deepEqual(
    [
      counts.code,
      counts.out.includes(
        'Item.name: 2 not NFC, 1 whose NFC form is stored too'
      ),
    ],
    [1, true],
    `counts, exit 1 (${counts.out.trim().split('\n').at(-1)})`
  );
  t.notOk(
    counts.out.normalize('NFC').includes('Trà'),
    'no name without --list'
  );
  const listed = run('--list');
  t.ok(
    listed.out.includes('\\u0300') &&
      listed.out.normalize('NFC').includes('Trà Đá'),
    'names listed, with their combining marks escaped beside them'
  );
  t.end();
});

test('cleanup', (t) => {
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
