import { DatabaseManager } from '../database/manager';

/**
 * After the tables are brought up to date: a file from before v0.20 has no
 * such column until then, and the step always failed on it.
 */
async function execute(dm: DatabaseManager) {
  await dm.db!.knex!('Payment')
    .where({ referenceType: null, paymentType: 'Pay' })
    .update({ referenceType: 'PurchaseInvoice' });
  await dm.db!.knex!('Payment')
    .where({ referenceType: null, paymentType: 'Receive' })
    .update({ referenceType: 'SalesInvoice' });
}

export default { execute, retryFailed: true };
