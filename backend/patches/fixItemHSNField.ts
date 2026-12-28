import { DatabaseManager } from '../database/manager';

async function execute(dm: DatabaseManager) {
  const knex = dm.db!.knex!;
  // Text already, as in each new file: the table isn't made anew for nothing.
  // In a file just brought over from v0.4 that failed on its links.
  const { type } = (await knex('Item').columnInfo('hsnCode')) as unknown as {
    type?: string;
  };
  if (!type || /^text$/i.test(type)) return;

  await knex.schema.alterTable('Item', (table) => {
    table.text('hsnCode').alter();
  });
}

export default { execute, beforeMigrate: true };
