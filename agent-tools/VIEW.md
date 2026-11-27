# View API: read-only pages for the Human

`/api/view/…` (Spike 06 WP4) is what the UI's read pages show: the company, the trial balance, an account's ledger, one document, the VAT lists, the bank, and the agent's actions. The handler is `agent-tools/viewHttp.ts`, mounted by `server/routes/view.ts`.

- **Read-only.** Every route is GET. Any other method answers 405. Nothing is written, not even an `AgentToolCall` row: the agent tools it reuses are read tools, which are never logged. The test hashes every table before and after calling every route.
- **The approver's token.** `Authorization: Bearer $PACIOLI_APPROVER_TOKEN`, as on `/api/approvals` (see [APPROVALS.md](APPROVALS.md#credentials)). There is no loopback exemption. The agent token is refused with 403 `FORBIDDEN`. No token or any other token gets 401 `UNAUTHORIZED`.
- **The envelope.** The same as the approver routes: `{ "success": true, … }`, or `{ "success": false, "error", "code", "details" }` with the HTTP status of the code. Wrong input gives 400 `VALIDATION_ERROR` with `details.field` named as in the query (`from`, `to`, `account`, …). An unknown query parameter is refused too. A missing account or document gives 404 `NOT_FOUND`.
- **Money.** Decimal strings in the company currency (`"48768550.00"`). Foreign amounts are in the account's currency, in fields named `foreign…`. Dates are `YYYY-MM-DD`.

| Route | Returns |
|---|---|
| `GET /api/view/company` | `{ company }`, as `get_company_context` returns it. |
| `GET /api/view/trial-balance?from&to&format=plain\|tt133` | `{ format, trialBalance }`, from `get_trial_balance` (`plain`, the default) or `get_trial_balance_tt133` for `from`..`to`, both inclusive. |
| `GET /api/view/ledger?account&from&to` | `{ ledger }`. See below. |
| `GET /api/view/document/:schemaName/:name` | `{ document, approvals, batches }`. See below. |
| `GET /api/view/vat-invoices?kind=sales\|purchase&from&to` | `{ vatInvoices }`, as `get_vat_invoice_list` returns it. |
| `GET /api/view/bank` | `{ count, accounts }`. See below. |
| `GET /api/view/bank/lines?account&status&from&to&limit` | `{ count, total, truncated, lines }`. See below. |
| `GET /api/view/agent-actions?limit&before&referenceType&referenceName` | `{ count, actions, nextBefore }`, as `list_agent_actions` returns them, newest first (calls in the same millisecond by key, in code-unit order), without request or response bodies. `limit` defaults to 50 (at most 1000). For the next page, pass `nextBefore` as `before`; it is `null` on the last page. `referenceType` and `referenceName` (either or both) keep only the calls on that document, e.g. `?referenceType=JournalEntry&referenceName=JV-1004` for the draft and the posting of one entry, with their `reason`; paging works the same under them. A name with no calls gives an empty list, not an error. |

## The ledger

`account` is an account name or code (`1121-02`, `64227`, or a name starting with its code). `from` and `to` are required.
- **A group account** (`1121`, `642`) gives the lines of all its leaf accounts together, so a TT133 trial balance row can open its ledger. `accounts` lists the leaves, and each line names its `account`. Rows posted on the group itself or on a subgroup are included too, as the trial balance counts them. Older books can have them, from an account that became a group after it was posted to.
- **Only posted, live rows:** `reverted = false`, as the trial balance sums them. A cancelled document and its reversal are both left out. Each row is dated by the calendar day of its ledger date, the way the trial balance buckets it.

```json
{
  "account": "1121-02 Ngân hàng B (VND)", "isGroup": false, "accounts": ["1121-02 Ngân hàng B (VND)"],
  "rootType": "Asset", "currency": "VND", "foreignCurrency": null,
  "from": "2026-02-01", "to": "2026-02-28",
  "openingBalance": "50003117.00",
  "totals": { "debit": "0.00", "credit": "1234567.00" },
  "closingBalance": "48768550.00",
  "count": 1,
  "lines": [
    { "date": "2026-02-10", "referenceType": "JournalEntry", "referenceName": "JV-1003",
      "account": "1121-02 Ngân hàng B (VND)", "party": null, "remark": "remark FEE-1",
      "debit": "0.00", "credit": "1234567.00", "balance": "48768550.00" }
  ]
}
```

- **Balances** are net, debit positive (a credit balance is negative). `openingBalance` covers every live row before `from`. `closingBalance` = opening + debits − credits, and equals the trial balance's closing for the same period (`closingDebit − closingCredit`). The test checks this for every account in the trial balance.
- **Lines** are in date order, then in the order they were posted. `remark` is a journal entry's `userRemark` or a payment's `referenceId`. An invoice has no remark, so it is null.
- **A foreign-currency account** (or a group whose leaves share one currency other than the company's) also gives `foreignCurrency`, `foreignOpeningBalance` and `foreignClosingBalance`, and on each line `foreignDebit`, `foreignCredit` and `foreignBalance`.
- There is no paging. A year of a busy account is a few thousand lines.

## One document

`schemaName` is one of `SalesInvoice`, `PurchaseInvoice`, `Payment` or `JournalEntry`.

- **`document`** is the document as the agent tools serialise it. It has its status (`Draft`, `Submitted`, `Cancelled`, or an invoice's payment status), its fields and lines, a journal entry's generated exchange-difference line (`isExchangeDifference`), and `ledgerEntries` for a posted document (with `reverted` on a cancelled one). A payment also gives its `for` rows.
- **`approvals`**: the single approvals for it, with the action (`submit` or `cancel`), status and `effectiveStatus`, request, decision and `posted`. Snapshots are not included; read them at `/api/approvals/:id`.
- **`settledBy`** (invoices only): the posted journal entries that settle it from an amount on account (`against` lines, see JOURNAL_RECIPES.md §9), by name.
- **`batches`**: the batches it is an item of, with the batch status, its decision, the item id and position, and `postedFromBatch`.

## The bank

`/api/view/bank` gives one entry per leaf account of type Bank, by name:

```json
{ "account": "1121-02 Ngân hàng B (VND)", "currency": "VND", "foreign": false,
  "ledgerBalance": "48768550.00", "baseLedgerBalance": "48768550.00",
  "latestStatement": { "name": "BST-…", "date": "2026-02-20", "closingBalance": null,
                       "ledgerBalance": "48768550.00", "difference": null, "reconciled": null },
  "unreconciledLines": 1 }
```

- **`ledgerBalance`** is the account's balance over all its live rows, in its own currency: the foreign balance on a foreign account, where `baseLedgerBalance` is the same rows in the company currency.
- **`latestStatement`** is the statement with the latest end date, through `get_bank_reconciliation`: the ledger at its date, its closing balance and the difference. It is `null` when the account has no statement. `closingBalance`, `difference` and `reconciled` are `null` for a statement imported without balances.
- **`unreconciledLines`** counts the account's lines that are not reconciled yet (`Unreconciled` or `Drafted`), on all its statements.

`/api/view/bank/lines` lists statement lines oldest first, as `list_unreconciled_bank_lines` serialises them, plus `match`: `{ schemaName, name }` for the payment or journal entry the line is reconciled or drafted to, or `null`.
- `account` is optional; when given, it is a bank account by name or code.
- `status` is `unreconciled` (`Unreconciled` or `Drafted`), `reconciled`, or `all` (the default).
- `from` and `to` are optional, and inclusive.
- `limit` defaults to 500 (at most 5000). `total` is the number of lines matching, and `truncated` says when there are more than `limit`.
