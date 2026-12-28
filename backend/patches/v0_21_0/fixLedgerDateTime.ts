import type { Knex } from 'knex';
import { calendarDateToLedgerDate, storedCalendarDate } from 'utils/dates';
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
export type Entry = Dated & {
  created: string | null;
  referenceType: string | null;
  referenceName: string | null;
  reverts: string | null;
};

const asStored = (date: string | null | undefined) => {
  const time = new Date(date ?? NaN);
  return isNaN(time.getTime()) ? null : time.toISOString();
};

/** The day of each ledger row's document, as this step writes it. */
export async function documentDays(knex: Knex) {
  const days = new Map<string, string>();
  for (const table of SOURCE_TABLES) {
    if (!(await knex.schema.hasTable(table))) continue;
    const rows = (await knex(table).select('name', 'date')) as Dated[];
    for (const { name, date } of rows) {
      const day = storedCalendarDate(date);
      if (day) days.set(`${table} ${name}`, calendarDateToLedgerDate(day));
    }
  }
  return ({ referenceType, referenceName }: Entry) =>
    days.get(`${referenceType ?? ''} ${referenceName ?? ''}`);
}

/**
 * Each ledger row gets the date of its document, but for a row that reverses
 * one of a cancelled document: it keeps the day of the cancellation, as in
 * files from later versions. v0.4 didn't tell the two apart, and dated both on
 * the document's day.
 *
 * Frappe Books gave the reversals the document's day too. It also asked every
 * table here, also those that a file doesn't have (`StockTransfer` never was
 * one), and waited for none of it: the error ended Pacioli in the middle of the
 * file's update. A file from v0.16 or older never opened, one from v0.17 to
 * v0.21.0 only at the second start.
 */
async function execute(dm: DatabaseManager) {
  const knex = dm.db!.knex!;
  const dayOf = await documentDays(knex);
  const entries = (await knex('AccountingLedgerEntry')) as Entry[];
  for (const entry of entries) {
    const day = (entry.reverts && asStored(entry.date)) || dayOf(entry);
    if (!day || day === entry.date) continue;
    await knex('AccountingLedgerEntry')
      .where({ name: entry.name })
      .update({ date: day });
  }
}

export default { execute, beforeMigrate: true };
