/**
 * yarn books:unposted --db <company file> [--json]
 *
 * Lists the documents a company file holds as submitted with no ledger rows
 * (scripts/books/submittedWithoutLedger.ts). Read-only. The output names
 * documents of that company: keep it out of the repository and notes when
 * the file is real company data (shared rule 9).
 */
import { submittedWithoutLedger } from './submittedWithoutLedger';

const args = process.argv.slice(2);
const at = args.indexOf('--db');
const dbPath = at >= 0 ? args[at + 1] : undefined;
if (!dbPath) {
  // eslint-disable-next-line no-console
  console.error('usage: yarn books:unposted --db <company file> [--json]');
  process.exit(2);
}
const found = submittedWithoutLedger(dbPath);
if (args.includes('--json')) {
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(found, null, 2));
} else {
  for (const f of found) {
    // eslint-disable-next-line no-console
    console.log(
      `${f.schemaName} ${f.name} ${f.date ?? '-'} total ${f.total ?? '-'}${
        f.zeroTotal ? ' (zero total: may post nothing)' : ''
      }`
    );
  }
  // eslint-disable-next-line no-console
  console.log(
    `${found.length} submitted document(s) without ledger rows (${
      found.filter((f) => !f.zeroTotal).length
    } with a total).`
  );
}
process.exit(found.some((f) => !f.zeroTotal) ? 1 : 0);
