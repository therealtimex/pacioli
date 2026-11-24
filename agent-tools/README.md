# Pacioli agent tools

A small JSON-over-HTTP tool API through which an AI agent does the books.
Every tool runs inside the server process against the company database
through `fyo` and `models`: no raw SQL writes, no direct ledger inserts.

The shape follows Signals' `/api/agent-tools`. The routes are mounted in the
headless server by `server/routes/agentTools.ts`:

```sh
PACIOLI_DB=./.pacioli/pacioli.books.db yarn server     # 127.0.0.1:7430
curl -s http://127.0.0.1:7430/api/agent-tools
```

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
| `FORBIDDEN` / `UNAUTHORIZED` | 403 / 401 | Non-loopback caller without a valid token |
| `EXECUTION_ERROR` | 500 | Unexpected failure |

## Conventions

- **Money** is a decimal string (`"1250.00"`), never a JSON number: numbers
  are refused so no float reaches the ledger. Results carry the core's full
  stored precision, trimmed, with at least two decimals (tax lines can carry
  sub-cent values, e.g. `"1119.9888"`).
- **Dates** are `YYYY-MM-DD`. Required wherever a document has a date; there
  is no "today" default.
- **No hidden defaults that move money.** Invoice lines need an explicit
  `rate` and `tax` (template name or `null`); the item list price is never
  applied silently. Payments need an explicit amount, payment account and
  method. Unknown input fields are refused.
- **Drafts post nothing.** `create_draft_sales_invoice` saves a draft;
  `submit_document` is the only tool that posts a sales invoice.
  `record_payment` drafts and submits its own payment.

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
| `create_party` | write | Customer/supplier; `role` required |
| `create_item` | write | Non-stock item/service with explicit income/expense accounts and default tax |
| `update_accounting_settings` | write | Currently only `enablePartialPayment` |
| `create_draft_sales_invoice` | write | Draft invoice (posts nothing); result shows totals and taxes |
| `submit_document` | write | Submit a draft `SalesInvoice`; result includes the ledger entries posted |
| `record_payment` | write | Receive money against one submitted invoice (full or partial) |
| `list_outstanding_invoices` | read | Unpaid / partly paid submitted invoices and the total outstanding |
| `get_trial_balance` | read | Trial balance for `fromDate`..`toDate` (both inclusive), exact totals, `balanced` |
| `list_agent_actions` | read | Audit trail: agent, reason, tool, document, status, attempts |

`get_trial_balance` uses `reports/TrialBalance` for entry selection, date
buckets and the account map, and re-sums the same entries from their stored
decimal strings with `pesa` (the report itself sums in floats for display).

## Scenario driver (WP3)

```sh
yarn agent:scenario --month 2026-10 [--base-url http://127.0.0.1:7430] [--seed 42] [--out summary.json]
```

Uses only the HTTP tools and `dummy/parties.json` / `dummy/items.json`:
creates customers and items, enables partial payments, posts 34 invoices
(32 submitted, 2 left as drafts), 22 payments (12 full, 6 partial,
2 partial-then-settled), and prints a JSON summary with the outstanding list
and trial balance. Idempotency keys are derived from month + seed, so
re-running the same command replays every write and creates nothing.

## Known core behaviours surfaced to agents

- Tax is computed per line at full precision and not rounded to cents, so
  grand totals and outstanding amounts can carry sub-cent values.
- Ledger entries are dated with the server-local calendar date of the
  document datetime; tools store dates at local noon so all three agree.
- If an item has a default tax template, the core applies a template to
  every line of that item; `tax: null` is refused for such items.
- Partial payments require `enablePartialPayment` (off by default).
