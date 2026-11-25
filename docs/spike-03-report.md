# Spike 03 report: correct returns, an unbypassable posting gate, bank reconciliation

Status: written at master `3505fb41`, before milestone-verify. The milestone verdict is recorded in the lead's decision log.
Brief: `team/briefs/spike-03-returns-gate-bank.md` (workspace, not in this repository). Builds on Spike 02 (master `939e8574`).

## Goal

1. Credit notes post correctly, and company files with wrong return entries are repaired.
2. No path can post to the ledger without an approval: not the agent tools, not the desktop UI, not a direct `doc.submit()`.
3. ~~The Human can approve through a RealTimeX card.~~ **Dropped by the Human.** The RealTimeX host has no supported way for a Local App to raise a Human approval card and receive the answer (see "Risks", item 1).
4. An agent can import a bank statement and reconcile it, and the books stay right.

## What worked

- **Returns** (core):
  - Sales and purchase credit notes post their amounts in the reversed direction, so the ledger never holds a negative amount on the flipped side.
  - Discounts on a note post as discounts, not to Round Off.
  - Refunds and payments against returns, and cancelled returns, were audited and fixed.
  - Return quantities are counted per invoice line (upstream doubled them when the same item was on two lines).
  - The core refuses an over-return on every path. The check is per invoice line: same item **and** same rate.
  - A note that completes an invoice takes the invoice's remaining amounts, tax and discount, so the invoice and its notes net to exactly 0.
- **Repair of existing files** (core):
  - A patch runs when a pre-fix company file is opened. It finds return postings in the old sign convention and rewrites them to exactly what the fixed code posts.
  - Every changed entry is recorded, before and after, in a new `AuditRecord` type.
  - It refuses to run without the backup `DatabaseManager` takes, and keeps its own pre-repair copy.
  - Afterwards it checks that each document balances and that total debits still equal total credits. If either check fails, it rolls back and refuses to open the file with a clear message.
  - Opening the file a second time changes nothing.
  - It is tested on a file built at Spike 02 (`6624e829`) behaviour, holding plain, discounted, partly paid and cancelled returns.
- **Other inherited invoice bugs** (core):
  - `discountAfterTax` invoices now get tax rows. Tax is the rate × the undiscounted amount, and the discount comes off the tax-inclusive total.
  - The invoice-level % discount is taken on the line total after the item discount.
- **Posting gate** (core + agent tools):
  - Every write that makes a posting document submitted or cancelled asks the registered gate whether this exact content may post. That covers `submit()`, `cancel()` and a raw `submitted = true`, for SalesInvoice, PurchaseInvoice, Payment, JournalEntry, Shipment and PurchaseReceipt.
  - The check runs immediately before the row is written, after formulas and validation. A refusal writes nothing and leaves the document editable as a draft.
  - Cancel is gated, because a cancel posts the reversal.
  - Automatic payments and stock transfers made by a submitted invoice reach the gate as derived postings. The agent-tools gate refuses them.
  - It fails closed: no gate registered, a gate that throws, or an answer that isn't a clear allow, and the post is refused.
  - `requirePostingApproval` is on by default and cannot be turned off.
  - The server registers the approval store as its gate, so the agent-tools check and the core check are the same check. The desktop app registers none, so it cannot post at all (`POSTING_GATE_MISSING`).
  - `LedgerPosting.post()` refuses unless that same document passed the gate with an unchanged content hash.
- **Bank** (core + agent tools):
  - Bank statement and line records. CSV import with a column mapping; re-importing the same lines creates nothing.
  - Matching: same bank account, same signed amount. Suggestions are within 3 days either side; a document may be dated any time before its line, or up to 3 days after it, so a cheque written before the statement can clear late. One line clears at most one document, and one document is cleared by at most one line.
  - Unmatched lines become **draft** payments or journal entries, which still need approval.
  - Reconciliation never writes to an approved document: the bank line is the record, with the date it cleared, the matched document, who reconciled it and why. Undo (`unreconcile_bank_line`) leaves an audit record.
  - A cleared document cannot be cancelled until its line is unreconciled.
  - An import that stops partway resumes when re-run. The same lines with other balances are refused.
- **Agent tools:**
  - `create_draft_credit_note` (sales and purchase, full or by line), `cancel_document` with cancel approvals.
  - The bank tools: `import_bank_statement`, `list_unreconciled_bank_lines`, `suggest_matches`, `reconcile_bank_line`, `unreconcile_bank_line`, `create_draft_from_bank_line`, `get_bank_reconciliation`.
- **Scenario v3** (over HTTP only):
  - 4 credit notes, including partial notes and one on the purchase side.
  - A 40-line bank statement imported as two overlapping files in different formats; the second import finds 8 duplicates.
  - All lines are reconciled. The bank-only movements are drafted, approved and posted.
  - A re-run changes nothing: 368 writes, then 367, all replayed.

## Evidence (reproduced by the verifier)

- core-verify s03 r4 PASS `team-41c2770d62364f3d87bb9cde` (`spike/core` `1c524d39`): `yarn test` 2030/2030, Node 24.22.2 and 22.16.0, TZ UTC and America/Los_Angeles.
- agent-verify s03 r4 PASS `team-fb87a25cc0ddb96859b65a3d` (`spike/agent-api` `701353b3`): `yarn test` 2213/2213, Node 22.16 and 24, UTC and LA. `run-month` (invariants 1–14).
- core-verify s03 r5 PASS `team-e9a0c5e9cbc17eaa04b88830` (`spike/core` `32c4c14b`): reconciliation counts live ledger rows only, and a re-import with other balances is refused. `yarn test` 2231/2231, Node 24.22.2 and 22.16.0, UTC and LA; checker `fa341f3c`, `bank-inprocess` 19/19.
- milestone-verify s03 r1 at `c86509bd` (`team/verifier/milestone-verify-s03-r1.md`): items 1–5 reproduced. `yarn test` 2231/2231 on Node 22.16 and 24, UTC and LA. `run-month` for the US, Japan and India: each gave 183/183 (run 1 + replay + probe), 76/76 (re-run) and 74/74 (invariant 13 in-process), and the US and Japan TZ compares were identical. The pre-fix fixture was repaired: 21 changed, 1 added and 1 removed entries, every one audited; a second open changes nothing. The Local App on 8080 runs a build identical to `c86509bd`. The verdict was REVISE for docs only (README gate wording, this evidence line), corrected in the next commit.
- Merged: `spike/core` (`aa97952c`, `3ec1ae87`), `spike/agent-api` (`190ad357`), `verify/invariants` (`3505fb41`).

## Risks and open items

1. **No RealTimeX approval card.** A Local App cannot propose an authorization, and SDK proposals have no conversation to deliver the Human's card to. Human requests (questions) are not approvals. Approvals stay with the approver token and `yarn approvals`. Any one of these host changes would unblock it:
   - deliver SDK proposal cards to a conversation;
   - let a Local App propose;
   - add an SDK approval-request type.
2. **Cancelling a payment** is refused whenever the payment is larger than its invoice's current outstanding (upstream `Payment.validations.amount` also runs on cancel). An agent can rarely reverse a payment. Candidate for the next spike.
3. **Credit-note scope:**
   - The tool still refuses `discountAfterTax` and amount discounts on notes.
   - A credit note can no longer lower the price of goods the customer keeps: a row at a rate no invoice line has is refused. Price-only credits (goodwill, or Vietnam's price-adjustment invoices) need their own document type.
   - Over-return is checked for invoices only, not for Shipment or PurchaseReceipt returns.
   - Invoices submitted before Spike 02 rounding can keep a sub-cent residue after a full return.
4. **Tax findings, upstream, not changed:**
   - Finding 7: an invoice-level discount before tax does not reduce the tax base; tax is computed per line after the item discount only.
   - Finding 9: a partial note rounds its own tax; only the completing note is exact.
   - Under VAT and GST, an invoice discount normally reduces the taxable amount. `discountAfterTax` fits settlement-style discounts only.
5. **Payment label (finding 10).** `Payment.paymentType` ignores an explicit value when there is no invoice reference, so a refund to a customer is labelled Receive. Amounts are right, because posting follows the accounts.
6. **Ledger rows written directly are not gated.** In-process code can still insert an `AccountingLedgerEntry` document directly (`getNewDoc('AccountingLedgerEntry', …).sync()`), and that writes a one-sided row without approval. The gate guards posting documents, and `LedgerPosting.post()`. This path is not reachable from the desktop UI (the schema is `create: false`, all fields read-only) or from the agent tools. Guarding those inserts as well is a candidate for a later spike. The one-time return repair also writes ledger rows without approval, by design, after a backup and with an audit record.
7. **Other items:**
   - A cached new invoice with discount-after-tax can store a stale outstanding (finding 8).
   - The invoice % discount is taken on unrounded line totals.
   - A discount larger than the net is not refused.
   - A file whose lines are all already imported, but under other statements, has its balances dropped without a warning. Candidate for Spike 04, which touches bank import.
   - `request_approval` accepts an over-return draft built outside the tool (core refuses it at submit, so nothing posts).
   - `reports/ProfitAndLoss/ProfitAndLoss.ts:84` tsc error (dead branch, already on master).

## Next

Spike 04 is approved by the Human: a Vietnam pack (TT133), foreign-currency bank accounts, and imports that let Pacioli keep a real company's books in parallel with its official books, checked against that company's own trial balance and tax report. Real company data stays out of this repository.
