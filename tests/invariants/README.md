# Accounting invariant checks (Spike 01, WP3)

Owner: verifier. No dependencies beyond Node ≥ 22.5 (uses `node:sqlite`).

The checks read the company `.books.db` directly, read-only, and sum money as
exact decimals (BigInt), never floats. They call the agent API only where an
invariant is about the API.

| # | Invariant | How it is checked |
|---|---|---|
| 1 | Total debits == total credits | Σ `AccountingLedgerEntry.debit` == Σ `credit` over the whole ledger and the period. Each voucher balances on its own. `get_trial_balance` totals and per-account figures equal the DB sums. |
| 2 | AR == outstanding | Receivable-account balance from the ledger == `list_outstanding_invoices.totalOutstanding` == Σ `SalesInvoice.outstandingAmount` (submitted, not cancelled), invoice by invoice |
| 3 | Income == invoiced | Income-root ledger net for the period == Σ `netTotal` of submitted invoices posted in the period; `get_trial_balance` Income agrees; invoice dates equal their ledger dates |
| 4 | Idempotency | `--replay`: re-sends every completed `AgentToolCall` request with its key. Each must return `replayed: true` and the original result, and row counts, per-account sums, outstanding amounts and audit rows must be unchanged. The same key with a changed `reason` or `amount` must return 409 `IDEMPOTENCY_KEY_REUSED`. |
| 5 | Drafts post nothing | Every draft invoice has 0 ledger rows. `--probe` also creates a draft through the API (no ledger change), submits it (balanced posting, debit == grand total) and pays it, replaying each write. |

## Commands

Against a running server and its database:

```sh
node tests/invariants/check-invariants.mjs --db /abs/company.books.db \
     --base-url http://127.0.0.1:7430 --month 2026-10 --replay [--probe] [--json]
```

`--probe` writes one invoice and one payment. Use it only on a scratch company.

Everything in one command, from the repository root of a branch that has
`server/` and `agent-tools/scenario.mjs`:

```sh
node tests/invariants/run-month.mjs [--month 2026-10] [--country "United States"|India] [--port 17439] [--keep]
```

This starts a server on a new temp company, runs the scenario, runs all checks
with replay and probe, re-runs the scenario (every write must replay), checks
again, and stops the server it started. Exit codes: 0 all passed, 1 a check
failed, 2 usage or connection error.
