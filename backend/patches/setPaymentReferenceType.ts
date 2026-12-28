import { DatabaseManager } from '../database/manager';

type Reference = { parent: string; referenceType: string | null };

/**
 * Whether a payment is for sales or purchases, as its own rows say, where all
 * of them say the same. It runs on files in use too, where it failed before:
 * a payment without such a row stays as it is, since the direction of its tax
 * transfer is read from this field (Payment.ts).
 *
 * After the tables are brought up to date: a file from before v0.20 has no
 * such column until then, and the step always failed on it.
 */
async function execute(dm: DatabaseManager) {
  const knex = dm.db!.knex!;
  const types = new Map<string, Set<string | null>>();
  const rows = (await knex('PaymentFor').select(
    'parent',
    'referenceType'
  )) as Reference[];
  for (const { parent, referenceType } of rows)
    types.set(parent, (types.get(parent) ?? new Set()).add(referenceType));

  for (const [name, [referenceType, other]] of types) {
    if (!referenceType || other !== undefined) continue;
    await knex('Payment')
      .where({ name, referenceType: null })
      .update({ referenceType });
  }
}

export default { execute, retryFailed: true };
