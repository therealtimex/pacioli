# InvoiceNow stored data (issue 120)

Pacioli stores the data for later file preparation. These tools do not prepare a file, connect to an Access Point, or send anything.

## Party identity

In Singapore companies, `Party.taxId` is the GST registration number. It is never moved into another field. `Party.legalRegistrationNumber` is the UEN or overseas legal registration number; `Party.isIndividual` marks an individual whose InvoiceNow identifier will be NA. An individual has no legal registration number. These fields do not change a party's GST status.

Use `set_party_legal_identity {party, legalRegistrationNumber, isIndividual, ...writeFields}`. The number may be null. The operation records an audit entry, changes no ledger and needs no posting approval. Later edits do not alter posted invoices.

`get_invoicenow_stored_data {party?}` reads the company Peppol ID, units and up to 500 parties. `truncated` explicitly indicates more parties. To read beyond that list, select an exact party. The review classification of `taxId` is advisory: empty, gst-only (M-prefixed), uen-candidate (only a plausible shape) or review. No classification proves a number belongs to that party. Overseas tax IDs can also be in this legacy list; check their meaning before using them as GST registration numbers.

## Invoice identity and receipt provenance

- `Invoice.documentUuid`: generated on first posting, retained on cancellation and on the same stored record. An amended copy or return is a new record with a new UUID. The migration fills missing UUIDs on previously posted sales and purchase invoices, including cancelled ones. Never-posted drafts remain empty.
- `Invoice.partyLegalRegistrationSnapshot`: Singapore only, JSON `{legalRegistrationNumber: string|null, isIndividual: boolean, gstRegistrationNumber?: string}`. A draft follows the party; posting fixes it. Older posted documents have null until explicitly confirmed by the owner. Readers must not fall back to today's party for those invoices.
- `gstRegistrationNumber`: on a sale (invoice or credit note) only, the customer's GST registration number (`Party.taxId`, trimmed), present only when the party has one. A sale posted before Pacioli kept the number has no key. The owner can add it later only for a sale with no snapshot at all (posted before Pacioli kept the party's UEN with each invoice), in the same one-time confirmation as the customer's UEN, from the original invoice, for a business (an individual has none on a file), and only while the sale has no InvoiceNow file prepared. The owner's page lists such documents when they are posted, not cancelled, dated 1 November 2025 or later, not outside InvoiceNow's scope by their lines' GST codes and not till sales (whose customer's details readiness doesn't check), up to 200 a call (see below). A sale with a snapshot but no number (posted after Pacioli kept the UEN but before it kept the GST number, posted since for a customer with no number then, or confirmed later without the number) can't get it: adding the key would change what was signed. There is no live fallback. Read it with `parseSnapshotGstNumber(snapshot)`; `get_invoicenow_stored_data {schemaName: 'SalesInvoice', name}` returns it as `invoice.partyGstRegistrationNumber`.
- `PurchaseInvoice.receivedByPeppol` and `supplierDocumentUuid`: Singapore only. Optional receipt provenance, accepted by `create_draft_purchase_invoice` and `update_draft_invoice`, returned by invoice reads. A supplier UUID is distinct from Pacioli's UUID. A stored supplier UUID must have UUID format.

Singapore approvals sign `invoiceNow: {partyLegalIdentity, partyGstRegistrationNumber?, receivedByPeppol?, supplierDocumentUuid?}`; receipt keys are present only on purchases. `partyGstRegistrationNumber` (IBT-048) is present only on a sale whose snapshot has the number, and absent otherwise, so an approval signed before it keeps its exact bytes. A draft approved before Pacioli kept the number, whose customer has a GST number, goes stale once, when it is next saved: the owner approves it again with the number shown.

**Customer accounting (L-gstn-1):** a Singapore sales invoice with a line on SRCA-S posts only when the customer has a GST registration number (S15 §11.21). Without one, posting and the approval request are refused with `SG_SRCA_S_NO_CUSTOMER_GST` (on `party`); the way out is `set_party_gst_registration_number`, or another GST code if the sale isn't under customer accounting. Drafts still save; credit notes are never refused; the number's shape isn't checked (SG5's warning only). Changing legal identity or receipt provenance after approval makes it stale. Non-Singapore posting content is unchanged, including its canonical bytes and hash. UUID and preparation markers are system fields, not editable signed posting inputs.

Read one invoice with `get_invoicenow_stored_data {schemaName, name}` or the normal invoice read tools. System fields cannot be replaced through ordinary document saves. The existing DocumentContent summary shows the signed legal identity and purchase receipt fields; absent identity reads as Not recorded.

## Confirm an older invoice's identity (owner only)

Use the existing authenticated owner endpoint, `POST /api/approvals/settings`:

```json
{
  "invoiceNowLegacyIdentity": {
    "party": "Synthetic Buyer",
    "legalRegistrationNumber": "202612345A",
    "isIndividual": false,
    "gstRegistrationNumber": "M21234567K",
    "documents": [{ "schemaName": "SalesInvoice", "name": "SINV-1001" }]
  },
  "approverId": "owner name",
  "approverKind": "human",
  "reason": "Checked the legal number on the original invoice"
}
```

Use the company's owner approver key; an agent key or named approver cannot do this. Confirm the historical identity explicitly; the operation does not infer it from the party now. Up to 200 posted sales/purchase invoices of that party can be confirmed together. All must lack a snapshot and any preparation marker. Duplicate document references, drafts, other parties, existing identities and prepared documents are refused atomically.

The stored snapshot adds `provenance: {kind: 'confirmed-later', confirmedAt, confirmedBy, approverKind, reason}`. An ApproverAction records the before/after values. No signed approval, ledger row or total is changed. The new identity appears on a reprint; existing approvals remain stored exactly as signed.

`gstRegistrationNumber` (optional) is the customer's GST registration number as the sales invoices showed it. It is trimmed and uppercased, then stored as the snapshot's `gstRegistrationNumber` on the call's **sales** documents only, under the same `confirmed-later` provenance. The signed content's `invoiceNow.partyGstRegistrationNumber` and the InvoiceNow file's IBT-048 then read it, as they read a number kept at posting. Leave it out, or send null, when the invoices showed none: the snapshot and the single ApproverAction are then exactly as before. It is refused (field `gstRegistrationNumber`) for an individual, and when none of the documents is a sale. When a call gives a number and has documents on both sides, the sales and the purchases get different snapshot texts. Two ApproverActions are then recorded, one for each text, so the InvoiceNow binding still finds exactly one action for each document. The answer's `actionIds` lists them, and `actionId` is the first. Not covered: a sale posted after Pacioli kept the UEN but before it kept the GST number, which has a signed snapshot but no GST number. It has no confirmation path, because adding the key would change its signed content.

## Correct a party's wrong GST registration number (owner only)

Once a party has posted invoices or notes, the agent's `set_party_gst_registration_number` can still add a number, but it can't change or remove one. A wrong number would otherwise be signed again on every credit note and new invoice. The owner corrects it, or removes it, on the same owner endpoint, `POST /api/approvals/settings`, with a reason:

```json
{
  "partyGstRegistrationCorrection": {
    "party": "Synthetic Buyer",
    "from": "M11111111A",
    "to": "M22222222B"
  },
  "approverId": "Owner",
  "approverKind": "human",
  "reason": "Checked the customer's GST registration"
}
```

- **`from`** is the number on record as the owner read it. Case, spaces and dashes are ignored. If it has changed since, the call is refused (`PARTY_GST_NUMBER_MOVED`, on `from`, with the number now).
- **`to`** is the right number, trimmed and uppercased; `null` removes it.
- **Refused**, with nothing changed:
  - the same number (`PARTY_GST_NUMBER_SAME`);
  - an empty `to`;
  - a party with no number on record (`PARTY_HAS_NO_GST_NUMBER`: adding one is the agent's);
  - an unknown party;
  - a company outside Singapore.
- **Who:** the owner only. A named approver gets `OWNER_ONLY`, a viewer `VIEWER_NOT_ALLOWED`, and the agent key is refused.
- **What it records, in one transaction:**
  - `Party.taxId`;
  - one ApproverAction `correct_party_gst_registration_number`, with `{party, before: {taxId}, after: {taxId}, postedInvoices, signedSales}`;
  - an AuditRecord `PartyGstChanged`, before and after, referencing the action.

  The answer is `partyGstRegistrationCorrectionRequest`, with `before`, `after`, `actionId`, `auditRecord`, `signedSales` and `warning` (SG5's shape warning; a number that doesn't look like one is still saved).
- **Nothing posted is rewritten.**
  - A posted sale keeps the number it was signed with, and with it its approval and InvoiceNow binding. `signedSales` names those sales.
  - The way out for one is a credit note against it and a new invoice, which sign the corrected number when they post.
  - An approved draft of the party goes stale, and is approved again with the new number.
  - Readers that read the party's number as it is now follow the change: a sale posted with no number kept (its reprint), purchase and payment prints, and the GST purchase listing.
- **Removing a number:** the GST F5 then flags the party's posted customer-accounting (SRCA-S) invoices (`SRCA_S_CUSTOMER_NOT_REGISTERED`). Such a sale needs a credit note and a standard-rated re-issue. A credit note against one is never refused.

`GET /api/view/party-gst-correction?party=<id>` reads what the owner's page shows before confirming:
- `party {name, gstRegistrationNumber}` and `postedInvoices`;
- `issuedWithNumber`: the posted sales signed with the number on record, newest first (by date, then number), up to 200, each `{name, date, total, currency, isReturn, invoiceNowPrepared}`, with `issuedWithNumberCount`;
- `approvedDrafts`;
- `reprintFromParty`: posted sales with no number kept;
- `customerAccountingSales`: posted SRCA-S invoices, the ones the F5 flags once the number is removed.

Whether IRAS accepts a corrected number on a tax invoice already issued, without a credit note, is a question for the Singapore accountant (Q-GN1-1, Q-GN1-4). Until it is answered, a posted sale's signed number is never corrected in place.

## Other master data

- `AccountingSettings.peppolId` (Singapore): `set_company_peppol_id {peppolId, ...writeFields}`; give the ID as the company's InvoiceNow Access Point registered it, in IMDA's form: scheme `0195`, then `SGUEN`, `SGUXN` or `SGGST` and the number, e.g. `0195:SGUEN202612345A` for a business with a UEN (IRAS SBDH Sender, TX2 §5.5); or null to clear. It's stored in capitals. A bare UEN, with or without `0195:`, is refused, and the refusal gives the right form.
- `UOM.uneceCode`: `set_unit_unece_code {unit, uneceCode, ...writeFields}` and `list_units`. Two or three letters/digits are accepted; that is a shape check, not validation against the official list. Only Unit defaults to C62. Other units stay empty until explicitly coded. Existing nonempty codes are preserved.

Both setters record audited master-data changes without posting.

## The preparation marker

Internal model function:

```ts
markInvoiceNowPrepared(
  fyo,
  'SalesInvoice' | 'PurchaseInvoice',
  name,
  preparedBy
);
```

Call only after successful file preparation, inside the mapper's transaction that stores its artifact and provenance. It requires a posted, noncancelled Singapore invoice with a UUID and confirmed legal identity (a legal number or an individual flag). It sets the first preparation marker atomically:

- `invoiceNowPreparedAt`: timestamp;
- `invoiceNowPreparedBy`: preparer;
- `invoiceNowGstAtPreparation`: whether the company was GST registered then.

There is no public agent setter. Repeated calls preserve the first preparation timestamp and preparer. Files and their versions are kept in `InvoiceNowFile` (below); this marker alone is not an export audit log.

Any stored marker component counts as prepared. The core refuses cancellation if the company is Singapore and GST registered now **or** was GST registered at preparation. A later GST-settings edit, an in-memory marker edit, or direct cancelled-flag save cannot reopen cancellation. Before preparation, cancellation keeps its existing behavior.

## Stored files: `InvoiceNowFile`

One row per prepared InvoiceNow XML file (`schemas/app/InvoiceNowFile.json`, `models/baseModels/InvoiceNowFile/InvoiceNowFile.ts`). Rows are insert-only: every update, rename and delete through `fyo.db` (a doc's sync or delete included) is refused with `INVOICENOW_FILE_IMMUTABLE`, and so is any insert that doesn't come from the helper below (a new doc's sync, a bare `fyo.db.insert`). No agent tool or route writes the table; the list view has `create: false`. Reads are open.

The prepare tool stores a file with:

```ts
insertInvoiceNowFile(fyo, {
  kind, // 'document' (default) | 'aggregate'
  schemaName, // 'SalesInvoice' | 'PurchaseInvoice'
  document, documentUuid, covers, // covers: an aggregate's [{schemaName, name}]
  version, revisionReasons, // version optional: refused unless latest + 1
  fileType, xml, sha256, // xml: the UTF-8 Buffer or its text; sha256 optional
  preparedAt, preparedBy, preparedByKind, // 'agent' | 'human' | 'delegate' | 'system'
  idempotencyKey, exportRun,
  approvalRef, approvalKind, approvalContentHash, approvalSignatureCheck,
  documentContentHash, identitySource,
  sellerIdentity, unitCodes, validation, // stored as JSON
  mapperVersion,
}); // → { name, version, sha256 }
```

Call it inside the one transaction per document (L13), with `markInvoiceNowPrepared`; it writes the row only and doesn't check the binding. It derives what can be derived: the name `INF-<document>-v<version>`, the version (the latest plus one), `supersedes` (the latest version's name), and `sha256` and `size` from the XML's bytes. The text is stored as given, so `Buffer.from(row.xml, 'utf8')` gives the bytes back exactly, a byte order mark included; bytes that aren't UTF-8 are refused. `latestInvoiceNowFile(fyo, schemaName, document)` gives the latest `{name, version, sha256}` for the re-verify fingerprint. A row's `validation.notes` are as at that preparation: a later credit can change the manifest's `CUSTOMER_ACCOUNTING_BELOW_THRESHOLD`, never a stored row.

How the files are prepared, bound to their approval, revised and kept, and the two agent tools that prepare and read them: [InvoiceNow files](invoicenow-files.md).

The document's schema is stored in the column `documentSchema` (a field named `schemaName` would shadow every Doc's own); the helper takes `schemaName`.

Refused, nothing written (`InvoiceNowFileError`, `code`):

- `INVOICENOW_FILE_INVALID`: a missing or malformed field. One document needs `approvalRef`, `approvalKind`, `approvalContentHash`, `approvalSignatureCheck` (`valid` or `earlierKey`), `documentContentHash` and `identitySource`, and covers nothing; an aggregate lists what it covers. Version 2 on needs `revisionReasons`; version 1 has none.
- `INVOICENOW_FILE_NOT_UTF8`, `INVOICENOW_FILE_HASH_MISMATCH` (a given `sha256` that isn't the bytes').
- `INVOICENOW_FILE_DOCUMENT`: one document that isn't posted, is cancelled, or has another UUID.
- `INVOICENOW_FILE_VERSION_TAKEN`: a given version that isn't next (another preparation got there first).
- `INVOICENOW_FILE_UNCHANGED`: the same bytes as the latest version (a new version only when the bytes change).
- `INVOICENOW_FILE_NAME_TAKEN`: the name is already used (the same document name in the other schema).

## The owner's screen: confirm older invoices' UEN

Invoices posted before Pacioli kept the party's UEN with each one have none stored; the InvoiceNow check flags them `PARTY_LEGAL_ID_NOT_CONFIRMED`. Only the owner may say what the UEN was, from the original invoice, once (`invoiceNowLegacyIdentity` on `POST /api/approvals/settings`; never an agent's). The page `/invoicenow/confirm?party=<party>` (`ui/src/pages/InvoiceNowConfirm.vue`, `ui/src/components/InvoiceNowConfirmForm.vue`) does it for one party, both sides on one page:

- It reads `GET /api/view/invoicenow-older-identity?party` (see [VIEW.md](../agent-tools/VIEW.md)): the party's documents that need the confirmation, oldest first, at most 200 (the confirmation's maximum), and how many there are in all ("And 37 more after these: confirm them next.").
- Every document is ticked; ten are shown, then "Show all". The owner chooses a business, with its UEN or registration number as on the invoice (an overseas business's number counts), or an individual (a private customer files NA; a sole proprietor supplier gives its GST registration number, checked apart), and gives a reason. What is on the party now is said, never filled in: the invoice is what counts.
- For a business with sales listed, the customer's GST registration number as on the sales invoices can be given too. It is optional and goes under the UEN field, with the party's number now shown but never filled in. It is stored on the ticked sales only. It is sent only when a sale is ticked, and the line above Confirm and the done notice say whether it goes on every document or on the sales among them.
- The line above Confirm repeats what will be stored, on how many documents, and that it can't be changed afterwards.
- If a ticked document no longer needs it (confirmed meanwhile, or its file prepared), the server refuses the whole call; the page reads the list again, names the documents that dropped off, says nothing was saved, and keeps the entries.
- After a confirmation, the documents confirmed are listed; what is left is listed again with the entries kept: a document the owner left out stays unticked (never armed with the number just declined for it), and only documents newly listed (past the first 200) come up ticked; with nothing left, "Back to the GST F5 return".
- The entries are kept per party while the app is open: following a document's link and coming back keeps them.
- The owner's only: the page is in `OWNER_PAGES` (a named approver goes home, a viewer to Approvals); the view isn't a viewer's.
- The GST F5 return's "InvoiceNow data" links to it for the owner (#120 L20): each "Confirm older UENs" row, and the owner's line on a "Need details added" or "Check the customer" row, has a "Confirm the UEN" link to its party's page. The readiness check's words for `PARTY_LEGAL_ID_NOT_CONFIRMED` give the agent the same path.

## Printing

On Singapore papers, the party's GST number is labelled GST Reg. No. The separate legal number is labelled UEN only when the printed address says Singapore; otherwise it uses the language's legal-registration label. The same rule applies to statements. Each field prints its own row even if values are equal. Individuals print no NA row. Posted invoices use their legal snapshot; a missing old snapshot stays missing until owner confirmation.

Quotes remain unsupported, as before; quote printing is a separate feature. Unit code, ID shape and missing identity checks here do not claim that an InvoiceNow file is ready or officially validated.
