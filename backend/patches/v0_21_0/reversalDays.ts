import { DatabaseManager } from '../../database/manager';
import { documentDays, Entry } from './fixLedgerDateTime';

/**
 * An update by Pacioli v0.4.75 or older that was cut off had already given the
 * rows that reverse a cancelled document the document's day
 * (fixLedgerDateTime.ts). They get the day of the cancellation back: such a row
 * was made at that moment, so its `created` still says when.
 *
 * Only for a file that no later version opened to the end (its version in
 * patches/index.ts). One that Frappe Books v0.21.1 or newer updated, or that is
 * in use in Pacioli, stays as its owner knows it.
 */
async function execute(dm: DatabaseManager) {
  const knex = dm.db!.knex!;
  const dayOf = await documentDays(knex);
  const entries = (await knex('AccountingLedgerEntry').whereNotNull(
    'reverts'
  )) as Entry[];
  for (const entry of entries) {
    const { name, date, created } = entry;
    const made = new Date(created ?? NaN);
    if (isNaN(made.getTime()) || date !== dayOf(entry)) continue;
    // Cancelled on the document's own day: there is nothing to give back.
    if (made.toISOString().slice(0, 10) === date.slice(0, 10)) continue;
    await knex('AccountingLedgerEntry')
      .where({ name })
      .update({ date: made.toISOString() });
  }
}

export default { execute };
