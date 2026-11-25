# Accounting invariant checks (Spike 01 + Spike 02, WP3)

Owner: verifier. No dependencies beyond Node ≥ 22.5 (uses `node:sqlite`).

The checks read the company `.books.db` directly, read-only, and sum money as
exact decimals (BigInt), never floats. They call the agent API only where an
invariant is about the API.

| # | Invariant | How it is checked |
|---|---|---|
| 1 | Total debits == total credits | Σ `AccountingLedgerEntry.debit` == Σ `credit` over the whole ledger and the period. Each voucher balances on its own. `get_trial_balance` totals and per-account figures equal the DB sums. |
| 2 | AR == outstanding | Receivable-account balance from the ledger == `list_outstanding_invoices.totalOutstanding` == Σ `SalesInvoice.outstandingAmount` (submitted, not cancelled), invoice by invoice |
| 3 | Income == invoiced | Income-root ledger net for the period == Σ `netTotal` of submitted sales invoices posted in the period; `get_trial_balance` Income agrees; every submitted document has ledger rows dated on its document date |
| 4 | Idempotency | `--replay`: re-sends every completed `AgentToolCall` request with its key. Each must return `replayed: true` and the original result, and row counts, per-account sums, outstanding amounts, approvals and audit rows must be unchanged. The same key with a changed `reason` or `amount` must return 409 `IDEMPOTENCY_KEY_REUSED`. |
| 5 | Drafts post nothing | Every draft sales invoice, purchase invoice and payment (including rejected ones) has 0 ledger rows. `--probe` creates drafts of each kind through the API and checks that none posts. |
| 7 | Payables | Payable-account balance (credit) == Σ `PurchaseInvoice.outstandingAmount` (submitted) == `list_outstanding_purchase_invoices`, invoice by invoice. Expense-root postings in the period == Σ `netTotal` of submitted purchase invoices posted in the period, and `get_trial_balance` Expense agrees. Per bill: expense debit == `netTotal`, payable credit == `baseGrandTotal`. Supplier payments debit Payable by their amount. |
| 8 | Approval | Every submitted sales invoice, purchase invoice and payment has exactly one `AgentApproval` that is approved, signed and consumed. Its `contentHash` == sha256 of the canonical JSON of its `snapshot`. The snapshot equals the document as stored, field by field (header, lines, tax rows, allocations). The document's ledger rows equal the posting the snapshot implies, account by account. `get_approval` reports it current, posted, with a valid signature. No consumed approval points at a draft; no posted content equals rejected content. `--probe` checks every refusal (no approval, pending, stale after `update_draft_invoice`, rejected, re-request of rejected content, decide without a token / with a wrong token / with the agent token, the approver token on the agent surface, a second decision) changes no business data, then posts an approved sales invoice, purchase invoice and both payment directions. |

Items 6 (rounding), 9 (trial balance signed sums) and 10 (timezone) follow
when core-dev's WP1 lands.

## Commands

Against a running server and its database:

```sh
export PACIOLI_APPROVER_TOKEN=...     # same as the server; needed for --probe
export PACIOLI_AGENT_TOOL_TOKEN=...   # optional; enables the agent-token probes
node tests/invariants/check-invariants.mjs --db /abs/company.books.db \
     --base-url http://127.0.0.1:7430 --month 2026-10 --replay [--probe] [--json]
```

`--probe` writes invoices, payments and approvals. Use it only on a scratch
company.

Everything in one command, from the repository root of a branch that has
`server/` and `agent-tools/scenario.mjs`:

```sh
node tests/invariants/run-month.mjs [--month 2026-10] [--country "United States"|India|Japan] [--port 17439] [--keep]
```

This starts a server on a new temp company (with the caller's tokens, or
fresh random ones), runs the scenario, runs all checks with replay and probe,
re-runs the scenario (every write must replay), checks again, and stops the
server it started. Exit codes: 0 all passed, 1 a check failed, 2 usage or
connection error.
