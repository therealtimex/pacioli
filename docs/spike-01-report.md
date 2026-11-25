# Spike 01 report: headless core and first agent tools

Brief: `team/briefs/spike-01-headless-agent-core.md` (workspace). Written by lead on 2026-11-24.

## Goal

Prove two things:
1. The Frappe Books accounting core runs as a local Node server without Electron.
2. An agent can run a month of bookkeeping through a small tool API, and the books still balance.

## What worked

- **Headless core.** `yarn server` starts an HTTP server on `127.0.0.1` (default port 7430). `PACIOLI_DB` points at a company file: if the file is missing, the server creates a new company the way the desktop setup wizard does; if it exists, the server opens it and runs any pending patches. `fyo`, `models` and `reports` run in the server process. The server uses the same database seam as the test suite: `new Fyo({ DatabaseDemux: DatabaseManager, ... })`. A runtime trace and a static import graph both show no `electron` import on the server's path. The verifier confirmed this with a hook of their own that throws on any `electron` import.
- **Agent tools.** Every tool is called as `POST /api/agent-tools/<tool>`. The brief's six tools are there: `describe_schema`, `create_draft_sales_invoice`, `submit_document`, `record_payment`, `list_outstanding_invoices` and `get_trial_balance`. Five more were added: `create_party`, `create_item`, `update_accounting_settings`, `get_company_context` and `list_agent_actions`. The contract is documented in `agent-tools/README.md`.
  - Drafts post nothing. `submit_document` is the only tool that posts an invoice to the ledger.
  - Every write takes an `idempotencyKey`. A repeated key returns the original result and creates nothing, even after a server restart. Reusing a key with a different payload returns 409 `IDEMPOTENCY_KEY_REUSED`. When 8 concurrent calls use the same key, one record is created.
  - Every write requires `agentId` and `reason`. Both are stored in the new `AgentToolCall` table and can be read back with `list_agent_actions`.
  - Money goes in and out as strings at full stored precision. A JSON number for an amount is refused.
- **Month scenario.** `yarn agent:scenario --month 2026-10` works only through HTTP calls to the agent tools. It creates 34 invoices (32 submitted, 2 left as drafts) and 22 payments, 8 of them partial. A second run replays all 111 writes and creates nothing.
- **Invariant checks** (`tests/invariants/`, written by the verifier). They read the `.books.db` file directly and add up amounts with exact decimals. The one command is `node tests/invariants/run-month.mjs --country "United States"`:
  1. debits equal credits;
  2. accounts receivable equals the outstanding total of the open invoices;
  3. income equals the net total of the invoices posted;
  4. replaying writes changes nothing;
  5. drafts post nothing.

  All checks passed on a US company and on an India company: 45/45 after the scenario and 22/22 after re-running the whole scenario (which replays every write).

## Evidence (verifier, reproduced on Node 24.22.2)

| Check | Result | Source |
|---|---|---|
| `yarn test` baseline (before changes) | 926 total, 924 pass, 2 fail (`testSetupInstance` dates fail outside UTC) | `team/core-dev/test-baseline.md` |
| `yarn test` on `spike/agent-api` `65bccd11` | 1039 total, 1037 pass, 2 fail (the same 2 date tests) | `team/verifier/agent-verify-r1-update.md` |
| No electron on the server path | both traces OK, and the verifier's own blocking hook never fired | `team/verifier/core-verify-r1.md` |
| India scenario, run twice | run 1 created 112 writes; run 2 replayed 111 and created 0; trial balance identical | agent-verify r1 update |
| Invariants, India | 45/45. Debits = credits = 900921.4208; AR 255303.5872 = outstanding; income 504557.07 = net total of 32 invoices | agent-verify r1 update |
| One command, US | 45/45, then 22/22 after the scenario re-run: `ALL PASSED` | agent-verify r1 update |

The milestone verification on the merged `master` is recorded in `team/verifier/milestone-verify-r1.md`.

## What changed in the core

- **Dependencies:** `better-sqlite3` went from `^9.2.2` to `^12.11.1`, because 9.x does not compile against Node 24's headers. The `electron-rebuild` postinstall and postuninstall hooks are removed, and `yarn rebuild:electron` / `yarn rebuild:node` switch the native module between Electron and Node explicitly. The test runner now uses plain `node`. `engines.node` is set to `>=20`.
- **Imports only, no logic:**
  - `reports/commonExporter.ts` and `gstExporter.ts` now load their UI helpers lazily.
  - `isNumeric` moved to `utils/index.ts`, and `src/utils` re-exports it.
- **New record type:** `schemas/app/AgentToolCall.json` holds the idempotency and audit records. It takes 3 lines in `schemas/schemas.ts`. Existing company files get the table when they are next opened.
- **No changes to `models/`, `fyo/` or `backend/`.** No posting, rounding or stock-valuation code was touched.
- **Electron build:** still possible. Run `yarn rebuild:electron` before `yarn dev` or `yarn build`. electron-builder packaging was not tried.

## Risks and open items

1. **Rounding (a decision for the Human).** The core records amounts below one cent: tax is not rounded to the currency unit, so a tax of 4.947525 is stored as is. The books balance exactly, and tools report the exact amounts, but invoices are not rounded to the cent. Spike 01 changed nothing here.
2. **Partial payments** are off by default in the inherited Frappe rules. Turning them on is now an explicit, audited agent action (`update_accounting_settings`, which accepts only `enablePartialPayment`). A partial `record_payment` while the setting is off is refused with an error that names the setting.
3. **Trial balance hides negative amounts.** `get_trial_balance` takes the absolute value of each entry, as the report it reuses does, so a negative stored amount would not show. The `reports/TrialBalance` grouping also adds amounts as JS floats. The invariants avoid both because they read the ledger directly.
4. **Dates depend on the server's timezone.** Tools store dates at server-local noon to match the ledger's dates, so a company's dates depend on the server's timezone. The 2 date tests in the baseline fail outside UTC for a related reason: their fiscal-year dates round-trip through a local-midnight `Date`.
5. **Crash recovery** for a call left `pending` by a previous run is covered by a unit test only. Nobody has reproduced a real crash in the middle of a call.
6. **Startup order:** if the port is already in use, the company file is created before the server fails to start. The file is complete and opens on the next start.
7. **Inherited code issues:** `ProfitAndLoss.ts:84` contains a condition that can never be true, so that branch is dead code, and it fails type checking. It has not been changed. Items with a default tax template always get it applied, so the invoice tool refuses `tax: null` for such items.
8. **Installing for the server only** still downloads the Electron binary unless `ELECTRON_SKIP_BINARY_DOWNLOAD=1` is set.

## Recommended next spike (proposal; needs the Human's agreement)

**Spike 02: approval flow and Local App.**
- Package the server as a RealTimeX Local App, following the Signals reference.
- Add an approval step between an agent's draft and `submit_document`: the Human or a Delegate policy approves, and the approval is recorded.
- Apply the Human's rounding decision.
- Fix the trial balance issues (no `abs()`, exact sums) and make dates independent of the server's timezone.
- Add purchase invoices and expense payments, so a full month covers both receivables and payables.
