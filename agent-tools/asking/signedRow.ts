/**
 * Issue 310: whom the owner approved to be asked, and the limits, are rows
 * signed with the owner's key, as sign-ins are (signInRow.ts). Unlike an old
 * cashier's sign-in, nothing here is from before the signatures: a row that
 * today's key didn't sign as it is now never counts.
 */
import type { Fyo } from 'fyo';
import { DocValueMap } from 'fyo/core/types';
import { ownerKey } from '../signInSignature';
import { rowSignature, sameSignature } from '../signInRow';

export type Row = Record<string, unknown>;
export type Signing = 'signed' | 'earlierKey' | 'changed';

export interface SignedTable {
  table: string;
  /** What kind of row it is, so that no signature fits another kind. */
  v: string;
  /** All of its columns but `signature`. */
  fields: readonly string[];
}

export const PEOPLE: SignedTable = {
  table: 'AskContact',
  v: 'ask-contact-1',
  fields: [
    'name',
    'party',
    'partyCreated',
    'bankAccounts',
    'personName',
    'channel',
    'address',
    'addressEnd',
    'addressMark',
    'language',
    'state',
    'replaces',
    'enteredAt',
    'approvedAt',
    'approvedBy',
    'removedAt',
    'removedBy',
    'keyId',
  ],
};
export const LIMITS: SignedTable = {
  table: 'AskLimits',
  v: 'ask-limits-1',
  fields: [
    'name',
    'asking',
    'perDay',
    'perPerson',
    'fromTime',
    'toTime',
    'weekdays',
    'daysOff',
    'acts',
    'numbersFrom',
    'repliesFrom',
    'changedAt',
    'changedBy',
    'keyId',
  ],
};

export const rowsOf = async (fyo: Fyo, of: SignedTable, name?: string) =>
  (await fyo.db.getAllRaw(of.table, {
    fields: [...of.fields, 'signature'],
    ...(name ? { filters: { name } } : {}),
    orderBy: 'name',
    order: 'asc',
  })) as Row[];

export function signingOf(fyo: Fyo, of: SignedTable, row: Row): Signing {
  const key = ownerKey(fyo);
  if (
    key &&
    sameSignature(rowSignature(key.token, of.v, of.fields, row), row.signature)
  )
    return 'signed';
  // Whoever changes a row can write another key's id into it too: neither
  // counts, this only says what the owner is told.
  return row.keyId && row.keyId !== key?.id ? 'earlierKey' : 'changed';
}

/** Writes the values and signs the row as it is stored then. */
export async function writeSigned(
  fyo: Fyo,
  of: SignedTable,
  name: string,
  values: DocValueMap
): Promise<void> {
  const key = ownerKey(fyo);
  // The owner's key has just opened the route, so there is one.
  if (!key) throw new Error('No approver key is set: nothing can be signed');
  const doc = (await fyo.db.exists(of.table, name))
    ? await fyo.doc.getDoc(of.table, name, { skipDocumentCache: true })
    : fyo.doc.getNewDoc(of.table, { name }, false);
  await doc.setMultiple({ ...values, keyId: key.id });
  await doc.sync();
  const [row] = await rowsOf(fyo, of, name);
  await doc.setMultiple({
    signature: rowSignature(key.token, of.v, of.fields, row),
  });
  await doc.sync();
}
