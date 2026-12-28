import { DatabaseManager } from '../../database/manager';

const SOURCE_TABLES = [
  'PurchaseInvoice',
  'SalesInvoice',
  'JournalEntry',
  'Payment',
  'StockMovement',
  'StockTransfer',
];

type Dated = { name: string; date: string | null };
type Entry = Dated & {
  referenceType: string | null;
  referenceName: string | null;
};

/**
 * Each ledger row gets the date of its document.
 *
 * Frappe Books asked every table here, also those that a file doesn't have
 * (`StockTransfer` never was one), and waited for none of it: the error ended
 * Pacioli in the middle of the file's update. A file from v0.16 or older never
 * opened, one from v0.17 to v0.21.0 only at the second start.
 */
async function execute(dm: DatabaseManager) {
  const knex = dm.db!.knex!;
  const dates = new Map<string, string>();
  for (const table of SOURCE_TABLES) {
    if (!(await knex.schema.hasTable(table))) continue;
    const rows = (await knex(table).select('name', 'date')) as Dated[];
    for (const { name, date } of rows)
      if (date) dates.set(`${table} ${name}`, date);
  }

  const entries = (await knex('AccountingLedgerEntry').select(
    'name',
    'date',
    'referenceType',
    'referenceName'
  )) as Entry[];
  for (const { name, date, referenceType, referenceName } of entries) {
    const document = `${referenceType ?? ''} ${referenceName ?? ''}`;
    const time = new Date(dates.get(document) ?? NaN);
    if (isNaN(time.getTime()) || time.toISOString() === date) continue;
    await knex('AccountingLedgerEntry')
      .where({ name })
      .update({ date: time.toISOString() });
  }
}

export default { execute, beforeMigrate: true };
