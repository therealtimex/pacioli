#!/usr/bin/env node
/**
 * Invariant 10 (timezone): two companies built by the same scenario in
 * different process timezones must hold identical documents, dates and
 * balances. Compares the stored rows of the two `.books.db` files directly
 * (read-only), column by column, after dropping bookkeeping timestamps.
 *
 *   node tests/invariants/compare-tz.mjs --a <tzA.books.db> --b <tzB.books.db> [--ignore col,col] [--json]
 *
 * Compared tables: sales and purchase invoices with their lines and tax rows,
 * payments with their references, ledger entries, parties, items, approvals
 * (status, content hash, snapshot). Ignored columns: created, modified,
 * createdBy, modifiedBy, the approval decision/consumption instants and
 * signature (they carry wall-clock time) and the random `name` of child rows;
 * add more with --ignore. The probe's idempotency keys
 * (`verifier:probe:<time>:…`) are compared without their time part.
 * `documentUuid` is random per document: only whether it is set is compared.
 * Exit 0 = identical, 1 = differences, 2 = usage error.
 */
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';

const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : undefined;
};
if (args.includes('-h') || args.includes('--help') || !opt('a') || !opt('b')) {
  const head = fs.readFileSync(new URL(import.meta.url)).toString().split('*/')[0];
  console.error(head.replace(/^#!.*\n\/\*\*\n?/, '').replace(/^ \* ?/gm, ''));
  process.exit(args.includes('-h') || args.includes('--help') ? 0 : 2);
}
for (const k of ['a', 'b']) {
  if (!fs.existsSync(opt(k))) {
    console.error(`error: database not found: ${opt(k)}`);
    process.exit(2);
  }
}

const IGNORE = new Set([
  'created',
  'modified',
  'createdBy',
  'modifiedBy',
  'decidedAt',
  'consumedAt',
  'requestedAt',
  'signature',
  'reconciledAt',
  ...(opt('ignore') ? opt('ignore').split(',') : []),
]);
const TABLES = [
  ['SalesInvoice', 'name'],
  ['SalesInvoiceItem', 'parent, idx'],
  ['PurchaseInvoice', 'name'],
  ['PurchaseInvoiceItem', 'parent, idx'],
  ['TaxSummary', 'parentSchemaName, parent, idx'],
  ['Payment', 'name'],
  ['PaymentFor', 'parent, idx'],
  ['AccountingLedgerEntry', 'referenceType, referenceName, account, name'],
  ['Party', 'name'],
  ['Item', 'name'],
  ['AgentApproval', 'name'],
  ['JournalEntry', 'name'],
  ['JournalEntryAccount', 'parent, idx'],
  ['BankStatement', 'name'],
  ['BankStatementLine', 'name'],
];

function dump(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const out = {};
    for (const [t, order] of TABLES) {
      const exists = db.prepare(`select 1 from sqlite_master where type='table' and name=?`).get(t);
      if (!exists) {
        out[t] = null;
        continue;
      }
      const child = order.includes('idx'); // child rows: `name` is a random id
      out[t] = db.prepare(`select * from ${t} order by ${order}`).all().map((r) => {
        const o = {};
        for (const [k, v] of Object.entries(r)) {
          if (IGNORE.has(k) || (child && k === 'name')) continue;
          // a random id per document: that it has one is compared, not which
          if (k === 'documentUuid') {
            o[k] = v ? '<uuid>' : v;
            continue;
          }
          // check-invariants --probe keys carry the run's wall-clock time
          o[k] = typeof v === 'string' ? v.replace(/^verifier:probe:\d+:/, 'verifier:probe:<t>:') : v;
        }
        return o;
      });
    }
    return out;
  } finally {
    db.close();
  }
}

const A = dump(opt('a'));
const B = dump(opt('b'));
const diffs = [];
const summary = {};
for (const [t] of TABLES) {
  const a = A[t];
  const b = B[t];
  if (a === null || b === null) {
    if (a !== b) diffs.push(`${t}: table exists in only one database`);
    summary[t] = a === null && b === null ? 'absent' : 'mismatch';
    continue;
  }
  summary[t] = `${a.length} rows`;
  if (a.length !== b.length) diffs.push(`${t}: ${a.length} rows vs ${b.length}`);
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    for (const k of new Set([...Object.keys(a[i]), ...Object.keys(b[i])])) {
      if (String(a[i][k]) !== String(b[i][k])) {
        const id = a[i].name ?? `${a[i].parent}#${a[i].idx}`;
        diffs.push(`${t} ${id}.${k}: ${JSON.stringify(a[i][k])} vs ${JSON.stringify(b[i][k])}`);
      }
    }
  }
}

if (args.includes('--json')) {
  console.log(JSON.stringify({ a: opt('a'), b: opt('b'), identical: diffs.length === 0, summary, diffs }, null, 2));
} else {
  for (const [t, s] of Object.entries(summary)) console.log(`  ${t}: ${s}`);
  for (const d of diffs.slice(0, 40)) console.log(`DIFF  ${d}`);
  if (diffs.length > 40) console.log(`... ${diffs.length - 40} more`);
  console.log(`\n${diffs.length ? `FAILED: ${diffs.length} differences` : 'OK: identical'} (${opt('a')} vs ${opt('b')})`);
}
process.stdout.write('', () => process.exit(diffs.length ? 1 : 0)); // flush (async pipe on macOS)
