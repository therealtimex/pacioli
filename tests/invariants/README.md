# Accounting invariant checks (Spike 01–03, WP3)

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
| 6 | Rounding | For submitted invoices and payments in the company currency: every stored money field (line amounts, tax rows, net/grand/base grand totals, outstanding, a set invoice discount amount, payment amounts, ledger rows) is a whole number of minor units. The unit is the ISO 4217 exponent from the checker's own table (or `--minor-unit`). Grand total == net − discount as posted + Σ tax rows, exactly. Lines, tax rows, discounts and grand totals equal an independent half-away-from-zero recomputation with exact rationals; an invoice percent on top of item percent discounts is not recomputed (upstream quirk, see below). No ledger row on the Round Off account. |
| 7 | Payables | Payable-account balance (credit) == Σ `PurchaseInvoice.outstandingAmount` (submitted) == `list_outstanding_purchase_invoices`, invoice by invoice. Expense-root postings in the period == Σ `netTotal` of submitted purchase invoices posted in the period, and `get_trial_balance` Expense agrees. Per bill: expense debit == `netTotal`, payable credit == `baseGrandTotal`. Supplier payments debit Payable by their amount. |
| 8 | Approval | Every submitted sales invoice, purchase invoice and payment has exactly one `AgentApproval` that is approved, signed and consumed. Its `contentHash` == sha256 of the canonical JSON of its `snapshot`. The snapshot equals the document as stored, field by field (header, lines, tax rows, allocations). The document's ledger rows equal the posting the snapshot implies, account by account. `get_approval` reports it current, posted, with a valid signature. No consumed approval points at a draft; no posted content equals rejected content. `--probe` checks every refusal (no approval, pending, stale after `update_draft_invoice`, rejected, re-request of rejected content, decide without a token / with a wrong token / with the agent token, the approver token on the agent surface, a second decision) changes no business data, then posts an approved sales invoice, purchase invoice and both payment directions. |
| 9 | Trial balance | `get_trial_balance` for the period: every account's opening, period and closing debit/credit, and the column totals, equal the **signed** ledger sums (a negative stored amount must not be hidden by `abs()`). |
| 10 | Timezone | `compare-tz.mjs --a <db> --b <db>`: two companies built from the same input under different `TZ` hold identical rows (invoices, lines, tax rows, payments, ledger, approvals), ignoring wall-clock columns. |
| 11 | Credit notes | Each live credit note (SalesInvoice/PurchaseInvoice with `returnAgainst`) returns a live, non-return invoice of the same type, party and account; each line repeats an invoice line's item, rate, tax and account with a negative quantity; per item the credit notes return at most the invoice quantity. Its ledger rows are magnitudes on the flipped side only (sales: party credit, income and tax debit; purchase: the mirror), and equal its own totals account by account. Per invoice family, Σ outstanding == Σ grand totals − payments allocated. Receivable / Income / Tax rows of sales-invoice vouchers == invoices posted − credit notes posted, exactly; Payable / Expense / Tax of purchase-invoice vouchers likewise. `--expect-credit-notes S,P,PARTIAL` (run-month: `3,1,1`). `--probe`: a credit note's draft posts nothing, an over-return is refused, the approved note posts reversed and lowers the invoice outstanding by its total. |
| 13 | Gate | `--probe` (HTTP): `submit_document` of a credit note and `cancel_document` of a bill without approval → `APPROVAL_REQUIRED`; cancel of an invoice with a posted payment → `CONFLICT`; nothing changes. `gate-inprocess.ts` on a copy of the company: on the server's Fyo (approvals gate) and on a Fyo with no gate (the desktop path), `doc.submit()`, `submitted = true; sync()`, `getPosting().post()`, `doc.cancel()` of posted documents (SalesInvoice, credit note, PurchaseInvoice, Payment, JournalEntry) and turning `requirePostingApproval` off are each refused; a new document inserted with `submitted: true` lands as a draft; `makeAutoPayment` is refused; a second gate cannot be registered; every business table is byte-identical afterwards. Then, with a gate that allows everything (issue 303): one document of every posting type is posted and cancelled, and after a post that threw, after its post and after its cancel, `getPosting().post()` and `.postReverse()` on it are refused with nothing written. |

`--only 1,2,6` runs just those invariants (e.g. on `spike/core`, which has no
approvals).

`rounding-company.ts` builds a company file of seeded random invoices that
stress rounding (fractional rates and quantities, .5 cases, one and two tax
rows, item and invoice discounts, sales and purchase, credit notes), filled
through the models as Frappe Books' desktop form filled them. Run it from the root of the
worktree under review (it needs that tree's `node_modules`; copy it inside the
tree first, since `tslib` is resolved next to the file):

```sh
TZ=Pacific/Kiritimati TS_NODE_TRANSPILE_ONLY=true scripts/runner.sh <copy>/rounding-company.ts \
  --db /abs/jpy.books.db --country Japan --currency JPY --seed 23 --count 60
```

Then start the server on that file and run `check-invariants.mjs --only 1,6,9`.
Generate the same seed in two timezones and `compare-tz.mjs` the two files for
item 10.

Known upstream behaviour (present before Spike 02) that item 6 reports on such
files: a credit note with a discount posts the discount to Round Off, and an
invoice percent discount on top of an item percent discount is computed on the
item's discount amount (`InvoiceItem.ts` `getDiscountedTotalBeforeTaxation`).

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
node tests/invariants/run-month.mjs [--month 2026-10] [--country "United States"|India|Japan|Vietnam] [--port 17439] [--keep] \
     [--compare-tz Pacific/Kiritimati]
```

The four countries all pass every check. Vietnam has the TT133 chart, whose
account names aren't English, so the checks find accounts by their account
type or a setting, never by an account's name (lead r98; run-month Vietnam
failed probe 11 until the credit note's receivable was found that way).
Round Off falls back to its upstream name only when the
`roundOffAccount` setting is empty.

All 10 invariants, plus 11 and 13 (Spike 03), from one command: add `--compare-tz <TZ>`. Item 13's in-process half runs after the server stops, on a copy of the company (`gate-inprocess.ts`, through the tree's `ts-node`). The month then
runs again on a second fresh company with the server and scenario under that
TZ (port + 1, all checks), and `compare-tz.mjs` compares the two companies
row by row (item 10). Example: `TZ=UTC node tests/invariants/run-month.mjs
--country Japan --compare-tz Pacific/Kiritimati`.

This starts a server on a new temp company (with the caller's tokens, or
fresh random ones), runs the scenario, runs all checks with replay and probe,
re-runs the scenario (every write must replay), checks again, and stops the
server it started. Exit codes: 0 all passed, 1 a check failed, 2 usage or
connection error.
