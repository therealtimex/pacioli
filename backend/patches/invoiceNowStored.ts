/** Refs #120. Add UUIDs without reconstructing historical legal identities. */
import { randomUUID } from 'crypto';
import type { DatabaseManager } from '../database/manager';
async function execute(dm: DatabaseManager): Promise<void> {
  const knex = dm.db?.knex;
  if (!knex) throw new Error('InvoiceNow migration requires an open database.');
  await knex.transaction(async (trx) => {
    for (const table of ['SalesInvoice', 'PurchaseInvoice']) {
      const rows = await trx<{
        name: string;
        documentUuid: string | null;
        submitted: number;
      }>(table)
        .select('name', 'documentUuid')
        .where({ submitted: 1 });
      for (const row of rows) {
        if (!row.documentUuid)
          await trx(table)
            .where({ name: row.name })
            .update({ documentUuid: randomUUID() });
      }
    }
    await trx('UOM')
      .where({ name: 'Unit' })
      .where((q) => {
        q.whereNull('uneceCode').orWhere('uneceCode', '');
      })
      .update({ uneceCode: 'C62' });
  });
}
export default { execute, refuseOpenOnFailure: true };
