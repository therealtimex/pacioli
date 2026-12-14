/**
 * #120 InvoiceNow 3b-6: `prepare_invoicenow_files`, the agent's write tool
 * that prepares InvoiceNow files for a GST-registered Singapore company's
 * posted SGD sales invoices and credit notes, and stores every version.
 * The work is agent-tools/sgInvoiceNow/prepare.ts; this file is the tool's
 * input and its contract, the description. It sends nothing (the Human's
 * decision A). Agent-allowed (the lead's L9), with the usual write fields.
 * #120 L23: InvoiceNow's date floor, 1 November 2025 (prepare.ts).
 */
import {
  INVOICENOW_MAX_DOCUMENTS,
  prepareInvoiceNowFiles,
} from '../sgInvoiceNow/prepare';
import { InferShape, s, writeFields } from '../spec';
import type { WriteTool } from '../types';

const input = s.object({
  ...writeFields,
  from: s.optional(
    s.date(
      'The period’s first day, by document date as the GST F5 reads it. Give from and to, documents, or both.'
    )
  ),
  to: s.optional(s.date('The period’s last day, inclusive.')),
  documents: s.optional(
    s.array(
      s.object({
        schemaName: s.enum(['SalesInvoice', 'PurchaseInvoice'] as const),
        name: s.string({ min: 1, max: 200 }),
      }),
      {
        min: 1,
        max: INVOICENOW_MAX_DOCUMENTS,
        description: `The documents to prepare, at most ${INVOICENOW_MAX_DOCUMENTS}, each named once. With a period too, each must be dated in it.`,
      }
    )
  ),
});
type Args = InferShape<typeof input.shape>;

export const prepareInvoiceNowFilesTool: WriteTool = {
  name: 'prepare_invoicenow_files',
  kind: 'write',
  input,
  description:
    'Singapore (issue 120): prepare the InvoiceNow files (UBL 2.1, PINT SG, IRAS Type 2) of a GST-registered company’s posted SGD sales invoices (380) and credit notes (381), for the owner to hand to their own InvoiceNow Access Point. Pacioli sends nothing: no Access Point, no IRAS, no network. Choose a period, from..to (every sales document dated in it, by document date as the GST F5), or documents [{schemaName, name}] (at most 200, each once), or both (then each must be dated in the period, which labels the manifest). Documents dated before 1 November 2025 are outside InvoiceNow, the earliest date the requirement applies to any business (e-Tax Guide 5.5(a)): a period starting before it selects from 2025-11-01, and the manifest says so (readFrom, readFromText: tell the owner); one ending before it is refused; a document named but dated before it is refused on its own, and no file is made. Each file is built only from the posted document and is bound to the approval it was posted under: the approval must be authentic (an approval decided under the company’s earlier approver key is accepted and recorded as earlierKey) and the posted content must still be what it signed, or, for an invoice posted before Pacioli kept the customer’s legal identity, the owner must have confirmed that identity later (confirmed-later). The company’s name, UEN, GST registration number and Peppol ID, and each unit’s UN/ECE code, are read now and pinned in the file’s record. The customer’s GST registration number (IBT-048) is the one signed at posting, or confirmed later by the owner with an older invoice’s UEN, never read from the customer now, and left out when there is none. A customer-accounting (SRCA-S) document with it is prepared: SRCA-S at 0 and IRAS’s statement in the Note at the GST rate on the original invoice’s date (a credit note’s reason first). A credit note that leaves its original’s SRCA-S value at S$10,000 or less before GST, but not at 0.00, is prepared with a note, CUSTOMER_ACCOUNTING_BELOW_THRESHOLD {code, text, invoice, original, remaining} (S23 §9.5.3): the file carries only the §9.5.2 statement and Pacioli writes no 9.5.3(b) statement, so tell the owner to check with their accountant before the file is handed to the Access Point; the note never changes the file. Each file is checked against the GST F5’s own figures for the document before it is stored. IMPORTANT: preparing a document marks it prepared, and from then on it can never be cancelled (cancel_document gives INVOICENOW_PREPARED), even if the company later deregisters; a credit note is the way to correct it. Each document is stored in its own transaction with its marker; a refused document leaves nothing new and the run goes on (before its first file it stays unmarked; for a revision, the earlier version stays the latest and the document stays prepared, and the refusal says which). Revisions: the same bytes as the latest stored version store nothing (unchanged: true); new bytes (a changed Peppol ID, UEN, GST number, company name, unit code or mapper version) store version n+1 with the same UUID, supersedes = version n and revisionReasons (seller.uen, seller.gstNumber, seller.peppolId, seller.name, unitCode:<unit>, mapperVersion, or document); the marker keeps its first time and preparer; every version is kept (IRAS asks for at least 5 years, e-Tax Guide 12.3). Refused for the whole call (BUSINESS_RULE_VIOLATION, details.reason): outside Singapore (INVOICENOW_NOT_SINGAPORE), no GST registration number (INVOICENOW_NO_GST_NUMBER), a period ending before 1 November 2025 (INVOICENOW_PERIOD_BEFORE_START), the company lacks what every file carries (INVOICENOW_COMPANY_LACKS, details.lacks: COMPANY_NO_UEN, COMPANY_NO_PEPPOL_ID, COMPANY_PEPPOL_ID_FORM for a Peppol ID not in IMDA’s form 0195:SGUEN<UEN>, such as 0195:SGUEN202612345A; set it with set_company_peppol_id); bad input is VALIDATION_ERROR. Refused per document, in the manifest’s refused[] {document, code, text, lacks?, moved?, more?}: INVOICENOW_DATED_BEFORE_START (dated before 1 November 2025, whatever its state: not InvoiceNow data), INVOICENOW_NOT_POSTED (a draft), INVOICENOW_CANCELLED, INVOICENOW_NOT_FOUND, INVOICENOW_PURCHASE, INVOICENOW_FOREIGN_CURRENCY, INVOICENOW_TILL_SALE, INVOICENOW_LOYALTY, INVOICENOW_OLD_DISCOUNT, INVOICENOW_CUSTOMER_ACCOUNTING (an SRCA-S document with no customer GST registration number signed at posting, or confirmed later by the owner: where its UEN also waits on the owner’s confirmation, the owner confirms the number with it on /invoicenow/confirm?party=<party>, not an agent; otherwise it stays refused, its way out a credit note and a new invoice, which signs the number when it is posted: the new invoice gets the file, and the original stays refused; for a credit note, ask the accountant how), INVOICENOW_RATE_MISMATCH, INVOICENOW_OUT_OF_SCOPE, INVOICENOW_UNCODED, INVOICENOW_LACKS (with the lacks, as check_invoicenow_readiness words them, reading only what was posted), the binding’s INVOICENOW_NOT_APPROVED, INVOICENOW_APPROVAL_NOT_CONSUMED (finish the submit with its idempotency key), INVOICENOW_APPROVAL_AMBIGUOUS, INVOICENOW_APPROVAL_TAMPERED, INVOICENOW_APPROVAL_UNVERIFIABLE, INVOICENOW_IDENTITY_NOT_CONFIRMED (the owner confirms it), INVOICENOW_APPROVAL_MISMATCH (the posted document no longer matches its approval: correct it with a credit note and a new invoice), the mapper’s INVOICENOW_PINNED_MISSING and INVOICENOW_UNMAPPABLE, INVOICENOW_F5_MISMATCH (a fault to report), INVOICENOW_CHANGED_DURING_PREPARATION (moved names what changed, or another preparation stored a version first: prepare it again), INVOICENOW_FILE_NAME_TAKEN, INVOICENOW_NOT_STORED, INVOICENOW_MARK_REFUSED. Answer: the manifest {format "pacioli.invoicenow.manifest/1", exportRun (one per call, the same on a resumed attempt), period, readFrom? and readFromText? (a period starting before 1 November 2025, chosen without documents), preparedAt, preparedBy, preparedByKind, mapperVersion, counts {selected, files, prepared, revised, unchanged, refused, refusedByCode}, files [{document {schemaName, name, date, type}, uuid, version, sha256, size, revision, unchanged, resumed? (stored by an earlier, failed attempt of this same call, under its idempotency key: counted as prepared), supersedes, revisionReasons, approval {ref, kind, contentHash, identitySource, signatureCheck, signatureNote? (earlierKey, in words), identityConfirmation? (confirmed-later)}, checks {pacioli, f5Tie, irasSchematron: not run by Pacioli; the Access Point validates the file}, notes, fileName, file (the InvoiceNowFile record)}], refused, totals {byCode [{code, files {base, gst}, f5 {base, gst}, tallies, roundingOnly? and note? (it doesn’t tally only because the F5 rounds a sum of amounts below the cent, from documents posted before Pacioli rounded GST to the cent: not a fault)}] (credit notes negative), documents, tallies, roundingOnly?, note}, notSent}. Tell the owner that Pacioli doesn’t send the files.',
  async run({ fyo }, args: Args, call) {
    const manifest = await prepareInvoiceNowFiles(
      fyo,
      { from: args.from, to: args.to, documents: args.documents },
      {
        by: args.agentId,
        kind: 'agent',
        idempotencyKey: call.key,
      }
    );
    return { result: manifest, reference: null };
  },
};
