/**
 * task gstn (#120, L-gstn-1 = A): a Singapore SRCA-S sale posts only when
 * its customer has a GST registration number. Specs that need such a sale
 * for a customer without one (a paper's "lacks it", a till return) post it
 * as one stored before that refusal: a placeholder number on the party for
 * the posting only, then the party's own value back and the number taken
 * out of the posted snapshot, as a sale posted before gstn is stored. Any
 * other document is submitted as it is. Synthetic data only.
 */
import type { Doc } from 'fyo/model/doc';

const PLACEHOLDER = 'M20000000X';

export async function submitAsBeforeGstn(doc: Doc): Promise<void> {
  const fyo = doc.fyo;
  const party = typeof doc.party === 'string' ? doc.party : '';
  const items = (doc.items ?? []) as { tax?: unknown }[];
  const before =
    party && (await fyo.db.exists('Party', party))
      ? ((await fyo.db.get('Party', party)) as { taxId?: unknown }).taxId
      : 'not a party';
  const needs =
    doc.schemaName === 'SalesInvoice' &&
    !doc.isReturn &&
    items.some((i) => i.tax === 'SRCA-S') &&
    !(typeof before === 'string' && before.trim());
  if (!needs) {
    await doc.submit();
    return;
  }
  await fyo.db.update('Party', { name: party, taxId: PLACEHOLDER });
  try {
    await doc.submit();
  } finally {
    await fyo.db.update('Party', {
      name: party,
      taxId: (before as string | null | undefined) ?? null,
    });
  }
  const raw = doc.partyLegalRegistrationSnapshot;
  if (typeof raw !== 'string') return;
  const snapshot = JSON.parse(raw) as Record<string, unknown>;
  delete snapshot.gstRegistrationNumber;
  await fyo.db.update('SalesInvoice', {
    name: doc.name as string,
    partyLegalRegistrationSnapshot: JSON.stringify(snapshot),
  });
  doc.partyLegalRegistrationSnapshot = JSON.stringify(snapshot);
}
