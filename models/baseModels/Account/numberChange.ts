/**
 * Issue 419: an account's number decides which lists, returns and statements
 * have it, those of filed periods too. So `Account` refuses another number
 * once rows are posted, but for the owner's own act, which says so here.
 */
import type { Doc } from 'fyo/model/doc';
import { inDbTransaction } from 'models/dbTransaction';

/** The one number that an account may get now, while the act writes it. */
const given = new WeakMap<Doc, { number: string | null }>();

/**
 * Writes `account` with `number` (null: taken back). Only this document, this
 * number and this write, and only in the act's transaction.
 */
export async function syncWithNumber(
  account: Doc,
  number: string | null
): Promise<void> {
  if (!inDbTransaction(account.fyo))
    throw new Error('syncWithNumber: no transaction is open');
  given.set(account, { number });
  try {
    await account.set('accountNumber', number);
    await account.sync();
  } finally {
    given.delete(account);
  }
}

export const mayGetNumber = (account: Doc, number: string | null): boolean => {
  const its = given.get(account);
  return !!its && its.number === number;
};
