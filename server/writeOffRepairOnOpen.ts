/* eslint-disable no-console */
/**
 * Pacioli (Spike 05 / WP1.2): when the server opens a company file, payments
 * whose write-off was posted the upstream way are repaired
 * (models/posting/writeOffRepair.ts), after a backup of the file.
 *
 * - Nothing to repair (also on a second open): nothing is written, and no
 *   backup is made.
 * - Otherwise the file is copied first to
 *   `backups/<file>_before-writeoff-repair_<open time>.books.db` (never
 *   overwritten), then repaired through `runLedgerMigration`, with an
 *   AuditRecord per changed row that names the copy.
 * - If the backup cannot be made, or the books would not balance after the
 *   repair, the server does not open the file, and the file is unchanged.
 *
 * The copy is a plain file copy: the server holds the only connection, uses
 * SQLite's rollback journal, and has no transaction open at this point. A
 * non-empty `-wal` file next to the company refuses the backup.
 */
import fs from 'fs';
import path from 'path';
import type { Fyo } from 'fyo';
import { backupBaseName, backupStamp } from 'backend/database/backup';
import {
  planWriteOffRepair,
  repairWriteOffPostings,
  WriteOffRepairResult,
} from 'models/posting/writeOffRepair';

export async function repairWriteOffsOnOpen(
  fyo: Fyo,
  dbPath: string
): Promise<WriteOffRepairResult | null> {
  const plan = await planWriteOffRepair(fyo);
  for (const p of plan.notRepaired) {
    console.warn(
      `[pacioli] write-off repair: Payment ${p.name} not repaired: ${p.reason}`
    );
  }

  if (!plan.changes.length) {
    return null;
  }

  const backupPath = backupBeforeRepair(dbPath);
  const result = await repairWriteOffPostings(fyo, {
    by: 'pacioli-server',
    reason:
      'Spike 05 WP1.2: write-offs posted the upstream way (party account ' +
      'instead of the cash account)',
    backupPath,
  });
  console.log(
    `[pacioli] write-off repair: ${result.repaired.length} payment(s) ` +
      `repaired (${result.changes.length} ledger rows), run ${String(
        result.run
      )}; backup ${backupPath}`
  );
  return result;
}

export function backupBeforeRepair(
  dbPath: string,
  what = 'writeoff-repair'
): string {
  if (!dbPath || dbPath === ':memory:') {
    throw new Error(
      'the file has rows to repair, but an in-memory company cannot be backed up'
    );
  }

  // The copy assumes SQLite's rollback journal. A write-ahead log would hold
  // changes the copy misses (core-verify s05 r1 note).
  const wal = `${dbPath}-wal`;
  if (fs.existsSync(wal) && fs.statSync(wal).size > 0) {
    throw new Error(
      `${wal} exists: the file is in WAL mode, and a plain copy would miss ` +
        `changes; checkpoint it before opening`
    );
  }

  const folder = path.join(path.dirname(dbPath), 'backups');
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const target = path.join(
    folder,
    `${backupBaseName(dbPath)}_before-${what}_${backupStamp(
      new Date().toISOString()
    )}.books.db`
  );
  fs.copyFileSync(dbPath, target, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(target, 0o600); // owner only, like the company file
  if (!(fs.statSync(target).size > 0)) {
    throw new Error(`the backup ${target} is empty`);
  }

  return target;
}
