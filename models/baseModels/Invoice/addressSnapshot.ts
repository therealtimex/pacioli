/**
 * Pacioli (issue #50): the addresses an invoice was posted with.
 *
 * A sales or purchase invoice keeps the party's billing address
 * (`Party.address`) and the company's address as documents print it
 * (`PrintSettings.address`) in `partyAddressSnapshot` and
 * `companyAddressSnapshot`: the address's postal fields as canonical JSON
 * (fixed key order), or null when there is none.
 *
 * - **A draft** follows the live addresses: the fields are read-only, and
 *   their formulas re-read them on every save, the posting's own save
 *   included.
 * - **Once stored as submitted** they are fixed: a later change to the
 *   party's or the company's address does not reach the posted invoice,
 *   whose views keep showing what was issued (and #6 prints it).
 * - Both are in the invoice's posting content (models/posting/
 *   postingContent.ts), so an approval signs the addresses the invoice
 *   posts with; an address changed after the approval makes it stale.
 *
 * An invoice posted before #50 has no snapshot (null): readers show the
 * live address for it, as before.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';

/** The postal fields kept, in this order. */
export const ADDRESS_SNAPSHOT_FIELDS = [
  'addressLine1',
  'addressLine2',
  'city',
  'state',
  'postalCode',
  'country',
] as const;

export type AddressSnapshot = Record<
  typeof ADDRESS_SNAPSHOT_FIELDS[number],
  string | null
> & { name: string };

/** The address `name` as snapshot JSON, or null if there is none. */
export async function addressSnapshotOf(
  fyo: Fyo,
  name: unknown
): Promise<string | null> {
  if (typeof name !== 'string' || !name) {
    return null;
  }
  if (!(await fyo.db.exists(ModelNameEnum.Address, name))) {
    return null;
  }

  const row = (await fyo.db.get(ModelNameEnum.Address, name)) as Record<
    string,
    unknown
  >;
  const out: Record<string, string | null> = { name };
  for (const f of ADDRESS_SNAPSHOT_FIELDS) {
    const v = row[f];
    out[f] = typeof v === 'string' && v !== '' ? v : null;
  }
  return JSON.stringify(out);
}

/** Parses a stored snapshot; null when absent or unreadable. */
export function parseAddressSnapshot(value: unknown): AddressSnapshot | null {
  if (typeof value !== 'string' || !value) {
    return null;
  }
  try {
    const parsed = JSON.parse(value) as AddressSnapshot;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/** True when the invoice is stored as submitted (its snapshot is fixed). */
export async function isStoredSubmitted(doc: Doc): Promise<boolean> {
  if (!doc.name || !(await doc.fyo.db.exists(doc.schemaName, doc.name))) {
    return false;
  }
  const [row] = (await doc.fyo.db.getAllRaw(doc.schemaName, {
    fields: ['submitted'],
    filters: { name: doc.name },
  })) as { submitted?: unknown }[];
  return Boolean(row?.submitted);
}

/**
 * The formula value of `partyAddressSnapshot`: the party's billing address
 * while a draft; undefined (keep) once stored as submitted.
 */
export async function partyAddressSnapshotFormula(
  doc: Doc
): Promise<string | null | undefined> {
  if (await isStoredSubmitted(doc)) {
    return undefined;
  }
  if (!doc.party) {
    return null;
  }
  const address = await doc.fyo.getValue(
    ModelNameEnum.Party,
    doc.party as string,
    'address'
  );
  return addressSnapshotOf(doc.fyo, address);
}

/**
 * The formula value of `companyAddressSnapshot`: the company's address as
 * documents print it while a draft; undefined (keep) once stored as
 * submitted.
 */
export async function companyAddressSnapshotFormula(
  doc: Doc
): Promise<string | null | undefined> {
  if (await isStoredSubmitted(doc)) {
    return undefined;
  }
  const address = await doc.fyo.getValue(
    ModelNameEnum.PrintSettings,
    ModelNameEnum.PrintSettings,
    'address'
  );
  return addressSnapshotOf(doc.fyo, address);
}
