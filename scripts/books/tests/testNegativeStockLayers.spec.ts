/**
 * Pacioli (#63, lead core2-task r47): `yarn books:negative-stock-layers`
 * counts (and with `--list` names) the items and locations whose stock the
 * valuation replay leaves valued below zero. Read-only: the file is
 * byte-identical afterwards. Exit 1 when there are any, 0 when none, 2 on
 * usage.
 *
 * A synthetic US company file on disk: sound as posted (nothing found);
 * then one shipment's stored stock value edited as a damaged file could
 * hold it (found, with its units and value). All names and figures are
 * made up (shared rule 9).
 */
import BetterSQLite3 from 'better-sqlite3';
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { negativeStockLayersIn } from '../negativeStockLayers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const ROOT = path.join(__dirname, '..', '..', '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-neg-layers-'));
const file = path.join(dir, 'layers.books.db');
const sha = () =>
  createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const day = (d: string) => new Date(`2026-${d}T00:00:00`);
const cli = (...args: string[]) =>
  spawnSync(
    path.join(ROOT, 'scripts', 'runner.sh'),
    [path.join(ROOT, 'scripts', 'books', 'negativeLayers.ts'), ...args],
    { cwd: ROOT, encoding: 'utf8', timeout: 120_000 }
  );
let shipment = '';

test('a company file with stock: two items, a receipt each, a shipment', async () => {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Layers Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(file, options, fyo);
  await fyo.doc
    .getNewDoc('Party', { name: 'NL Supplier', role: 'Supplier' })
    .sync();
  await fyo.doc
    .getNewDoc('Party', { name: 'NL Customer', role: 'Customer' })
    .sync();
  for (const name of ['NL Gear', 'NL Fine']) {
    await fyo.doc
      .getNewDoc('Item', { name, rate: 1, for: 'Both', trackItem: true })
      .sync();
  }
  const post = async (schemaName: string, values: Any, items: Any[]) => {
    const doc = fyo.doc.getNewDoc(schemaName, values);
    for (const i of items) await doc.append('items', i);
    await doc.sync();
    await doc.submit();
    return doc.name as string;
  };
  for (const [item, q, rate] of [
    ['NL Gear', 2, 1],
    ['NL Fine', 3, 5],
  ] as const) {
    await post(
      'PurchaseReceipt',
      { party: 'NL Supplier', date: day('02-01') },
      [{ item, location: 'Stores', quantity: q, rate: fyo.pesa(rate) }]
    );
  }
  shipment = await post(
    'Shipment',
    { party: 'NL Customer', date: day('04-01') },
    [{ item: 'NL Gear', location: 'Stores', quantity: 1, rate: fyo.pesa(9) }]
  );
  await fyo.close();
});

test('as posted: nothing found; exit 0; the file unchanged', (t) => {
  const before = sha();
  t.deepEqual(negativeStockLayersIn(file), [], 'none');
  const run = cli('--db', file);
  t.equal(run.status, 0, 'exit 0');
  t.equal(
    run.stdout.trim(),
    '0 item and location(s) with stock valued below zero.',
    'its line'
  );
  t.equal(sha(), before, 'byte-identical');
  t.end();
});

test('a stored value damaged: found with its units and value; counts by default, names with --list; exit 1', (t) => {
  // As a file posted before #63 could hold it: the shipment's stored value
  // says it took more than its units held, leaving the last unit at −48.
  const db = new BetterSQLite3(file);
  db.prepare(
    `update "StockLedgerEntry" set value = -50 where referenceName = ?`
  ).run(shipment);
  db.close();
  const before = sha();
  const found = negativeStockLayersIn(file);
  t.deepEqual(
    found.map((f) => [
      f.item,
      f.location,
      f.batch,
      f.quantity,
      Number(f.value),
    ]),
    [['NL Gear', 'Stores', '', 1, -48]],
    'NL Gear at Stores: 1 unit at −48; NL Fine not listed'
  );
  const counts = cli('--db', file);
  t.equal(counts.status, 1, 'exit 1');
  t.equal(
    counts.stdout.trim(),
    '1 item and location(s) with stock valued below zero: goods go out from there at a cost of 0 until new ones make up for it; tell the accountant.',
    'by default, the count only'
  );
  const list = cli('--db', file, '--list');
  t.deepEqual(
    list.stdout.trim().split('\n')[0],
    'NL Gear at Stores: 1 unit(s) valued -48.00000000000',
    'with --list, the names'
  );
  const json = JSON.parse(cli('--db', file, '--json').stdout) as Any[];
  t.equal(json.length, 1, '--json: one row');
  t.equal(cli().status, 2, 'no --db: usage, exit 2');
  t.equal(sha(), before, 'byte-identical');
  t.end();
});

test('a file without a stock ledger: nothing', (t) => {
  const empty = path.join(dir, 'empty.db');
  new BetterSQLite3(empty).close();
  t.deepEqual(negativeStockLayersIn(empty), [], 'empty');
  t.end();
});

test('cleanup', (t) => {
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
