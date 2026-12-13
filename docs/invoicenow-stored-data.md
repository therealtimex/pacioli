# InvoiceNow stored data (issue 120, slices 2 and 3a)

Pacioli stores the data for later file preparation. These tools do not prepare a file, connect to an Access Point, or send anything.

## Party identity

In Singapore companies, `Party.taxId` is the GST registration number. It is never moved into another field. `Party.legalRegistrationNumber` is the UEN or overseas legal registration number; `Party.isIndividual` marks an individual whose InvoiceNow identifier will be NA. An individual has no legal registration number. These fields do not change a party's GST status.

Use `set_party_legal_identity {party, legalRegistrationNumber, isIndividual, ...writeFields}`. The number may be null. The operation records an audit entry, changes no ledger and needs no posting approval. Later edits do not alter posted invoices.

`get_invoicenow_stored_data {party?}` reads the company Peppol ID, units and up to 500 parties. `truncated` explicitly indicates more parties. To read beyond that list, select an exact party. The review classification of `taxId` is advisory: empty, gst-only (M-prefixed), uen-candidate (only a plausible shape) or review. No classification proves a number belongs to that party. Overseas tax IDs can also be in this legacy list; check their meaning before using them as GST registration numbers.

## Invoice identity and receipt provenance

- `Invoice.documentUuid`: generated on first posting, retained on cancellation and on the same stored record. An amended copy or return is a new record with a new UUID. The migration fills missing UUIDs on previously posted sales and purchase invoices, including cancelled ones. Never-posted drafts remain empty.
- `Invoice.partyLegalRegistrationSnapshot`: Singapore only, JSON `{legalRegistrationNumber: string|null, isIndividual: boolean}`. A draft follows the party; posting fixes it. Older posted documents have null until explicitly confirmed by the owner. Readers must not fall back to today's party for those invoices.
- `PurchaseInvoice.receivedByPeppol` and `supplierDocumentUuid`: Singapore only. Optional receipt provenance, accepted by `create_draft_purchase_invoice` and `update_draft_invoice`, returned by invoice reads. A supplier UUID is distinct from Pacioli's UUID. A stored supplier UUID must have UUID format.

Singapore approvals sign `invoiceNow: {partyLegalIdentity, receivedByPeppol?, supplierDocumentUuid?}`; receipt keys are present only on purchases. Changing legal identity or receipt provenance after approval makes it stale. Non-Singapore posting content is unchanged, including its canonical bytes and hash. UUID and preparation markers are system fields, not editable signed posting inputs.

Read one invoice with `get_invoicenow_stored_data {schemaName, name}` or the normal invoice read tools. System fields cannot be replaced through ordinary document saves. The existing DocumentContent summary shows the signed legal identity and purchase receipt fields; absent identity reads as Not recorded.

## Confirm an older invoice's identity (owner only)

Use the existing authenticated owner endpoint, `POST /api/approvals/settings`:

```json
{
  "invoiceNowLegacyIdentity": {
    "party": "Synthetic Buyer",
    "legalRegistrationNumber": "202612345A",
    "isIndividual": false,
    "documents": [{ "schemaName": "SalesInvoice", "name": "SINV-1001" }]
  },
  "approverId": "owner name",
  "approverKind": "human",
  "reason": "Checked the legal number on the original invoice"
}
```

Use the company's owner approver key; an agent key or named approver cannot do this. Confirm the historical identity explicitly; the operation does not infer it from the party now. Up to 200 posted sales/purchase invoices of that party can be confirmed together. All must lack a snapshot and any preparation marker. Duplicate document references, drafts, other parties, existing identities and prepared documents are refused atomically.

The stored snapshot adds `provenance: {kind: 'confirmed-later', confirmedAt, confirmedBy, approverKind, reason}`. An ApproverAction records the before/after values. No signed approval, ledger row or total is changed. The new identity appears on a reprint; existing approvals remain stored exactly as signed.

## Other master data

- `AccountingSettings.peppolId` (Singapore): `set_company_peppol_id {peppolId, ...writeFields}`; include the four-digit scheme, e.g. `0195:202612345A`, or null to clear.
- `UOM.uneceCode`: `set_unit_unece_code {unit, uneceCode, ...writeFields}` and `list_units`. Two or three letters/digits are accepted; that is a shape check, not validation against the official list. Only Unit defaults to C62. Other units stay empty until explicitly coded. Existing nonempty codes are preserved.

Both setters record audited master-data changes without posting.

## Preparation seam for slice 3b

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

There is no public agent setter. Repeated calls preserve the first preparation timestamp and preparer. File regeneration/versioning is for 3b; this marker alone is not an export audit log.

Any stored marker component counts as prepared. The core refuses cancellation if the company is Singapore and GST registered now **or** was GST registered at preparation. A later GST-settings edit, an in-memory marker edit, or direct cancelled-flag save cannot reopen cancellation. Before preparation, cancellation keeps its existing behavior.

## Printing

On Singapore papers, the party's GST number is labelled GST Reg. No. The separate legal number is labelled UEN only when the printed address says Singapore; otherwise it uses the language's legal-registration label. The same rule applies to statements. Each field prints its own row even if values are equal. Individuals print no NA row. Posted invoices use their legal snapshot; a missing old snapshot stays missing until owner confirmation.

Quotes remain unsupported, as before; quote printing is a separate feature. Unit code, ID shape and missing identity checks in this slice do not claim that an InvoiceNow file is ready or officially validated.
