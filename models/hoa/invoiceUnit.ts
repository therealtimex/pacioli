import type { Doc } from 'fyo/model/doc';
import { HoaError } from './errors';
import { isoDay, unitOwners, ownerOn } from './units';

/**
 * Pacioli (#104 P3a): a sales invoice naming a unit (`propertyUnit`) bills
 * the unit owner on its date: UNIT_NO_OWNER before the unit's first owner,
 * UNIT_OWNER_MISMATCH for anyone else (Product/UX words-104 W5, words-p3a
 * A3). A return (credit note) keeps its invoice's party, the owner billed
 * then, so it isn't checked again.
 */
export async function assertUnitOwner(doc: Doc): Promise<void> {
  const unit = (doc.propertyUnit as string | null | undefined) || null;
  if (!unit || doc.returnAgainst) return;
  const date = isoDay(doc.date);
  const party = String(doc.party ?? '');
  const rows = await unitOwners(doc.fyo, unit);
  const owner = ownerOn(rows, date);
  if (!owner) {
    const first = rows[0];
    throw new HoaError(
      'UNIT_NO_OWNER',
      first
        ? `${unit} has no unit owner on ${date}: its first, ${first.party}, is from ${first.fromDate}. Record who owned it then, or date the invoice ${first.fromDate} or later.`
        : `${unit} has no unit owner yet. Record its unit owner, then bill them.`,
      'propertyUnit'
    );
  }
  if (owner !== party)
    throw new HoaError(
      'UNIT_OWNER_MISMATCH',
      `${unit}'s owner on ${date} is ${owner}, not ${party}. Bill ${owner}. Or, if ${party} was already the owner on that date, record the change of owner on ${unit} first.`,
      'party'
    );
}
