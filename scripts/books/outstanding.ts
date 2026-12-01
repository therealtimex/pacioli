/**
 * yarn books:outstanding --db <company file> [--json]
 * yarn books:outstanding --db <company file> --fix --by <who> [--yes]
 *
 * Lists the invoices whose stored outstanding isn't what their documents
 * say (scripts/books/invoiceOutstanding.ts), read-only. With --fix it
 * re-prints that list and, only with --yes, backs the file up and corrects
 * them (one OutstandingCorrected audit record each). Running --fix on a
 * real company file is the Human's decision. The output names that
 * company's documents: keep it out of the repository (shared rule 9).
 */
import { correctOutstanding, outstandingProblems } from './invoiceOutstanding';

/* eslint-disable no-console */
const args = process.argv.slice(2);
const arg = (k: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const dbPath = arg('--db');
if (!dbPath) {
  console.error(
    'usage: yarn books:outstanding --db <file> [--json] | --fix --by <who> [--yes]'
  );
  process.exit(2);
}
const report = outstandingProblems(dbPath);
if (args.includes('--json') && !args.includes('--fix')) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.problems.length ? 1 : 0);
}
for (const p of report.problems) {
  console.log(
    `${p.schemaName} ${p.name} (${p.party}): stored ${p.stored}, expected ${
      p.expected
    } [${p.parts.join('; ')}]`
  );
}
for (const n of report.notChecked) {
  console.log(`${n.schemaName} ${n.name}: not checked, ${n.reason}`);
}
console.log(
  `${report.problems.length} invoice(s) with a wrong stored outstanding.`
);
if (!args.includes('--fix')) {
  process.exit(report.problems.length ? 1 : 0);
}
const by = arg('--by');
if (!by) {
  console.error('--fix needs --by <who runs it>.');
  process.exit(2);
}
if (!report.problems.length) {
  console.log('Nothing to correct.');
  process.exit(0);
}
if (!args.includes('--yes')) {
  console.log(
    'Nothing written. Re-run with --yes to back the file up and correct the invoices above.'
  );
  process.exit(3);
}
void correctOutstanding(dbPath, by).then((out) => {
  console.log(`Backup: ${out.backup}`);
  console.log(
    `Corrected ${out.corrected.length}; audit records: ${out.auditRecords.join(
      ', '
    )}`
  );
});
