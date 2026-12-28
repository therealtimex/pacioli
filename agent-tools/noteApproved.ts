/**
 * Issue 379: a debit note waits for its goods, and others of the same receipt
 * went back with no bill for them: are they the same? The note's approval asks
 * it, and so does Month end, until the note's goods go back. Whoever approved
 * the note when those others had gone back already can have checked it. Only a
 * person: a Delegate can't know which goods left.
 */
import type { Fyo } from 'fyo';
import type { Back } from 'models/inventory/waitingNotes';
import { ModelNameEnum } from 'models/types';
import { postingApproval } from './allocationMonth';
import { credentialNameOf } from './personCredential';

export interface NoteApproved {
  /** As the approval's page names them. */
  person: string;
  decidedAt: string;
}

/**
 * When goods returns were posted: the first of their stock entries. By the
 * computer's clock, as `decidedAt`: when it was put back between the two, or
 * they were made on two computers, this can be off. One that can't be read
 * counts as not known.
 */
async function postedAt(fyo: Fyo, names: string[]) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['referenceName', 'created'],
    filters: {
      referenceType: ModelNameEnum.PurchaseReceipt,
      referenceName: ['in', names],
    },
  })) as { referenceName: string; created: string }[];
  const at = new Map<string, number>();
  for (const { referenceName: name, created } of rows)
    at.set(name, Math.min(at.get(name) ?? Infinity, Date.parse(created)));
  return at;
}

/** `others`, each with who approved `note` after it had gone back, if so. */
export async function withNoteApproved(
  fyo: Fyo,
  note: string,
  others: Back[]
): Promise<(Back & { approved?: NoteApproved })[]> {
  // At the note's price nothing is asked that somebody could have answered.
  const asked = others.filter((x) => !x.isSame);
  if (!asked.length) return others;
  const schemaName = ModelNameEnum.PurchaseInvoice;
  const by = await postingApproval(fyo, { schemaName, name: note });
  if (by?.approverKind !== 'human' || !by.decidedAt) return others;
  const person =
    (await credentialNameOf(fyo, by.approverCredential)) ?? by.approverId;
  if (!person) return others;
  const { decidedAt } = by;
  const until = Date.parse(decidedAt);
  const at = await postedAt(
    fyo,
    asked.map((x) => x.name)
  );
  return others.map((x) =>
    !x.isSame && (at.get(x.name) ?? NaN) < until
      ? { ...x, approved: { person, decidedAt } }
      : x
  );
}
