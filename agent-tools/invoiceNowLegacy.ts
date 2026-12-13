/** Owner surface only. Later confirmation never rewrites a signed approval. */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { isSingaporeCompany } from 'regional/sg';
import { text } from 'models/baseModels/Invoice/invoiceNow';
import { fieldError } from './errors';
import { recordApproverAction } from './selfApproval';
export interface LegacyIdentityConfirmation {
  party: string;
  legalRegistrationNumber: string | null;
  isIndividual: boolean;
  documents: { schemaName: 'SalesInvoice' | 'PurchaseInvoice'; name: string }[];
}
export async function confirmInvoiceNowLegacyIdentity(
  fyo: Fyo,
  input: LegacyIdentityConfirmation,
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
) {
  if (!isSingaporeCompany(fyo))
    throw fieldError(
      'company',
      'Older InvoiceNow identities can be confirmed only for Singapore.',
      'BUSINESS_RULE_VIOLATION'
    );
  if (!(await fyo.db.exists('Party', input.party)))
    throw fieldError('party', 'Choose an existing party.');
  const number = text(input.legalRegistrationNumber);
  if (!input.isIndividual && !number)
    throw fieldError(
      'legalRegistrationNumber',
      'Confirm the legal registration number used when these invoices were issued.'
    );
  if (input.isIndividual && number)
    throw fieldError(
      'legalRegistrationNumber',
      'Confirm either an individual without a registration number, or a business with its number.'
    );
  const identity = {
    legalRegistrationNumber: number,
    isIndividual: input.isIndividual,
  };
  const seen = new Set<string>();
  return withDbTransaction(fyo, async () => {
    const before = [];
    for (const d of input.documents) {
      const key = `${d.schemaName}:${d.name}`;
      if (seen.has(key))
        throw fieldError('documents', 'Each invoice must appear once.');
      seen.add(key);
      const row = (await fyo.db.get(d.schemaName, d.name)) as Record<
        string,
        unknown
      >;
      if (
        !row.submitted ||
        row.party !== input.party ||
        row.partyLegalRegistrationSnapshot ||
        row.invoiceNowPreparedAt ||
        row.invoiceNowPreparedBy ||
        row.invoiceNowGstAtPreparation
      )
        throw fieldError(
          'documents',
          `${d.name}: choose a posted invoice of this party without a legal identity or prepared file.`,
          'BUSINESS_RULE_VIOLATION'
        );
      before.push({
        ...d,
        partyLegalRegistrationSnapshot:
          row.partyLegalRegistrationSnapshot ?? null,
      });
    }
    const confirmedAt = new Date().toISOString();
    const snapshot = JSON.stringify({
      ...identity,
      provenance: {
        kind: 'confirmed-later',
        confirmedAt,
        confirmedBy: who.approverId,
        approverKind: who.approverKind,
        reason: who.reason,
      },
    });
    for (const d of input.documents)
      await fyo.db.update(d.schemaName, {
        name: d.name,
        partyLegalRegistrationSnapshot: snapshot,
      });
    const actionId = await recordApproverAction(fyo, {
      ...who,
      action: 'confirm_invoicenow_legacy_identity',
      detail: {
        party: input.party,
        before,
        after: { partyLegalRegistrationSnapshot: snapshot },
      },
    });
    // Cached posted documents must read the confirmed snapshot, not their old null.
    for (const d of input.documents) {
      const doc = await fyo.doc.getDoc(d.schemaName, d.name);
      await doc.load();
    }
    return {
      changed: true,
      actionId,
      confirmed: input.documents,
      identity,
      confirmedAt,
    };
  });
}
