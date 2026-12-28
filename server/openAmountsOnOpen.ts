/* eslint-disable no-console */
/**
 * Issue 416: when the server opens a company, an invoice from Frappe Books that
 * shows too much or too little still open gets the balance that its entries and
 * its payments agree on (agent-tools/openAmounts.ts). After the repairs of old
 * notes and write-offs, since it reads what they wrote.
 *
 * - It reads at every opening and writes only where there is something, so a
 *   write that failed is tried again, and one that was made isn't made twice.
 * - Only the open amount changes, and the party's balance that is made from it:
 *   no entry, total or tax. Never below zero: whether more was really paid is
 *   for a person to say.
 * - First the file is copied to `backups/<file>_before-open-amounts_<time>`.
 *   Everything is written or nothing, each change with its record.
 *
 * It never stops the open: without the backup or the write, the invoices are
 * still named (agent-tools/openAmounts.ts), and the next open tries again.
 */
import type { Fyo } from 'fyo';
import { uniqueRunStamp } from 'models/auditRun';
import { Party } from 'models/baseModels/Party/Party';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  OpenAmount,
  OPEN_AMOUNTS,
  readOpenAmounts,
  rightAmount,
} from '../agent-tools/openAmounts';
import { backupBeforeRepair } from './writeOffRepairOnOpen';

/** Returns the invoices whose open amount was put right. */
export async function openAmountsOnOpen(
  fyo: Fyo,
  dbPath: string
): Promise<string[]> {
  try {
    const wrong = (await readOpenAmounts(fyo)).filter(
      (one) =>
        one.state !== 'unclear' && !rightAmount(fyo, one.owed).eq(one.shown)
    );
    if (!wrong.length) return [];
    const backupPath = backupBeforeRepair(dbPath, 'open-amounts');
    await withDbTransaction(fyo, () => write(fyo, wrong, backupPath));
    console.log(
      `[pacioli] open amounts: ${wrong.length} invoice(s) from Frappe Books ` +
        `put right; backup ${backupPath}`
    );
    return wrong.map(({ name }) => name);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn(
      `[pacioli] open amounts: not put right on opening ${dbPath} ` +
        `(${detail}); the next open tries again`
    );
    return [];
  }
}

async function write(fyo: Fyo, wrong: OpenAmount[], backupPath: string) {
  const run = `${OPEN_AMOUNTS}@${uniqueRunStamp()}`;
  let count = 0;
  const change = async (
    schemaName: string,
    name: string,
    before: Money,
    after: Money,
    note: object
  ) => {
    await fyo.db.update(schemaName, { name, outstandingAmount: after });
    // Reading what waits for an invoice (readOpenAmounts) kept it in memory
    // with the old amount, and a payment is checked against that one.
    fyo.doc.removeFromCache(schemaName, name);
    await fyo.doc
      .getNewDoc(ModelNameEnum.AuditRecord, {
        name: `${run}#${String(++count).padStart(5, '0')}`,
        run,
        source: OPEN_AMOUNTS,
        kind: 'OutstandingChanged',
        referenceType: schemaName,
        referenceName: name,
        targetType: schemaName,
        targetName: name,
        before: JSON.stringify({ outstandingAmount: before.store }),
        after: JSON.stringify({ outstandingAmount: after.store }),
        backupPath,
        note: JSON.stringify(note),
      })
      .sync();
  };

  // A balance that was off already, for another reason, isn't touched.
  const parties = new Map<Party, Money>();
  for (const name of new Set(wrong.map(({ party }) => party))) {
    const party = (await fyo.doc.getDoc(ModelNameEnum.Party, name, {
      skipDocumentCache: true,
    })) as Party;
    const stored = party.outstandingAmount ?? fyo.pesa(0);
    if ((await party.outstandingAmountNow()).eq(stored))
      parties.set(party, stored);
    else
      console.warn(
        `[pacioli] open amounts: the balance of ${name} was not what its ` +
          'documents add up to, and is left as it is'
      );
  }

  for (const one of wrong)
    await change(
      one.schemaName,
      one.name,
      one.shown,
      rightAmount(fyo, one.owed),
      // What was paid too much: the open amount doesn't say it. And the payment
      // that Frappe Books proposed an amount for: later ones aren't asked about.
      { owed: one.owed.store, last: one.last }
    );
  for (const [party, stored] of parties)
    await change(
      ModelNameEnum.Party,
      party.name!,
      stored,
      await party.outstandingAmountNow(),
      {}
    );
}
