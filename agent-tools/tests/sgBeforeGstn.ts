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
import * as invoiceNow from 'models/baseModels/Invoice/invoiceNow';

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

/**
 * #120 ibt048 (the verifier's S4 (1) on 3b-6): `fn` run as code before
 * gstn posted, through the approval gate and its signature: the SRCA-S
 * refusal (srcaSNoCustomerGst) isn't there, and the legal snapshot keeps
 * no GST number, so neither the approval nor the posted row carries one,
 * whatever the party has. Unlike submitAsBeforeGstn, no placeholder is
 * ever signed, so the document binds to its approval. The snapshot is
 * today's formula with the number taken out: the identity's keys come
 * first, so its text is what code before gstn wrote, and the signed
 * `invoiceNow` block is `{partyLegalIdentity}` alone, as the approvals in
 * tests/fixtures/approval-content-gstn (signed at gstn's base) have it.
 */
export async function asBeforeGstn<T>(fn: () => Promise<T>): Promise<T> {
  const live = invoiceNow as unknown as {
    srcaSNoCustomerGst: typeof invoiceNow.srcaSNoCustomerGst;
    legalSnapshotFormula: typeof invoiceNow.legalSnapshotFormula;
  };
  const refusal = live.srcaSNoCustomerGst;
  const formula = live.legalSnapshotFormula;
  live.srcaSNoCustomerGst = async () => null;
  live.legalSnapshotFormula = async (doc) => {
    const value = await formula(doc);
    if (typeof value !== 'string') return value;
    const { gstRegistrationNumber: _signedSinceGstn, ...before } = JSON.parse(
      value
    ) as Record<string, unknown>;
    return JSON.stringify(before);
  };
  try {
    return await fn();
  } finally {
    live.srcaSNoCustomerGst = refusal;
    live.legalSnapshotFormula = formula;
  }
}
