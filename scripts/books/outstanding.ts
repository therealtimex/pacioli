/**
 * yarn books:outstanding --db <company file> [--json]
 * yarn books:outstanding --db <company file> --fix --by <who> [--yes]
 *
 * Lists the invoices whose stored outstanding isn't what their documents
 * say (scripts/books/invoiceOutstanding.ts), and those with a credit note
 * that charges the customer (issue 210), read-only. With --fix it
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
const wrong = report.problems.length + report.charging.length;
if (args.includes('--json') && !args.includes('--fix')) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(wrong ? 1 : 0);
}
for (const p of report.problems) {
  console.log(
    `${p.schemaName} ${p.name} (${p.party}): stored ${p.stored}, expected ${
      p.expected
    } [${p.parts.join('; ')}]`
  );
}
for (const n of report.charging) {
  console.log(
    `${n.schemaName} ${n.name}: its return ${n.note} has a total of ${n.by} the wrong way round, so the ledger and what is open on the two differ. Cancel ${n.note}, then return its goods together with others of ${n.name}. --fix leaves them as they are.`
  );
}
for (const n of report.notChecked) {
  console.log(`${n.schemaName} ${n.name}: not checked, ${n.reason}`);
}
console.log(
  `${report.problems.length} invoice(s) with a wrong stored outstanding.`
);
if (!args.includes('--fix')) {
  process.exit(wrong ? 1 : 0);
}
const by = arg('--by');
if (!by) {
  console.error('--fix needs --by <who runs it>.');
  process.exit(2);
}
if (!report.problems.length) {
  console.log('Nothing to correct.');
  process.exit(wrong ? 1 : 0);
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
  // Issue 210: those are still wrong.
  if (report.charging.length) process.exitCode = 1;
});
