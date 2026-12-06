# Pacioli agent tools

A small JSON-over-HTTP tool API through which an AI agent does the books.
Every tool runs inside the server process against the company database
through `fyo` and `models`: no raw SQL writes, no direct ledger inserts.

The shape follows Signals' `/api/agent-tools`. The routes are mounted in the
headless server by `server/routes/agentTools.ts`:

```sh
export PACIOLI_APPROVER_TOKEN=$(openssl rand -hex 32)   # needed to approve, and so to post
PACIOLI_DB=./.pacioli/pacioli.books.db yarn server       # 127.0.0.1:7430
curl -s http://127.0.0.1:7430/api/agent-tools
```

**Nothing posts without an approval the agent cannot grant itself.** An approver decides on a separate surface (`/api/approvals`, approver token) or with `yarn approvals`. The check is the core's posting gate, which the server backs with the approval store (`agent-tools/postingGate.ts`): every submit or cancel that posts asks it, whichever code path calls it. See [APPROVALS.md](APPROVALS.md) for the flow, the credentials and the threat model.

**The Human reads the books** through `/api/view/…`: company, trial balance, account ledger, document, VAT lists, bank and agent activity. These are GET only, with the approver token, and write nothing. See [VIEW.md](VIEW.md).

## Transport

| Route | Purpose |
|---|---|
| `GET /api/agent-tools` | Manifest: every tool with its JSON Schema input and the conventions below |
| `POST /api/agent-tools/<tool>` | Call a tool; the JSON body is the tool input |
| `POST /api/agent-tools/invoke` | Same, with `{ "tool": "<name>", "input": { ... } }` |

Send `content-type: application/json` (the server refuses other bodies with 415, and malformed JSON with 400, in the server's `{ error: { code, message } }` shape). Requests are accepted only with a
loopback `Host` (`127.0.0.1`, `localhost`, `[::1]`) unless
`PACIOLI_AGENT_TOOL_TOKEN` is set, in which case `Authorization: Bearer <token>`
is also accepted.

Success: `{ "success": true, "tool", "result", "idempotency"? }`

Failure: `{ "success": false, "tool", "error", "code", "details" }`.
`details.field` names the first bad input path (e.g. `items[2].rate`) and
`details.issues[]` lists every `{ field, message }`.

| Code | HTTP | Meaning |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Input is malformed, or refers to something invalid; see `details.issues` |
| `NOT_FOUND`, `TOOL_NOT_FOUND` | 404 | Unknown document / record type / tool |
| `CONFLICT` | 409 | E.g. invoice already submitted, party already exists |
| `IDEMPOTENCY_KEY_REUSED` | 409 | Key already used with a different input |
| `IDEMPOTENCY_IN_PROGRESS` | 409 | Same key is still running; retry with the same key |
| `BUSINESS_RULE_VIOLATION` | 422 | A rule in `models/` refused the operation (core message kept verbatim) |
| `APPROVAL_REQUIRED` | 428 | `submit_document` on a draft with no approval; call `request_approval` |
| `APPROVAL_PENDING` / `APPROVAL_REJECTED` / `APPROVAL_STALE` | 409 | Approval not decided yet / rejected / covers different content than the draft has now |
| `APPROVAL_INVALID` | 403 | Approval row marked approved, but its decision signature does not verify |
| `POSTING_REFUSED` | 409 | The posting gate refused for a reason other than the approval: a derived posting, `makeAutoPayment`/`makeAutoStockTransfer` on, a document type the approval store does not cover, or a core refusal such as `POSTING_GATE_MISSING` (`details.postingCode`) |
| `PERIOD_LOCKED` | 409 | The document is dated in a closed period (on or before the lock date): it cannot be approved, posted or cancelled. `details.lockDate`, `details.date`. An approver can reopen the period (APPROVALS.md, closing a period) |
| `ACCOUNT_DISABLED` | 409 | The draft posts to a disabled account (`set_account_disabled`): it cannot be approved or posted. `details.accounts` names them. Refused by `request_approval`, `request_batch_approval`, approving, and the core's gate at `submit_document` / `submit_batch` (`stoppedAt.code`) and an in-process submit, whatever approvals exist. A cancel of a posted document is not refused. Move the line elsewhere or enable the account, then request a new approval |
| `APPROVER_SURFACE_DISABLED` | 503 | `PACIOLI_APPROVER_TOKEN` unset, too short or equal to the agent token; nothing can post |
| `FORBIDDEN` / `UNAUTHORIZED` | 403 / 401 | Non-loopback caller without a valid token, or the approver token sent to the agent surface |
| `EXECUTION_ERROR` | 500 | Unexpected failure |

## Conventions

- **Money** is a decimal string (`"1250.00"`), never a JSON number: numbers
  are refused so no float reaches the ledger. Results carry the core's full
  stored precision, trimmed, with at least two decimals (tax lines can carry
  sub-cent values, e.g. `"1119.9888"`).
- **Dates** are `YYYY-MM-DD`. Required wherever a document has a date; there
  is no "today" default.
- **Text is composed (Unicode NFC) and trimmed** on the way in, for every
  tool and the till routes (lead r49). A name typed decomposed (NFD), as macOS
  and some keyboards send Vietnamese, is stored composed, and a lookup by a
  decomposed name finds the composed record. Three file contents are kept as
  sent, because their rows are keyed by their text: `import_bank_statement`,
  `import_journal` and `import_csv`'s `content` (`import_csv` composes each
  cell itself). Records stored decomposed before this aren't rewritten: an
  exact lookup of one by its composed name misses. For a party (and a lead
  or budget) uniqueness already folds the two forms, so `create_party`
  names the existing record (`CONFLICT`); items and accounts have no such
  fold.
  An idempotency key replayed with the same text sent decomposed before this
  change hashes differently now (`IDEMPOTENCY_KEY_REUSED`): use a new key.
- **No hidden defaults that move money.** Invoice lines need an explicit
  `rate` and `tax` (template name or `null`); the item list price is never
  applied silently. Payments need an explicit amount, payment account and
  method. Unknown input fields are refused.
- **Drafts post nothing.** `create_draft_sales_invoice`,
  `create_draft_purchase_invoice`, `update_draft_invoice` and
  `create_draft_payment` save drafts. `submit_document` is the only tool that
  posts (SalesInvoice, PurchaseInvoice, Payment, JournalEntry, and since #18 the stock documents Shipment, PurchaseReceipt and StockMovement), and the
  core's posting gate lets it only with an approved, current approval. `cancel_document` is the only tool that reverses a posting, and
  it needs its own approval (`request_approval` with `action: "cancel"`).
- **Payments are drafts too.** Spike 01's `record_payment` created and
  submitted a payment in one call. Spike 02 replaced it with
  `create_draft_payment` (draft only) so payments go through the same
  approval as invoices. A tool named "record" that only drafts would
  mislead an agent. Calling `record_payment` now returns `TOOL_NOT_FOUND`
  with that explanation.

## Writes: idempotency, caller, reason

Every write tool requires:

- `idempotencyKey` (8–200 chars, `[A-Za-z0-9._:-/]`, unique per intended write)
- `agentId` — who is writing
- `reason` — why, in plain language

The key, caller, reason, request, response and the document acted on are
stored in the company database (`AgentToolCall`, one row per key) **before**
any business document is touched. Query them with `list_agent_actions`.

| Situation | Result |
|---|---|
| Same key, identical input, call completed | Original result, `idempotency.replayed: true`, nothing created |
| Same key, different input | `409 IDEMPOTENCY_KEY_REUSED`, nothing created |
| A key starting with `ui:`, after trimming as keys are stored | `400 VALIDATION_ERROR` on `idempotencyKey`: that prefix is the approval UI's own key space (#11), refused on the agent surface |
| Same key while the first call still runs | `409 IDEMPOTENCY_IN_PROGRESS` |
| Same key after the call failed and created nothing | Re-executed (attempts recorded) |
| Same key after a crash mid-call | Resumed from the document already recorded on the row (no duplicate) |

All tool executions are serialised in-process, so concurrent writes cannot
interleave read-modify-write steps (e.g. invoice outstanding amounts).

## Tools

| Tool | Kind | What it does |
|---|---|---|
| `describe_schema` | read | Fields of a record type (`SalesInvoice`, `Payment`, `Party`, `Item`, …), with child-table fields |
| `get_company_context` | read | Currency, fiscal year, settings, leaf accounts, tax templates, payment methods |
| `create_party` | write | Customer/supplier; `role` required; optional `currency` (ISO code): another than the company's makes its invoices foreign-currency invoices, see [Foreign-currency invoices](#foreign-currency-invoices-5). A name equal to an existing party's or an open lead's, ignoring letter case, extra spaces and compatibility forms (NFKC), is `CONFLICT` on `name` with the existing record. **Its account** (#21): `defaultAccount` if given (a leaf of the role's type in its currency), else the core's default for the role, else the company's one enabled Receivable / Payable account (a TT133 chart: 131 / 331); with several and none named, refused (`VALIDATION_ERROR` on `defaultAccount`, listing them in `details.accounts`: a party always has an account); a `Both` party gets one only when given. India (#24): `gstin` (checked; makes the party Registered Regular) or `gstType`. **Its payment terms** (#45): `paymentTermDays`, whole days 0–3650; 0 or omitted: the company's default for the side |
| `create_item` | write | Non-stock item/service with explicit income/expense accounts and default tax; optional `barcode` (#21: 8, 12, 13 or 14 digits, as the core takes them (EAN-8, UPC-A, EAN-13, GTIN-14), refused otherwise on `barcode`; another item's is refused) and `itemCode` (#21: the code the till's weight barcodes carry, e.g. `21 12345 01250` is item code 12345 weighing 1.250 kg; digits only, another item's is refused (`CONFLICT`), and with weight barcodes on it has the till's `itemCodeDigits`). **One scan, one item:** a barcode or item code that another item has as either, in either spelling (a 12-digit UPC-A is the EAN-13 with a leading 0: the core's `barcodeSpellings`), is `CONFLICT` naming it (`details.item`, the field it's stored in as `details.as`, and its spelling as `details.stored`); an item's own codes may be re-sent. **A barcode the till reads as a weight barcode** (while weight barcodes are on: all digits, the weight barcode's length, starting with its prefix) is `CONFLICT` (`details.reason` `WEIGHT_BARCODE`): the till could never find the item by it. Both accounts are required, even the one an item never posts to: a Sales-only item's `expenseAccount` (your chart's cost of goods, e.g. 632 in a Vietnamese chart), a Purchases-only item's `incomeAccount` (e.g. 5111). The core keeps both on every item, nothing is guessed, and the refusal says so |
| `set_party_1099` | write | United States (#31): mark a supplier a 1099 payee or not, with `form` (NEC, MISC), `box` (NEC 1a; MISC 1, 2, 3, 6, 10) and `tin` (9 digits; `null` removes). The TIN is a **secret input**: the tool-call log keeps it masked (`*****1234`) and hashes it keyed by the company's redaction key; the answer and the AuditRecord (`Party1099Changed`) give `tinLast4` only. Master data: no approval |
| `set_party_gst` | write | India (#24): an existing party's GST registration: `gstin` (checked; makes it Registered Regular) or `null` (no GSTIN; `gstType` Unregistered, the default, or Consumer). A change of GSTIN is `BUSINESS_RULE_VIOLATION` on `gstin` while the party has posted invoices or notes (`details.postedInvoices`: sales, purchase): the GST register reads the party's GSTIN as it is now, not as it was on the invoice, so it would move them between B2B and B2C in a past return. Unregistered to Consumer and back is allowed. Master data: no approval, an AuditRecord (`PartyGstChanged`) with before and after |
| `set_shipping_bill` | write | India (#52): a posted export sales invoice's shipping bill (`salesInvoice`, `portCode` of six letters or digits, stored in capitals, `billNumber`, `billDate`; `fobValue`, in the company currency, and `customsRate` recorded, not used: the returns use the invoice's value at its own rate). One per invoice: adds it (`ShippingBillAdded`) or replaces the recorded one's values (`ShippingBillChanged`, before and after; an omitted `fobValue` or `customsRate` is cleared). Posts nothing and needs no approval: the bill is not posting content, so the invoice's `contentHash` does not move, posted or not. The bill records `enteredBy` Agent and the `agentId`. Refused `BUSINESS_RULE_VIOLATION` with `details.coreCode`: `SHIPPING_BILL_INVOICE_INVALID` (a draft, not an export, a credit note, cancelled, naming which; on `salesInvoice`), `SHIPPING_BILL_PORT_CODE_INVALID` (on `portCode`). No tool deletes a bill; the Human's delete is audited (`ShippingBillDeleted`), and an invoice with a bill isn't deleted before it (`SHIPPING_BILL_ON_INVOICE`) |
| `update_item` | write | An item's `rate` (its own price; `"0.00"` is none; never negative, the core's rule), `description` (`null` clears it), `incomeAccount` and `expenseAccount` (by code or name; a leaf, never a group, which is refused naming its accounts; a stock item's expense side is its Stock Received But Not Billed account); nothing else. Master data: no approval, an AuditRecord (`ItemChanged`) with before and after. Existing drafts keep their lines' accounts. A pricing rule's amount limits are judged on the item's rate when there's no price list (`pricingRuleBasis`), so it's the remedy the coupon refusal names; a draft whose pricing that changes is refused as stale at submit (#15). `barcode` (#21) too: unique, null clears it; and `itemCode` (#21, as for `create_item`; null clears it) |
| `list_group_account_references` | read | The settings and masters that name a group account (core r9 `groupAccountReferences`), each with `fix`, the tool that points it at one of the group's accounts where there is one; and `entriesOnGroups`, the count of live ledger entries already on accounts that are groups now. A posting into a group is refused: `BUSINESS_RULE_VIOLATION` with `details.coreCode: GROUP_ACCOUNT_POSTING` and `groupAccounts`, naming the account, where the document took it (a line, a field or a setting) and how to fix it: an item's account with `update_item`, then the draft's lines sent again (`update_draft_*` re-derive each line's account; the tools take no line account), a stock setting with `update_inventory_settings`; then request approval again, since the approval named the group |
| `get_received_not_billed` | read | Goods received not yet invoiced as at `asOf` (Inventory Settings' `stockReceivedButNotBilled`; Vietnam 3389), by receipt (core r9 `receivedNotBilled`): received, billed, `open`, `priceDifferences`; `unattributed`; the account's `balance`, and `ties` |
| `update_accounting_settings` | write | `enablePartialPayment`; the pricing switches `enablePricingRule`, `enableCouponCode`, `enableDiscounting` and the `discountAccount` (a leaf Expense or Income account; #15); and the accounts the core posts foreign-currency differences to: `exchangeGainAccount`, `exchangeLossAccount`, `exchangeRevaluationAccount` (by code or name, leaf accounts in the company currency: the gain an Income account, the loss an Expense account, the revaluation account Equity or Liability, not a receivable or payable; e.g. `515-08` / `635-08` where the chart has them); India (#24): `gstin`, the company's GSTIN (checked; `null` clears it; in before and after only for India); and the default payment terms `salesPaymentTermDays` / `purchasePaymentTermDays` (#45: whole days 0–3650; 0 or null none). At least one; returns before and after and, when something changed, its `auditRecord` (SettingChanged). No other tool sets them. India (#52): `defaultExportType` (`WPAY`, `WOPAY`, or `null`: the type a new sales invoice to a customer abroad takes) and `exportLuts` (every LUT filed, `{ arn, fromDate, toDate }`, whole rows (a row missing one refuses the whole save), replacing the list; `[]` clears it; a LUT ending before it starts or an ARN given twice is `VALIDATION_ERROR` on its row). `purchaseOrderApprovalAbove` (#53) is refused (`BUSINESS_RULE_VIOLATION`): the sign-off threshold is set on the approver surface only |
| `get_chart_of_accounts` | read | The chart as a tree, depth first (siblings by code, then name): `accountNumber`, `rootType`, `accountType`, `isGroup`, `parentAccount`, `level`, `currency`, `disabled`, `ledgerEntries` (rows on the account itself, live or reverted) and `balance` (live rows of it and everything under it). `account` for one subtree, `rootType`, `includeDisabled` (default true). See [Chart of accounts](#chart-of-accounts-7) |
| `create_account` | write | Add an account under a group (`parentAccount` by name or code; root type inherited; `accountType` and `currency` the parent's unless given; `accountType: null` only under a parent without a type, since the core gives an untyped account its parent's; `isGroup` required; optional `accountNumber`). A name or code already in the chart: `CONFLICT`, `accountCode: ACCOUNT_EXISTS`. That includes a code in the name (`1113 - …` when 1113 exists, as another account's number or name), since two accounts with one code would make every lookup of it ambiguous. Codes are compared without regard to letter case (`1113a` and `1113A` collide); an `accountNumber` that differs from the code in the name is refused. `rename_account` applies the same rule to the new name. A leaf or disabled parent is refused on `parentAccount`. A name that is another account's label (#48, compared ignoring case and compatibility forms) is refused on `name` (`BUSINESS_RULE_VIOLATION`, the core's words). AuditRecord `AccountAdded` |
| `rename_account` | write | Rename an account nothing refers to yet; its sub-accounts follow. An account that ledger rows, drafts, posted documents, items, parties, tax templates, settings or bank statements name is refused (`ACCOUNT_IN_USE`, with `usage`). A new name that is another account's label (#48) is refused on `newName` (`BUSINESS_RULE_VIOLATION`, the core's words). AuditRecord `AccountChanged` |
| `set_account_disabled` | write | `disabled: true` stops an account taking new drafts; `false` enables it again. Disabling needs a zero balance (`ACCOUNT_HAS_BALANCE`), no open drafts, defaults or unreconciled bank lines naming it (`ACCOUNT_IN_USE`) and no enabled sub-account (`ACCOUNT_HAS_CHILDREN`); budget lines don't block it (#43). Enabling under a disabled group: `ACCOUNT_PARENT_DISABLED`. AuditRecord `AccountChanged` |
| `change_account_type` | write | Change `accountType` and/or `isGroup`. An account with ledger entries, posted or cancelled, cannot change type (`ACCOUNT_HAS_ENTRIES`); drafts or budgets naming it refuse it too (`ACCOUNT_IN_USE`), a group with sub-accounts cannot become a leaf, a leaf that anything names cannot become a group. AuditRecord `AccountChanged` |
| `list_account_type_mismatches` | read | Typed accounts whose root type doesn't fit their account type (see [Account types and roots](#account-types-and-roots-18)), with the roots each type belongs under and the table (`rules`). Read-only: nothing is changed |
| `get_party_statement` | read | #45: a customer's (or supplier's) statement for fromDate..toDate, and its ageing as at toDate. See [Statements and the overdue list](#statements-and-the-overdue-list-45) |
| `list_overdue` | read | #45: open documents past due as at a date, by party, with days overdue and outstanding. Lists only: sending a reminder is outside Pacioli |
| `create_recurring_template` | write | #41: a recurring template: what to draft (`documentType` SalesInvoice, PurchaseInvoice or JournalEntry; `body` as that draft tool takes it, without date, or `fromDocument`) and when (weekly; monthly, quarterly or yearly on `dayOfMonth`). See [Recurring documents](#recurring-documents-41) |
| `update_recurring_template` | write | #41: a template's body, `endDate` or `count`, for the periods not drafted yet |
| `set_recurring_template_disabled` | write | #41: stop or resume drafting from a template |
| `draft_due_recurring` | write | #41: draft every recurring document due as at `asOf` (at most 12 per template per call); lists them for `request_batch_approval` |
| `redraft_recurring_period` | write | #41: draft one period again (skipped, discarded or cancelled), with who and why |
| `list_recurring_templates` / `get_recurring_template` | read | #41: templates, next due, what is due as at a date, the last drafted and its status; one with its body and runs |
| `delete_account` | write | Delete an account that was never used. Ledger entries: `ACCOUNT_HAS_ENTRIES` (disable it instead); anything else naming it: `ACCOUNT_IN_USE`; sub-accounts: `ACCOUNT_HAS_CHILDREN`; a root: `ACCOUNT_IS_ROOT`. AuditRecord `AccountDeleted` keeps the account as it was |
| `get_number_series` | read | Per document type (`SalesInvoice`, `PurchaseInvoice`, `Payment`, `JournalEntry`, …): `defaultPrefix` and each series with `prefix`, `padZeros`, `start`, `lastIssued`, `nextNumber`, `nextName`, `minimumNextNumber` and `documents`. See [Number series](#number-series-9) |
| `get_number_series_history` | read | `schemaName`, exact `prefix`, `from`, `to`: the series' draft, posted, cancelled and discarded numbers, by original document date (inclusive), in numeric order. A discarded number keeps its time, who, reason and insert-only audit record. See [VIEW.md](VIEW.md#number-series-history-81) |
| `get_contacts` | read | The company's email, phone and address as documents print them and, with `party`, that party's. An address comes as its fields plus `lines` and `formatted`, in the country's postal order. See [Addresses and contacts](#addresses-and-contacts-10) |
| `set_party_contact` | write | A customer's or supplier's `email`, `phone` and `address`: omit to keep, `null` to clear; an address is given whole and replaces the current one. Unknown party `NOT_FOUND` on `party`; bad email or phone, unknown `address.country` or Indian `address.state` `VALIDATION_ERROR` on that field. AuditRecord `ContactChanged` |
| `set_company_contact` | write | The same for the company, in Print Settings (what documents print). The sign-in email in Accounting Settings is not changed. AuditRecord `ContactChanged` |
| `get_tax_templates` | read | The tax templates (or one, `name`): rows (account and code, payment account, rate), total rate, the documents whose lines name it (`usedBy`, `lineCount`), item defaults, and `frozen`. See [Tax templates](#tax-templates-8) |
| `create_tax_template` | write | A template of one or more rows, each a `rate` (decimal string, 0–100) on an `account` (name or code), with an optional `paymentAccount`, and for a US company an optional `jurisdiction` and `jurisdictionType` (State, County, City, District; #30). A name taken (letter case ignored) `CONFLICT` on `name`; a Vietnam VAT name, a bad rate or account `VALIDATION_ERROR` on that field (`details[1].account`, …). AuditRecord `TaxTemplateAdded` |
| `update_tax_template` | write | Replace the rows of a template no document line names yet. A used one is refused, `CONFLICT` `TAX_TEMPLATE_IN_USE` on `template`, listing the documents: make a new template. AuditRecord `TaxTemplateChanged` |
| `create_cost_center` / `update_cost_center` | write | #42: a cost centre, in a tree (`parent`, a group; `isGroup`; `disabled`). See [Cost centres and projects](#cost-centres-and-projects-42). AuditRecord `CostCenterAdded` / `CostCenterChanged` |
| `create_project` / `update_project` | write | #42: a project (`party`, `status` open or closed, `disabled`). AuditRecord `ProjectAdded` / `ProjectChanged` |
| `list_dimensions` | read | #42: the cost centres as a tree and the projects, disabled ones marked (or left out: `includeDisabled: false`) |
| `get_print_data` | read | What a sales invoice, purchase invoice (credit and debit notes included), payment, sales order (an order confirmation) or purchase order (#47) prints: its stored values, the company and party with their printable addresses, an order's own status, expected date and payment terms (`order`), and `watermark` (`DRAFT`, `CANCELLED`, or null once submitted or confirmed). See [Printing](#printing-6) |
| `print_document` | read | The PDF of the same documents, drawn from `get_print_data` only: `pdfBase64`, `fileName`, `bytes`, `pages`, `sha256`. Japanese, Chinese or Korean text needs a font in the data folder's `fonts/`, else `FONT_MISSING`. See [Printing](#printing-6) |
| `print_till_receipt` | read | The 80 mm receipt of a till sale (#21): a PDF and its model, from the sale's invoice (draft or posted), its `TillSession` and the session's payments against it. No DRAFT mark; never called a tax or VAT invoice. Cash shows as tendered, with the change, from the cash payment's stored `cashTendered`. See [The till receipt](#the-till-receipt-21) |
| `print_party_statement` | read | A customer's or supplier's statement of account (#45) as an A4 PDF: `get_party_statement`'s statement, unchanged, drawn with the company and the party, the period, the opening balance, each line with its running balance, the closing balance, the open items by due date (days overdue, outstanding, their total the ageing total) and the ageing table; en/vi/pl, the company's number format. See [The statement PDF](#the-statement-pdf-45) |
| `attach_source` | write | Attach a source file (PDF, image, XML, CSV, Excel; at most 10 MB) to a draft invoice, payment or journal entry, base64 in `contentBase64`, its type in `mediaType`. Kept in the data folder by SHA-256; the same name replaces. HTML and SVG refused. AuditRecord `SourceAttached`. See [Source files](#source-files-36) |
| `detach_source` | write | Remove a source file from a draft. AuditRecord `SourceRemoved` |
| `list_sources` | read | The source files of a document: `fileName`, `mediaType`, `bytes`, `sha256`, sorted by name |
| `set_number_series` | write | Create a series or move its next number (`nextNumber`, required for a new one; `padZeros` only when new), and/or make it the type's default (`setAsDefault`, required). Never renames a document; a `nextNumber` below `minimumNextNumber` is refused (`VALIDATION_ERROR` on `nextNumber`, `seriesCode: NUMBER_ALREADY_USED`); another type's prefix `CONFLICT` (`SERIES_OTHER_TYPE`); a different `padZeros` on an existing series `SERIES_PAD_FIXED`. AuditRecord `NumberSeriesChanged` |
| `create_draft_sales_invoice` | write | Draft sales invoice (posts nothing); result shows totals, taxes and `contentHash`. For a party in another currency, rates are in that currency and `exchangeRate` is required (`VALIDATION_ERROR` on `exchangeRate` without it, and with it on a company-currency invoice); see [Foreign-currency invoices](#foreign-currency-invoices-5). India (#52): `gstExport` `WPAY` / `WOPAY` / `none`; omitted, the company's `defaultExportType` when the customer's billing address is outside India, else none. The result shows `gstExport` and, for an export, its `shippingBill` (null until `set_shipping_bill`). An export the core would refuse at submit (`EXPORT_ADDRESS_NOT_FOREIGN`, `EXPORT_TAX_MISMATCH`, `EXPORT_LUT_MISSING`, `EXPORT_RETURN_MISMATCH`) is refused by `request_approval` too, `BUSINESS_RULE_VIOLATION` on `name` (the field it was given) with `details.coreCode` and `details.fix` (`gstExport`, the field to change), before anyone approves; `request_batch_approval` the same, on `documents[i].name`. `gstExport` is part of what an approval signs: changing it after approval makes the approval stale |
| `create_draft_purchase_invoice` | write | Draft supplier bill (posts nothing); lines post to the item's expense account. Foreign currency as for sales invoices |
| `update_draft_invoice` | write | Replace a draft's party, date and lines; lists the approvals this made stale. A till session's invoice is refused (`DRAFT_IN_TILL_SESSION`). The three draft tools take an optional `dueDate` (#45; see [Statements and the overdue list](#statements-and-the-overdue-list-45)). India sales invoices take `gstExport` as `create_draft_sales_invoice` does (omitted: the party's default again) |
| `create_draft_quote` | write | A sales quote for a customer: an offer that never posts. Lines as for a sales invoice (rate and tax stated). See [Quotes](#quotes-12) |
| `update_draft_quote` | write | Replace a quote's customer, date, lines and terms; invoices already made from it are not changed |
| `get_quote` | read | One quote: lines, totals, terms, the invoices made from it with their status, and (#75) the sales orders made from it with `orderedAs`, the order it became |
| `list_quotes` | read | Quotes, newest first, with their invoices, orders and `orderedAs` (#75); `party`, `invoiced` and `ordered` (true/false), `limit` |
| `create_draft_sales_order` / `create_draft_purchase_order` | write | #47: a draft order (never posts, never approved itself): party, `date`, `expectedDate?`, lines as for an invoice of that side (item, quantity, rate, tax; `unit`), `paymentTermDays?` (copied to the invoices made from it), `terms?`; a party in another currency gives `exchangeRate`, as an invoice does. See [Orders](#orders-47) |
| `update_draft_order` | write | #47: replace a **draft** order's content; a confirmed one changes only with `amend_order`. #53: `approvalsInvalidated` lists the purchase order's `confirm` approvals the new content made stale, as `update_draft_invoice` does |
| `confirm_order` / `close_order` / `cancel_order` | write | #47: the core's recorded actions (AuditRecord `OrderConfirmed` / `OrderClosed` / `OrderCancelled`, with the agent and its reason). Confirmed: lines locked, documents can be made. Closed: nothing more expected. Cancelled: only while nothing made from it has posted. #53: a purchase order whose total in the company currency is above the sign-off threshold is confirmed only with an approved `confirm` approval (`APPROVAL_REQUIRED` otherwise; see `APPROVALS.md`, "Purchase order sign-off"); a signed-off order may then only be reduced (`amend_order`, `AMEND_NEEDS_SIGNOFF`) |
| `amend_order` | write | #47: change a confirmed order's lines (quantity in the stock unit, rate, tax) or add one; recorded (`OrderAmended`, before and after). The way out of an over-quantity refusal, besides `close_order`. #53: on a purchase order confirmed with a sign-off, only a reduction; anything else is `BUSINESS_RULE_VIOLATION` (`details.reason` `AMEND_NEEDS_SIGNOFF`), the core's words naming what changed and both totals |
| `get_order` / `list_orders` | read | #47: an order with progress per line (ordered, delivered and billed net of posted returns, returned, in drafts; `toDeliver`, `toBill`), its state (open, partly done, delivered, billed, completed; #75: an order with no stock-tracked line, `deliverySide` false, is to bill, partly billed or completed; a closed or cancelled order's state is `closed` or `cancelled`, the lines keep the detail) and the documents made from it; the list: `filter` open (default) / toDeliver / toBill / all, `side`, `party`. #53: each purchase order's `signOff` `{ required, threshold, companyTotal, approval }` (null on a sales order; see Orders) |
| `draft_invoice_from_order` / `draft_shipment_from_order` / `draft_receipt_from_order` | write | #47: from a confirmed order, what is left (or `lines: [{ orderItem, quantity }]`), at `date` (and `location` for stock); linked to the order; approved and posted as usual |
| `convert_quote_to_order` | write | #47: a draft sales order from a quote (its customer, lines, rates, taxes, terms), linked to the quote |
| `convert_quote_to_invoice` | write | A draft sales invoice from a quote, with its lines, stated rates and taxes, and `quote` linking back. Once per quote unless `allowAnother`; `totalsDiffer` when the invoice computes a total differently |
| `create_price_list` | write | A price list for `Sales`, `Purchases` or `Both`: a rate per item and unit (by default the item's). Master data, no approval. See [Price lists](#price-lists-14) |
| `update_price_list` | write | Enable or disable a list, change what it is for, add or replace rates (`setPrices`), remove rates (`removePrices`); returns before and after |
| `get_price_list` | read | One list: what it is for, enabled, its rates by item and unit |
| `list_price_lists` | read | The lists by name, with how many rates each has; `for` (Sales or Purchases), `includeDisabled` |
| `create_lead` | write | A lead (prospect): name, email, mobile, status (default Open). Refused if a lead or party of that name exists. See [Leads](#leads-13) |
| `update_lead` | write | A lead's status, email or mobile (null clears); not a converted lead; returns before and after |
| `get_lead` | read | One lead, with the customer made from it (or null) |
| `list_leads` | read | Leads by name, with status and customer; `status`, `limit` |
| `convert_lead_to_customer` | write | A customer Party from a lead (name, email, mobile as phone, address) with `fromLead` linking back; the core marks the lead Converted. Once per lead |
| `create_pricing_rule` | write | A price discount on named sales items: a fixed `rate`, a `percentage` off, or an `amount` off per unit; quantity, amount and date limits, priority, coupon-only. See [Pricing rules](#pricing-rules-and-coupon-codes-15) |
| `update_pricing_rule` | write | Enable or disable a rule, or change its fields (left-out fields stay); before and after |
| `get_pricing_rule` | read | One rule, with the coupon codes that name it |
| `list_pricing_rules` | read | Rules by name; `item`, `includeDisabled` |
| `create_coupon_code` | write | A coupon code for a coupon-only rule: dates, amounts, use limit |
| `update_coupon_code` | write | Enable or disable a code, a later or earlier end, a new use limit (not below the uses so far) |
| `list_coupon_codes` | read | Codes with their rule, dates, use limit, uses so far and remaining |
| `create_loyalty_program` | write | A loyalty program: dates, tiers (points per unit of an invoice total from a minimum spent), a point's value, expiry days, the Expense account redemptions are debited to, a use limit. See [Loyalty](#loyalty-programs-16) |
| `update_loyalty_program` | write | Enable or disable, a new last day, a use limit; before and after |
| `get_loyalty_program` | read | One program, with its customers |
| `list_loyalty_programs` | read | Programs by name, with how many customers each has |
| `set_customer_loyalty_program` | write | Enrol a customer in a program, or take it out (null); before and after |
| `get_customer_loyalty` | read | A customer's program, the points redeemable as at a date (expired points left out), the recorded balance, and each points entry |
| `create_unit` | write | A unit of measure (Box, Pack, Litre); `whole` for whole quantities only. Master data. See [Units](#units-of-measure-17) |
| `list_units` | read | The units, whether each is whole, and every item conversion (item, stock unit, unit, factor) |
| `set_item_units` | write | An item's conversions: how many stock units one of another unit holds (Box = 12 Unit). Replaces the list; returns before and after |
| `get_item_units` | read | An item's stock unit and its conversions |
| `create_draft_credit_note` | write | Draft credit note (sales) or debit note (purchase) against a submitted invoice. Omit `lines` to return everything still returnable on every line, or list `{ item, quantity, line? }` to return part (`line` only when the item is on two lines, e.g. one per cost centre). Lines repeat the invoice line's rate, tax, account and item discount %; an invoice discount % is repeated too. The note is the core's return document (`getReturnDoc`); the tool never sets a rate. A line can be returned up to what posted and draft credit notes have not returned; the core refuses an over-return when the note is submitted. A note that returns everything still unreturned takes the invoice's remaining amounts, tax and discount exactly (`creditNote.exact`), so the invoice and its notes net to zero. Posted through the same approval and `submit_document`; it reduces the invoice outstanding. Discounts given as amounts and discount after tax are refused |
| `create_draft_payment` | write | Draft payment against one submitted invoice: `invoiceType` `SalesInvoice` (receive) or `PurchaseInvoice` (pay); full or partial. A foreign-currency `cashAccount` (e.g. a USD `1122-xx`) is refused at draft time (`BUSINESS_RULE_VIOLATION`, `fxCode: FOREIGN_ACCOUNT_NEEDS_JOURNAL`): book it with `create_draft_journal_entry`, see [JOURNAL_RECIPES.md](JOURNAL_RECIPES.md) §8. **An invoice in a foreign currency** is settled by a draft journal entry instead (`payment: null`, `journalEntry`, `drafts`): `amount` in the invoice's currency, `exchangeRate` the payment's rate (required), `cashAccount` in the company currency or the invoice's; see [Foreign-currency invoices](#foreign-currency-invoices-5) |
| `discard_draft` | write | Delete a draft that must never post (`schemaName`: one of the posting types, the stock documents included). Only a draft never submitted, and that nothing could still post: a pending approval or batch, or an approved one holding its current content that no submit was refused under (lead's discard rule, APPROVALS.md). A stale, rejected, superseded or lapsed one is fine, and an approved one under which a submit was refused **lapses** with the discard (`lapsed` in the result). Otherwise `CONFLICT` with `details.draftCode`: `DRAFT_SUBMITTED`, `DRAFT_CANCELLED`, `DRAFT_IN_APPROVAL` (with the `approvals` and `batches` in the way) or `DRAFT_LINKED` (a bank line links to it other than as its one Drafted line: `bankLines`; or another record points to it). A delete the database refuses for another reason is `EXECUTION_ERROR` with `draftCode: DISCARD_FAILED` and its message in `details.cause`. A draft made from a bank line is discarded, and its `Drafted` line released to `Unreconciled` in the same transaction (`releasedBankLine` in the result). Returns, and the action log keeps, the draft's `contentHash`, `sourceHash` (its saved rows) and `snapshot` as an approval would show it. Its number is not reused . A till session's document is refused (`DRAFT_IN_TILL_SESSION`, VIEW.md "The till") |
| `update_party_account` | write | #21: a party's receivable or payable account (the one its new invoices post to, and a till sale's customer needs): a leaf, enabled account of the role's type in the party's currency; posted invoices keep theirs. Audited (SettingChanged) |
| `update_party_payment_terms` | write | #45: a party's payment terms, `paymentTermDays` (whole days 0–3650; 0 or null clears them, so the company's default applies). New drafts take them, and so does a draft whose date or party changes; existing drafts and posted invoices keep their due date (no cascade). Audited (SettingChanged) |
| `set_till_settings` | write | #21: the till's default (walk-in) customer and location (its POS profile: the one there is, or a new "Main till"), the weight-barcode format, the cash and over/short accounts, each payment method's account. All checked first, nothing saved if one fails; a first profile is refused while the unnamed till has a session not posted. Audited (SettingChanged) Turning weight barcodes on, or a new `itemCodeDigits`, while items carry an item code of another length is refused (`VALIDATION_ERROR` on `weightBarcode.itemCodeDigits`, naming the first 20 and the count): fix them with `update_item` first. So is a setting under which an item's barcode would read as a weight barcode (`VALIDATION_ERROR` on `weightBarcode`, naming them). The rule is the till page's own (`parseScan`); `agent-tools/till/weightBarcode.ts` copies it, and `ui/tests/testWeightBarcodeRule.spec.ts` checks the two agree. |
| `list_till_sessions` | read | #21: the till sessions, newest first (`status`, `till` to filter): cashier, status, opened and closed, sales kept, their total, the batch, and whether the ledger ties once posted. Agents only read the till: it opens, sells and closes through the Human's till routes (VIEW.md "The till") |
| `get_till_session` | read | #21: one session as `GET /api/view/till-sessions/:name` gives it: counts, every sale (returns and discarded ones with who and why), expected cash per method while open, the difference, the batch's till section and the tie |
| `request_approval` | write | Pending approval bound to the content hash and the `action` (`submit`, default: post a draft; `cancel`: reverse a posted document); returns the open one if it already exists. A journal entry that would not post balanced is refused (`VALIDATION_ERROR` on `name`, with its debit, credit and the cause); so is a stock draft valuation would refuse at posting (`BUSINESS_RULE_VIOLATION` on `name`, #63; see Stock). #53: `action: "confirm"` with `schemaName: "PurchaseOrder"`, a draft purchase order's sign-off; its result adds `order` (what is signed) and `signOff` (see Orders) #70: a cancel may name its `replacement` `{ schemaName, name }` (same type and party, not cancelled; else `VALIDATION_ERROR` on `replacement`), shown to the approver apart from what is approved and not signed; asking again while it's pending changes it. |
| `get_approval` / `list_approvals` | read | Approval `action`, status, `effectiveStatus` (adds `stale`, `posted`, `invalid`), `snapshotValid`, decision, snapshot, and `imbalance` (debit, credit, cause) when the journal entry it approves does not balance; `get_approval` also names a disabled account the current draft would post to before Post (`postsToDisabled: [{ schemaName, name, accounts }]`, as a batch's detail; absent when none, and not checked by the list); filter by `action`. #53: a `confirm` approval carries `order`, what it signed (party, date, currency, `exchangeRate`, line count, `netTotal`, `grandTotal`, `companyTotal`) and the order's `status` now; once used its `effectiveStatus` is `posted` |
| `submit_document` | write | Post a draft `SalesInvoice`, `PurchaseInvoice`, `Payment`, `JournalEntry`, `Shipment`, `PurchaseReceipt` or `StockMovement` (#18); the posting gate needs an approved, current approval; result includes ledger entries and the approval |
| `request_batch_approval` | write | One pending approval (`APB-…`) for many drafts (up to 5000), in posting order: each draft's content hash, a batch hash, and a summary for the approver (counts, debit and credit per account with the generated exchange-difference lines, date range, `balanced`, and `unbalanced` journal entries). A journal entry that would not post balanced is refused, and no batch is created (`VALIDATION_ERROR`, one issue per entry). The same open batch is returned for the same drafts and content. See [APPROVALS.md](APPROVALS.md#batch-approval-spike-04) |
| `get_batch_approval` / `list_batch_approvals` | read | Batch status, `effectiveStatus` (adds `stale`, `partly-posted`, `posted`, `invalid`), summary, decision, how many documents are posted; `includeItems`, `checkCurrent` (with it, `postsToDisabled`: unposted items that post to an account disabled since, which Post would stop at) |
| `submit_batch` | write | Post the drafts of an approved batch in order, each through the posting gate; skips documents already posted from it, stops at the first refusal (`stoppedAt`), `limit` to post in parts |
| `cancel_document` | write | Cancel a posted `SalesInvoice`, `PurchaseInvoice`, `Payment`, `JournalEntry`, `Shipment`, `PurchaseReceipt` or `StockMovement` (the core writes reversing entries); needs an approved, current **cancel** approval; a submit approval never counts; an invoice with posted payments is refused until they are cancelled; a payment or journal entry that a reconciled bank line clears is refused by the core (`CONFLICT`, `details.bankCode` `BANK_DOCUMENT_RECONCILED`): `unreconcile_bank_line` first. A payment is cancelled whatever its invoice's outstanding now is (e.g. after a later payment settled it): the cancel reverses what it posted, and `invoice.outstandingBefore` / `outstandingAfter` show the amount coming back |
| `list_outstanding_invoices` | read | Unpaid / partly paid sales invoices (receivables) and the total (company currency). A foreign-currency invoice also has `foreign: { currency, exchangeRate, grandTotal, outstanding }`, and `foreignOutstanding` totals those per currency |
| `list_outstanding_purchase_invoices` | read | Unpaid / partly paid purchase invoices (payables) and the total |
| `get_setup_status` | read | Whether the company exists: `setupNeeded: false` and the company (name, country, currency, fiscal year start and end, date format); or, on a server started for the setup page with no company yet (#25), `setupNeeded: true` and `claimDone`. The Human creates the company on the setup page with the approver token; agents cannot. Every other tool answers `SERVICE_UNAVAILABLE` (`details.setupRequired: true`) until then |
| `get_trial_balance` | read | Trial balance for `fromDate`..`toDate` (both inclusive), exact totals, `balanced`. Each row has `accountNumber`. `byParty: true` gives a row per account and party (opening and closing net per party, on its side); `excludeClosingEntries: true` leaves closing entries out: those typed "Closing Entry" and the closes recognised by their accounts (the rule `get_profit_and_loss` and the statements use, #49: on a month's or the fiscal year's last day, TT133's 911 entries included), and with `closingAccounts`, e.g. `["911"]`, every journal entry through those accounts (a close dated within a month) |
| `list_statutory_forms` | read | The statutory forms the regional packs define (#32), e.g. Vietnam's B01a-DNN and B02-DNN: id, names, basis, kind (`position`: give `asOf`; `period`: give `fromDate`, `toDate`), columns, `status` (`preview` until a local accountant has reviewed it), and whether it `applies` to this company |
| `get_statutory_form` | read | Evaluate one: every line's code, labels, amount per column, `source` (accounts by code with a measure and side, a formula, a statement figure, or none with the reason) and `trace` (the accounts and parties it was built from); `coverage` and `leftOut` for the chart's accounts no line takes. Account figures come from `get_trial_balance`, statement figures from the statement tools. `format: "csv"` gives the form in its own layout and language. See [docs/statutory-forms.md](../docs/statutory-forms.md) |
| `get_profit_and_loss` | read | Profit and loss for `fromDate`..`toDate` in periods (`periodicity` `monthly` (default), `quarterly` or `yearly`, counted from `fromDate`; the last period ends at `toDate`; at most 120; #72: `none` is one period, the whole range). `periods` with a `label` (`2026-10`, or the dates); `income` and `expense` each give their account tree in order (`level`, `isGroup`, `parentAccount`) with `amounts` per period and a `total`, and the section total; income is credit − debit, expense debit − credit; `netProfit` per period and in total. Posted closing entries are left out (`closingEntries: "excluded"`), so a closed year shows its activity: the same entries the cash flow statement and the statement of changes in equity recognise (type `Closing Entry`, or a close by its accounts, see [Closing entries](#cash-flow-and-changes-in-equity-28-29); #49); `includeClosingEntries: true` counts them. `compare` (`previousPeriod`, or `previousYear` for a range of at most a year) adds `comparative` figures to every row and total, in the same periodicity, with the comparison dates and periods at the top. Built on `reports/ProfitAndLoss`. Net profit equals the trial balance's income and expense accounts for the same dates. #42: `costCenter` / `project` (null: the rows without one; a group centre takes its descendants) filter it; `groupBy` (`costCenter` \| `project`) gives one column per value found in the range, then `Unassigned`, then the total, over the whole range (not with `periodicity`, `compare` or a filter). The columns add up to the total, account by account, and closing entries are left out unless `includeClosingEntries` (a year's close would otherwise land in Unassigned). See [Financial statements](#financial-statements) |
| `get_balance_sheet` | read | Balance sheet as at `date`: `asset`, `liability` and `equity` account trees with a `balance` each and the section totals. The profit not yet closed into equity is carried into it: `equity.profitBroughtForward` (before `periodStart`) and `equity.profitForPeriod` (`periodStart`..`date`, = `get_profit_and_loss`); `periodStart` defaults to the start of the fiscal year that contains `date`. `totalLiabilityAndEquity`, and `balanced` (= `totalAsset`). `compare` (`previousPeriodEnd`: the day before `periodStart`, by default the previous fiscal year's closing date; or `sameDateLastYear`) or `compareDate` adds a comparative column: `comparativeBalance` on each account, `comparativeTotal` on each section, `equity.comparative`, and the comparative totals in `comparative`. Built on `reports/BalanceSheet` |
| `get_general_ledger` | read | Ledger lines for `fromDate`..`toDate` across accounts, filtered by `account` (name or code; a group takes every account under it), `party`, `referenceType` and/or `referenceName`; date order, then posting order, with a running balance. `openingBalance`, `totals` (the whole period, not the page) and `closingBalance` = opening + debits − credits. Paged: `count`, `limit` (default 500, at most 5000), `offset`, `nextOffset` (`null` on the last page), `broughtForward` / `carriedForward` for the page. An unknown account, party or (with `referenceType`) document is `NOT_FOUND`. #42: `costCenter` / `project` filter the rows (null: without one; a group centre takes its descendants), each line gives its `costCenter` / `project` when set (in the JSON; the CSV's columns are unchanged), and `groupBy` adds `byDimension`, the period's matching rows per value then `Unassigned` (debit, credit, balance). By a centre, an account's period totals equal that centre's column in the grouped P&L. Built on `reports/GeneralLedger` |
| `get_cash_flow_statement` | read | Cash flow statement, indirect method, for `fromDate`..`toDate` in periods (`periodicity`, `compare` as `get_profit_and_loss`). `operating` (`netProfit`, then `adjustments` for non-cash items and `workingCapital` changes), `investing` and `financing` each list `lines` with their `accounts`, per period and in total; `unclassified` holds any balance-sheet movement with no classification. `netCashFromActivities`, `exchangeEffect` (unrealised exchange differences on foreign-currency cash; those on other accounts are the `unrealisedExchange` adjustment), `netChange`, `openingCash`, `closingCash` and `reconciles`. `basis` shows how every balance-sheet account is classified and why. See [Cash flow and changes in equity](#cash-flow-and-changes-in-equity-28-29) |
| `get_changes_in_equity` | read | Statement of changes in equity for `fromDate`..`toDate`: one column per equity component (`capital`, `sharePremium`, `otherEquity`, `retainedEarnings`, then `unclosedProfit`) and a `total`; rows `opening`, `profit`, `contributions`, `distributions`, `other`, `profitClosed`, `closing`. `accounts` per equity account, `closingEntries` recognised in the period, `compare` for a comparative period, `basis`. See [Cash flow and changes in equity](#cash-flow-and-changes-in-equity-28-29) |
| `create_fixed_asset` | write | Add an asset to the fixed asset register: code, name, in-service date, cost, residual value, useful life in months (straight-line), its asset, accumulated depreciation and depreciation expense accounts, the first-month rule (default by region). Master data, posts nothing. An asset whose depreciation so far is already in the ledger is brought in part-way (`openingDate`, `openingAccumulatedDepreciation`, `remainingLifeMonths`). See [Fixed assets](#fixed-assets-37), [Bringing in](#bringing-in-existing-assets-and-schedules) |
| `get_fixed_asset_register` | read | The register as at a date: each asset's status, cost, accumulated depreciation and net book value from the posted ledger, `scheduledToDate`, disposal; totals; `ledger` ties each asset and accumulated depreciation account to the register. See [Fixed assets](#fixed-assets-37) |
| `create_draft_depreciation` | write | Draft a month's depreciation for every asset, one Depreciation Entry dated the month end; a month already drafted or posted drafts nothing. See [Fixed assets](#fixed-assets-37) |
| `create_draft_asset_disposal` | write | Draft an asset's disposal: depreciation to the date, its removal, the proceeds, the gain or loss. See [Fixed assets](#fixed-assets-37) |
| `create_allocation_schedule` | write | A schedule spreading a prepaid expense or deferred revenue over its months, linked to the posted document that put the amount on the balance account, or brought in part-way (`openingDate`, the remaining `total` and `months`). Master data. See [Prepaid and deferred](#prepaid-expenses-and-deferred-revenue-38), [Bringing in](#bringing-in-existing-assets-and-schedules) |
| `get_allocation_schedules` | read | Every schedule as at a date: monthly amount, posted, remaining; the balance accounts tied to the remaining. See [Prepaid and deferred](#prepaid-expenses-and-deferred-revenue-38) |
| `create_draft_allocations` | write | Draft a month's allocations of every schedule as one entry; a month already drafted or posted drafts nothing. See [Prepaid and deferred](#prepaid-expenses-and-deferred-revenue-38) |
| `set_statement_classification` | write | Override, for this company, how an account is classified: `statement: "cashFlow"` with `section` (`cash`, `operating`, `investing`, `financing`) and `line`, or `statement: "equity"` with `component` and `movement` (`contributions`, `distributions`, `other`); `clear: true` goes back to the default. A setting on a group covers the accounts under it that have no classification of their own (a setting, chart rule or account type nearer the account wins). A recorded configuration change (no approval; `AuditRecord` `SettingChanged`). Income and expense accounts are refused, and an equity component on an asset account |
| `get_trial_balance_tt133` | read | Bảng cân đối số phát sinh (core's `getTrialBalanceTT133`) for `fromDate`..`toDate`: one row per numbered account in code order, parents rolled up from their children, with `level` and `isGroup` (the top-level blocks in code order, 111 … 911, as a CĐSPS lists them); opening and closing net on their side, period gross; `totals` and `balanced`. `format: "csv"` gives the rows in the CĐSPS columns (code, name, opening/period/closing Dr and Cr), as `import_chart_from_trial_balance` reads them |
| `get_gst_register` | read | India (#24, preview): posted sales (`kind` `sales`) or purchase invoices (`purchase`) per GST category (`taxable` at its rate, `nil`, `exempt`, `nonGst`), each tax head (IGST, CGST, SGST/UTGST, Cess) from the ledger, so the totals equal the ledger's tax movement; `interState`, `placeOfSupply`, `hsn` per row; `issues`. India only. `format: "csv"`. See [docs/statutory-forms.md](../docs/statutory-forms.md#india-gst-returns-24-preview). #52: an export's lines are `zeroRated`, place of supply `96-Other Countries`, inter-state, with `exportType` and `shippingBill`; `SHIPPING_BILL_MISSING` for a goods export with no bill; the CSV ends with the export columns |
| `get_gstr1` | read | India (#24, preview): GSTR-1's tables from the register: `b2b`, `b2cl`, `b2cs`, `exp` (6A, #52: exports with their shipping bill), `cdnr`, `cdnur` (`urType` B2CL, EXPWP, EXPWOP), `nil`, `hsn`, with `totals`, `notFilled` and `issues`. `format: "csv"` with `table`. GSTR-3B is the form `IN-GSTR-3B` (`get_statutory_form`) |
| `get_sales_tax_liability` | read | United States (#30, preview): per jurisdiction (each tax template row names one), liability account and rate, the taxable sales and tax with credit notes apart; per liability account its opening, the invoices' tax, other movement and closing (owed), tied to the ledger (`ties`); untaxed sales by state, `exempt` (the invoice keeps the customer's exemption as made) and `notTaxed`; `issues`. US only. `format: "csv"` with `table`. See [docs/statutory-forms.md](../docs/statutory-forms.md#united-states-sales-tax-30-preview) |
| `get_1099_totals` | read | United States (#31, preview): per 1099 payee (`set_party_1099`), what it was paid in a calendar `year` by payment date: posted payments' cash side, refunds netted, journal entries through Cash or Bank (the payee's net less what other parties' nets offset, so a reclass between suppliers isn't a payment and withholding stays gross, #62); invoices never count; **card payments count too** (the IRS has card processors report them on 1099-K; payment methods don't mark cards). `reportable` / `belowThreshold` by each box's threshold (IRS instructions rev. 12/2026, for 2026; another year needs `thresholds` per box), `tinLast4` only, `nonPayeesPaid`, `warnings`, `note`. `format: "csv"` |
| `get_vat_invoice_list` | read | Bảng kê hóa đơn bán ra / mua vào (core's `getVatInvoiceList`), `kind` `sales` or `purchase`, by posting date: per invoice and VAT category, with series, number, invoice date, party, tax code and `foreignBasis`; returns negative; VAT is the movement on 33311 / 1331, net + VAT the party movement; `byRate` and `total`. `format: "csv"` gives the Bảng kê columns grouped by rate, as the `vat-list` import reads them (a basis written as "1,25 EUR * Tỷ giá 27.000 VND/EUR") |
| `list_agent_actions` | read | Audit trail: agent, reason, tool, document, status, attempts; newest first, paged (`limit`, and `nextBefore` passed back as `before`); filter by agent, tool, document (`referenceType`, `referenceName`), key or status |
| `import_bank_statement` | write | Import a bank statement CSV into a Bank or Cash account (by name or TT133 code, e.g. `1121-01`) with a column `mapping` (`date`; a signed `amount`, or `moneyIn`/`moneyOut`; optional `description`, `reference`; `dateFormat`, `decimalSeparator`, `delimiter`, `hasHeader`, `invertSign`), or with `layout: "vcb"` for a Vietcombank statement as exported (header, account number, currency and opening/closing balances found in the file; the currency is checked against the account's; the VCB DigiBiz export's "date / document number" cell gives the date and the reference). The content is CSV text: convert an `.xlsx`, or the DigiBiz `.xls` (Excel 97–2003) as exported, with `yarn xlsx:csv`; both give the same lines. Any invalid row refuses the whole file. Lines already imported come back as `duplicates` and create nothing, whatever the key. `dryRun` checks the account and returns the lines read. A statement for a USD or EUR account is imported in that currency: each line keeps `currency` and `foreignAmount` (its `amount` is 0; the VND value is fixed when the line is booked), and the balances are in that currency. `currency` states the statement's currency if known (it must be the account's, `BANK_CURRENCY_MISMATCH`, as must the currency a `vcb` statement states). The same lines with other balances are a `CONFLICT` (`BANK_STATEMENT_CONFLICT`). Posts nothing |
| `list_unreconciled_bank_lines` | read | Lines not reconciled yet (`Unreconciled`, or `Drafted` when a draft was made from the line), oldest first; filter by `account` (name or TT133 code; an unknown, group or non-bank account is refused with `bankCode` `BANK_ACCOUNT_NOT_FOUND` / `BANK_ACCOUNT_INVALID`, a code that matches several accounts with `BANK_ACCOUNT_AMBIGUOUS`, never an empty list) or `statement` (unknown: `NOT_FOUND`; with `account`, a statement on another account is refused on `statement`). Each line gives its `currency` and, on a foreign account, `foreignAmount`; `netAmount` sums the company-currency lines and `netByCurrency` each currency's lines in that currency |
| `suggest_matches` | read | Posted payments and journal entries a line can be reconciled to: same bank account and signed amount (on a foreign account the line's `foreignAmount` against what the entry posted to the account in its currency, given as the candidate's `foreignAmount`), within 3 days (`windowDays` to look wider: an earlier document, e.g. a cheque cleared weeks later, can still be reconciled), not cleared by another line; reference matches first |
| `reconcile_bank_line` | write | Tie a line to one posted `payment` or `journalEntry` on the same account for the same signed amount (in the account's currency), dated any time before the line or up to 3 days after it. Posts nothing and writes nothing to the document: the line is the record (`clearedOn` = its date, `agentId`, `reason`). Again to the same document: `changed: false`; to another: `CONFLICT` |
| `unreconcile_bank_line` | write | Undo a reconciliation: the line is `Unreconciled` again, the document is not written to, an `AuditRecord` keeps what was undone, by whom (`agentId`) and why. Idempotent (`changed: false`). Needed before cancelling a document a line clears |
| `create_draft_from_bank_line` | write | For a line nothing matches: a draft `JournalEntry` (bank against `account`, by name or TT133 code, with `party` on a receivable or payable account; an unknown or group account is refused with `BANK_ACCOUNT_NOT_FOUND` / `BANK_ACCOUNT_INVALID`, an ambiguous code with `BANK_ACCOUNT_AMBIGUOUS`) or a draft `Payment` on account for a `party` (to settle an invoice use `create_draft_payment` instead). With no `partyAccount`, the account the core picks must fit the party's role (`PARTY_ROLE_MISMATCH`); a given one must be receivable or payable (`BANK_PARTY_ACCOUNT_INVALID`). A line on a foreign account takes a `JournalEntry` only (`BANK_FOREIGN_LINE_NEEDS_JOURNAL`), with the bank advice's `exchangeRate` (`BANK_EXCHANGE_RATE_REQUIRED`; Pacioli never picks one) and a VND `account` (`BANK_COUNTER_ACCOUNT_FOREIGN`); a VND line takes no rate (`BANK_EXCHANGE_RATE_NOT_ALLOWED`). Posts nothing; post it with `request_approval` and `submit_document`, then `reconcile_bank_line`. See [JOURNAL_RECIPES.md](JOURNAL_RECIPES.md) 8e |
| `get_bank_reconciliation` | read | For a statement: the bank's ledger balance at its last date against its closing balance, with the reconciling items (unreconciled lines, posted movements no line clears), `difference` and `reconciled` (true only when `difference` is 0), and `openingDifference` for a difference from before the first imported line (with `candidates`, e.g. an outstanding cheque). `currency` and `foreign`: on a foreign account every amount is in its currency, and `baseLedgerBalance` is the account in VND, as the trial balance has it |
| `create_draft_journal_entry` | write | Draft journal entry from explicit lines: `{ account, debit }` or `{ account, credit }`, account by TT133 code or name, debits equal credits, amounts at most the company currency's decimals (nothing is rounded). On a foreign-currency account (e.g. a USD `1122-xx`) a line gives `foreignDebit` or `foreignCredit` with the voucher's `exchangeRate` or the company amount on the same side (Pacioli never picks a rate), or `fxAdjustment: true` for a company-currency-only line; the core posts a line that takes from the foreign balance at the book rate and adds the exchange difference line. Core refusals keep their code in `details.fxCode` (`FOREIGN_AMOUNT_REQUIRED`, `EXCHANGE_RATE_REQUIRED`, `FOREIGN_ACCOUNT_NEEDS_JOURNAL`, …). A receivable or payable line may name its `party` (name or tax code), and it then counts in the party's outstanding. So may an untyped asset or liability leaf, such as an employee advance (141) or 3388 (#44): any role, read per party in the ledger, in no outstanding, ageing or statement. The core refuses a party on any other account, i.e. income, expense, equity and other typed accounts (`JOURNAL_PARTY_NOT_ALLOWED`), or of the wrong role on a receivable or payable (`PARTY_ROLE_MISMATCH`: a customer on 131, a supplier on 331), in `details.coreCode`. A receivable or payable line with its party may also settle a posted invoice, `against: { schemaName, name }` (e.g. a receipt that pays `SINV-1001` at once); the core refuses a wrong one with `JOURNAL_REFERENCE_*` in `details.coreCode`. Against an invoice in a foreign currency the line gives `foreignCredit` (sales) or `foreignDebit` (purchase) in that currency and the payment's `exchangeRate`; the core posts it at the invoice's book value and adds the exchange difference line (`JOURNAL_REFERENCE_FOREIGN_AMOUNT` without them). For payroll, insurance, PIT, prepaid allocation, depreciation, owner funding and foreign currency; see [JOURNAL_RECIPES.md](JOURNAL_RECIPES.md) |
| `create_draft_settlement` | write | Settle a party's posted invoices from an amount already on its account (an advance, a receipt or payment booked on account, a bank fee on the bank's supplier account), so they show Paid: a draft journal entry with one line on account and one `against` each invoice, which moves no money and nets to zero on the party's account. The amount defaults to each invoice's outstanding (less only with partial payments enabled). It never takes more than is on account: `BUSINESS_RULE_VIOLATION`, `details.settlementCode: INSUFFICIENT_ON_ACCOUNT`, with the figures. The same check runs again when it posts (`submit_document`, `submit_batch`), in case the amount on account went in between (an advance cancelled). Company-currency invoices, no returns. Approve and post it as any journal entry; cancelling it reopens the invoices. See [JOURNAL_RECIPES.md](JOURNAL_RECIPES.md) §9 |
| `get_period_close_check` | read | Before closing a period, what is still open in `fromDate`..`toDate`: unposted drafts, open approvals and batches (pending, or approved and not used; by `effectiveStatus`, an `unused` one, its document posted or cancelled under another approval or discarded, isn't open, nor is a batch item whose document isn't a draft any more, nor a lapsed batch), unreconciled bank lines dated in it (a purchase order's `confirm` approval, #53, posts nothing and isn't counted), whether the trial balance balances, the lock (`lockDate`), and at a fiscal year end its closing entries; `ready` when nothing is open. Lists at most 500 each, complete counts |
| `create_draft_closing_entries` | write | Draft the year-end closing entries for the fiscal year ending `toDate` (type "Closing Entry"), from the regional pack: TT133, 511/515/711 and 632/635/642/811/821 to 911, then 911 to 4212 (three drafts; 611/631 with a movement refused, `closingCode: CLOSING_ACCOUNT_NOT_MAPPED`); other charts, every income and expense account to retained earnings (`retainedEarningsAccount` when the chart has no "Retained Earnings"). `profit` equals `get_profit_and_loss` for the year; after posting, income and expense accounts are at zero for the year. Refused (`CONFLICT`) with nothing left to close or closing drafts pending. Posts nothing: approve the drafts as a batch. See APPROVALS.md, closing a period |
| `create_draft_revaluation` | write | Draft year-end revaluation of foreign-currency accounts (core's `revalueForeignCurrencyAccounts`): `date`, `rates [{ currency, rate }]` from the caller (a currency with a balance and no rate is refused), optional `accounts`. Each balance is restated at round(foreign × rate) against 4131, and the net of 4131 moves to the exchange gain or loss account. Returns each account's foreign balance, book value, revalued amount and difference, and the draft (null when nothing changes); posts nothing. The core rebuilds it at submit: if the books moved since, it is refused as stale (`fxCode: REVALUATION_STALE`) and stays a draft; draft it again |
| `calculate_vn_payroll` | read | **Preview** (the rules await a Vietnamese accountant's review; every result says `status: "preview"`). A Vietnamese payroll run for `period` (YYYY-MM) and `region` (I–IV) from each employee's anonymous `code`, `grossPay`, `insuranceSalary`, `taxExemptPay` and `dependants`, by the rules in force on `payrollDate` (default the period's last day): BHXH/BHYT/BHTN for employee and employer (KPCĐ with `tradeUnionFee`), capped at 20 × the base salary (BHXH, BHYT) and 20 × the region's minimum wage (BHTN); personal income tax on gross − exempt pay − employee insurance − family deductions, through the progressive brackets; net pay. Whole đồng, each amount rounded half away from zero. Returns per code the bases, amounts and warnings, the totals by column, and each rule with its legal source. Reads nothing from the books; Vietnamese VND companies only. See [docs/vietnam-payroll.md](../docs/vietnam-payroll.md) |
| `create_draft_vn_payroll_entry` | write | **Preview.** The same run, calculated on the server from the same inputs, as one DRAFT journal entry per account (never per employee): Dr `expenseAccount` (or an employee's own) / Cr 3341 the gross; Dr expense / Cr 3383, 3384, 3385 (3382) the employer contributions; Dr 3341 / Cr 3383, 3384, 3385 the employee contributions; Dr 3341 / Cr 3335 the tax. 3341 is left with the net pay for the bank transfer. `accounts` replaces any default account (e.g. `3383-01`). Returns the run and the draft; posts nothing: approve it, then `submit_document` |
| `set_payroll_mapping` | write | A company's payroll mapping (#39), set once: which sheet column is gross pay, which are deductions withheld and employer contributions (each with the liability it is credited to), which is net pay; the payable, default expense and (optional) bank account. `preset: "vn-tt133"` gives `calculate_vn_payroll`'s columns on the TT133 accounts. A recorded configuration change (AuditRecord `PayrollMappingAdded` / `PayrollMappingChanged`), no approval. See [Payroll import](#payroll-import-39) |
| `get_payroll_mappings` | read | The payroll mappings: accounts, columns with their kind and account, and `sheetHeader`, the header `import_payroll_run` expects |
| `import_payroll_run` | write | Import a payroll run (#39) from a CSV sheet, one row per anonymous employee code, with a mapping, and DRAFT its journal entry **per account, never per employee**, plus the net pay transfer. Every row must add up (gross − deductions = net; the rows that do not are named); the entry equals the run's totals by column; the same sheet again creates nothing. Names, IDs and bank details are refused as the request is read, so they never reach the tool-call log. See [Payroll import](#payroll-import-39) |
| `set_csv_mapping` | write | A named CSV import mapping (#22) for one document type (Party, Item): which column or constant feeds each field, the date format, the decimal sign, an inverted sign. A recorded configuration change (AuditRecord `CsvMappingAdded` / `CsvMappingChanged`), no approval. See [CSV import](#csv-import-22) |
| `get_csv_mappings` | read | The saved CSV mappings, and each document type's fields (required, values) |
| `set_budget` | write | A budget (#43) for one fiscal year in months, by name: `name` creates one (an existing name: `CONFLICT`), `budget` changes an existing one (`NOT_FOUND` if none). `lines` per leaf account and month, `annual` spread evenly. A recorded configuration change (AuditRecord `BudgetAdded` / `BudgetChanged`, the lines before and after), no approval. See [Budgets](#budgets-43) |
| `get_budgets` | read | The budgets, with line and account counts; with `name`, one with its lines and history (who, when, why, before and after) |
| `get_budget_variance` | read | A budget against the live ledger: per account and month the budget, actual and variance (actual − budget), groups summed up the tree, range totals, `cumulative`, `format: "csv"`. See [Budgets](#budgets-43) |
| `create_draft_employee_advance` | write | An advance to an employee (#44): a draft Bank or Cash Entry, Dr the advance account (VN 141; elsewhere `advanceAccount`) with the employee as party / Cr the bank or cash. See [Expense claims](#employee-expense-claims-44) |
| `create_draft_expense_claim` | write | An employee's expense claim (#44): one draft entry, Dr each receipt's expense / Cr the open advance, then the reimbursement payable (VN 3388; elsewhere `payableAccount`), the employee as party; in Vietnam a receipt that is a VAT invoice becomes a draft purchase invoice to the seller instead (`draftPurchaseVatInvoice`), each invoice claimed once; receipt files attached, kept in the log as hashes. The same employee and reference again: the same drafts. See [Expense claims](#employee-expense-claims-44) |
| `settle_expense_claim` | write | A claim's second batch (#44), once its VAT invoices are posted: Dr 331 (the seller, against each invoice) / Cr the open advance, then the payable. Refused while an invoice is a draft, or when one is already settled or named by another draft. Once only per claim. See [Expense claims](#employee-expense-claims-44) |
| `create_draft_advance_return` | write | What is left of an advance, returned (#44): `how` cash or bank (Dr the account / Cr the advance), or salary (Dr the chart's 334 leaf / Cr the advance, warning `REDUCE_NEXT_SALARY_PAYMENT`). At most the open advance. See [Expense claims](#employee-expense-claims-44) |
| `create_draft_reimbursement` | write | Pays an employee what the company owes them (#44): Dr the payable (the employee) / Cr bank; default all that is owed, more refused. See [Expense claims](#employee-expense-claims-44) |
| `get_expense_claims` | read | Per employee (#44): the open advance, what is owed, what drafts would change, the claims and their state, salary deductions still to take off a payment; `asOf`, `status`, `format: "csv"`. See [Expense claims](#employee-expense-claims-44) |
| `import_csv` | write | Import a CSV file with a saved mapping: each row makes one document through the tool that makes it (`create_party`, `create_item`). All or nothing, refusals by line; `dryRun` rolls everything back; the same row again creates nothing. See [CSV import](#csv-import-22) |
| `import_journal` | write | A general journal kept elsewhere (`layout: "nkc"`, the Vietnamese Nhật ký chung) as draft journal entries, one per voucher; rounded to the currency with every change listed; vouchers with no valid account (e.g. "Đã ĐK"), a missing or group account, or no mirror row are refused and listed; `refusedDebitTotal`; a voucher on a foreign-currency account is refused (`foreign-account`) unless `foreignAccountLines: "fxAdjustment"`, which posts those lines in VND only and leaves the foreign balance untouched (for replaying a past year; counted in `fxAdjustmentLines`); a receivable or payable line takes the party whose tax code is the voucher's partner code (`partyLines`) when exactly one party of the right role has it, else it posts without a party and is listed in `partyNotSet`; unknown codes are listed, never created; idempotent per voucher |
| `import_chart_from_trial_balance` | write | The sub-accounts a trial balance (CĐSPS layout) uses that the company lacks, under their TT133 parents (`X-NN` under X, else the longest prefix, checked against the file's totals; `moved`); names from the file; `currencies [{ code, currency }]` creates those sub-accounts in that currency, and an existing account in another currency is refused, never changed (`currencyChecked`); reports `unplaced`, `blocked`, `failed`, `parentsMadeGroups`; never changes a standard account beyond core's leaf→group; idempotent. When a parent becomes a group, what named it names the new sub-account (core r10 `createSubAccount`): `repointed` per parent lists what `moved` (settings such as write-off and round-off, the item, party, payment method, tax row, loyalty, fixed asset and allocation accounts), what was `kept` (a tax template posted invoices use: make a new one) and the `drafts` still naming it (refused at submit until changed), with a one-line `summary` |
| `import_opening_balances` | write | One draft `Opening Entry` at `date` from a trial balance's closing (or `opening`) balances of its leaf rows, rounded to the currency (difference on the largest remainder; every change listed in `rounding`); refuses a missing or group account and an unbalanced file. A line on a foreign-currency account needs its foreign amount in `foreignBalances [{ code, currency, foreign }]` and posts its VND amount with it, at no rate; a non-zero line with none is refused and named, unless `foreignAccountLines: "fxAdjustment"` (VND only, foreign balance untouched, listed in `fxAdjustmentLines`); idempotent; a different opening for the same date is a `CONFLICT` |
| `import_sales_invoices` | write | Issued e-invoices as draft sales invoices, from e-invoice XML (`layout: "einvoice-xml"`, `files`; meInvoice) or a sales invoice list (`vat-list`). From XML, one line per printed line (`HHDVu`: name and amount before VAT), so the core's bound is ±1 đồng per printed line (a promotional line, `TChat 2`, at amount 0 is a line too and widens the bound by 1, as it does on the printed invoice; a note line, `TChat 4`, is not a line); an XML invoice whose lines can't be booked one by one (a commercial discount line, lines that don't add up to the summary by rate) gets one line per rate and is listed in `linesPerRate` with the reason. From a list, one line per VAT rate. Each line has the `VAT-…-OUT` template; series, number and date kept; customers from the tax code (a new customer whose name equals an existing party's ignoring letter case and spaces gets its tax code appended, #13). The VAT printed per rate goes to the core as stated (one tax row per rate, `statedAmount`), accepted within ±1 đồng per line at that rate and posted exactly; the core's refusal is listed per invoice as `stated-vat` with its `coreCode` (`STATED_VAT_OUT_OF_BOUNDS`, …). Adjustments, foreign currency, another seller (`sellerTaxId`) refused; replaced and cancelled skipped; `series` filter; idempotent per party, series and number, `conflicts` when the source changed (date, net or VAT per rate, or the VAT's foreign basis) |
| `import_purchase_invoices` | write | Purchase invoices from the tax portal's list or a Bảng kê mua vào (`layout: "vat-list"`) as draft purchase invoices; line account per supplier (`accounts: [{ taxId, account }]`) or `account`; `VAT-…-IN` templates; a row with VAT but no rate takes the one rate that gives its VAT exactly (`ratesInferred`), `blankRate` for rows with neither. A USD/EUR row on a list that declares its unit as VND (a Bảng kê: "Đơn vị tiền: Đồng Việt Nam (VND)") is booked at the list's VND amounts, with the original amount and rate it states in the invoice notes, and listed in `convertedOnList`; its stated amount and rate go to the core as the VAT's basis (`foreignNet`, `foreignCurrency`, `foreignExchangeRate`), which bounds the VAT by round(round(net × rate%, cent) × rate) ± 1, and a row whose amount or rate cannot be read is refused (`basis-missing`); on a list with no declared unit (the portal export) its amounts are in that currency and it is refused. **A cancelled invoice is entered again** (lead r65): the once-only lookups skip a cancelled invoice under the same seller tax code, series and number, and the new draft's row names it (`replacesCancelled`); a draft or posted one still counts as existing. Otherwise as `import_sales_invoices` |

`get_trial_balance` uses `reports/TrialBalance` for entry selection, date
buckets and the account map, and re-sums the same entries from their stored
decimal strings with `pesa` (the report itself sums in floats for display).


## Financial statements

`get_profit_and_loss`, `get_balance_sheet` and `get_general_ledger` (Spike 08) follow `get_trial_balance`:

- **Dates** are calendar days, both ends inclusive.
- **Live rows only** (`reverted = false`): a cancelled document and its reversal both drop out.
- **Amounts** are exact decimal strings in the company currency, summed from the stored decimals.
- **`format: "csv"`** returns the rows as CSV text in `csv` (with `rowCount`) instead of the row objects; the totals come either way. The columns are fixed and pinned in `agent-tools/tests/testFinancialStatements.spec.ts`:
  - profit and loss: `section,account,label,parentAccount,level,isGroup`, one column per period headed by its label, `total`, and with `compare` one column per comparative period and `comparativeTotal`; then a `Total Income`, a `Total Expense` and a `Net Profit` row;
  - balance sheet: `section,account,label,parentAccount,level,isGroup,balance`, and with a comparison `comparativeBalance`; total rows for assets, liabilities, the profit brought forward, the period's profit, equity, and liabilities and equity;
  - general ledger: `date,account,label,party,referenceType,referenceName,remark,debit,credit,balance`, between an `Opening Balance` (or `Brought Forward`) row and a `Closing Balance` (or `Carried Forward`) row.

**Comparative columns** come from the same report run as the current ones, so both share one account tree: an account with figures in either column is a row, with 0 in the other. The balance sheet's comparative column splits its profit at the start of the fiscal year that contains its date.

**Account rows** carry `label` (#48: the account's label where it has one, else its name; `account` stays the key that documents and approvals use, and statutory forms keep the account number as their key with the label as the description), `rootType`, `accountType` (`Bank`, `Cash`, `Receivable`, …) and `accountNumber` (the code, where the chart has codes), for statements that classify accounts (cash flow, changes in equity, Vietnam's forms). `profitAndLoss()` and `balanceSheetAt()` in `tools/statements.ts` give the figures for any ranges or dates.

What they guarantee (tested on a US, an Indian and a Vietnamese company):
- net profit = income − expense = the trial balance's income and expense accounts for the same dates, in total, per account and per period;
- total assets = total liabilities + equity, with the profit not yet closed carried into equity, at any date; each account's balance is its trial balance closing;
- the general ledger's totals for any account (or group) are its trial balance movement for the same dates, and opening + debits − credits = closing for any filter.

Frappe Books posts no closing entries, so income and expense accounts keep their balances across fiscal years; the balance sheet shows the profit before the period as brought forward. A journal entry that moves the profit to an equity account (retained earnings) is counted where it posts.

## Cash flow and changes in equity (#28, #29)

`get_cash_flow_statement` and `get_changes_in_equity` (`agent-tools/tools/cashFlowEquity.ts`, figures in `reports/statements/`) follow the financial statements' conventions above: calendar days, live rows only, exact decimal strings, `compare` as the profit and loss, and `format: "csv"` in fixed columns pinned in `agent-tools/tests/testCashFlowEquity.spec.ts`:
- cash flow: `section,line,label,account`, one column per period headed by its label, `total`, and with `compare` one column per comparative period and `comparativeTotal`. Rows: `operating,netProfit`; each line (account empty), then its accounts; each section's `total`; `unclassified`; then `summary` rows `netCashFromActivities`, `exchangeEffect`, `netChange`, `openingCash`, `closingCash`;
- changes in equity: `period,row,label`, one column per component headed by its key, `total`. Seven rows for the period (`current`), then seven for the comparison (`comparative`).

**The classification is data** (`models/statements/classification.ts`), shown with each report in `basis`. For each account the first match wins, walking from the account up its parents: the company's own setting (`set_statement_classification`), then the chart's rule (TT133 by account number, the longest prefix; the Standard chart and India's by group name, e.g. `Loans (Liabilities)` is financing, `Loans and Advances (Assets)` investing), then the account type (`Cash` and `Bank` are cash, `Receivable`, `Payable`, `Stock` and `Tax` working capital, `Fixed Asset` investing, `Accumulated Depreciation` a depreciation add-back). An equity account with no cash flow rule is financing, on the line its equity movement gives (owner contributions, draws and dividends, other equity movements). Anything else is unclassified: the cash flow shows its movement in `unclassified` and `basis.unclassified` lists it, so the totals still reconcile and the gap is visible until the agent classifies it.

**Equity** is the Equity root, plus what a rule or setting makes equity (India's `Capital Account` is under Liabilities). Each equity account has a component (the column) and a movement (the row its rows go to). Draws and dividends are recognised by account, never guessed: the Standard chart's `Dividends Paid`, or an account the company marks `movement: "distributions"`. A new equity account with no rule is `otherEquity` / `other` until classified. A dividend declared through a payable (Dr Retained Earnings / Cr Dividends Payable, then paid) shows as an other movement of retained earnings, and its payment in operating `otherPayables`, until the company classifies those accounts (e.g. Dividends Payable to financing `distributions`).

**The cash flow**, indirect method. Every journal entry balances, so the change in cash is the profit plus every other balance-sheet account's credit − debit movement; each of those lands in exactly one line (or `unclassified`). Non-cash items: the accumulated depreciation's movement is the depreciation charge, added back; the rows a revaluation entry (`Exchange Rate Revaluation`) posts on a cash account are taken out of operating and shown as `exchangeEffect`. Its rows on any other balance-sheet account (a foreign loan, receivable or payable revalued; IAS 7 §28, VAS 24, ASC 230) are moved, not changed: off the account's own line, which then shows only the cash that moved (a EUR loan received at 5,500 and revalued to 6,000 shows 5,500 in `borrowings`), onto the `unrealisedExchange` adjustment, per account, which adds the difference back (the 500 loss). An account classified on that line itself (TT133 413, whose revaluation rows net to zero) shows on it once. So `openingCash` + `netChange` = `closingCash`, and `closingCash` is the balance sheet's cash and bank accounts; `reconciles` checks both against the cash accounts' own rows, every period. Fixed assets (#37) are not needed: depreciation posted as a journal entry is enough. **A disposal** registered in the fixed asset register (`create_draft_asset_disposal`) is presented per IAS 7 (TT133 B03 codes 05 and 22): its movements are moved between lines, not changed. The cost off the asset account and the accumulated depreciation it takes off leave their lines, so `depreciation` is the charge alone. With the gain or loss they make `fixedAssetDisposals` in investing, the proceeds. The gain or loss, which is in the profit, is taken out of operating by the `disposalGainLoss` adjustment. Proceeds booked to a receivable (a sale on credit) are shown there too, with the receivable in working capital.

**Closing entries** (`models/statements/closingEntries.ts`): a journal entry of type `Closing Entry` (#35), or one shaped like a close: all its rows on income, expense and retained-earnings accounts with at least one on retained earnings, and, if it posts to income or expense accounts, every income, expense and draws or dividends account it posts to at zero for its fiscal year up to the entry's date afterwards (that is what closing does; the textbook close in one entry, revenues, expenses and dividends to retained earnings, is one). A close made by hand or imported is one (TT133's three entries through 911, monthly or yearly, all are), and so is a sole proprietor's close straight into the owner's capital (an account in the `capital` component, its draws closed with it; #49), which needs income or expense rows it brings to zero; a correction that moves an expense to retained earnings while the account keeps a balance (IAS 8, TT133's Nợ 4211 / Có 642), or an expense reclassified as a dividend, is not. A close by accounts is dated on a month's last day (or the fiscal year's), so a correction within a month is never one, even early in a year when it leaves the account at zero (#49 r6). Residual: a correction dated on a month end that leaves each account it posts to at exactly zero for the year is taken for a close, and a close by accounts dated within a month is not (give it type `Closing Entry`); every entry recognised is listed (`basis.closingEntries` for the cash flow's periods, `closingEntries` for the equity period). Both statements leave a close's effect out of the period's activity: the cash flow's net profit is the year's profit, and the statement of changes in equity shows the profit, then `profitClosed` moving it from `unclosedProfit` into retained earnings. So before a close the year's profit sits in `unclosedProfit`, after it in `retainedEarnings`, and either way each column's opening and closing equal the balance sheet's figures for its accounts (`unclosedProfit` = profit brought forward + profit for the period). An entry that also touches another account (an owner paying an expense into capital, a revaluation) is ordinary. `get_profit_and_loss` leaves out the same entries (#49: one rule, `closingEntryNamesForStatements`), so the three agree on the year's profit before and after a close of any of these kinds; with `includeClosingEntries: true` it counts them where they post.

What they guarantee (tested on a US, an Indian and a Vietnamese company over a year, before and after a closing entry made by hand, and a sole proprietor): opening cash + net change = closing cash = the balance sheet's cash and bank accounts; net profit = `get_profit_and_loss`; every balance-sheet movement in exactly one line, none unclassified; the months add up to the year; each equity column ties to the balance sheet at both ends; opening + movements = closing.

## Foreign-currency invoices (#5)

A sales or purchase invoice is in its party's currency (`create_party { currency }`). When that is not the company currency (core: `models/baseModels/Invoice/foreignInvoice.ts`):

- **The rate is the caller's.** `exchangeRate` is required on the draft: the company-currency amount of one unit (e.g. `"25432.5"` VND per USD, `"1.0875"` USD per EUR). Pacioli never picks a rate; the core refuses a foreign invoice without one (`FOREIGN_RATE_REQUIRED`).
- **Amounts** (`rate`, line amounts, taxes, `grandTotal`) are in the invoice's currency, rounded to its minor unit. `baseGrandTotal` is the company amount and `outstandingAmount` stays in the company currency.
- **The ledger** is in the company currency, each row on its own: every line, tax row and discount posts `round(amount × rate)` to the company currency's minor unit, and the receivable (payable) is their sum = `baseGrandTotal`. No round-off row.
- **Approval:** the invoice's `currency` and `exchangeRate` are part of the posting content an approval signs (`models/posting/postingContent.ts`): changing the rate on a draft makes its approval stale (tested in `agent-tools/tests/testForeignInvoices.spec.ts`).
- **Payment:** `create_draft_payment` with `amount` in the invoice's currency and `exchangeRate`, the payment's rate (required), makes a draft **journal entry** (a Payment records no foreign amount; the core refuses one against a foreign invoice, `FOREIGN_INVOICE_PAYMENT`). Its lines:
  - the cash or bank line: in the company currency at `round(amount × rate)`, or, on a bank account in the invoice's currency, the foreign amount itself (money going out of it posts at its book rate, as any foreign bank line);
  - a line on the invoice's receivable or payable account `against` the invoice, with the foreign amount: the core posts it at the invoice's **book value** (what it still owes in the company currency, pro rata; the last settlement takes exactly the rest), so the difference from the payment's rate is the **exchange gain or loss**, on a generated line to `exchangeGainAccount` / `exchangeLossAccount`.
  After the last settlement the invoice owes nothing in either currency, nor does the party. Part payments (with `enablePartialPayment`) at different rates each take their share; two in one approved batch post in order. The same line can be written with `create_draft_journal_entry` (`against`, `foreignCredit` / `foreignDebit`, `exchangeRate`).
- **Cancelling:** a posted settlement is cancelled like any journal entry (`request_approval { action: "cancel" }`, then `cancel_document`); its reversal puts back what it took, in both currencies, and a later settlement still standing keeps the book value it posted. A settled invoice is cancelled after its settlements (tested in `agent-tools/tests/testForeignInvoices.spec.ts`, United States).
- **Credit note:** `create_draft_credit_note` makes it in the invoice's currency at the invoice's rate, and only while nothing has settled the invoice (`FOREIGN_RETURN_AFTER_SETTLEMENT`: returning what a settlement left would leave a company-currency rounding residue with nothing owed in the invoice's currency). Settle the rest after it.
- **Reads:** invoices give `exchangeRate`, `companyCurrency`, `baseGrandTotal` and `foreignOutstanding` (what is still owed in the invoice's currency); `list_outstanding_invoices` / `list_outstanding_purchase_invoices` give `foreign` per invoice and `foreignOutstanding` per currency.
- **Year-end revaluation of open invoices:** `create_draft_revaluation { invoices: true }` (JOURNAL_RECIPES.md §8d). Each open foreign invoice is revalued at what it still owes at the date, in its currency, by its side's rate (`receivable` for a sales invoice, `payable` for a purchase invoice; one `rate` serves both): round(owed × rate) − its book value, on its own receivable or payable account, naming it and its party, against 4131, whose net goes to 515 / 635. What it owes in its currency does not change; its book value and company `outstandingAmount` do, so a later payment books only the difference since the revaluation. Not reversed on 1 January. Rebuilt at submit (`REVALUATION_STALE` if anything on those invoices moved since the draft); a credit note after a revaluation is refused (`FOREIGN_RETURN_AFTER_SETTLEMENT`); the invoice cannot be cancelled while a revaluation names it; a company-only line on a foreign invoice outside a revaluation is refused (`JOURNAL_REFERENCE_FOREIGN_AMOUNT`). Vietnam: the usual reading of TT200 Art. 69 §1.5 (as amended by TT53/2016) and TT133 Art. 52 is the bank's buying rate for receivables and its selling rate for payables, to be confirmed against the circular; the caller always gives the rates (tested in `agent-tools/tests/testRevaluationInvoices.spec.ts`).
- **Not yet:** a bank line drafted straight to a foreign party (`create_draft_from_bank_line` refuses it: use `create_draft_payment`), loyalty points on a foreign invoice (`FOREIGN_LOYALTY`), a price list on a foreign invoice (`FOREIGN_PRICE_LIST`: its rates are in the company currency), and quotes for a foreign party.

## Fixed assets (#37)

The register (`models/fixedAssets/fixedAssets.ts`, schema `FixedAsset`) never posts: it drafts what is due, for approval.

- **An asset:** `create_fixed_asset` with its code, name, in-service date, cost, residual value, useful life in months, and three accounts: asset (TT133 211x; Standard: e.g. Office Equipments), accumulated depreciation (214x; Accumulated Depreciation) and depreciation expense (e.g. 6422; Depreciation). Its purchase is posted as usual, e.g. a purchase invoice whose line is on the asset account.
- **The schedule** is straight-line and cumulative: depreciation to a date = round(depreciable × elapsed months / life), depreciable = cost − residual. A month's amount is the difference of two cumulatives, so rounding never drifts and the last month takes exactly the rest.
- **The first month** follows the region (`firstMonthRule`): `Daily` in Vietnam, by the days in use from the in-service date (TT45/2013, to be confirmed against the text); `Next Month` elsewhere, whole months from the month after (from that month when it is the 1st).
- **`create_draft_depreciation { month }`** drafts one Depreciation Entry dated the month end, two lines per asset that each name it (`fixedAsset`, signed in the content when set). What is due is the schedule to the month end less everything booked for the asset, posted or in a draft, so running it twice, or for an earlier month, drafts nothing.
- **`create_draft_asset_disposal`** drafts one entry dated the disposal date: the depreciation still due to that date, the accumulated depreciation debited, the cost credited, the proceeds debited, and the gain credited to `gainAccount` or the loss debited to `lossAccount` (gain = proceeds − net book value). "Depreciation to that date" follows the first-month rule's convention: `Daily` counts the days of the disposal month up to the date; `Next Month` counts whole months only, so the disposal month gets none (sold 20 April: February and March). Refused while depreciation for it is in a draft (`DEPRECIATION_DRAFT_PENDING`), when depreciation dated after the disposal is posted (`DEPRECIATION_AFTER_DISPOSAL`), or when it is disposed already (`ASSET_DISPOSED`).
- **`get_fixed_asset_register { asOf }`** (and `GET /api/view/fixed-assets?asOf`): accumulated depreciation and net book value come from the posted lines that name each asset, and `ledger.ties` compares each asset and accumulated depreciation account's ledger balance with the register's (they agree when those accounts hold only registered assets).
- **The cash flow** (#28) adds the depreciation back in operating (`depreciation`, from the accumulated depreciation accounts) and shows the purchase in investing.
- **In the cash flow** a disposal is presented per IAS 7: the proceeds in investing, the gain or loss out of operating (see [Cash flow](#cash-flow-and-changes-in-equity-28-29)).
- **Not yet:** declining-balance methods.

## Prepaid expenses and deferred revenue (#38)

A schedule (`models/allocations/allocations.ts`, schema `AllocationSchedule`) spreads an amount over the months it covers. It never posts: it drafts what is due, for approval.

- **A schedule:** `create_allocation_schedule` names the posted source (a purchase or sales invoice, or a journal entry) that put the amount on the balance account: the prepaid account for a `Prepaid Expense` (an Asset account, TT133 242), or the deferred revenue account for `Deferred Revenue` (a Liability account, e.g. TT133 3387). It also gives the target account (Expense, or Income), the number of months and the first month (default: the source's month). The total defaults to what the source posted to the balance account, and can't be more.
- **Each month** takes total / months, rounded to the minor unit, and **the last month the rest** (10,000,000 over 3 months: 3,333,333, 3,333,333, 3,333,334).
- **`create_draft_allocations { month }`** drafts one entry dated the month end, two lines per schedule naming it (`allocationSchedule`, signed in the content when set): prepaid, the expense debited and the prepaid account credited; deferred, the deferred account debited and the income credited. What is due is the schedule to the month end less everything booked for it, posted or in a draft, so running it twice drafts nothing.
- **`get_allocation_schedules { asOf }`** (and `GET /api/view/allocations?asOf`): each schedule's posted allocations and remaining balance (total − posted). `ledger` compares each balance account's balance with the schedules' remaining on it (`ties`; they agree when the account holds only scheduled amounts).
- **The source** cannot be cancelled while its schedule has posted allocations (`ALLOCATIONS_POSTED`): cancel the allocations first.
- **Through the tools, the source of a deferred revenue schedule is a journal entry** (Dr the cash or debtor / Cr the deferred revenue account): `create_item` takes only an Income account, so a sales invoice whose item posts to the liability is reachable through the models only.
- **In the cash flow** (#28) an allocation moves no cash: the expense (or income) is in the profit, and the balance account's change is a working capital line (TT133 242: `prepaid`; a deferred revenue liability: its payables line), so operating shows the cash paid or received.

## Stock (#18)

Stock documents (Shipment, PurchaseReceipt, StockMovement) are drafted, approved and posted like the others. The core (`models/inventory/`):

- **Valuation:** each stock ledger entry stores its value (`StockLedgerEntry.value`, signed like the quantity, rounded to the minor unit).
  - **Outward** (a shipment, an issue, a transfer's "from" side): costed once by the company's method (`InventorySettings.valuationMethod`, FIFO or MovingAverage) as at the document's calendar date, entries of that day in posting order.
  - **A purchase return** (lead r10 item 1) reverses its receipt: it goes out at that receipt's rate × the quantity returned (rounded per line), out of that receipt's lot (under FIFO; under moving average the rest's average is recomputed from what's left), and its entry records the receipt as its `lot`. Under FIFO, a return of more than the receipt's lot has left (some issued or returned already) is refused, naming the receipt and the quantity left; **a customer return** (lead r12 item 2) linked to its shipment puts its units back into the lots that shipment took, last-taken first, at the shipment's stored cost (its entry records them as `lots`; the shipment's entry records the lots it took), so they can be sent back against those receipts. Units returned against a shipment posted before shipments recorded their lots can't be (the message says so when there are some in stock); posted shipments and returns keep what they stored. Under moving average, "oldest first" doesn't apply: a return may take up to the receipt's quantity less its earlier returns (ERPNext's check, lead r11), and not more value at the receipt's rate than the location holds on its date (refused, naming both amounts: otherwise the stock would go negative at zero quantity and the next issue break the tie). Either way it takes stock out of the location, so like an issue it is refused if stock would go negative at its date or any later one. Returns posted before keep what they stored. **A back-dated issue after a posted return** (lead r11 decision 4) is accepted when the stock is there: it may take units of the receipt the return already sent back, so the posted return is then "over its lot"; it keeps its stored value, and later valuations take the rest from the oldest stock. Before this, a purchase return took the method's cost, so a partial return could leave its receipt open on 3389 by the difference.
  - **Inward:** at its line's value. A transfer's "to" side takes its "from" side's cost; a shipment return takes the shipment's cost per unit; a manufacture's produced lines take the consumed cost.
  - The method can't change once stock has posted.
  - **Posted values are never re-costed** (lead r8: re-costing, a reposting step, is on the backlog). A receipt back-dated before a posted shipment doesn't change what that shipment posted. Under FIFO the difference stays in stock, on the first layer, and the next outward entries of that item and place take it. The tie still holds. **Worked example**, at one location under FIFO:
    1. **2 February:** 10 come in at 30.
    2. **5 February:** a shipment of 5 posts. Its cost is 5 × 30 = 150, and stock holds 5 × 30.
    3. **Later**, a receipt of 10 at 50 is posted, back-dated to 15 January. Replayed, FIFO puts that lot first, so the shipment "should" have taken 5 × 50 = 250. But it keeps its 150.
    4. **The difference:** the 100 it didn't take stays in stock, on the first layer. That layer is 5 units worth 350.
    5. **The next shipment of 1** costs 70. Stock in hand and the stock's value still agree (`stockValueTie`).
- **What an approval signs:** a stock document's content carries `posting`, the accounts and amounts it will post (`postingPreview`, recomputed on every save and when an approval is requested). A cost moved by a back-dated entry, or an inventory account changed after approval, makes the approval `APPROVAL_STALE`; approve again to see the new cost.
- **The chart's inventory accounts** (lead r8): named per chart, not taken from the first account of a type.
  - **Vietnam:**
    - stock in hand is **1561** "Giá mua hàng hóa", not 1562 or 1567, which the chart also types Stock;
    - cost of goods sold is **632**;
    - goods received not yet invoiced is **3389** "Hàng đã nhận chưa có hóa đơn". It's a non-party leaf created under 338, and B01a puts it on 315 (other payables). The purchase invoice then moves the amount to 331 with the supplier. A company that books provisional receipts straight to 331 per supplier can set `stockReceivedButNotBilled` itself.
  - **Guatemala:** stock in hand is 1.7.2 "Mercadería" (a leaf now; it was an empty group, so the default never took).
  - **The other packs (#1):** each names its goods accounts where the chart's meaning is clear.
    - **France:** stock in hand is **371** "Marchandises", cost of goods sold **6071** "Marchandises" (purchases of goods), and the receipt and issue adjustment accounts **6037** "Variation des stocks de marchandises" (lead r10 item 3; 6031 if a pack copy lacks it). The first-of-type picks were 38 (goods in transit), 6068 (other supplies) and 6031 (raw materials).
    - **Netherlands:** "Goederen 1" and "Kostprijs omzet handelsgoederen". The pack typed INVENTARIS (fixtures and fittings) Stock and the cost of raw materials Cost of Goods Sold.
    - **Nicaragua:** "Todos los Almacenes" (a leaf now, as Guatemala) and "Costo de Bienes".
    - **U.A.E.:** "Stock in Hand" and "Cost of Goods Sold in Trading".
    - **Canada (the francophone pack):** both left empty. Its Stock and Cost of Goods Sold accounts are a manufacturer's (work in progress, finished goods, direct labour), so a stock document is refused, naming the setting, until someone sets them.
  - **New companies** get these at setup. Only new companies: an existing company keeps the accounts it has.
  - **Existing companies** get them on open, and only while no stock has posted. An empty setting is filled. A stock in hand the old rule picked (another Stock leaf of the same chart) is corrected, and the change is logged. Where 338 isn't a group, or another 3389 exists, the setting stays empty, and a receipt is refused naming it.
  - **An imported chart that holds 1561 (or 632) as a group** (1561-01…): its one non-group descendant of type Stock (Cost of Goods Sold for 632) is used, under the same conditions. With none, or more than one, the setting is left as it is and the open logs why ("1561 is a group with 2 Stock leaves; set stock in hand yourself"). A setting already under the group is someone's choice and is kept. A setting that **is** the group (1561 became a group after it was set) would post into the group: with no stock posted and one Stock account under it (at any depth), that account is used and logged; otherwise the open logs it once per change of state ("set it to one of its accounts", or, once stock has posted to it, that it's locked), and `get_inventory_settings` lists it in `groupSettings` (`state` `locked`, `choose` or `moves`, with the accounts under it). Cost of goods sold the same, except that it is never locked, so it moves even after stock has posted. This check runs for every company, whatever its chart (a US company's "Stock In Hand" made a group too).
  - **Once stock has posted,** stock in hand can't change, with one exception: stock in hand that is a group may be set to a non-group account under it (lead r9 item 2). The automatic move still happens only before stock has posted. The stock value tie counts the group's own entries after the change too (stock in hand's ancestors with entries), so it reads the same.
  - **Nothing posts into a group account** (lead r9 item 1): every posting document (sales and purchase invoices, payments, journal entries, receipts, shipments, stock movements) is refused at submit, before anything is written, naming the account and the line or field it came from ("not on a line: from a setting" for stock in hand, cost of goods sold or round off). The document stays a draft: `BUSINESS_RULE_VIOLATION`. A cancel of an entry already on a group is not refused. `entriesOnGroupAccounts` (`models/Transactional/groupAccounts.ts`, read-only) lists live entries on accounts that are groups now, by document and account. `groupAccountReferences` (read-only) lists the settings (every Account link on Accounting, Inventory, POS settings…) and the item, payment method, party, tax-row (account and payment account), loyalty program, fixed asset and allocation schedule accounts that name a group: a posting that takes one is refused, so they are what to point at one of its accounts. A sub-account made under a leaf (`createSubAccount`) turns it into a group; what named the leaf then names the sub-account (lead r10 item 2): every Account setting on a single and those master accounts, each logged and returned in `repointed.moved`. A tax template a posted invoice uses is left (`repointed.kept`, listed by `groupAccountReferences`); drafts are not touched, only listed (`repointed.drafts`), and refused at submit until changed. A leaf with ledger rows is still refused (`ACCOUNT_HAS_POSTINGS`), so no posted entry is left on a group by it. A payment's default cash or bank account is never a group (Frappe Books took the first account of the type, the group "Cash In Hand").
- **The books:**
  - a **material receipt** posts Dr stock in hand / Cr `stockReceiptAdjustment` (Vietnam 3381);
  - a **material issue** posts Dr `stockIssueAdjustment` (Vietnam 1381) / Cr stock in hand;
  - elsewhere both default to Stock Adjustment;
  - a line's own `account` wins: not a group, not stock in hand;
  - with no account and no default, the movement is refused, naming the setting;
  - transfers and manufacture post nothing.
- **Reads** (`models/inventory/stockReads.ts`): `stockLedger`, `stockBalance` and `stockValueTie`. The tie compares stock in hand's balance with the stock's value, and holds exactly.
- **Where each batch and serial number is (#20, `models/inventory/traceReads.ts`):** read from the stock ledger as at a date.
  - `batchWhere`: a batch's quantity and value per location, and its movements.
  - `serialWhere`: the location a serial number is at by the ledger, its stored status, whether the two agree (Active ⇔ in stock), and its movements.
  - `batchesOf` / `serialsOf`: every batch or serial number of an item.
- **From an invoice, and the reverse (#19, `models/inventory/stockLinks.ts`).** Both draft only; the draft goes through approval like any stock document.
  - **`draftStockTransferFromInvoice`:** a posted sales invoice gives a Shipment, and a posted purchase invoice a PurchaseReceipt, for what isn't transferred yet. The draft is linked to the invoice and dated the invoice's day (or a given date). Its location is the given one, else the invoice's automatic-transfer location, else the default.
  - **`draftInvoiceFromStockTransfer`:** a posted receipt or shipment not made from an invoice gives the invoice for its lines, at its rates, linked to it. It's refused when an invoice made from it already exists, draft or posted (`ALREADY_LINKED`).
  - **Other refusals:** `NOT_POSTED`, `NOTHING_TO_TRANSFER`, `LOCATION_REQUIRED`, and a party with no default account.
  - **Values agree:** a tracked item's purchases go to "Stock Received But Not Billed" (3389 in Vietnam), so the receipt's credit and the purchase invoice's debit clear it, whichever comes first.
  - **What's left on it** (lead r9 item 4): `receivedNotBilled(fyo, asOf)` (`models/inventory/receivedNotBilled.ts`, read-only) gives the account's open amount by receipt at a date. Each entry goes to a receipt through the receipt, its returns, the invoices linked to it (made from it, or the one it was made from) and their returns. A receipt invoiced before its goods came is listed even if dated later. `priceDifferences` names the items whose invoice was at another rate. Anything else on the account is `unattributed`, and the two add up to the balance (`ties`). It's for the agent and the approver at period close, like `foreignInvoicesNotRevalued`; a variance is booked by a draft through approval.

### Stock through the tools (#18)

- **Set up:**
  - `get_inventory_settings` / `update_inventory_settings`: the valuation method (FIFO or MovingAverage, refused in the core's words once stock has posted), the default location, and the accounts. They are `stockInHand`, `stockReceivedButNotBilled` (a receipt's other side until the bill), `costOfGoodsSold`, `stockReceiptAdjustment` and `stockIssueAdjustment`, by TT133 code or name. Each is checked as the core's filters require: `stockInHand` of type Stock, `stockReceivedButNotBilled` of type Stock Received But Not Billed, `costOfGoodsSold` of type Cost of Goods Sold, and the adjustment accounts not a receivable, payable or stock account. A wrong type is refused on its field, naming the type needed (`create_account` / `change_account_type` makes one).
  - `create_location` / `list_locations`.
  - `create_item` with `trackItem: true`: a Product only. Its purchase account is the core's, `stockReceivedButNotBilled`, so it takes no `expenseAccount`. While that setting is empty, a stock item is refused, naming it.
- **Goods in and out**, each a draft that posts through `request_approval` → the Human → `submit_document` (or a batch):
  - `create_draft_purchase_receipt`: goods in from a supplier. Dr stock in hand / Cr stock received but not billed, at each line's `rate`, which is required.
  - `create_draft_shipment`: goods out to a customer. Dr cost of goods sold / Cr stock in hand, **at the stock's cost** by the valuation method. A line's `rate` is only a reference price (default 0.00).
  - `create_draft_stock_movement`, by `movementType`:
    - `MaterialReceipt`: `toLocation`, a required `rate`. Dr stock in hand / Cr the line's `account` or `stockReceiptAdjustment`.
    - `MaterialIssue`: `fromLocation`. Dr the line's `account` or `stockIssueAdjustment` / Cr stock in hand.
    - `MaterialTransfer`: `fromLocation` → `toLocation`. Posts nothing.
    - `Manufacture`: lines consumed from `fromLocation`, lines produced into `toLocation`. Posts nothing.
  - `update_draft_stock_document` replaces a draft's content (its `approvalsInvalidated` lists the approval it replaces); a till session's document is refused (`DRAFT_IN_TILL_SESSION`).
  - **Every field is checked, and refused on its own path:**
    - a party with the wrong role;
    - an item that isn't a stock Product, or isn't bought or sold that way;
    - a location that doesn't exist, or is missing or extra for the movement type;
    - a transfer to the same place;
    - an account that is a group, stock in hand, a receivable or payable control account, or on a movement that posts nothing;
    - a missing rate where it's the value;
    - the units (#17): a line in another unit is stored in the stock unit, quantity × factor and rate ÷ factor, with `inUnit` as given;
    - a missing inventory account, naming the setting.
  - The result shows `posting`, what it will post. The approval signs it (a cost moved by a back-dated entry, or an account changed, makes it stale).
  - The core refuses an outward entry that would leave stock short, naming the document.
  - **An outflow valuation would refuse at posting** (#63, FIFO only): one dated before later outflows that already took its stock by their record, the negative-cost backstop, a linked purchase return's lot checks. The rule is the core's `assertOutflowsPostable` (read-only, `agent-tools/outflowsPostable.ts`):
    - the draft is still made, and says so in `warnings`: `[{ code: "NOT_POSTABLE", message }]`, in the core's words with the date it can take. The stock draft tools, `update_draft_stock_document`, the drafts from an invoice or order, and the stock document view give it; there is no key when it would post;
    - `request_approval` refuses it: `BUSINESS_RULE_VIOLATION` on `name`, nothing requested;
    - `request_batch_approval` refuses the batch, the document in `issues` (`documents[i].name`). The batch's earlier drafts count as posted, so a receipt earlier in the batch can cover a shipment;
    - `submit_document` keeps the core's own refusal, for an approval decided before or stock that moved since;
    - a plain quantity shortfall is still refused at drafting (`VALIDATION_ERROR` on `items[i].quantity`).
- **Reading:**
  - `get_stock_balance` (asOf, item, location): quantity and value per item and location, and the total.
  - `get_stock_ledger` (toDate, fromDate, item, location): every entry with its value and the running balance.
  - `get_stock_value_tie` (asOf): the stock's value against stock in hand's ledger balance; `ties` true when they agree, else the `difference`.
  - The views: `/api/view/stock-balance`, `/stock-ledger`, `/stock-value-tie`, and the stock document view (VIEW.md).
- **Batches:** a stock document's content signs its `posting`, so a batch summary itemises it like a journal entry, and `balanced` is true or false. Stock content from before that (no `posting`) is listed in `partial`, and `balanced` is then `null`.

### Receipts and shipments from invoices, and the reverse (#19)

- **Invoices for stock items:** `create_draft_sales_invoice` / `create_draft_purchase_invoice` take a stock item. The invoice moves no stock (automatic transfer is kept off, and the gate refuses it). A purchase line goes to stock received but not billed. The goods move on a receipt or shipment. A credit or debit note may name a stock item (#61 part 2); it moves no stock either, and its goods go back with `draft_stock_return_for_note` (below).
- **From a posted invoice:**
  - `draft_receipt_from_invoice { invoice, date?, location? }` and `draft_shipment_from_invoice` (same fields).
  - The draft covers what the invoice hasn't received or shipped yet, linked to it, dated the invoice's day unless `date` is given. Its location is `location`, else the invoice's automatic-transfer location, else Inventory Settings' default.
  - **One open draft per invoice:** a second while one is a draft is refused (`CONFLICT`, naming it). Two drafts would post more than the invoice, and the core would only clamp the invoice's remaining quantity at 0.
- **From a posted receipt or shipment** not made from an invoice: `draft_invoice_from_receipt { receipt, date? }` and `draft_invoice_from_shipment { shipment, date? }`. The invoice has its lines at its rates, posting to the party's default account.
- **Refusals:** the core's code is in `details.linkCode`:
  - `NOT_FOUND`: `NOT_FOUND`;
  - `NOT_POSTED` (a draft or cancelled source): `CONFLICT`;
  - `ALREADY_LINKED` (a receipt or shipment made from an invoice, or already invoiced, draft or posted): `CONFLICT`;
  - `NOTHING_TO_TRANSFER` / `NOTHING_TO_INVOICE`: `BUSINESS_RULE_VIOLATION`;
  - `LOCATION_REQUIRED`: `VALIDATION_ERROR` on `location`;
  - `VALIDATION_ERROR` (a return, or a party with no default account): `BUSINESS_RULE_VIOLATION`.
- **Posting:** the usual `request_approval` → the Human → `submit_document` (or a batch).
- **A note's goods return** (#61 part 2): after a credit or debit note for stocked goods is posted, `draft_stock_return_for_note { invoiceType, note, date? }` drafts its goods' return (the core's `draftStockReturnForInvoiceReturn`).
  - One draft return per source shipment (or receipt) of the returned invoice, the latest first, each against it (`returnAgainst`) and at its cost or rate, capped at what it delivered less its earlier returns, drafts included. The result's `drafts` are stock documents; they post through approval as usual.
  - `notReturned`: what can't go back, each with its message (never delivered, beyond what was delivered, serial numbers). `warnings`: `OTHER_RETURNS`, returns made against those sources by hand, which the Human should check: if one was for this note's goods, the two take them back twice.
  - Refused, nothing drafted, the core's code in `details.linkCode`: `NOT_FOUND`; `NOT_POSTED` and `ALREADY_RETURNED` (`CONFLICT`); `NOTHING_TO_RETURN` and an invoice that returns none (`BUSINESS_RULE_VIOLATION`).
  - **A call resumed after an interruption** (a crash between the drafting and the answer; `resumed: true`) gives the note's drafts, latest first, with `notReturned` and `warnings` **`null`**: the first run's answer is lost and the core can't recompute them without drafting. `null` is not "nothing": check the note's lines against the drafts and `get_stock_ledger`, and other returns of the same sources, before asking approval (`next` says so).
- **A linked receipt or shipment stays within its invoice:**
  - `update_draft_stock_document` refuses a line past what the invoice has left (`items[i].quantity`), or an item not on it (`items[i].item`).
  - `submit_document` and a batch check again, since another receipt may have posted after approval (`BUSINESS_RULE_VIOLATION`; nothing posts).
- **An invoice made from a receipt or shipment posts only while that document is posted** (verifier-2 r50). The core lets the receipt or shipment be cancelled while the invoice is a draft, and the invoice would then bill goods sent back. So `submit_document` and a batch refuse it (`BUSINESS_RULE_VIOLATION`, naming the document; nothing posts).
- **And the other way round** (verifier-2 r51): `cancel_document` refuses a receipt or shipment while a posted invoice made from it stands (`CONFLICT`, `details.invoices`; nothing is cancelled). Cancel the invoice first, as the core requires for an invoice with a receipt made from it. **A fully returned invoice still blocks it** (lead, r54 note): the original invoice stays posted, so cancel its credit note first, then the invoice, then the receipt or shipment. That's the core's order.
- **The links in the views** (`/api/view/document` and the write tools' results):
  - an invoice shows `madeFrom` (the receipt or shipment it came from), `stockTransfers` (those made from it, with status) and, once posted, `notTransferred` (per item, and per cost centre and project when its lines have them; in the stock unit);
  - a receipt or shipment shows `madeFrom` (its invoice), else `invoices` (those made from it).

### Batches and serial numbers (#20)

- **Turning them on:**
  - `update_inventory_settings` `enableBatches` / `enableSerialNumber`. Turning one off is refused while an item uses it.
  - `create_item` `hasBatch` / `hasSerialNumber`, for a stock item, once its setting is on.
  - `get_inventory_settings` and the item show them.
- **On a stock line:** `batch` and `serialNumbers` (one per unit in the stock unit) on `create_draft_purchase_receipt`, `create_draft_shipment`, `create_draft_stock_movement` and `update_draft_stock_document`. The results show them. Each check is refused on its own path:
  - `items[i].batch`:
    - the setting off;
    - a batched item without a batch, or another item with one;
    - a batch of another item;
    - **going out** (a shipment, an issue, a transfer's or manufacture's line consumed): a batch that doesn't exist, or one with too little at that location (see "Back-dated lines" below).
  - **Coming in**, a new batch name creates the batch (the core does so when the draft is saved).
  - `items[i].serialNumbers` / `items[i].serialNumbers[j]`:
    - the setting off;
    - missing, or given for an item without serial numbers;
    - not one per unit;
    - one given twice in the document;
    - one of another item;
    - **going out:** one that doesn't exist, that the ledger doesn't have at the line's location as at the document's date, or that a later posted movement already moved;
    - **coming in:** one already in stock.
  - Serial numbers coming in are created when the document posts.
- **Back-dated lines** (lead, r53 note 1): every line going out is checked at draft and update with the rule the core applies at submit (`stockQuantityAround`).
  - **The groups:** a batched item by item, location and batch; any other item by item and location (`items[i].quantity`). The lines are summed.
  - **The check:** enough on the document's date ("has N at L on D; the document takes Q"), and the running balance never below 0 at a later posted entry. Otherwise it names that entry: "would leave Shipment SHPM-… (date) short by N: a later-dated entry already uses that stock".
  - A back-dated line is refused before an approval, not at submit.
- **Invoices:** the core requires a batched item's invoice line to name its batch, which the invoice tools don't take. So an invoice line of a batched item is refused, pointing to `draft_invoice_from_receipt` / `draft_invoice_from_shipment`, whose lines carry the batch (shown on the invoice's line). Such an invoice can't then be changed with `update_draft_invoice`: post it as drafted, or discard it (`discard_draft`) and draft it again. The refusal says so.
- **Where each is** (`models/inventory/traceReads.ts`, from the stock ledger as at `asOf`, default every posted entry):
  - `where_is_batch { batch, asOf? }`: the item, expiry and manufacture dates, quantity and value per location, the totals, and the movements (date, document, location, quantity, value).
  - `where_is_serial { serialNumber, asOf? }`: the `location` (`null` when not in stock), `inStock`, the stored `status` (Active, Inactive, Delivered), and `consistent`: without `asOf`, whether Active and in stock agree. Also the movements.
  - `batches_of { item, asOf? }` and `serials_of { item, asOf? }`: each of an item's batches or serial numbers as above (`serials_of` counts `inStock`).
  - An unknown batch, serial number or item is `NOT_FOUND`.
  - **The views:** `/api/view/batch`, `/serial`, `/item-batches` and `/item-serials` (VIEW.md).
- **No default location:** `update_inventory_settings` `defaultLocation: null` now clears it. The settings can't store an empty value, so the stored value is deleted. Before this, it was refused with the database's own message.

## Bringing in existing assets and schedules

A company that booked depreciation or allocations by hand before it registered the asset or the schedule brings them in part-way. **Nothing is posted:** the history is already in the ledger. The register or the schedule takes over from the opening date, and the next monthly draft continues from it.

- **A fixed asset:** `create_fixed_asset` with `openingDate` (a month's last day, on or after the in-service date), `openingAccumulatedDepreciation` as at it, and `remainingLifeMonths` after it, all three together.
  - From the opening date the schedule is opening + round((cost − residual − opening) × elapsed / remaining). Elapsed is counted by the asset's first-month rule from the day after the opening date, and the last month takes the rest.
  - Its accumulated depreciation is the opening plus the posted lines naming it, so the register ties to the ledger from the opening date.
  - Before the opening date the asset isn't in the register, and nothing is due for any month up to it.
  - A disposal takes the opening off with the rest; one dated before the opening date is refused.
- **A prepaid or deferred schedule:** `create_allocation_schedule` with `openingDate` (a month's last day), `total` = the remaining amount as at it, and `months` = the remaining months.
  - It runs from the month after the opening date, with the last month taking the rest.
  - The source document is optional; give it if it is in Pacioli.
  - Before the opening date the schedule isn't in `get_allocation_schedules`.
- **The ledger must already hold it**, as at the opening date. Otherwise the error is `BUSINESS_RULE_VIOLATION` with `details.assetCode` (or `details.allocationCode`) `OPENING_NOT_IN_LEDGER`. Only what existed at that date counts: assets in service by then, and schedules whose source or opening is dated by then. So an asset bought later and registered first doesn't block bringing an older one in.
  - an asset's cost within its asset account's balance, and its opening accumulated depreciation within the accumulated account's credit balance, beyond what the assets already registered there hold;
  - a schedule's remaining within the balance account's balance (debit for prepaid, credit for deferred), beyond the schedules already registered there.
  - When everything on those accounts is registered, the register and the schedules tie exactly.
- **The order:**
  1. Check the hand-booked history to the opening month's end (trial balance of 211x/214x, 242, the deferred revenue account).
  2. Register each asset and schedule as at that month end.
  3. Read `get_fixed_asset_register` / `get_allocation_schedules` as at that date (`ties`).
  4. From the next month, draft with `create_draft_depreciation` / `create_draft_allocations` and stop booking by hand.

## What an invoice approval signs (#50, #51, #15, #16)

An approval signs the invoice's posting content (`models/posting/postingContent.ts`). Besides the party, date, accounts, lines, taxes and totals, it carries, always (null or empty when unused):
- **each line as entered** (#51): `transferUnit`, `transferQuantity`, `unitConversionFactor` (a line given as 2 Box at 100.00 is stored as 24 at 8.33… in the stock unit; the approval signs both), and the **pricing rule** that set its price (`pricingRule`, #15);
- **the addresses it posts with** (#50): `partyAddress` and `companyAddress`, the party's billing address and the company's as documents print them. A draft follows the live addresses; once posted, the invoice keeps them, and `addresses` on the invoice (tools and the document view) shows them with `source: "posted"`;
- **applied coupon codes** (`coupons`, #15) and the **loyalty redemption** (`loyaltyProgram`, `redeemLoyaltyPoints`, `loyaltyPoints`, #16); the amount redeemed lowers `grandTotal`, which is signed too;
- **the accounts from master data it posts to**: `discountAccount` (Accounting Settings) and `loyaltyExpenseAccount` (the program's). They are kept on the invoice and posted from there, so changing either setting after an approval makes it stale instead of moving the posting.

**Source files (#36, shape 4).** Invoices, journal entries and payments also carry `sourceFiles`: each file the document was recorded from (an e-invoice XML, a scan, a bank advice) as `sha256`, `fileName`, `mediaType`, `bytes`, sorted by `sha256`, `[]` when none (`models/sourceFiles.ts`; the bytes are stored by tools-dev's `attach_source`). A file added, removed or replaced on a draft after approval makes the approval stale; a posted document cannot gain or lose files (`SOURCE_FILES_POSTED`). Tested on a file made at `1d7ef9b6` (`agent-tools/tests/testSourceFiles.spec.ts`).

A change to any of these after approval makes the approval stale (`APPROVAL_STALE` on submit; `update_draft_invoice` lists it in `approvalsInvalidated`). Approvals and batch items recorded before a field existed stay valid: their content is compared in the shape they were recorded in (`postingContentInShapeOf`), with only the fields they never had left out. Tested on files made at `ddaa40e0` and `c4911cea` (`agent-tools/tests/testApprovalContentDescription.spec.ts`, `testApprovalContentShapes.spec.ts`, `testPostedAccounts.spec.ts`).

## Statements and the overdue list (#45)

**Due dates (#45).** An invoice's `dueDate` is its date plus the party's payment terms (`create_party` / `update_party_payment_terms`), else the company's for the side (`update_accounting_settings`), else none. It's set when the draft is made, and again when `update_draft_invoice` changes its date or party; any other change keeps it, and changing terms changes no existing draft. The three draft tools take an optional `dueDate` (YYYY-MM-DD) that sets it instead: refused (`VALIDATION_ERROR` on `dueDate`) before the invoice date. A return (`create_draft_credit_note`, which takes none; `update_draft_invoice` refuses credit notes) and a till sale have none. The due date is part of the approved content, so changing it makes an approval stale. Ageing and `list_overdue` count days past it.

The statement and the overdue list are read-only. Everything comes from the ledger: the live rows (cancelled documents have none) with the party on its control accounts (Receivable for a customer, Payable for a supplier; a party in both roles names its `side`), by calendar day, in company currency.

- **`get_party_statement { party, fromDate, toDate, side?, format? }`:**
  - **The balance before `fromDate`,** then each invoice, credit note, payment and journal line (a journal entry by its lines on the party) in date and posting order, with a running balance.
  - **The balance at `toDate`.** It is the party's ledger balance on those accounts as at `toDate`, exact at the minor unit, VND included.
  - **A foreign document** shows its own currency and amount beside the company amount.
  - **No revaluation of its own.** The statement doesn't restate foreign documents at a rate. A posted year-end revaluation line is on the party's account, so it's a journal line like any other.
- **`ageing`, as at `toDate`:**
  - **Replayed in date and posting order:** the documents are replayed in that order, each settling what it names. A payment settles through its `for` rows. A credit note applies to its invoice up to what that invoice still owes, as the core applies it. A journal line settles through its reference; a revaluation line moves its invoice's book value the same way. A payment or journal line dated before the document it names (a deposit) is on account until that document's date, then settles it.
  - **As at that day:** each open invoice's outstanding is as at `toDate`, not today's `outstandingAmount`. A payment dated after `toDate` doesn't count.
  - **Buckets** by days overdue: `notDue`, `1-30`, `31-60`, `61-90`, `over90`.
  - **By due date (#45):** an invoice ages by its `dueDate`, or by its date when it has none: "days overdue" is days past that day. So a 30-day invoice is `notDue` on day 20 and overdue (`1-30`) on day 31, and one with no due date is overdue from the day after it's issued.
  - **`onAccount`:** what settles nothing. That is an unallocated payment, a credit note's rest, or a journal line naming no open document.
  - **The total:** the buckets plus `onAccount` add up to the closing balance; `difference` is 0.
- **`list_overdue { asOf, minDaysOverdue?, side? }`:** open documents past due as at `asOf` (past each invoice's `dueDate`, or its date when it has none), by party (customers by default), with date, due date, days overdue and outstanding as at `asOf`, and each party's total. **Lists only:** sending a reminder is outside Pacioli.
- **Views:** `GET /api/view/party-statement?party&from&to&side&format` and `GET /api/view/overdue?asOf&minDaysOverdue&side` (VIEW.md). `format=csv` gives the lines and the ageing as CSV in the JSON.
- **The print seam:** `agent-tools/tools/partyStatement.ts`. `partyStatement()` builds the model, and `statementJson()` / `statementCsv()` serialise it. A printed statement takes the same model.

## Recurring documents (#41)

A **recurring template** drafts the same document on a schedule. **Nothing posts by itself**: what it drafts goes through the normal batch approval.

- **What it drafts:** sales or purchase invoices, or journal entries.
  - **`body`** is the document as its draft tool takes it (`create_draft_sales_invoice`, `create_draft_purchase_invoice`, `create_draft_journal_entry`), without `date` and the call fields.
  - **`fromDocument`** copies a posted or draft document into that shape (party, lines with their rates, tax, the receivable or payable account; a journal entry's lines). The copy is stored, so later edits to the source don't change it.
  - **A line with a `rate`** keeps it. A line without one takes the price list's rate on the period's date, as the draft tool does.
- **When:**
  - **weekly:** every `interval` weeks from `startDate`;
  - **monthly / quarterly / yearly:** every 1, 3 or 12 × `interval` months on `dayOfMonth`.
    - A day past a shorter month's end is that month's last day, stepped from the start: 31 Jan, 28 Feb, 31 Mar.
    - `-1` is always the last day. Empty means the start's day.
  - **It stops** after `endDate` (inclusive) or `count` periods. Dates are calendar dates.
- **Checked on save and on every draft** by the draft tool's own rules: a draft is made and rolled back on save.
  - **Refused at save:** an unknown party, a group or disabled account, a disabled item.
  - **Not supported:**
    - **a foreign currency** (a party in another currency, an `exchangeRate`, a foreign account's line): "recurring documents in a foreign currency aren't supported yet; each needs the day's exchange rate";
    - a coupon or loyalty redemption;
    - a journal line settling a named invoice.
- **`draft_due_recurring { asOf }`:** for each enabled template, each scheduled date on or before `asOf` with no run yet, drafted on that date.
  - **Order and cap:** oldest first, at most 12 per template per call; `more` gives the next date.
  - **One run per period:** each period gets one **run** (drafted or skipped), written in the draft's transaction, so a repeat (or two calls at once) drafts nothing again.
  - **Skipped:**
    - a period the draft tool refuses, with its code;
    - a disabled account, `ACCOUNT_DISABLED`, including one the body doesn't name, such as an item's income account;
    - a closed period, `PERIOD_LOCKED`.
    - **An `EXECUTION_ERROR` skip is a bug to report,** not a business refusal: Pacioli failed while drafting. The view keeps its code, and `redraft_recurring_period` redoes the period once it's fixed.
  - **Discarded or cancelled:** a period whose draft was discarded or document cancelled is done.
  - **`redraft_recurring_period { template, period }`** redoes one. The period keeps **one run**, updated with who (`agentId`) and why (`reason`), and the reason keeps what it was ("before: drafted SINV-n by …"). It's refused while the period's document still exists, and for a period never drafted.
- **Bounds:** `interval` ≥ 1, `count` ≥ 1, `dayOfMonth` 1–31 or −1, `endDate` on or after `startDate`, `body` a JSON object, and one run per period. The tools refuse these, and so does the `RecurringTemplate` model for any path that saves it. Periods are stored as days, the same in any time zone.
- **Changing it:**
  - `update_recurring_template` changes the body, `endDate` or `count`, for the periods not drafted yet.
  - The schedule itself is fixed: disable the template and make another.
  - `set_recurring_template_disabled` stops it. Resumed, the missed periods are due.
  - **Audited** (lead r66): creating, updating or disabling a template writes a `RecurringTemplateChanged` AuditRecord whose before and after hold its body, schedule and `disabled`. A create's `before` is null. The note is "<tool> by <agentId>: <reason>". A disable that changes nothing writes none.
  - **Its last change** shows in its view (`get_recurring_template`, `list_recurring_templates`, `/api/view/recurring`): `lastChange: { auditRecord, tool, note, at }`, or null.
- **View:** `GET /api/view/recurring?asOf&template` (VIEW.md).

## Account types and roots (#18)

An account type belongs under certain root types. `create_account` and `change_account_type` refuse a type under any other root, naming the account, its root and the type (an inherited type too). `update_inventory_settings` checks it again. Existing accounts are never changed: `list_account_type_mismatches` lists those that don't fit, and `change_account_type` retypes only an account still unused.

| Account type | Root types |
|---|---|
| Stock, Receivable, Bank, Cash, Fixed Asset, Accumulated Depreciation | Asset |
| Payable, Stock Received But Not Billed | Liability |
| Tax | Liability, or Asset (input tax, e.g. TT133 133) |
| Cost of Goods Sold, Depreciation, Expense Account | Expense |
| Income Account | Income |
| Equity | Equity |
| Chargeable, Expenses Included In Valuation | Expense |
| Stock Adjustment | Expense, or Asset (a contra-inventory account) |
| Round Off | Expense or Income |
| Temporary | Asset or Liability |

The core ties a type to a root nowhere except a few field filters (an item's income account is Income), so the table is the plain meaning of each type, as the shipped charts use it.

**The shipped charts:**
- **List none:** Vietnam TT133, the standard chart (US, Japan and others) and India, created and checked in `testAccountTypeRoots`. Canada, Hungary, Mexico, Singapore and France list none either.
- **Corrected (#1):** the upstream packs from Frappe Books came with mismatches: ae 4, gt 25, id 3, ni 4, and nl, whose equity, provisions and liabilities sat under the Asset root. For new companies they are corrected (an existing company's accounts are never changed):
  - **ae:** income tax and zakat lose the Tax type (they are expenses);
  - **gt:** the Chargeable and Round Off types under Asset are dropped;
  - **id:** the sales down payment and the freight accrual lose their types, and "Harga Pokok Pembelian" moves under Beban;
  - **ni:** depreciation is Accumulated Depreciation, and two preoperating cost groups lose their type;
  - **nl:** EIGEN VERMOGEN is the Equity root, the provisions and both debt sections are Liability roots, and INVENTARIS (fixtures and fittings) is Fixed Asset with its depreciation accounts.
- **None left:** ae, gt and ni keep their stock adjustment account ("Handling Difference in Inventory", "Merma o Ajuste de Inventario - 1.7.9.1", "Ajuste de Inventarios") inside inventory under Asset. Stock Adjustment is allowed under Asset as well as Expense (lead, core2 r9), so every pack lists none.
- **Tested:** the counts are pinned from the files (`testAccountTypeRoots`), and every shipped pack is set up and checked (`tests/testChartPacks.spec.ts`).

## Chart of accounts (#7)

`get_chart_of_accounts`, `create_account`, `rename_account`, `set_account_disabled`, `change_account_type` and `delete_account` (`agent-tools/tools/chart.ts`). Accounts are named by name or by code (`accountNumber`, or the code at the start or end of a name, as elsewhere).

**A recorded configuration change, not an approval.** A chart change writes no ledger row and changes no posted or approved document, so it does not go through `request_approval`: it is an agent write (idempotency key, `agentId`, `reason` in `AgentToolCall`) and leaves an `AuditRecord` (`AccountAdded`, `AccountChanged`, `AccountDeleted`) with the account before and after, the tool, and `note` = "<tool> by <agentId>: <reason>"; `referenceName` is the call's idempotency key. The change and its record are one database transaction. Audit records are insert-only. What could change the books is refused outright rather than approved:

- **Ledger entries.** An account with ledger entries, posted or cancelled, cannot be deleted or change type (`CONFLICT`, `details.accountCode: ACCOUNT_HAS_ENTRIES`). Its entries were posted as that type; create a new account instead, or disable this one.
- **A numbered chart stays numbered.** Under a parent with an account number, `create_account` requires `accountNumber`, starting with the parent's number and followed by more (TT133: under 6422, `6422-05`); otherwise `VALIDATION_ERROR` on `accountNumber`. A code the chart already has is refused first (`ACCOUNT_EXISTS`).
- **Renaming.** An account's name is its key: ledger rows, documents, items, parties, tax templates, settings, budgets and bank statements refer to it by name. The core's rename does not follow those references, and following them would rewrite posted, approved content, so only an account nothing names can be renamed (`ACCOUNT_IN_USE` otherwise, with `details.usage`: `ledgerEntries`, `drafts`, `postedDocuments`, `masters`, `budgets`, `bankStatements`, …). Its sub-accounts follow it.
- **Budgets (#43).** A budget line names its account, reported as `usage.budgets` (the budget names), not as master data. A plan doesn't stop an account being closed: **disabling is allowed** with budget lines on it, and the variance report still shows them, marked `disabled`. **Changing its type is refused** while a budget names it (`ACCOUNT_IN_USE`, naming the budgets): the budget's amounts are in the account's own direction. Deleting and renaming are refused too, naming the budgets.
- **Disabling.** A disabled account keeps its entries and stays in every report, in `get_chart_of_accounts` (`disabled: true`) and in the view. It takes no new drafts: the draft tools, imports, `create_item`, `update_accounting_settings` and `import_bank_statement` refuse it on the field that names it, and `get_company_context` leaves it out. To keep that true, disabling is refused while the account has a balance (`ACCOUNT_HAS_BALANCE`: move it with a journal entry first), while open drafts, items, parties, tax templates, payment methods or settings name it or it has unreconciled bank lines (`ACCOUNT_IN_USE`), and while a sub-account is enabled (`ACCOUNT_HAS_CHILDREN`). Enabling it again is the same tool with `disabled: false`.

The core's posting itself does not check `disabled` yet: a draft made before the account was disabled cannot exist (disabling refuses while one names it), and every tool that makes a draft refuses a disabled account. A check at posting is a core change, requested separately.

## Number series (#9)

`get_number_series` and `set_number_series` (`agent-tools/tools/numberSeries.ts`). A document gets its name when it is first saved as a draft, from the series its type defaults to (core: `fyo/model/naming.ts`): `prefix` + the next number zero-padded to `padZeros` digits (`SINV-1001`). Names never change after that, so setting a series renames nothing, and an approval, which covers the document's name, is never made stale by it.

**Never a number twice.** The lowest `nextNumber` accepted (`minimumNextNumber`) is one above both:
- the last number the series issued (`lastIssued`), even if that document was discarded since: `discard_draft` never frees a number;
- the highest number among the type's existing documents whose name the series could produce (prefix + the number padded to `padZeros`). That covers names another prefix made: `JV-2` with 4 digits makes `JV-20001`, which `JV-` reaches at 20001, so `JV-` cannot be set below 20002 once `JV-20001` exists, and the other way round.

A lower one is refused (`VALIDATION_ERROR` on `nextNumber`, `seriesCode: NUMBER_ALREADY_USED`, with `minimumNextNumber`). Two series whose names can overlap can still meet later, when both run on; the core then skips a name that exists.

**A recorded configuration change**, as for the chart: `AgentToolCall` and an `AuditRecord` (`NumberSeriesChanged`) with the default prefix and the series' `start`, `current` and `padZeros` before and after. The same values again change nothing (`changed: false`, no record).

## Addresses and contacts (#10)

`get_contacts`, `set_party_contact` and `set_company_contact` (`agent-tools/tools/contacts.ts`).

**Where they live.** A party's on the Party (`email`, `phone`) and its linked `Address` record. The company's in Print Settings (`email`, `phone`, `address`), which is what printed documents show; the setup wizard fills it. Accounting Settings' `email` is the user the app signs in as, so these tools leave it alone.

**Omit, null, or a whole address.** A field left out is kept, `null` clears it. An address is given whole (`addressLine1`, `city` and `country` required; `addressLine2`, `state`, `postalCode` optional) and replaces the current one: an optional line left out is cleared, not kept from before. `country` is the app's name for it (`India`, `United States`, `Japan`, `Vietnam`); a wrong case is refused with the right name suggested. For India, `state` must be one the app lists (`Karnataka`), as the core checks.

**Never someone else's address.** The party's or company's own `Address` record is updated in place. One also linked from another party, the company or a lead (the desktop UI can share one) is left alone and a new record is made (`<party> address`, `<company> company address`, numbered if taken). Clearing an address unlinks it; the record stays, since the history names it.

**Printable.** Each address also comes as `lines`, in its country's postal order with the country last, and `formatted`, the same lines joined with ", " (`agent-tools/addressFormat.ts`). India gives `12 Test Road, Bengaluru 560001, Karnataka, India`; the United States `100 Example Ave, Springfield, IL 62701, United States`; Germany `Beispielstr. 1, 10115 Berlin, Germany`; Japan in Japanese script `〒100-0001, 東京都千代田区, 見本1-2-3, Japan`; Korea in Hangul `서울특별시 종로구, 견본로 1, 03000, Korea, Republic of`. `format` names the order used: the country's ISO code, `jp-local`, `cn-local` or `kr-local` (written in that country's script), or `default` (street, city, then state and postal code) for a country without its own. An empty part is dropped with its separator. The core's own `addressDisplay` on the record (the desktop's link label) is left as it was.

**On invoices.** `GET /api/view/document/SalesInvoice/…` (and `PurchaseInvoice`) has `document.contacts`: `{ party, company }`, each as `get_contacts` gives it. They are the current values: an invoice keeps no copy of an address, as in Frappe Books, so a later change shows on earlier invoices too. The printed PDF (#6, next) will take them from here.

**A recorded configuration change, no approval.** An address reaches neither the ledger nor the posting content an approval signs. Each change writes the `AgentToolCall` row and an `AuditRecord` (`ContactChanged`, target `Party`/name or `PrintSettings`) with email, phone and address before and after, in one transaction with the change; a failure part-way leaves nothing. The same values again change nothing (`changed: []`, no record); otherwise `changed` lists the fields that changed.
## Quotes (#12)

`create_draft_quote`, `update_draft_quote`, `get_quote`, `list_quotes` and `convert_quote_to_invoice` (`agent-tools/tools/quotes.ts`). A quote (`SalesQuote`, series `SQUOT-`) is an offer to a customer. It has no ledger posting and changes no balance, so it needs no approval.

- **Quotes stay drafts.** No tool submits one: in Pacioli "submitted" means posted, and a quote has nothing to post. `submit_document` does not take one.
- **Lines** follow the sales invoice rules: a customer (role Customer or Both), sales items, a rate and a tax template stated on every line (null is refused for an item with a default template), and the stored quote checked against what was asked. Quotes for a lead (`referenceType: Lead`) cannot be made or converted; create the customer first.
- **Converting** makes a DRAFT `SalesInvoice` with the quote's customer and lines, their stated rates, taxes and descriptions, and the invoice's `quote` field set to the quote. The item master price is never applied. The date is given, as for any invoice. The invoice then posts like any other: `request_approval` or `request_batch_approval`, the approver's decision, then `submit_document` or `submit_batch`.
- **Once per quote.** A second conversion while a draft or posted invoice from the quote exists is refused (`CONFLICT`, `details.invoices`), unless `allowAnother: true` (a second delivery, say). A cancelled invoice does not count; a discarded draft is gone.
- **Totals.** The invoice's taxes come from the templates as they are at conversion. If a template changed since the quote, `totalsDiffer` lists the total that differs (`netTotal`, `grandTotal`) with both values; the draft is still made, and the approver sees its own totals.
- **Amounts at the minor unit.** The core rounds lines and taxes only on invoices, so a quote can hold 59.9994 for 18% of 333.33. The quote tools show a quote's line amounts, taxes and totals rounded half away from zero to the currency's minor unit, which is what its invoice computes; `totalsDiffer` compares those.
- **The link** shows on both sides: `quote` in the invoice (`serializeInvoice`, every invoice read), and `invoices` (name, date, grand total, status) in `get_quote` and `list_quotes`. An order made from a quote (`convert_quote_to_order`) names it too, and the quote gives `orders` (name, date, grand total, status) and `orderedAs`: the newest order not cancelled, null when none (#75).

## Cost centres and projects (#42)

A cost centre (a branch, a department) and a project read income and expenses apart. They are core-dev-2's (`models/baseModels/CostCenter`, `Project`; #42 P1–P2); these are the tools.

- **Master data, recorded, no approval:** `create_cost_center`, `update_cost_center`, `create_project`, `update_project`. Each change leaves an AuditRecord (`CostCenterAdded` / `CostCenterChanged` / `ProjectAdded` / `ProjectChanged`) with before and after. Nothing to change: `changed: false`, no record.
- **The tree:**
  - a cost centre's `parent` is a group (`isGroup`), fixed once saved;
  - a group with children stays a group (`BUSINESS_RULE_VIOLATION` on `isGroup`, the core's words);
  - a line never takes a group.
- **Retiring one:** `disabled` (or `status: closed` for a project). No new line takes it, and posted documents keep it. There's no delete tool; the core refuses deleting one in use (`DIMENSION_IN_USE`).
- **Refused:**
  - a name already taken, letter case ignored (`CONFLICT` on `name`, with the `existing` one);
  - an unknown or non-group `parent`, or an unknown `party` (`VALIDATION_ERROR` on that field);
  - an unknown centre or project to update (`NOT_FOUND` on `name`).
- **`list_dimensions`:** the centres as a tree (top-level first, each with `children`) and the projects, by name.
- **What an approval shows** (P4's preview): `posting` keeps a row per cost centre and project on income and expense rows. The batch summary has `byDimension`, and each document read gives its lines' `costCenter` / `project`. See APPROVALS.md, "Split by cost centre and project".
- **On a line:** `costCenter` and `project` are taken by:
  - invoice lines (`create_draft_sales_invoice` / `create_draft_purchase_invoice`, `update_draft_invoice`);
  - journal lines (`create_draft_journal_entry`);
  - stock lines (`create_draft_purchase_receipt`, `create_draft_shipment`, `create_draft_stock_movement`, `update_draft_stock_document`);
  - order lines (`create_draft_sales_order` / `create_draft_purchase_order`, `update_draft_order`).

  They reach the income or expense row the line posts (a shipment's cost of sales, a movement's adjustment) and nothing else. The result shows each line's.
  - **Omitted or null:** the core fills the item's default centre, else the account's (an enabled leaf, on an income or expense account only), at save. So null can't clear a default; the result shows the one taken. The project comes from the line only.
  - **Taken from the source, not given:** documents made from an order, an invoice or a note take their source line's. An `amend_order` new line takes the core's default. Quotes don't take them (a quote never posts).
  - **One item on several lines, by centre or project** (lead r122): an invoice's, an order's or a quote's lines are unique per item, cost centre and project, so one item can be split across centres or projects on one document. Two lines with the same item, centre and project are refused (`VALIDATION_ERROR` on `items[i].item`: "combine the lines. Lines of one item may differ by cost centre or project."). A line that leaves its centre out takes the core's default at save; if that makes it the same as another line, the save is refused on that line's `costCenter`, and nothing is kept: on create, `update_draft_invoice`, `convert_quote_to_invoice` and `draft_invoice_from_order` (an order line without a centre beside one on the item's default; lead r123), so a draft the tools make can always be saved again unchanged. What follows the lines is the core's, by line (item, rate, centre and project first, then the item):
    - a credit note's lines return their own centre's units (`Invoice.getReturnableByLine`), and a line's quantity left counts open draft notes too. When an item is on two lines, `lines[i].line` says which; the refusal names each line with its centre and project;
    - a receipt or shipment counts against the invoice lines of its own centre and project, and is refused on that line's `quantity` past what they have left. A line of it on a centre and project that none of the invoice's lines of the item has is refused on that line's `costCenter` (or its `project`, when the invoice has its centre); a line made from the invoice keeps its line's. An invoice's `notTransferred` is per item, centre and project;
    - an invoice line drafted from an order without `orderItem` takes the order's next unused line of its item, centre and project, else of its item;
    - `convert_quote_to_invoice` copies each quote line's centre and project.
  - **A refusal of a draft not yet saved** names the line (`line 1 (Item A): …`), not fyo's temporary document name.
  - **Refused on the line's own input** (`items[1].costCenter`, `lines[0].project`), `VALIDATION_ERROR` with the core's code in `details.reason`. The rules are the core's, at save; its refusal names the line it refuses (table, line, field), and a journal entry's `accounts` are its tool's `lines`.
    - a group centre (`COST_CENTER_GROUP`) or a disabled one (`COST_CENTER_DISABLED`);
    - a closed project (`PROJECT_CLOSED`) or a disabled one (`PROJECT_DISABLED`);
    - on an invoice or journal line whose account isn't an income or expense account (`DIMENSION_ON_BALANCE_SHEET`, on the centre if the line has one, else on the project);
    - an unknown name (the tools check that it exists).

    Nothing is drafted.
  - **An order's lines** aren't checked by the core at the order's save, only the documents made from it. `create_draft_*_order` and `update_draft_order` run the core's own check, read-only, so no order is saved with a line every document from it would be refused for. It's checked when the draft is saved, not again at `confirm_order`: a centre disabled in between is refused when each document made from the order is saved.
  - **At the request:** a draft whose centre was disabled, or whose project was closed or disabled, after it was saved is refused by `request_approval` (`BUSINESS_RULE_VIOLATION` on `name`) and `request_batch_approval` (on `documents[i].name`). The refusal carries `details.coreCode` and `details.line`, the line as its drafting tool names it (`items[0].costCenter`; a journal entry's `lines[0].costCenter`), and nothing is requested. Change the line, then ask again.

## Orders (#47)

Sales and purchase orders are core-dev-2's (`models/baseModels/Order`); these are the tools.
- **An order never posts and is never approved itself.** It moves through its status only by the recorded actions: draft → `confirm_order` → (`amend_order`) → `close_order`, or `cancel_order` while nothing made from it has posted. Each writes an AuditRecord with the agent and its reason.
- **What it makes goes through the approval like any draft:** `draft_invoice_from_order`, `draft_shipment_from_order` / `draft_receipt_from_order`.
  - By default they take what is left on every line (not delivered or billed, and not in a draft). Or give `lines: [{ orderItem, quantity }]`.
  - The made document names the order (`order`) and each line its order line (`orderItem`), in its signed content.
  - **Refused:** a draft, closed or cancelled order (`CONFLICT`, `details.reason` `ORDER_NOT_OPEN`); nothing left (`NOTHING_LEFT`); a line of another order or more than is left (`VALIDATION_ERROR` on `lines`, `NOT_THIS_ORDER` / `OVER_ORDER`, naming the order line, ordered vs done vs asked).
- **Over the order at the request and at posting:** made documents that together take an order line past its quantity (in a batch, counted in posting order) are refused (`VALIDATION_ERROR`, `details.reason` `ORDER_QUANTITY_REFUSED`), in the core's words. The way out is `amend_order` or `close_order`.
- **Progress is computed, never stored** (`get_order`): delivered = posted shipments or receipts less their posted returns; billed = posted invoices less their posted credit notes; drafts are shown apart. So a return makes its quantity billable again.
- **`update_draft_invoice` on a draft made from an order** keeps `order`, and each line keeps an order line of its item.
  - Lines are matched to the **order's** lines by item, not by position: the first unused order line of the same item. So a line can be left out (to bill it on another invoice), put back, or the lines reordered.
  - A line may name its order line (`orderItem`, from `get_order` or the draft's lines). It's optional: needed only if the order ever has two lines of one item (an amendment's added line).
  - Refused (`VALIDATION_ERROR`, naming the order's lines): an item that isn't on the order; an `orderItem` that isn't the order's or is given twice, or that is of another item; another party. An item is on one line, as on any invoice.
  - What is left on the order is checked by the core, at the batch and at posting (`ORDER_QUANTITY_REFUSED`).
- **A party in another currency:** the order takes `exchangeRate`, as an invoice does; that rate is for information only.
  - **Documents from it** (#61): `draft_invoice_from_order`, `draft_shipment_from_order` and `draft_receipt_from_order` take `exchangeRate`, the day's rate, required (`VALIDATION_ERROR` on `exchangeRate`, `details.reason` `EXCHANGE_RATE_REQUIRED`), never the order's own. The invoice is made at it, in the order's currency. A shipment's or receipt's lines are the order's rates at it, in the company's currency.
  - A rate on an order in the company's currency is refused (`VALIDATION_ERROR` on `exchangeRate`).
  - An order whose currency isn't its party's can't be invoiced from (`BUSINESS_RULE_VIOLATION` on `order`, `details.reason` `CURRENCY_MISMATCH`, naming both currencies): amend the order, or invoice it by hand.
- **Purchase order sign-off** (#53; the rule is the core's, APPROVALS.md "Purchase order sign-off"):
  - **The threshold** is the approver's setting (`purchaseOrderApprovalAbove`, on the approver surface). `update_accounting_settings` refuses it.
  - **`signOff`** on `get_order` and `list_orders` (null on a sales order):
    - `required`: whether `confirm_order` needs a Human's approval now (strictly above the threshold). It's null for a foreign order with no rate while a threshold is set.
    - `threshold`: null when none is set (never needed).
    - `companyTotal`: the total in the company currency at the order's own rate.
    - `approval`: `{ id, status }` with its effective status (`pending`, `approved`, `stale`, `lapsed`, `posted` once used); null if none.
      - For a draft: its newest open `confirm` approval that still matches it (the one `confirm_order` uses once approved), else its newest open one, showing why it can't be used.
      - For a confirmed order: the one its confirm used.
  - **Above the threshold:**
    1. `request_approval { schemaName: "PurchaseOrder", name, action: "confirm" }`.
    2. A Human approves it.
    3. `confirm_order` uses it. Its result names it (`approval`), and the approval records the call's idempotency key (`posted.idempotencyKey`).

    Without a current approved one, `confirm_order` is refused (`APPROVAL_REQUIRED`, `APPROVAL_PENDING`, `APPROVAL_STALE`... on `order`, naming the request to make), and nothing is confirmed.
  - **At or below it,** or with no threshold set: `confirm_order` confirms with no approval (`approval: null`). A request for one is refused: `CONFLICT` on `name`, `details.reason` `SIGN_OFF_NOT_NEEDED`, with `companyTotal` and `threshold`, and nothing is requested. A pending request stays valid if the threshold moves later.
  - **Changed after the request:** `update_draft_order` lists the stale approval (`approvalsInvalidated`); request again.
  - **A foreign purchase order needs its rate** while a threshold is set: `RATE_REQUIRED`, `VALIDATION_ERROR` on `exchangeRate`, from `request_approval` and `confirm_order`. A rate of 1 counts as none (the schema's default), so an order in a currency pegged 1:1 can't be confirmed while a threshold is set.
  - **Refused at the request** (`CONFLICT`): a sales order, an order that isn't a draft, or any action but `confirm` on an order.
  - **Once confirmed with a sign-off,** `amend_order` may only reduce it (`AMEND_NEEDS_SIGNOFF`); order the extra on a second purchase order.
  - A `confirm` approval posts nothing, so `get_period_close_check` doesn't count it.
- **Views:** `GET /api/view/orders?side&filter&party&limit` and `GET /api/view/order/:name` (VIEW.md), with `signOff`. `GET /api/view/document/PurchaseOrder/:name` gives the order with its `confirm` approvals.

## Price lists (#14)

`create_price_list`, `update_price_list`, `get_price_list` and `list_price_lists` (`agent-tools/tools/priceLists.ts`). A price list (`PriceList`, its rates in `PriceListItem`) holds a rate per item and unit, for selling, buying or both. It is master data, like an item: changing it posts nothing and needs no approval, and each change is an agent write with its reason.

- **A draft takes rates from it.** `create_draft_sales_invoice`, `create_draft_purchase_invoice`, `update_draft_invoice`, `create_draft_quote` and `update_draft_quote` take an optional `priceList`. A line with no `rate` takes the list's rate for its item in the item's unit (the core's rule, `getItemRateFromPriceList`: same item, same unit). A line with a `rate` keeps it.
- **The agent sees the rate used.** The result has `rates`, one per line: `rate`, `source` (`stated` or `priceList`), and `priceListRate` (the list's rate, or null). The document records the list in `priceList`.
- **Never the item master price.** A line with no rate is refused (`VALIDATION_ERROR` on `items[i].rate`) when no list is named, or when the list has no rate for the item in its unit.
- **The list must fit.** It must exist, be enabled, and be for the document's side (a sales list for invoices to customers and quotes, a purchase list for bills; `Both` for either). A list for sales takes only items for Sales or Both, and so on.
- **Changing what a list is for** keeps its rates, which then price the other side's drafts; `update_price_list` says so in `warnings`.
- **Rates are fixed on the draft.** The tools set each line's rate when the draft is made or replaced; changing the list later does not change drafts. A quote converted to an invoice keeps the quote's rates. The core's own price-list setting (`AccountingSettings.enablePriceList`) is not needed and does not override a stated rate.

## Units of measure (#17)

`create_unit`, `list_units`, `set_item_units` and `get_item_units` (`agent-tools/tools/units.ts`). Every item has a stock unit (`create_item` `unit`, default `Unit`, fixed once the item exists), and may have conversions to other units: `{ unit: "Box", factor: 12 }` means one Box holds 12 of the stock unit. Units and conversions are master data: no approval.

- **A draft line in another unit.** Every draft line (sales and purchase invoices, quotes, `update_draft_invoice`, `update_draft_quote`) takes an optional `unit`. Its `quantity` and `rate` are then in that unit: `{ item: "Bottled Water", unit: "Box", quantity: 2, rate: "100.00" }` is 2 Box at 100.00 a Box. Without `unit`, the line is in the stock unit, as before.
- **Stored in the stock unit.** The core keeps a line's `quantity` and `rate` in the stock unit (`InvoiceItem`: `transferUnit`, `transferQuantity` and `unitConversionFactor` beside them). So the line above is stored as 24 Unit at 8.33333333333, with `transferUnit` Box, `transferQuantity` 2 and factor 12. The tool checks the stored amount is the rate × quantity as given (200.00), rounded to the minor unit, and refuses the draft otherwise.
- **What the agent reads back.** A converted line keeps `quantity`, `rate` and `amount` in the stock unit (what posts, and what the approval covers), with `stockUnit` and `inUnit: { unit, quantity, rate, conversionFactor }` as given. The rate in `inUnit` is the stored rate × factor to 6 decimals, so 100.00 reads 100.00. `rates` (#14) gives each line's unit.
- **Too large to convert exactly.** Rate ÷ factor is kept to 11 decimals, so a huge quantity in a unit whose factor does not divide the rate (a billion Crates of 7 at 1.00) can store an amount a few cents off. Such a draft is refused, nothing saved: `BUSINESS_RULE_VIOLATION` with `field: items[i].quantity`.
- **Refused:** a unit the item has no conversion to (`items[i].unit`, naming `set_item_units`); a fraction of a whole unit, in the line's unit or in the stock unit (`items[i].quantity`); in `set_item_units`, an unknown unit, the stock unit itself, a unit twice, a factor of 0 or less, and a fractional factor when the stock unit is whole.
- **Price lists** (#14) price an item per unit: a line in Box takes the list's Box rate.
- **Quotes** convert line by line in the unit they were given in.
- **Later changes** to a conversion leave drafts as they are: each line stores its factor.
- **Receipts, shipments and movements in the core** (lead r9 item 5): the stock quantity edited directly on a line in another unit becomes that unit's quantity (24 Unit on a Box-of-12 line = 2 Box). One that doesn't divide at the unit's minor unit (whole, or 2 decimals) is refused at save, naming the row; Frappe Books copied it (7 Unit = 7 Box). The stock unit itself as the line's unit needs no conversion row (factor 1). A cancelled return no longer blocks cancelling its receipt or shipment.
- **Approval content** shows lines in the stock unit, since it is the core's posting content (24 Unit at 8.33333333333, amount 200.00). Showing the unit given there would change the content hash, which is the core's to decide.

## Tax templates (#8)

`get_tax_templates`, `create_tax_template` and `update_tax_template` (`agent-tools/tools/taxTemplates.ts`). Drafts use a template by naming it on a line (`tax` on `create_draft_sales_invoice`, `create_draft_purchase_invoice`, `update_draft_invoice`); the core computes the invoice's tax rows from it, one per account, and posts them to the template's accounts.

**Rows.** Each row is a `rate` in percent, as a decimal string from `"0"` to `"100"` with at most 4 decimals, on an `account` given by name or code. India's `GST-18` is two rows, CGST 9 and SGST 9. The account must be an enabled leaf asset or liability account in the company currency, and not a receivable, payable, bank, cash or stock account, so that the tax accounts' movement stays the invoices' tax. One row per account. `paymentAccount` (optional) is where the core moves that tax when a payment settles the invoice (tax withheld): it follows the same rules and must differ from `account`. Since core-dev's fix (a5ad6ee4) the transfer is rounded to the currency's minor unit, partial payments included, so the tax account clears exactly (the spec: 3 × 33.33 at 12%, two partial payments, the tax account ends at 0.00 and the payment account holds the invoice's tax; before the fix 11.9988 moved and 0.0012 stayed). **Settle such an invoice with a payment, not a journal entry:** the core refuses a journal line `against` it (`BUSINESS_RULE_VIOLATION`, `coreCode: JOURNAL_REFERENCE_PAYMENT_ACCOUNT_TAX`, on `lines`), because a journal entry would not move the tax. The rows are given whole: an update replaces them all.

**A used template is frozen.** The core reads an invoice's tax rows from its template whenever it syncs the invoice again, posted ones included (a payment or a return re-syncs the invoice it settles), and a payment reads a template's payment account the same way. Changing a template a document line names would make posted invoices disagree with the ledger, and a draft under approval with what was approved. So `update_tax_template` refuses it (`CONFLICT`, `taxCode: TAX_TEMPLATE_IN_USE`, field `template`, with `usedBy`), and since #30 the core does too, on every path (the `Tax` model's validation, `TAX_TEMPLATE_IN_USE`: the UI, a CSV import): a used template's rows (account, rate, payment account, jurisdiction) cannot change; its name and other fields can. A jurisdiction is stored cleaned (NFC, trimmed, spaces collapsed) and, when it matches one already on a template by its folded key (`jurisdictionKey`, the fold party names use), in that one's first spelling; a re-spelling of the same jurisdiction is no change. One exception for US companies (#30, lead r20): an **empty** `jurisdiction` or `jurisdictionType` may be filled in on a used template (a recorded `TaxTemplateChanged`); one already set cannot change or be cleared. The tool's early answer and the core use the same comparison (`taxRowChange`). Create a new template, use it on new lines, and change drafts with `update_draft_invoice`. An item's or item group's default (`defaultFor`) does not freeze a template; new lines just take the new rows.

**Jurisdictions (US, #30).** A US company's template rows each name who their tax is owed to: `jurisdiction` (e.g. "California", "Los Angeles County") and `jurisdictionType` (State, County, City or District), so a combined template splits on one invoice. `get_sales_tax_liability` reports by them; a row without one is reported unassigned. Elsewhere the fields do not exist and are refused.

**Names.** Compared without regard to letter case (`gst-18` finds and collides with `GST-18`). The Vietnam pack's VAT templates (`VAT-10-OUT`, `VAT-KCT-IN`, …) are read by name (the VAT category and side in the VAT invoice list), so those names are reserved: no new template takes one, and the pack's own are not changed here. There is no rename or delete.

**A recorded configuration change, no approval.** A template posts nothing by itself; the invoices that use it go through approval as always. Each change writes the `AgentToolCall` row and an `AuditRecord` (`TaxTemplateAdded` or `TaxTemplateChanged`, target `Tax`/name) with the rows before and after, in one transaction with the change; a failure part-way leaves nothing. The same rows again change nothing (`changed: false`, no record).

**View.** `GET /api/view/tax-templates?name` (approver token): `{ taxTemplates, history }`.

## One VAT purchase invoice, for another tool (#44)

`draftPurchaseVatInvoice(fyo, input, { agentId, key })` in `agent-tools/tools/vatInvoiceImports.ts` drafts **one** Vietnamese VAT purchase invoice exactly as `import_purchase_invoices` drafts a list row. It isn't a tool. It's the entry point for a tool that has a VAT invoice in hand, such as an expense claim's receipt (tools-dev's #44).

- **Input** (`PurchaseVatInvoiceInput`):
  - `vendor: { taxId, name? }`: the seller, found by tax code; otherwise created from the code and name, unless `createParty: false`.
  - `series`: form and series as printed (`1C26TAA`; spaces and case don't matter).
  - `number`: as printed; leading zeros are ignored, as the import ignores them.
  - `date`: the invoice date. The draft is dated it.
  - `account`: the lines' account, by code or name.
  - `lines: [{ rate, net, vat, description? }]`: one per printed line, or one per rate.
    - `rate` is 10, 8, 5, 0, KCT or KKKNT.
    - `net` and `vat` are decimal strings in the company currency.
  - `description`, optional: used for lines that have none.
- **The draft:**
  - the lines sit on the import's generic item (`Hàng hóa, dịch vụ mua vào`) with `account` set on each line;
  - the payable goes to 331 and the VAT to the template's account (1331);
  - `invoiceSeries`, `invoiceNumber` and `invoiceDate` are set, so the posted invoice is in the bảng kê mua vào (`get_vat_invoice_list`);
  - the printed VAT is passed to the core as stated. The core accepts it within one minor unit per line at that rate.
- **Result** (`PurchaseVatInvoiceResult`):
  - `draft: { schemaName: "PurchaseInvoice", name }`;
  - `created`, `duplicate`, `submitted`;
  - `lineAccounts`: the accounts its lines post to;
  - `partyCreated` (`{ name, taxId }` or null).
- **Once only, shared with the import, both ways.** An invoice is the seller's tax code, series and number.
  - If the books already hold it, from this function, from `import_purchase_invoices`, or any purchase invoice with that series, number and seller, nothing is drafted.
  - The existing one comes back with `duplicate: true` when its date and its net and VAT per rate match. It may already be submitted (`submitted: true`) and keeps its own account (`lineAccounts`).
  - When they don't match, it's `CONFLICT`, with `details.document` and `details.differences`.
  - **A cancelled one doesn't count** (lead r65: cancel and re-enter is the usual correction). The receipt drafts anew, and the result names it in `replacesCancelled`. So does `import_purchase_invoices` (its result row's `replacesCancelled`). A draft or a posted invoice under the key still counts. A discarded draft is gone, so the receipt drafts anew too.
  - An invoice drafted here is recorded under the import's own key, so importing the same list row later finds it as existing.
- **Refusals** (`AgentToolError`; nothing is saved):
  - `VALIDATION_ERROR` on `lines` (a rate, amounts, or the core's stated-VAT bound, with `details.coreCode` `STATED_VAT_*`);
  - on `lines[i].rate`, `lines[i].net` or `lines[i].vat`;
  - on `account` (unknown, a group, disabled, or one a purchase line never posts to: cash, bank, receivable, payable, income, equity, a liability). A narrower rule, such as expense leaves only for a claim, is the caller's;
  - on `vendor` (a Customer-only party with that tax code, or none when `createParty` is false);
  - on `vendor.taxId`, `series`, `number` or `date`.
- **The caller's contract:**
  - call it inside its own write, in the write queue (`serialized()`) and inside a `withDbTransaction`, so a later refusal of the caller's rolls the draft back;
  - pass its call's `agentId` and idempotency `key`;
  - attach the receipt's source file itself (#36);
  - it posts nothing: the draft goes into the caller's batch. In #44's v1, the invoice batch comes first, and the claim's journal entry settles each invoice `against` it once posted.


A payroll run from a provider, a spreadsheet or `calculate_vn_payroll`, imported as drafts for approval. **The entry is per account, never per employee**: a per-employee entry would need each employee in the books (a party per employee on the payable puts personal data in the ledger), and that waits for a company that asks for it.

**The mapping, once** (`set_payroll_mapping`). Each amount column of the sheet is one of:

| Kind | Posted as | Account |
|---|---|---|
| `gross` | Dr expense / Cr payable | `account` (optional): the expense for this column; else the row's `expenseAccount`, else the mapping's |
| `deduction` | Dr payable / Cr `account` | the liability the amount withheld is owed on (required), e.g. 3383, 3335 |
| `employer` | Dr expense / Cr `account` | the liability (required); `expenseAccount` (optional) as for gross |
| `net` | stays on the payable until paid | none; exactly one net column |

The payable account is a liability (3341), the expense accounts are expense leaves, the bank account (for the net pay draft) is a bank or cash account; all enabled, leaves, in the company currency. A column named `code` or `expenseAccount`, or like personal data (name, bank, ID, phone, email, address), is refused. `preset: "vn-tt133"` gives `calculate_vn_payroll`'s ten columns on 3341, 3383, 3384, 3385, 3382 and 3335. Setting a name that exists replaces it (later imports read the new one); the same mapping again is `changed: false`. The approver sees the mappings and their history at `GET /api/view/payroll-mappings`.

**The sheet** (`import_payroll_run`, `content`): CSV (comma, semicolon or tab), header first: `code`, optionally `expenseAccount` (an account code for that row's cost), then every mapping column and nothing else. Amounts are plain digits with `.` for decimals: no thousands separators, no leading zero, not negative; an empty cell is 0. Convert an `.xlsx` with `yarn xlsx:csv`.

**What it refuses, as the request is read** (before the tool-call log records it, so nothing of it is kept anywhere): a code that is not anonymous (spaces, so a name; a run of 9 or more digits, so an ID or account number), a cell in an amount column that is not an amount (a name, an IBAN, a grouped or zero-padded number such as an account number), a column whose name says name, bank, ID, phone, email or address, a code twice, a row with the wrong number of cells. The refusal names lines and columns and never repeats a refused cell. The tool-call log keeps the sheet only as `{ sha256, characters, rows, columns }`, never its text, so a column the mapping refuses later, or a number the parse cannot tell from an amount, is not recorded either (verifier-2 r13). `referenceNumber` (a voucher such as `BL-2026-07`) and `runLabel` are checked like a code: no spaces, no run of 9 or more digits. Employee codes are payroll codes such as `NV001`, and run labels short words such as `bonus`, **never names**: a name written without spaces cannot be told from a code or a label, so the agent must not send one.

**Then, against the mapping:** a column the mapping does not have, or a mapping column the sheet lacks; an amount finer than the currency's minor unit; and **rows that do not add up** (Σ gross − Σ deductions ≠ net), each named by line and code with its figures. A row's `expenseAccount` must be an expense leaf.

**The drafts.** One journal entry dated `date` (default the period's last day), per account: Dr expense / Cr payable the gross pay; Dr expense / Cr each liability the employer contributions; Dr payable / Cr each liability the deductions. The payable is left with the net pay. A second journal entry pays it, Dr payable / Cr bank, dated `paymentDate` (default `date`), with the mapping's bank or `bankAccount`; `netPayment: false` leaves it out (when the bank statement line will book it). The result has the totals by column (each equal to the sheet's), the totals by kind, both drafts, and `drafts` for one `request_batch_approval`. `dryRun` returns the lines without drafting. No employee code appears in either entry.

**Once only.** The same sheet (same mapping, period and rows, whatever their order or `100` vs `100.00`) imported again creates nothing: `duplicate: true` with the same drafts, posted or not, whatever the idempotency key, and `optionsIgnored` naming any `date`, `referenceNumber`, `netPayment`, `paymentDate` or `bankAccount` this call gave differently from the first import (to re-date a run, discard its drafts and import it again). The same amounts with a row under another `expenseAccount` are another run. A different sheet for the same mapping, period and `runLabel` (default `main`) is a `CONFLICT` (`payrollCode: PAYROLL_RUN_CONFLICT`, naming the draft) while that draft exists; discard it first, or import the second run under another label (e.g. `bonus`).

## Printing (#6)

`get_print_data` and `print_document` (`agent-tools/tools/print.ts`), and `GET /api/view/print/:schemaName/:name`, for a sales invoice, purchase invoice (credit and debit notes included), payment, **sales order** (printed as an order confirmation) or **purchase order** (#47). Nothing is stored or posted: a PDF is made on request.
- **Orders (#47, lead tools-task r39):** the title (Order Confirmation / Xác nhận đơn hàng / Potwierdzenie zamówienia; Purchase Order / Đơn đặt hàng / Zamówienie zakupu), the date, the **expected date**, the order's own **status** (a draft says only Draft, with the DRAFT watermark; confirmed and closed have no watermark; cancelled has CANCELLED), **why** it was closed or cancelled, the currency, **payment terms** in days; the lines, taxes and totals as stored, with no outstanding; Supplier on a purchase order. The model's `order` block carries the status, `statusReason`, `expectedDate` and `paymentTermDays`; `contentHash` is null for an order (it isn't approved through the approval core).

**Composed text.** Every print (the A4 invoice and payment, the till receipt and the statement) composes text (Unicode NFC) before measuring, wrapping and drawing it. A name typed decomposed, as Unikey's "Unicode tổ hợp" mode types it, prints with its accents on its letters, not beside them.

**The print model** (`agent-tools/print/printModel.ts`, returned by `get_print_data`) is what the PDF shows, and the PDF shows nothing else.
- **The posted values only.** Lines, tax rows and totals are the document's own, at its currency's minor unit, never recomputed. The spec checks them against the document view and the ledger: the grand total is the receivable's debit, and each tax row is its account's movement.
- **Amounts as the company writes them** (lead, tools-task r7). The PDF groups amounts in the company country's convention (its `locale`) at the document currency's minor unit: Vietnam `360.000` (VND), the United States `360,000.00`, India `3,60,000.00`, Japan `360,000` (JPY). A foreign-currency document keeps the company's separators with its own currency's decimals. Digits are always Latin (`0-9`), whatever the locale: Saudi Arabia prints `360,000.00`, not Arabic-Indic digits, which the bundled font cannot draw and which Latin-digit invoices in those countries commonly print beside. This is formatting only (`agent-tools/print/numberFormat.ts`): the model's strings stay the stored values (`numberStyle` says how they print), and nothing is rounded: a stock rate such as `10.2875` keeps its places; only zeros past the minor unit go.
- **Watermark by status.** A draft prints `DRAFT` and a cancelled document `CANCELLED`, across every page. A submitted one has none.
- **Title.** Sales Invoice, Purchase Invoice, Credit Note, Debit Note, Receipt or Payment.
- **Company and party.** Name, tax ID (India's GSTIN, the base `taxId` elsewhere), email, phone, and the address with its printable `lines` in the country's order (#10). The company's comes from Print Settings.
- **Which address.** A posted invoice prints the addresses it was issued with (#50: `partyAddressSnapshot`, `companyAddressSnapshot`, signed and fixed at posting; `addressSource: "snapshot"`), so a contact changed later does not reach it. A draft, a payment, or an invoice posted before #50 prints the current ones (`addressSource: "current"`). An invoice issued without one of the addresses prints none for it.
- **Units.** A line entered in another unit (#17, signed since #51) prints as entered: "2 Box" at the rate per Box, with the stored stock figures under it ("= 24 Unit at 10.2875 (1 Box = 12 Unit)"). `entered` is the document view's `inUnit`, the same figures the approval page shows.
- **Receipts and payments** print the amount, method, reference, clearance date (when recorded) and what they settle.
- **Vietnam.** `vatInvoice` carries the VAT invoice's series, number and date when recorded.
- **Due date (#45).** An invoice with payment terms has `dueDate` (`Invoice.dueDate`, stored by the core from the party's or the company's terms), and the PDF prints "Due: <date>" right under its date. Without one (no terms, a return, a till sale, a payment) `dueDate` is null and nothing is drawn: the print is as before.

**The PDF** (`agent-tools/print/pdfEngine.ts`): A4, drawn with [pdf-lib](https://pdf-lib.js.org) and `@pdf-lib/fontkit` (MIT, pure JavaScript), behind the `PdfEngine` interface so that another engine (a browser) can be added without touching the model. `print_document` returns `pdfBase64` with `fileName` (`SINV-1001.pdf`, `…-DRAFT.pdf`), `bytes`, `pages`, `sha256`, the fonts used and the model it drew. The view route returns the same inside its JSON, as the CSV of the statements is.

**Fonts and limits.**
- Noto Sans Regular and Bold are bundled (SIL Open Font License 1.1, `agent-tools/print/fonts/OFL.txt`; not AGPL) and subset into each PDF. They cover Latin, Vietnamese (ơ, ư, ạ…), Greek and Cyrillic.
- **Japanese, Chinese and Korean** need a TrueType font (`.ttf`) in the data folder's `fonts/` (next to the company file), such as `NotoSansJP-Regular.ttf`, `NotoSansSC-Regular.ttf` or `NotoSansKR-Regular.ttf`. The first one there (by name) that has every character of the document draws the whole document.
- **A backstop:** every string the PDF draws (labels, amounts, the currency) is checked against the font that draws it; a character it lacks refuses the PDF (`FONT_MISSING`) instead of printing blank.
- Without one, `print_document` refuses the document: `VALIDATION_ERROR`, `printCode: FONT_MISSING`, on the first field with such a character (`party.name`), naming the characters, the font to add and the folder. A PDF is never made with blank boxes.
- **The built app ships them.** `plugin/build.mjs` renders a synthetic Vietnamese invoice in the staged app with the bundled fonts only (`agent-tools/print/selfCheck.ts`) and fails the build if a font, `OFL.txt` or a PDF package is missing; the suite runs the same check.
- **The labels follow the company's language (#59):** `language` (en, vi or pl), else the company country's (Vietnam vi, Poland pl, otherwise en), as the till receipt and the statement PDF choose it (`print/language.ts`). Vietnamese: "Hóa đơn bán hàng", "Ngày", "Hạn thanh toán", "Trạng thái", "Hàng hóa, dịch vụ", "Tổng cộng", the watermark "BẢN NHÁP" / "ĐÃ HỦY"; Polish likewise. English prints are unchanged. The model carries `language`; its `title` stays the English key (and the PDF's metadata title with it), and stored values (names, tax rows' accounts, the currency) are printed as stored.

## The statement PDF (#45)

`print_party_statement` (`agent-tools/tools/print.ts`) and `GET /api/view/party-statement.pdf?party&from&to[&side&language]` (approver token).
- **What it prints:** agent-dev's `partyStatement()` (`tools/partyStatement.ts`), unchanged: the same opening, lines, running balances, closing and ageing that `get_party_statement` and `/api/view/party-statement` give. The print model (`print/statementPdf.ts`) holds the statement's own strings. The renderer computes nothing.
- **The layout, A4:**
  - the title and the period, with the currency;
  - the company (name, address, tax ID) and the party (customer or supplier, address, tax ID), each wrapped within its block: the company's ends before the party's, and the party's at the right margin, so a long Vietnamese name or address never runs into the other or off the page;
  - a table of date, document, type, reference (a journal line's document, a foreign document's own currency and amount), amount and balance;
  - the opening balance first, the closing balance last;
  - then **the open items** as of the closing date (lead tools-task r36): each invoice or payment still open (the ageing's `items`), by due date, then date, then document, with its date, due date (`dueDate`, else its date), days overdue (0 when not yet due) and outstanding, and their total, which is the ageing total. No open items, no table;
  - then the ageing as of the closing date: not due, 1–30, 31–60, 61–90, over 90, on account, total.
  - Long statements run onto more pages, with each table's column header on each of its pages and the pages numbered. Nothing but the page number is drawn in the bottom margin: the ageing table moves to the next page whole when it doesn't fit.
- **Language and amounts:** en, vi or pl (`language`, else the company country's: Vietnam vi, Poland pl, otherwise en), in the company's number format, Latin digits. Fonts work as for every print (`FONT_MISSING`, never blank boxes).
- **The route** returns the PDF bytes themselves: `application/pdf`, inline with a file name (the party's name with diacritics folded: "Khách Hàng" gives `statement-Khach-Hang-…`), `nosniff`, `no-store`. Errors are the view API's JSON envelope: 401 without the token, 400 for a period that ends before it starts, 404 for an unknown party.

## CSV import (#22)

A generic CSV import: a saved mapping, a dry run, and idempotency by content, for parties, items, and sales and purchase invoices (drafts).

**The mapping** (`set_csv_mapping`) is saved once per kind of file, by name, for one document type:
- **Each field** comes from a `column` (by its header, letter case ignored) or a `constant`.
- **For an amount:** `invert` (×−1). **For a date:** its own `dateFormat`.
- **Mapping-wide:** `delimiter` (`,` `;` tab), `dateFormat` (`YYYY-MM-DD`, `DD/MM/YYYY`, `MM/DD/YYYY`, `DD.MM.YYYY`) and `decimalSeparator` (`.` or `,`). The other of `.`/`,`, or a space, reads as thousands grouping, and `(…)` or a leading minus as negative.
- **The fields:**
  - **Party:** `name`, `role`, `email`, `phone`, `taxId`, `currency`.
  - **Item:** `name`, `for`, `itemType`, `incomeAccount`, `expenseAccount`, `tax` (empty: none), `rate`, `unit`, `description`, `hsnCode`, `trackItem` (yes/no).
  - **SalesInvoice / PurchaseInvoice:**
    - **The key:** `invoice`, the source's invoice number. Rows with the same one are one invoice; without it, each row is an invoice.
    - **Header fields** (the same on each row of one invoice): `party`, `date`, `receivableAccount` / `payableAccount`, `exchangeRate`, `terms`, `priceList`.
    - **Line fields** (one line per row): `item`, `quantity`, `rate`, `tax` (empty: none), `description`, `unit`.
  - `get_csv_mappings` lists them, with which are required and the values a field takes (matched without letter case).
- **Refused:** an unknown field, a field twice, a required field missing, a column and a constant together or neither, a constant not among a field's values.
- **It's audited:** `CsvMappingAdded` / `CsvMappingChanged`, with before and after. The same mapping again is `changed: false`.

**The import** (`import_csv`, with `mapping`, `content` and `dryRun`):
- **Each row makes one document through the tool that makes it:** `create_party`, `create_item`, `create_draft_sales_invoice` or `create_draft_purchase_invoice`, with the row (or an invoice's rows) as its input. An invoice whose header fields differ between its rows is refused, naming the lines, and so is one dated in a closed period (`PERIOD_LOCKED`; a draft of it could never post). Invoices are **drafts**: the result lists them in `drafts`, for one `request_batch_approval` and then `submit_batch`. A row is held to that tool's rules, and the refusal is the tool's own (a name taken is its `CONFLICT`, an account that doesn't exist or is a group is its account check).
- **Masters are created as those tools create them,** with no approval. Invoices are drafts, posted later through an approved batch.
- **All or nothing.** Every row is made in its own savepoint inside one transaction. If any row is refused, nothing is kept, and the `VALIDATION_ERROR` carries `rows`: each refused line with its issues, as "line 4, rate (column "Price"): is not an amount with "," for decimals". The importer's own refusals name the line and field, never the cell. A tool's own refusal is passed on as the tool words it, and may quote the value. Neither reaches the tool-call log, which keeps the file as its hash. A name-like cell with a line break or control character is refused (free text, `description` and `terms`, may have them), and so is a file whose header has a column the mapping reads twice, letter case ignored.
- **`dryRun`** runs every row the same way and rolls it all back. The result carries `rows` (`wouldCreate`, `existing`, `repeated`, `refused`, each with its document or issues) and `totals`.
- **Once only.** Each row (or invoice) is recorded by its content: the document type and the tool input it makes, with the invoice's source number (`AgentImportRecord`, source `csv:<type>`). The same row again creates nothing, in any file, order or spacing, under any mapping (`existing`, with the document). A row repeated in the file is `repeated`. **An invoice with a source number** is that number too (`AgentImportRecord` source `csv:<type>:number`): the same number with the same content, its lines in any order, is `existing`; the same number with other content (a corrected re-export) is refused for its lines with `CONFLICT`, naming the document it was imported as and the mapping it was first imported with, never a second draft. While that document is a draft, discard it (`discard_draft`) to import the corrected one. Once posted, the refusal says to correct it with a credit note, and once cancelled to give the invoice another number. The number is the source's, per document type: a supplier's bill numbered like a sale is another number. It is global across mappings, so two sources whose numbering overlaps meet this refusal (lead's choice, r12). Without a number, an invoice is its content. The same idempotency key with another file is `IDEMPOTENCY_KEY_REUSED`.
- **Refused before any row:** an unknown mapping (`NOT_FOUND`), an empty file, a column the mapping reads that the header lacks, more than 2,000 rows, more than 1,000,000 characters.
- **Personal data.** The tool-call log keeps the file as `{ sha256, characters, lines }`, never its text, as the payroll import does. Columns the mapping doesn't read are listed by name in `unreadColumns`, and their cells are kept nowhere. What a row makes is what its tool keeps: a party's email, phone and tax ID are master data.

**Composed text.** Every cell, header and constant is composed (Unicode NFC) as the file is read. A party or item name typed decomposed (Unikey's "Unicode tổ hợp") matches the same name stored composed, and a new one is stored composed, never as a second, look-alike record.

**Where a document came from:** the document view (`document.importSource`) and each approver batch item carry `importSource: { mapping, number, importedAt }` for a document `import_csv` made. It's read from the import record, outside the document's signed content, so it never makes an approval stale.

**The view:** `GET /api/view/csv-imports?mapping&limit` (approver token) returns the mappings and each type's fields, and past imports, newest first, from the tool-call log. Each import gives the mapping, the type, whether it was a dry run, the file's hash, the totals and the documents made. With `mapping`, it also gives that mapping's audit history.

## The till receipt (#21)

`print_till_receipt` (`agent-tools/tools/print.ts`) and `GET /api/view/till-receipt/:invoice?language&cashTendered` (approver token, `{ receipt }`), for a till sale or a till return: a sales invoice with `tillSession`. The model is `print/tillReceiptModel.ts`, the PDF `print/receipt.ts`.

- **One continuous 80 mm page**, as tall as the receipt.
- **What it shows, as stored** (the session's batch signs the same):
  - the company (name, address, tax ID);
  - the title ("Receipt", or "Refund receipt" for a return);
  - **the invoice's own number**, the one that posts (a till sale is a draft until its session's batch posts);
  - the time it was made, and the session (and till, when named);
  - the customer;
  - each line: quantity × rate, its amount and its discount (the stored amount less the stored discounted total, so a pricing rule's percentage shows too);
  - before tax, the discount, the coupon codes, the tax, the loyalty points redeemed and their amount (at the program's conversion factor), and the grand total (stored, after both);
  - the payments: the session's Payment documents against the invoice, one per method (split tender), cancelled ones left out.
- **Cash tendered** is stored on the session's cash payment (`Payment.cashTendered`, set by the sale route). The receipt reads it: the cash payments show as tendered and the change is tendered − cash, on the first print and every reprint alike. Change comes from cash only. Nothing stored: cash shows as recorded and there's no change line. A cash payment that also pays another sale shows each sale's own share and no change, even with a stored amount.
- **`cashTendered` is no longer needed** (lead tools-task r16, r31). If it's still sent, it must equal the stored value, and it's refused when it disagrees, so a caller can't print a change other than the one the books hold. It's refused too when nothing is stored (`receiptCode: CASH_TENDERED_NOT_STORED`): every till sale stores it since the sale route does (master `8a48ff36`), and a sale recorded before then prints cash as recorded with no change line.
- **Never an invoice.** No DRAFT mark. The title is a receipt, and a line says "This receipt is not a tax invoice." (vi: "Biên nhận này không phải là hóa đơn.", pl: "To potwierdzenie nie jest fakturą VAT ani paragonem fiskalnym."). In Vietnam a line adds "The VAT invoice (e-invoice) is issued separately." That is ui-dev's agreed wording, and the spec checks invoice wording appears nowhere else.
- **Language:** `language` (en, vi, pl), else the company's country (Vietnam vi, Poland pl, otherwise en).
- **Amounts** are in the company's number format (#6), in Latin digits. Fonts work as for every print: Noto Sans, a fallback from `<data>/fonts`, otherwise `FONT_MISSING`.
- **Refused:**
  - a sales invoice without `tillSession` (`receiptCode: NOT_A_TILL_SALE`; use `print_document`);
  - a cancelled one (`CONFLICT`);
  - `cashTendered` that disagrees with the stored value; on a refund; without cash; with nothing stored (`CASH_TENDERED_NOT_STORED`).
  - `cashTendered` when the sale's cash payment also pays another sale (`receiptCode: PAYMENT_SHARED`, naming the payment and the other sale). The tendered amount belongs to the whole payment, so neither sale's receipt can show the change. Without `cashTendered`, each receipt shows its own share of the payment.

## Source files (#36)

`attach_source`, `detach_source` and `list_sources` (`agent-tools/tools/sources.ts`, storage in `agent-tools/sources/store.ts`). A source file is what a draft was made from (the supplier's invoice PDF or XML, a photo of a receipt, a bank sheet), kept beside the draft so the approver can check one against the other.

- **Drafts only.** A sales or purchase invoice, payment or journal entry not yet posted or cancelled; afterwards its sources are those it was approved with and do not change (`CONFLICT`, `sourceCode: NOT_A_DRAFT`). A name the draft already has is replaced; the same file again changes nothing.
- **Types, by content.** PDF, PNG, JPEG, WebP, XML, CSV and Excel (`.xlsx`, `.xls`), each checked against the file's first bytes (`TYPE_MISMATCH`), with a file name whose extension says the same (`.pdf`, `.png`, `.jpg`/`.jpeg`, `.webp`, `.xml`, `.csv`, `.xlsx`, `.xls`; `EXTENSION_MISMATCH`). A name with text-direction control characters is refused (they can make `invoice\u202Egpj.csv` read as a `.jpg`). HTML and SVG are refused whatever they are called: by type, by name (`.html`, `.svg`, `.js` …) or by content (`TYPE_REFUSED`): XML and CSV are scanned whole, once, for page tags (`<svg`, `<script`, `<iframe` …, any delimiter), the events browsers run as attributes inside a tag (`onload`, `onerror`, `onclick`, `onmouseover` …; a business attribute such as `onHand` or `ONLINE` passes), `<?xml-stylesheet`, and the XHTML or SVG namespace, with a prefix or without, compared exactly as XML does (a URI in capitals is no XHTML), or with a reference (`&#58;`, `&ns;`, even a URN's `&amp;`) in a namespace value, the reason saying why; XML with a DTD declaration (`<!ENTITY`, `<!ATTLIST`, or an internal subset `<!DOCTYPE … [`), wherever it is, is refused as `XML_DTD_REFUSED`, since an entity or an attribute default can declare the XHTML or SVG namespace past the scan; a PDF or image is checked in its first 4 KB (it is only ever served as its own type). The scan takes linear time: a tag body ends at the next `<` as well as `>`, so 10 MB scans in well under a second whatever the content. At most 10 MB (`TOO_LARGE`), checked before the scan. Over HTTP, `attach_source` alone takes a body that large; every other route keeps the 1 MB limit.
- **Stored by hash.** The file goes to the data folder's `sources/` (next to the company file; in plugin mode the host's data folder, never `~/.pacioli`) under its SHA-256, the folder 0700 and the file 0600, and is checked against the hash whenever it is read.
- **Recorded on the document.** A row of the document's `sourceFiles` child table (`SourceFileLink`: `fileName`, `mediaType`, `bytes`, `sha256`), added through the model. The table is core-dev-2's (master fb25e44c) and is signed in content shape 4, sorted by `sha256`: attaching, replacing or removing a source after the request makes the approval stale (the spec: approved, the file replaced, `effectiveStatus: stale`, the submit refused). A posted document keeps its files (`NOT_A_DRAFT` here; the core also refuses, `SOURCE_FILES_POSTED`). Removing a source drops the row; the file stays, since the audit history names it.
- **The approver sees it.** `document.sources` in `GET /api/view/document/…`, `GET /api/view/sources/:schemaName/:name` (with the change history), and the bytes at `GET /api/view/source-file/:sha256`, approver token only: only a hash some record names, or that a live request signed (pending or approved, not consumed, the document still a draft), so after a replacement the approver opens what they approved next to what replaced it (`X-Source-State: approved` / `attached`); rejected and superseded requests name nothing served, and a request is read through the approval core (`describeApproval`, `describeBatch`): one that no longer verifies (`invalid`: a snapshot, batch or signature that does not check), is posted, or has lapsed (its draft discarded) serves nothing. Only while the stored file still has that hash (`409 FILE_CHANGED` otherwise). PDF and images are served inline as their type, everything else as `application/octet-stream` with `Content-Disposition: attachment`; always `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'` and `Cache-Control: no-store`. A page shows a file by fetching it with the token and opening the bytes as a blob.
- **Signed with the draft.** `sourceFilesFor(fyo, schemaName, name)` lists the files sorted by name with their hashes. core-dev-2 adds it to the approval content, so attaching, replacing or removing a source after the request makes the approval or batch stale.
- **Recorded.** Each change writes an `AuditRecord` (`SourceAttached`, `SourceRemoved`, target the document) with the file before and after, in one transaction with the record.

## Budgets (#43)

`set_budget`, `get_budgets` and `get_budget_variance` (`agent-tools/tools/budgets.ts`, the rules in `agent-tools/budgets/budgets.ts`); the schemas `Budget` and `BudgetLine` (one line per account and month), with a `Budget` model that refuses on any path a line twice for one account and month, or a month outside the budget.

- **A budget** covers one fiscal year (`fromDate`..`toDate`: the company's fiscal year start, and the day before the same date a year later), in months (`YYYY-MM`). Several per year are allowed, by name ("Original 2027", "Revised 2027"). Names are trimmed and composed (Unicode NFC) and stored as typed; they compare as party names do, ignoring letter case, extra spaces and compatibility forms (`principalKey`), so "plan 2027" next to "Plan 2027" is refused, and every tool and view finds a budget whatever the case.
- **Create or change, explicitly.** `name` creates a budget; a name that exists, or differs from one only in letter case or spaces, is refused (`CONFLICT`, naming the existing budget, also in `details.existing`). `budget` changes an existing one, replacing its dates, description and lines; a budget that doesn't exist is `NOT_FOUND`. The same budget again is `changed: false`.
- **Lines:** `lines` give an amount per leaf account and month; `annual` gives a year's amount per account, spread evenly over the months at the minor unit, the remainder on the last month (the parts add up exactly). At least one line.
- **Amounts** are in the company currency at its minor unit (5.5 ₫ and 0.001 $ are refused), in the account's own direction: an expense's spending, an income's earnings, a balance sheet account's net movement in the month.
- **Refused, each naming its line:** a group account (budget its leaves; the report sums them), a disabled account, one in another currency, a month outside the year or not a month, an account and month twice (also between `lines` and `annual`), an amount finer than the minor unit, dates that aren't one fiscal year.
- **Months** come from the calendar fields of the strings, never a JS `Date` in UTC, and the fiscal year start is read as the stored calendar date: the same budget in Los Angeles and Ho Chi Minh City.
- **No approval.** A budget posts nothing and changes no balance. Each change is a recorded configuration change: an `AuditRecord` (`BudgetAdded` / `BudgetChanged`) with the lines before and after, in the same transaction; `get_budgets { name }` gives its history with who (agent and reason) and when.

**`get_budget_variance`** `{ budget, fromPeriod?, toPeriod?, account?, cumulative?, format? }`:

- **The actual** is the live ledger's net movement in the month (`reverted = false`; cancelled documents drop out), in the account's own direction: expense and asset debit − credit; income, liability and equity credit − debit. For a balance sheet account that is the movement in the period, not its balance. **Year-end closing entries are left out for income and expense** accounts, by the P&L's own recognition (`closingEntryNamesForStatements`), so the actuals equal the monthly P&L. The answer's `note` says all this.
- **Rows:** each leaf with a budget or an actual, and its groups up the tree (each the sum of its children), in tree order (income, expense, asset, liability, equity), with `level`, `isGroup`, `disabled`, `postedOnGroup` and, per month, `budget`, `actual`, `variance` = actual − budget; `total` for the range; `cumulative` adds the running figures. `account` narrows to a subtree, `fromPeriod`/`toPeriod` to months of the budget.
- **Rows posted on a group itself** (older books: an account that became a group after it was posted to) count, as the P&L and the trial balance count them (tools-task r33). They are a row of their own, first under the group: `account` is the group, `postedOnGroup` true, `isGroup` false, `parentAccount` the group, one level below it. A group takes no budget line, so that row's budget is 0 (actual only). The group's figures include it.
- **`format: "csv"`:** one row per account and month (`account, accountNumber, rootType, level, isGroup, disabled, period, budget, actual, variance`, plus the cumulative columns, then `postedOnGroup` 1/0), in `csv`.
- **Views:** `GET /api/view/budgets?name` and `GET /api/view/budget-variance?budget&fromPeriod&toPeriod&account&cumulative&format` (approver token). In the query string `cumulative` is `true` or `false`.

## Employee expense claims (#44)

`create_draft_employee_advance`, `create_draft_expense_claim`, `create_draft_advance_return`, `create_draft_reimbursement` and `get_expense_claims` (`agent-tools/tools/expenseClaims.ts`, the rules in `agent-tools/claims/claims.ts`). Built from journal entries, with **no schema of their own** and no change to approvals or posting: every one is a draft, only the Human approves, and only approved drafts post.

- **The employee is a party:** made with `create_party`, role Supplier, named as the company likes (a name, or a staff code such as `NV001 Lan`). No `Employee` role. `create_party` gives a Supplier the company's single payable (331) as its default account; the claim tools never use it, so that is harmless.
- **Their open items are ledger rows with the employee as `party`** on two untyped accounts (a party on an untyped asset or liability line: core-dev-2, master `1fd0a3ec`): **the advance** (VN 141 Tạm ứng) and **what the company owes them** (VN 3388; 3348 only when given). They count in no customer or supplier ageing, outstanding or statement. Elsewhere there are no defaults: the company makes its own (e.g. "Employee Advances", an asset, and "Employee Reimbursements", a liability, with `create_account`) and names them (`advanceAccount`, `payableAccount`; a claim without either is refused on `payableAccount`). Whatever is given must be an enabled, untyped leaf of the right root in the company currency: a typed Receivable or Payable account is refused, since it would put the employee in the ageing.
- **An advance** is a Bank or Cash Entry (by the money account's type): Dr the advance (the employee) / Cr bank or cash. Paid by bank transfer, it can also come from the statement line: `create_draft_from_bank_line { type: "JournalEntry", account: "141", party }` drafts the same entry, and the view reads it as an open advance.
- **A claim** is one journal entry dated the claim date, `referenceNumber` the claim's reference, its remark the receipts' descriptions: Dr each receipt's expense account (one line per receipt, tax included; in the US sales tax is part of the cost) / Cr the advance up to **the open advance** (posted, less what other drafts already credit, so two draft claims can't settle one advance twice), and Cr the payable for the rest. `settleAdvance: false` credits the payable only. The result says what it took from each (`settled`).
- **Receipt files** (`source`: `fileName`, `mediaType`, `contentBase64`, as `attach_source`, with every #36 check) are attached to the entry for the approver; the tool-call log keeps each as its SHA-256 and size, never the content. All of one call's files together are at most 10 MB (the route takes a larger body for this tool); attach a larger one afterwards with `attach_source`. A receipt without a file is named in `warnings` (`SOURCE_MISSING`).
- **Once only:** the employee and reference identify a claim. The same claim again (same receipts and files) gives the same draft (`duplicate: true`), whatever the idempotency key; a different one under them is `CONFLICT` on `reference` while its entry stands, a draft or posted (discard the draft first, or use another reference). **A claim posted, then cancelled** to correct it is gone, as a discarded draft is: the view shows it `cancelled` until the reference is filed again, corrected, which makes a new entry. "The same claim" means the same date and receipts (dates, descriptions, accounts, amounts and file hashes); `settleAdvance`, the two accounts and `remark` aren't part of it, so the same receipts sent again with `settleAdvance: false` are a duplicate of the first claim.
- **Refused, by receipt and field:** an expense account that isn't an enabled expense leaf in the company currency, an amount finer than the minor unit, a receipt dated after the claim, a description with 9 or more digits in a row (never a card, ID or bank account number), two receipts with the same file name, each file refusal of #36. A reference is a voucher number (`CP-2026-07`: no spaces, no run of 9 digits).
- **Receipts that are Vietnamese VAT invoices** in the company's name (lead r32, r38), whose input VAT belongs in the bảng kê: the receipt carries `vatInvoice { sellerTaxId, sellerName?, series, number, lines: [{ rate, net, vat }] }`, as printed; net + VAT over the lines must be the receipt's `amount`.
  - **The first batch:** each becomes a draft purchase invoice to the seller through agent-dev's `draftPurchaseVatInvoice` (the seller found by tax code, else created; its line on the receipt's expense account; the VAT as printed on 1331; series, number and date set), with the receipt's file attached to it. The claim's other receipts go into its entry as before. `request_batch_approval` for `drafts` (the invoices first), then `submit_batch`.
  - **The second batch:** a journal entry can't name a draft invoice (`JOURNAL_REFERENCE_NOT_POSTED`), so once the invoices are posted the claim is **awaiting settlement**, and **`settle_expense_claim { employee, reference, date }`** drafts its second entry: Dr each invoice's payable (331, the seller, `against` the invoice) / Cr the employee's open advance, then the payable. Once only per claim.
  - **Expense only:** the receipt's account must be an expense leaf (the function also takes stock and other asset accounts; a claim doesn't).
  - **Each invoice is claimed and settled once.** An invoice already in the books (another claim's, or `import_purchase_invoices`') is used, not drafted again (warning `VAT_INVOICE_IN_BOOKS`), and must be on an expense account. It is refused (`CONFLICT` on `receipts[i].vatInvoice`) when another standing claim has it (`details.claim`), when it is already settled in part or whole (the company paid the seller), or when another draft entry or payment names it. `settle_expense_claim` checks the same again before it drafts.
  - **Outside Vietnam** `vatInvoice` is refused: the receipt's amount is the cost, tax included.
  - **A cancelled VAT invoice** can't be drafted again yet (`draftPurchaseVatInvoice`: `CONFLICT`, `details.cancelled`); agent-dev's later round allows re-entry.
- **What is left of an advance:** `create_draft_advance_return { how }`, at most the open advance. `cash` or `bank`: Dr `account` / Cr the advance. `salary`: Dr the salary payable (the chart's 334 leaf: 3341 where 334 is split, as in the TT133 pack, else 334 itself; or `salaryAccount`) / Cr the advance, the employee on the advance line only. Payroll posts per account and never per employee, so it can't take the deduction itself: the result warns **`REDUCE_NEXT_SALARY_PAYMENT`** with the amount and account (pay the employee that much less), and `get_expense_claims` lists the deduction until a salary payment (a posted entry debiting that account and crediting a bank or cash account, dated on or after it) is posted.
- **Reimbursement:** `create_draft_reimbursement`: Dr the payable (the employee) / Cr bank or cash; `amount` defaults to all that is owed (posted, less draft reimbursements), and more is refused, naming what is owed.

- **An advance cancelled under a drafted claim** (lead tools-task r40): the claim's credit to the advance is then wrong (the employee paid out of pocket, so it belongs on the payable). The drafts crediting the advance are taken in date order against its posted balance, and a claim whose entry or settlement credits beyond it is flagged **`ADVANCE_CANCELLED`** (`reference`, `journalEntry`, the cancelled `advances`, `beyond`: the amount). The claim is `incomplete`, its next step "discard the claim's drafts and draft it again" (the redraft credits the payable), and `settle_expense_claim` refuses it (`CONFLICT`, `details.flag`). A flagged claim posted anyway leaves the advance below zero: the view shows `openAdvance` 0 and the employee's flag for the amount, never a bare negative.

**`get_expense_claims`** `{ employee?, status?, asOf?, advanceAccount?, payableAccount?, format? }`: per employee, `openAdvance` and `owed` from the posted ledger by (account, party) to `asOf`; `inDraft` (what drafts not yet posted would add to each); `claims` (reference, date, receipts, total, `state`: awaiting approval, awaiting settlement (its VAT invoices posted: `settle_expense_claim`), posted, cancelled (no next step, not open), or incomplete (a draft of it discarded: discard the rest and file it again; or its advance cancelled, below), each document with its status and latest approval, and its `flags`; a VAT invoice counts as one receipt at its grand total); `salaryDeductions` not yet paid. `status: "open"` (default) lists employees with anything open; `"all"` every employee with a claim or an advance. `flags` per employee (the claims' and a below-zero advance's). `format: "csv"`: one row per employee, the last column `advanceCancelled` (the flags' amount). View: `GET /api/view/expense-claims` (approver token).

## Leads (#13)

`create_lead`, `update_lead`, `get_lead`, `list_leads` and `convert_lead_to_customer` (`agent-tools/tools/leads.ts`). A lead is a prospect. It is master data, like a party: nothing here posts or needs an approval.

- **Statuses** an agent may set: Open, Replied, Interested, Opportunity, Quotation, DonotContact. Converted is set only by converting.
- **Email and mobile** follow the core's rules (`validateEmail`, `validatePhoneNumber`), checked before saving.
- **Converting** uses the core's own `Lead.createCustomer` (the customer gets its own `created` and `createdBy`, not the lead's): a Party with the lead's name, role Customer (or `Both`), email, mobile as phone and address, and `fromLead` set. The core's `Party.afterSync` marks the lead Converted. The customer then works like any other: drafts, quotes, approvals.
- **The link** shows both ways: the party's `fromLead`, and `customer` in `get_lead` and `list_leads`.
- **Refused:** a lead whose name a party or an open lead already has, compared ignoring letter case, extra spaces and compatibility forms (NFKC, as for #11's names; `agent-tools/partyNames.ts`): the customer takes the lead's name, and party names are the keys the books use, so "Taken Co" next to "taken co" would split one customer's receivable in two. `create_party` and `convert_lead_to_customer` apply the same rule; converting a lead twice (`CONFLICT`, naming the customer); changing a converted lead (change its customer instead).
- **Quotes for a lead** are not made: convert the lead, then quote the customer (#12).

## Pricing rules and coupon codes (#15)

`create_pricing_rule`, `update_pricing_rule`, `get_pricing_rule`, `list_pricing_rules`, `create_coupon_code`, `update_coupon_code` and `list_coupon_codes` (`agent-tools/tools/pricingRules.ts`). Master data: no approval.

- **A rule** lowers the price of named sales items (for Sales or Both; the core applies rules to sales only). It can set a fixed `rate`, take a `percentage` off, or take an `amount` off per unit. It can be limited by line quantity and amount, by dates and by priority (1–20; the core picks the highest that applies), and it can apply only with a coupon (`couponOnly`).
- **Not offered until stock exists (v0.4):** "Product Discount" rules. They add free items, and the agent tools do not handle stock yet (lead's decision, 2026-11-28).
- **Per stock unit.** The core matches rules on a line's stock unit, and keeps a rule's item in the item's stock unit. So a rule is given per stock unit: an `items[i].unit` other than the item's stock unit is refused, never replaced. For "2.00 off per Box of 12", give 2.00 ÷ 12 per Unit.
- **Equal priorities.** Two enabled rules on one item with the same priority are both accepted; which one the core applies is not defined (it orders by priority only). Give rules on the same item different priorities.
- **A coupon code** names one coupon-only, enabled rule, with its own dates, invoice-amount limits and use limit (`maximumUse`, 0 for none). The core counts uses as invoices post. A code equal to another ignoring letter case is refused (`CONFLICT` on `code`): customers read and type codes in any case. A rule a coupon names cannot stop being coupon-only.
- **Checked before saving:** sales items and units exist; a discount is a positive decimal (a percentage at most 100); minimums are not above maximums; dates are in order. On update, the stored values the input leaves out count too.
- **On drafts (the draft side).** Rules apply to sales invoices when the core's `enablePricingRule` is on, which `update_accounting_settings` sets. Coupons also need `enableCouponCode`; percentage and amount rules need `enableDiscounting` and a `discountAccount`.
  - **The core picks the rule for each line** and applies it as it saves the draft. A `rate` rule sets the line's rate. A `percentage` rule takes that percent off the line. An `amount` rule takes that amount off each unit (5.00 × 3 units = 15.00 off the line).
  - **The tools check the saved draft carries exactly that effect,** and say so per line: `pricingRule` and `discount` on each line, and `rates[i].pricingRule` with `source: "pricingRule"` and the `statedRate` a rate rule replaced. Discounts post to the discount account (a Vietnam company's line discounts reduce the line, as before).
  - **Coupons:** `coupons: ["CODE"]` on `create_draft_sales_invoice`, `update_draft_invoice` and `convert_quote_to_invoice`. A code that doesn't exist or is disabled is refused, and so is one the core doesn't apply or that is past its dates, amounts or use limit (`coupons[i]`, nothing saved). The core counts a use when the invoice posts.
  - **Signed:** the approval snapshot (content shape 3) signs the rule on each line and the coupons.
  - **Refused:**
    - a discount rule while discounts are off (`items[i]`, naming the settings);
    - a product-discount (free item) rule;
    - a rule on a line in another unit (#17): give it in the stock unit;
    - coupons on purchase invoices;
    - a coupon-only rule applied with none of its codes on the draft (`items[i]`), a backstop: since core-dev-2's #15 fix the core makes a coupon-only rule a candidate only with one of its codes, and a valid code is not refused for its rule's place among the item's rules. Before posting it is drift too (`APPROVAL_STALE`).
  - **A rule's limits are judged on the item's rate** (the price list's, else the item's own), not on the line's amount after a rate rule (`pricingRuleBasis`). An item with no rate of its own falls back to the line's rate. So when a coupon is refused, and its rule covers such an item whose amount as stated meets the rule's limits but whose amount at the rule's (or another rate rule's) rate doesn't, the refusal says so, with both amounts. With the core's own price list on it never does (the list's rate is the basis). The remedy it names is `update_item` `rate` (lead, after r49), then drafting again; otherwise the person is told why the code was refused.
  - **Changed after approval: stale.** The core doesn't re-apply a changed rule when a draft is saved again, and it drops an unusable coupon but keeps the price it gave. So before posting, `submit_document`, `submit_batch` and the approval UI's own post (`POST /api/approvals/:id/post`, a person's draft) check that every applied rule and coupon still holds as applied: same value, enabled, still applying, and a coupon in its dates and not used up. If not, the posting is refused as `APPROVAL_STALE` with `details.pricingDrift`, and nothing posts. `update_draft_invoice` re-applies the rules (its `approvalsInvalidated` lists the approval it replaces); then request approval again.
  - **Quotes** have no pricing rules or coupons in the core. The invoice made from a quote gets the rules, and the coupons given to `convert_quote_to_invoice`; `totalsDiffer` shows the difference.

## Loyalty programs (#16)

`get_loyalty_program`, `list_loyalty_programs` and `get_customer_loyalty` give
`earning: { eligible, reason, message }` (#82). `asOf` is the invoice date to
check (default today); the program's enabled setting and use count are its
current settings. Reasons are `PROGRAM_DISABLED`, `PROGRAM_USED_UP`,
`PROGRAM_NOT_STARTED`, `PROGRAM_ENDED`, or `NOT_ENROLLED` for a customer with
no program; an eligible program has `reason: null`, and its tiers still decide
the points. A program its use limit switched off reads `PROGRAM_USED_UP`; one
the owner switched off reads `PROGRAM_DISABLED`, even at its limit.

Cancelling a redemption returns one use. It re-enables a program only when
the use count switched it off and no later explicit switch or change of limit
replaced that decision. Unlimited programs (maximum use 0) keep their enabled
setting. Old disabled programs have no recorded switch provenance and stay
disabled until explicitly enabled. Existing point entries are never rewritten.

`create_loyalty_program`, `update_loyalty_program`, `get_loyalty_program`, `list_loyalty_programs`, `set_customer_loyalty_program` and `get_customer_loyalty` (`agent-tools/tools/loyalty.ts`). Programs and enrolment are master data: no approval.

- **Earning.** A customer enrolled in a program earns on its posted sales invoices. The core copies the program onto each new draft (`Invoice.loyaltyProgram`), and when the invoice posts (still only through an approval) writes a `LoyaltyPointEntry`. The points are the tier's points per unit × the rounded invoice total, at the highest tier whose minimum the total reaches. Earning changes no ledger row. A draft made before the customer was enrolled takes the program when it is saved again, at the latest at the posting save, and earns. Content shape 3 signs `loyaltyProgram`, so an enrolment between approval and posting makes that approval stale.
- **Reading.** `get_customer_loyalty` gives `redeemable`, the points that can be redeemed as at `asOf` (give the invoice date; the default is today), from the core's `redeemableLoyaltyPoints`: points expired on or before that day are left out. So are points that any posted redemption, earlier or later dated, uses. Every redemption takes the earliest-expiring points valid on its own date. Every posted redemption counts, earlier or later: `redeemable` is the most a redemption dated `asOf` can take while each posted redemption, replayed in date order on the points valid on its own date, stays covered. So a back-dated redemption can't spend points a later-dated one already used. The core refuses such a redemption on save and at submit, naming the later redemption (`assertLoyaltyRedemptionCovered`). A redeeming invoice earns no points, so the points it would earn don't count either. It also gives `points`, the balance the core records (`Party.loyaltyPoints`, which keeps expired points), and every entry: invoice, date, points, tier, expiry, invoice total.
- **Checked:** dates in order, tier names once each, a leaf Expense account that is not disabled; only a customer (Customer or Both) is enrolled, only in an enabled program.
- **The core decides earning by the invoice's date** (`createLoyaltyPointEntry`), never the day it posts: the invoice earns only if its date is on or after the program's `fromDate` and on or before its `toDate`, and its points expire `expiryDuration` days after the invoice's date (#60).
- **Redeeming points on a draft** (the redemption side). `create_draft_sales_invoice` and `update_draft_invoice` take `redeemLoyaltyPoints`, a number of points.
  - **The value:** points × the program's point value comes off the grand total. At posting, the program's expense account is debited that value and the receivable carries the lower total; the core writes a negative points entry. 500 points at 0.01 on a 200.00 invoice: grand total 195.00, Service 200.00 credit, the expense account 5.00 debit, Debtors 195.00 debit.
  - **Reported:** the invoice shows `loyaltyRedemption: { program, points, value, expenseAccount }`.
  - **Signed:** content shape 3 signs the program, whether points are redeemed, the points, the stored `loyaltyExpenseAccount` and `grandTotal`.
  - **Refused, on `redeemLoyaltyPoints`:**
    - a purchase invoice;
    - a customer in no program;
    - a disabled program;
    - an invoice date outside the program's dates;
    - more points than the customer can redeem on the invoice date (`get_customer_loyalty` with `asOf`). Expired points don't count. Neither do points another posted redemption uses, even one dated later: an invoice entered late can't spend a lot a later-dated redemption already used. The refusal gives both figures: "has 0 points redeemable on 2026-11-10 (400 recorded; the rest used by other redemptions, expired, or not yet earned by then)";
    - a foreign-currency invoice: points are in the company currency, and the core doesn't redeem on such an invoice.

    A value above the invoice total is refused too, with the figures and the most points that fit ("300 points are worth 3.00; the invoice is 2.00: redeem at most 200 points"); exactly the total is allowed. Quotes don't redeem.
  - **Stale at posting.** If the points the customer can redeem on the invoice date have dropped below the draft's (another redemption posted, or the invoice that earned them was cancelled and only expired points are left), or the program is disabled, `submit_document`, `submit_batch` and the approval UI's post refuse it as `APPROVAL_STALE` with `details.pricingDrift`. `update_draft_invoice` without `redeemLoyaltyPoints` removes the redemption: a draft's existing redemption is cleared before its lines change, so this works even when the balance has dropped. A program whose expense account changed is left to the gate: the core re-reads the account at the posting save and the approval signs it, so an approval for the old account is stale and, approved again, it posts to the new one.
  - **Cancelling** a redeeming invoice gives its points back and reverses the value (core-dev-2 r3). This works even when the customer's balance has since dropped below the points that invoice redeemed (core-dev-2 r4).

## Scenario driver (scenario v3)

```sh
PACIOLI_APPROVER_TOKEN=<same as the server> yarn agent:scenario --month 2026-10 \
  [--base-url http://127.0.0.1:7430] [--seed 42] [--out summary.json] [--quiet]
```

It uses only HTTP and the `dummy/parties.json` and `dummy/items.json` files. It runs two clients:
- **The agent** on `/api/agent-tools`. It sends `PACIOLI_AGENT_TOOL_TOKEN` if that is set.
- **The approver** on `/api/approvals`, with the approver token. The approver reads each approval's snapshot and checks it before deciding.

One month of activity:

- 12 customers, 8 suppliers and 16 items.
- 35 sales invoices: 32 posted, 1 rejected, 2 drafts that are never requested.
- 18 purchase invoices: 16 posted, 1 rejected, 1 draft that is never requested.
- 22 customer payments: 12 full, 6 partial, 2 partial then settled.
- 12 supplier payments, including 1 duplicate that is rejected and then paid properly, partial payments, and partial-then-settled payments.
- Credit notes (v3), each approved and posted: a full one on an unpaid sales invoice, one by line on an unpaid sales invoice, one by line on a partly paid sales invoice, and one supplier debit note by line. Listed in `summary.creditNotes`.
- The bank (v3). Every payment goes through the bank account. It is approved with its own date as `clearanceDate`, and the bank shows it 0-2 days later; reconciling leaves the approved payment as it is (`summary.bank.clearedAfterApprovedDate`). The month's statement has 40 lines: the 34 payments, a customer transfer and a supplier direct debit that settle open invoices nobody had recorded, and 4 bank-only movements (account fee, interest, cash withdrawal, wire fee). It arrives as two CSV files in different formats (signed amount, `YYYY-MM-DD`, `,`; money in/out, `DD/MM/YYYY`, `;`) that overlap by three days, so the second import reports its overlapping lines as duplicates. The agent reconciles every line: payments through `suggest_matches`, the two invoice settlements with `create_draft_payment`, the bank-only movements with `create_draft_from_bank_line`, each approved and posted. Then it reads `get_bank_reconciliation` for both statements. Listed in `summary.bank`.
- One sales invoice and one purchase invoice are edited after approval. The submit is refused (`APPROVAL_STALE`); the invoice is re-approved and then posted.
- Probes that must be refused, and are recorded in `summary.probes`:
  - submitting without an approval;
  - submitting with a rejected approval;
  - submitting with a stale approval;
  - deciding without the approver token;
  - deciding with the agent token, when `PACIOLI_AGENT_TOOL_TOKEN` is set;
  - sending the approver token to the agent surface.
  - importing a statement with an invalid row (`VALIDATION_ERROR`, nothing imported);
  - reconciling an already reconciled line to another payment (`CONFLICT`).

Idempotency keys come from the month and seed, so re-running the same command replays every write it sends and every decision, and creates nothing. One write is sent only when needed: the scenario enables partial payments (`update_accounting_settings`, key `…:settings:partial-payments`) only if `get_company_context` reports them off. On a fresh company run 1 therefore makes 368 writes and a re-run 367, all replayed. On a re-run, the stale probe answers `CONFLICT` (already posted) instead of `APPROVAL_STALE`, and the rejected duplicate payment `BUSINESS_RULE_VIOLATION` (its invoice is paid by then, and the core validates before it asks the gate) instead of `APPROVAL_REJECTED`; the summary reports `replayRun: true`. A probe's refused call is stored as a `failed` AgentToolCall, so a re-run retries it and raises its `attempts`. No business document changes.

## Known core behaviours surfaced to agents

- Invoices in the company currency round each line amount, each tax row and
  each discount to the currency's minor unit, half away from zero (WP1.1;
  ISO 4217 exponent: USD/INR 2, JPY 0, KWD 3). `get_company_context` reports
  it as `currencyDecimals`. Foreign-currency invoices are not rounded.
- A `YYYY-MM-DD` date is a calendar date: the document, its ledger entries and
  the reports use that day whatever the server's timezone (WP1.3).
- A posted credit note is applied to the invoice it returns: the invoice's
  outstanding drops by up to the credit note's total, and any rest is owed
  to the party (status `RefundDue`; refunds are not an agent tool yet).
  Otherwise its status is `Applied`. Cancelling it, on its own cancel
  approval, restores the invoice. Returns post magnitudes in the reversed
  direction (WP1.1), so no ledger row holds a negative amount.
- If an item has a default tax template, the core applies a template to
  every line of that item; `tax: null` is refused for such items.
- Partial payments require `enablePartialPayment` (off by default).
- Reconciling writes nothing to the payment or journal entry (lead decision
  1): `clearanceDate` is part of the approved posting content, so it stays
  as approved. The bank line is the reconciliation record: its date
  (`clearedOn`), the link, who and why.
- A payment or journal entry that a reconciled bank line clears cannot be
  cancelled (core, `BANK_DOCUMENT_RECONCILED`; `request_approval` refuses the
  cancel up front too). Unreconcile the line, cancel, then reconcile the line
  to the replacement. A Drafted line whose draft was cancelled gets a new
  draft from `create_draft_from_bank_line`.
- A payment larger than its invoice's current outstanding (e.g. the first
  of two payments that settled it) can be cancelled (core, Spike 05 WP1.3):
  the cancel reverses exactly what it posted. A new payment over the
  outstanding is still refused.
- If `import_bank_statement` stops partway, send the same import again: the
  core reuses the statement and writes the missing lines. The same lines
  with other balances are refused (`CONFLICT`, `BANK_STATEMENT_CONFLICT`).
