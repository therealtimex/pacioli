# InvoiceNow files (issue 120)

Pacioli prepares the InvoiceNow (Peppol PINT SG) XML file of a posted Singapore sales invoice or credit note, keeps every version of it, and hands it to the owner. **Pacioli sends nothing**: not to IRAS, not to an Access Point. The owner, or the agent on the owner's behalf, hands the file to the company's Access Point.

Two agent tools (`agent-tools/tools/sgInvoiceNowPrepare.ts`, the work in `agent-tools/sgInvoiceNow/prepare.ts`):

- `prepare_invoicenow_files` (write): prepares the files for a period (`from`..`to`), for named documents (200 at most), or for both (each named document must lie in the period). Answers a manifest. Documents dated before 1 November 2025 are outside InvoiceNow (#120 L23; S15 5.5(a), the earliest date it applies to anyone): a period starting before it selects from 2025-11-01, and the manifest says so; a period ending before it is refused (`INVOICENOW_PERIOD_BEFORE_START`); a document named but dated before it is refused on its own (`INVOICENOW_DATED_BEFORE_START`), and no file is made.
- `get_invoicenow_file` (read): one stored file by its row name, such as `INF-SINV-1001-v1`, with its exact text. `Buffer.from(xml, 'utf8')` is the file's bytes, and their SHA-256 is `sha256`.

What's in scope today: SGD sales invoices and credit notes posted through the approval gate, customer-accounting (SRCA-S) ones included when the customer's GST registration number was recorded at posting, or confirmed later by the owner. Refused, each with its code and words: a document in another currency (`INVOICENOW_FOREIGN_CURRENCY`: files for SGD documents only), purchases (`INVOICENOW_PURCHASE`: files for sales invoices and credit notes only), till sales (`INVOICENOW_TILL_SALE`: IRAS lets point-of-sale sales go as daily totals, so a till sale gets no file of its own, and Pacioli makes no daily-total file), customer-accounting documents without the customer's GST number recorded at posting or confirmed later by the owner (`INVOICENOW_CUSTOMER_ACCOUNTING`), loyalty redemptions, discounts posted before #122, documents with no line in scope or no IRAS code, a rate that isn't the code's, data IRAS needs that's missing, drafts and cancelled documents.

## The customer's GST number (IBT-048)

Since Pacioli began keeping it, posting a sale signs the customer's GST registration number with its approval and keeps it in the posted legal snapshot, when the customer had one ([InvoiceNow stored data](invoicenow-stored-data.md)). The file writes that number as the buyer's GST number (IBT-048: `cac:PartyTaxScheme/cbc:CompanyID`, with `cac:TaxScheme/cbc:ID` `GST`, as for the seller's). It is never read from the customer now: a number added or changed on the party after posting doesn't reach the file. A sale posted before Pacioli kept the number, whose number the owner confirmed later, with its UEN on the confirm page, carries that number the same way: the confirmation stores it under the snapshot key posting writes. A document with neither (the customer had none, or it was posted before Pacioli kept the number and none was confirmed) has no IBT-048, which IRAS leaves optional on sales.

## Customer-accounting (SRCA-S) files

IRAS asks the supplier's customer-accounting tax invoice to carry the customer's GST number (IBT-048), the statement in the Invoice Note (IBT-022), and the code SRCA-S at rate 0 on the lines and the subtotal (S15 §11.21). A document with an SRCA-S line and the number signed is prepared that way:

- the SRCA-S subtotal is the document's GST F5 part (Box 1's value, no output tax for the supplier), so the file ties to the F5 as any other;
- an invoice's Note is "Sale made under customer accounting. Customer to account for GST of SGD x." and a credit note's is its reason, then "Customer accounting: Customer to account for output tax adjustment of -SGD x to IRAS." (S23 §9.5.2). These are the words the printed tax invoice and credit note use, but the amount isn't written the same way: the file writes "SGD 1080.00", with no thousands separator (a file has no locale), where the paper writes "1,080.00". When that GST rounds to 0.00 (such as an SRCA-S base of S$0.05 at 9%), the file still writes the statement, "SGD 0.00", because IRAS asks for it on every customer-accounting file; the printed paper leaves it out;
- x is the SRCA-S value at the GST rate on the original invoice's date (an invoice's own, a credit note's original's), as print states it: 7% to 2022, 8% in 2023, 9% from 2024, to the cent;
- PINT SG allows one Note (ibr-sr-51), so a credit note's reason and statement share it, the reason first, ending with a full stop. A reason ending in ":", ";" or "," has that mark replaced by the full stop, and one ending in "…" or "..." gets none. A reason with no words (only marks) leaves the statement alone, and the manifest says so (`REASON_WITHOUT_WORDS`); on a credit note without the statement, the Note is those marks as signed, noted the same way. The note is a warning, never a refusal, and the file's bytes are the same with or without it.

A credit note that leaves its original's SRCA-S value at S$10,000 or less before GST, but not at 0.00, gets a note in the manifest, `CUSTOMER_ACCOUNTING_BELOW_THRESHOLD`, with the warning the printed credit note gives the agent (S23 §9.5.3). The original must have been over S$10,000. A cancelled credit note counts for nothing, and a posted one counts only the credits posted before it (by date, then number), so a later credit doesn't change it. It is print's rule, from the same function. The note gives the original invoice, its SRCA-S value and what is left (`invoice`, `original`, `remaining`), and says:

- the file carries only §9.5.2's statement;
- IRAS then expects either the whole sale credited and a standard-rated tax invoice issued with GST (9.5.3(a)), or one credit note showing both the supplier's and the customer's output tax adjustments (9.5.3(b)), unless the supplier applies customer accounting to that customer regardless of value under IRAS's option, with a written agreement jointly notified to the Comptroller and the yearly conditions met (S23 §9.3.3);
- Pacioli doesn't write 9.5.3(b)'s second statement;
- check with the owner or their accountant before the file is handed to the Access Point (which sends it to the customer and to IRAS).

It's a warning, never a refusal, and it never changes the file: the bytes are the same with or without it, so preparing again still reports the file `unchanged`, with the note. The record's `validation.notes` keeps it too, as it was when the file was prepared; the manifest's note is worked out again each time the files are prepared.

A document dated before 2019, or a credit note on one, is refused (`INVOICENOW_UNMAPPABLE`): customer accounting began on 1 January 2019, so Pacioli states no rate. A customer-accounting document with no number signed is refused (`INVOICENOW_CUSTOMER_ACCOUNTING`): it was posted before Pacioli recorded the number, or for a customer with none. A change to the customer now won't reach it. Where the document has no stored identity, the owner confirms the number with its UEN on the confirm page (`/invoicenow/confirm?party=`), and the file is made from the confirmed number; otherwise it stays refused. Its way out is a credit note and a new invoice, which signs the number when it is posted: the new invoice gets the file, and the original stays refused (for a credit note, ask the accountant how). An ordinary sale posted without the number gets its file all the same, without the customer's GST registration number (IBT-048).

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

The mapper was `sg-sales-2` when the customer's GST number was added (IBT-048). A file prepared under `sg-sales-1` for a customer with a signed number gets new bytes when prepared again: version 2, the reason `mapperVersion`. A file with no number signed keeps its bytes, and stays unchanged.

It is `sg-sales-3` since a credit note's reason ending in ":", ";", "," or "…" is joined to the customer-accounting statement with a single full stop or none. Only a customer-accounting credit note with such a reason gets new bytes; every other file keeps its bytes, and stays unchanged.

Whether a revision is handed to the Access Point is the owner's decision.

## The marker: no cancelling once prepared

The document's first preparation sets its marker (`invoiceNowPreparedAt`, `invoiceNowPreparedBy`, `invoiceNowGstAtPreparation`) in the same transaction as its first row. Later versions keep the first time and preparer. Once marked, the document can't be cancelled (`INVOICENOW_PREPARED`); a credit note corrects it, as IRAS asks once data may have gone out (S15 §11.4). A cancel committed before preparation makes preparation refuse the document (`INVOICENOW_CANCELLED`).

A document is marked exactly when it has at least one row.

## The manifest

`prepare_invoicenow_files` answers `pacioli.invoicenow.manifest/1`:

- `exportRun` (one per call), `period`, `readFrom` and `readFromText` (only for a period starting before 1 November 2025, chosen without documents: the day read from, and why), `preparedAt`, `preparedBy`, `preparedByKind`, `mapperVersion`;
- `counts`: selected, files, prepared, revised, unchanged, refused, and refused by code;
- `files`: each document, its UUID, version, SHA-256, size, `revision`, `unchanged`, `resumed` (see below), `supersedes`, `revisionReasons`, its approval (with `signatureCheck`, and words for `earlierKey`), its checks (Pacioli's, the F5 tie, `irasSchematron`: not run by Pacioli; the Access Point validates the file), notes (the mapper's, and `CUSTOMER_ACCOUNTING_BELOW_THRESHOLD`, above), `file` (the row name) and `fileName`;
- `refused`: each document with its code and words (and `lacks` or `moved` when they apply);
- `totals`: per IRAS code, the files' base and GST (credit notes negative) next to the F5's, and whether they tally. Each file ties with the F5 to the cent, but a document posted before Pacioli rounded GST to the cent can carry a fraction of a cent, and the F5 rounds only the sum. So two or more such documents can leave the files' sum a cent or more from the F5's. Such a code says `roundingOnly`, with a note saying it isn't a fault, and so do the totals when that is the only difference;
- `notSent`: that Pacioli sends nothing.

The tool is idempotent on its key: the same key and input replay the manifest; other input under the same key is refused (409). The run is derived from the key. A call that failed part-way keeps the files it stored, each in its own transaction. Sent again with the same key and input, it runs again under the same `exportRun`. A file the failed attempt stored has the same bytes, so it isn't stored again: it is flagged `resumed` (not `unchanged`) and counted as prepared, because this call prepared it.

## What's stored, and for how long

`InvoiceNowFile` keeps each file's exact text, its SHA-256 and size, the binding, the pinned seller and unit codes, Pacioli's checks (`validation`, with `irasSchematron: "not run by Pacioli"`), the mapper version, the preparer and the run. See [InvoiceNow stored data](invoicenow-stored-data.md#stored-files-invoicenowfile) for the record itself.

Rows are insert-only: no tool, route or model path edits or deletes one. IRAS asks for records to be kept for at least 5 years, Peppol invoices as XML files included (S15 §12.3–12.4). The files are in the company file and its backups: keep the company file for 5 years. Deleting it is the owner's own act, outside Pacioli.

Sources: S15 is IRAS's e-Tax Guide on InvoiceNow (3rd edition).
