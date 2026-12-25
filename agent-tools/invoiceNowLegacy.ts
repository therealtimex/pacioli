/**
 * Owner surface only. Later confirmation never rewrites a signed approval.
 *
 * Task gstn piece 2 (issue 120): the owner may confirm the customer's GST
 * registration number in the same act, for the sales documents of the call
 * only. It goes into their snapshot as `gstRegistrationNumber`, the key
 * posting writes since gstn piece 1 (invoiceNow.ts parseSnapshotGstNumber),
 * covered by the same `confirmed-later` provenance. A call that gives a
 * GST number for both sides records two owner actions, one per snapshot
 * text, because the InvoiceNow binding (sgInvoiceNow/binding.ts) matches
 * each document to exactly one action recording its snapshot's text.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { isSingaporeCompany } from 'regional/sg';
import { text } from 'models/baseModels/Invoice/invoiceNow';
import { fieldError } from './errors';
import { timeOfAct } from './recordedAct';
import { recordApproverAction } from './selfApproval';
export interface LegacyIdentityConfirmation {
  party: string;
  legalRegistrationNumber: string | null;
  isIndividual: boolean;
  /** The customer's GST registration number, for the sales documents (gstn). */
  gstRegistrationNumber?: string | null;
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
  const gst = text(input.gstRegistrationNumber)?.toUpperCase() ?? null;
  if (gst && input.isIndividual)
    throw fieldError(
      'gstRegistrationNumber',
      'An individual customer has no GST registration number on an InvoiceNow file (it files NA). Confirm a business with its number, or leave the GST registration number out.'
    );
  if (gst && !input.documents.some((d) => d.schemaName === 'SalesInvoice'))
    throw fieldError(
      'gstRegistrationNumber',
      "The customer's GST registration number is stored on sales documents only, and none of these is a sale. Leave it out."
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
    const confirmedAt = timeOfAct();
    const provenance = {
      kind: 'confirmed-later',
      confirmedAt,
      confirmedBy: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
    };
    const snapshot = JSON.stringify({ ...identity, provenance });
    // gstn: the sales carry the customer's GST number too; without one,
    // every document gets the same text as before.
    const salesSnapshot = gst
      ? JSON.stringify({ ...identity, gstRegistrationNumber: gst, provenance })
      : snapshot;
    const textOf = (d: { schemaName: string }) =>
      d.schemaName === 'SalesInvoice' ? salesSnapshot : snapshot;
    for (const d of input.documents)
      await fyo.db.update(d.schemaName, {
        name: d.name,
        partyLegalRegistrationSnapshot: textOf(d),
      });
    // One owner action per snapshot text (the binding's rule), sales first.
    const actionIds: string[] = [];
    for (const raw of [...new Set([salesSnapshot, snapshot])]) {
      const mine = before.filter((d) => textOf(d) === raw);
      if (!mine.length) continue;
      actionIds.push(
        await recordApproverAction(fyo, {
          ...who,
          action: 'confirm_invoicenow_legacy_identity',
          detail: {
            party: input.party,
            before: mine,
            after: { partyLegalRegistrationSnapshot: raw },
          },
        })
      );
    }
    // Cached posted documents must read the confirmed snapshot, not their old null.
    for (const d of input.documents) {
      const doc = await fyo.doc.getDoc(d.schemaName, d.name);
      await doc.load();
    }
    return {
      changed: true,
      actionId: actionIds[0],
      actionIds,
      confirmed: input.documents,
      identity,
      ...(gst ? { gstRegistrationNumber: gst } : {}),
      confirmedAt,
    };
  });
}
