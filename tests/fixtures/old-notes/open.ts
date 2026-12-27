/**
 * Issue 413: opens v031.books.db as v0.4.73 did, before the totals were put
 * right at the first opening (v031-opened.books.db.gz). Not part of any run:
 * only that version makes such a file, so it is copied into its checkout.
 *
 *   node -r ts-node/register -r tsconfig-paths/register open.ts <file>
 */
import { DatabaseManager } from 'backend/database/manager';
import BetterSQLite3 from 'better-sqlite3';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { registerPostingGate } from 'models/posting/gate';
import { initializeInstance } from 'setup/initialization';
import { allowAllPostingGateForTests } from 'tests/helpers';

async function main() {
  const file = process.argv[2];
  // One total changed by hand in the old program.
  const db = new BetterSQLite3(file);
  db.prepare(
    `UPDATE SalesInvoice SET grandTotal = '-90.00000000000', baseGrandTotal = '-90.00000000000'
      WHERE party = 'changed by hand' AND returnAgainst IS NOT NULL`
  ).run();
  db.close();
  const fyo = new Fyo({
    // The repair changes nothing without its backup.
    DatabaseDemux: class extends DatabaseManager {
      constructor() {
        super();
        this.backupInTests = true;
      }
    },
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  registerPostingGate(fyo, allowAllPostingGateForTests);
  await initializeInstance(file, false, '', fyo);
  const repaired = await fyo.db.getAllRaw('AuditRecord', {
    filters: { source: 'repairReturnPostings', referenceType: 'SalesInvoice' },
  });
  if (!repaired.length) throw new Error('the repair did not run');
  await fyo.close();
  const whole = new BetterSQLite3(file);
  whole.pragma('journal_mode = DELETE');
  whole.exec('VACUUM');
  whole.close();
}
void main().then(
  () => process.exit(0),
  (error) => {
    // eslint-disable-next-line no-console
    console.error(error);
    process.exit(1);
  }
);
