# InvoiceNow files (issue 120, slice 3b)

Pacioli prepares the InvoiceNow (Peppol PINT SG) XML file of a posted Singapore sales invoice or credit note, keeps every version of it, and hands it to the owner. **Pacioli sends nothing**: not to IRAS, not to an Access Point. The owner, or the agent on the owner's behalf, hands the file to the company's Access Point.

Two agent tools (`agent-tools/tools/sgInvoiceNowPrepare.ts`, the work in `agent-tools/sgInvoiceNow/prepare.ts`):

- `prepare_invoicenow_files` (write): prepares the files for a period (`from`..`to`), for named documents (200 at most), or for both (each named document must lie in the period). Answers a manifest.
- `get_invoicenow_file` (read): one stored file by its row name, such as `INF-SINV-1001-v1`, with its exact text. `Buffer.from(xml, 'utf8')` is the file's bytes, and their SHA-256 is `sha256`.

What's in scope today: SGD sales invoices and credit notes posted through the approval gate. Refused, each with its code and words: foreign currency (slice 3c), purchases (3d), till sales (slice 4), customer-accounting sales (SRCA-S, L16), loyalty redemptions, discounts posted before #122, documents with no line in scope or no IRAS code, a rate that isn't the code's, data IRAS needs that's missing, drafts and cancelled documents.

## A file is bound to what was approved

A file is made only from a document whose posting approval checks out (`agent-tools/sgInvoiceNow/binding.ts`): the approval or batch item that posted it, consumed by that posting, signed, and covering exactly the content posted now. A document with no approval (`INVOICENOW_NOT_APPROVED`), an approval never marked used (`INVOICENOW_APPROVAL_NOT_CONSUMED`) or content changed since (`INVOICENOW_APPROVAL_MISMATCH`, a posted row edited outside Pacioli) gets no file.

The row records the binding: `approvalRef`, `approvalKind`, `approvalContentHash`, `approvalSignatureCheck` and `identitySource`.

- `approvalSignatureCheck` is `valid`, or `earlierKey` when the approval was decided under the company's earlier approver key: today's key can't check its signature, and the posting gate checked it when the document was posted. The manifest says so in words.
- `identitySource` is `signed` (the customer's identity is in what the approver signed), or `confirmed-later` (a document posted before the identity snapshot existed, whose identity the owner confirmed later from the original invoice). Then `validation.identityConfirmation` names the confirmation: when, by whom, why and its action.

## One transaction per document

For each document, the file is built in memory first: the strict load, the binding, the pinned inputs (the company's name, UEN, GST number and Peppol ID, and each unit's code, as they are now), the mapping, the XML and its SHA-256. The file is read back and checked against the document's GST F5 parts, code by code (`INVOICENOW_F5_MISMATCH` otherwise: nothing is adjusted).

If the latest stored version has the same SHA-256, the document is reported `unchanged`, with no transaction and no new row.

Otherwise, one transaction (L13):

1. Re-verify: the document's fingerprint again (its content, UUID, cancelled flag, the customer's identity, the approval), the pinned inputs, and the latest stored version. Anything that moved refuses the document with `INVOICENOW_CHANGED_DURING_PREPARATION`, naming what moved.
2. Store the row, version latest + 1 (`insertInvoiceNowFile`).
3. Mark the document prepared (`markInvoiceNowPrepared`), the first time only.
4. Commit.

A failure at any step rolls the transaction back. Before the document's first file, that leaves no row and no marker. For a revision, it leaves no new row: the earlier version stays the latest, and the document stays marked prepared, so it still can't be cancelled. The refusal's words say which of the two it is, read from what is stored once it has rolled back. Another preparation storing a version first (`INVOICENOW_FILE_VERSION_TAKEN`, `INVOICENOW_FILE_UNCHANGED`, or a UNIQUE failure at the table) is reported as a change during preparation; prepare again. A file name already used by another document's file is `INVOICENOW_FILE_NAME_TAKEN`. One document's refusal doesn't stop the run.

## Revisions

A document's file changes only when its bytes do. Each version is a new row; earlier ones are kept. Every version carries the document's UUID, so the Access Point and IRAS see a revision of the same invoice (S15 §11.10). A version from 2 on names the version it supersedes and why: `seller.uen`, `seller.gstNumber`, `seller.peppolId`, `seller.name`, `unitCode:<unit>`, `mapperVersion`, or `document` when none of these moved.

Whether a revision is handed to the Access Point is the owner's decision.

## The marker: no cancelling once prepared

The document's first preparation sets its marker (`invoiceNowPreparedAt`, `invoiceNowPreparedBy`, `invoiceNowGstAtPreparation`) in the same transaction as its first row. Later versions keep the first time and preparer. Once marked, the document can't be cancelled (`INVOICENOW_PREPARED`); a credit note corrects it, as IRAS asks once data may have gone out (S15 §11.4). A cancel committed before preparation makes preparation refuse the document (`INVOICENOW_CANCELLED`).

A document is marked exactly when it has at least one row.

## The manifest

`prepare_invoicenow_files` answers `pacioli.invoicenow.manifest/1`:

- `exportRun` (one per call), `period`, `preparedAt`, `preparedBy`, `preparedByKind`, `mapperVersion`;
- `counts`: selected, files, prepared, revised, unchanged, refused, and refused by code;
- `files`: each document, its UUID, version, SHA-256, size, `revision`, `unchanged`, `resumed` (see below), `supersedes`, `revisionReasons`, its approval (with `signatureCheck`, and words for `earlierKey`), its checks (Pacioli's, the F5 tie, `irasSchematron`: not run by Pacioli; the Access Point validates the file), notes, `file` (the row name) and `fileName`;
- `refused`: each document with its code and words (and `lacks` or `moved` when they apply);
- `totals`: per IRAS code, the files' base and GST (credit notes negative) next to the F5's, and whether they tally. Each file ties with the F5 to the cent, but a document posted before Pacioli rounded GST to the cent can carry a fraction of a cent, and the F5 rounds only the sum. So two or more such documents can leave the files' sum a cent or more from the F5's. Such a code says `roundingOnly`, with a note saying it isn't a fault, and so do the totals when that is the only difference;
- `notSent`: that Pacioli sends nothing.

The tool is idempotent on its key: the same key and input replay the manifest; other input under the same key is refused (409). The run is derived from the key. A call that failed part-way keeps the files it stored, each in its own transaction. Sent again with the same key and input, it runs again under the same `exportRun`. A file the failed attempt stored has the same bytes, so it isn't stored again: it is flagged `resumed` (not `unchanged`) and counted as prepared, because this call prepared it.

## What's stored, and for how long

`InvoiceNowFile` keeps each file's exact text, its SHA-256 and size, the binding, the pinned seller and unit codes, Pacioli's checks (`validation`, with `irasSchematron: "not run by Pacioli"`), the mapper version, the preparer and the run. See [InvoiceNow stored data](invoicenow-stored-data.md#stored-files-invoicenowfile-task-inf0) for the record itself.

Rows are insert-only: no tool, route or model path edits or deletes one. IRAS asks for records to be kept for at least 5 years, Peppol invoices as XML files included (S15 §12.3–12.4). The files are in the company file and its backups: keep the company file for 5 years. Deleting it is the owner's own act, outside Pacioli.

Sources: S15 is IRAS's e-Tax Guide on InvoiceNow (3rd edition).
