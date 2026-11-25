# Spike 02 report: approval flow, rounding and Local App

Brief: `team/briefs/spike-02-approval-local-app.md` (workspace). Written by lead on 2026-11-25.
The Human approved the scope and chose to round to the currency unit (human-request `299621e9…`).

## Goal

An agent keeps both sides of the books through the tool API. Nothing reaches the ledger without a recorded approval that the agent cannot grant itself. Amounts are rounded to the currency's minor unit. Dates do not depend on the server's timezone. Pacioli runs as a RealTimeX Local App.

## What worked

- **Approval before posting.**
  - `submit_document` posts a sales invoice, purchase invoice or payment only if the document has an approval that is approved and still current.
  - The approval is bound to a SHA-256 hash of the content exactly as `submit()` will write it. Formulas are re-applied before hashing, so changing the draft, or even the tax template it uses, makes the approval stale.
  - Decisions go through a separate approver surface, `POST /api/approvals/:id/decide`, which requires `PACIOLI_APPROVER_TOKEN`. The agent surface refuses that token and has no tool for deciding.
  - The Human approves with `yarn approvals list|show|approve|reject`.
  - Decisions carry an HMAC that covers the reason, and are stored in the company DB (`AgentApproval`).
  - Payments are now draft-only (`create_draft_payment`). `record_payment` is retired with a pointer to the new tool.
  - The threat model is written up in `agent-tools/APPROVALS.md`.
- **Purchase side.** Agents can create suppliers, draft purchase invoices, make supplier payments and list outstanding purchase invoices. These tools give the same guarantees as Spike 01: everything goes through `fyo`/`models`, every write is idempotent, and each write records its caller and reason.
- **Rounding (the Human's decision).**
  - Line amounts, tax rows and discounts are rounded half away from zero to the **ISO 4217** minor unit: JPY 0 dp, USD 2 dp, KWD 3 dp.
  - The minor unit comes from a checked-in table, `fixtures/iso4217MinorUnits.json`, taken from SIX List One, 2026-09-17.
  - Grand total = net − discounts + Σ tax rows, exactly. For invoices, the ledger balances without a Round Off entry; discounted credit notes still post their discount to Round Off (risk 2).
  - Submitted invoices are never recomputed, including when a later payment or return touches them again.
  - Foreign-currency documents and quotes are unchanged.
- **Reports.** The trial balance and ledger reports now sum with `pesa`. Negative stored amounts are shown **signed** instead of being hidden by `abs()`.
- **Dates.** Document and ledger dates are calendar dates, stored as `YYYY-MM-DDT00:00:00.000Z` in every timezone. The 2 baseline `testSetupInstance` failures are fixed.
- **Startup.** The port is bound before the company file is created or opened.
- **Node 22.16.** The server and `yarn test` run on the host's Local App runtime, Node 22.16 (ABI 127), as well as on Node 24, with no code change.
- **Local App.**
  - It follows the Signals contract: `GET /api/health`, `RTX_PORT`/`PORT`, home URL `/api`, `rtx-manifest.json`.
  - `local-app/build.mjs` builds `~/.pacioli/app/<sha>` with `better-sqlite3` for ABI 127.
  - `local-app/start.js` re-runs itself under `PACIOLI_NODE`, because the host starts source apps with its own npm on Node 24.
  - It is registered on this machine only: app `5a1f6370-…`, port 8080. Nothing was published.
  - At the time of milestone verification, the registered app runs a build of `fde72196`. That build lacks `60b1089e` (rounded stored `discountAmount`) and `2d5f223a` (submitted invoices are never rewritten). The verifier showed that the launcher works at the milestone SHA. After the PASS it was rebuilt from `6624e829` (`~/.pacioli/app/current → 6624e829`; agent-verify s02 r4). The company on 8080 holds no invoices submitted before rounding.
- **Scenario v2, over HTTP only.**
  - 32 sales invoices posted and 22 customer payments, 8 of them partial.
  - 16 purchase invoices posted and 12 supplier payments, 5 of them partial.
  - 3 rejected drafts, which never post.
  - 2 approvals that went stale and were re-approved.
  - A re-run replays 295 writes and 87 decisions and creates nothing. Run 1 made 296 writes. The extra one is `update_accounting_settings` (turning on partial payments). The scenario sends it only while the setting is off, so a re-run does not send it. This is intended; agent-verify s02 r4 traced and confirmed it.

## Evidence (reproduced by the verifier)

| Check | Result | Source |
|---|---|---|
| `yarn test`, `spike/core` @ `2d5f223a` | 1406/1406 on Node 24 in UTC, LA, Kolkata and Kiritimati; on Node 22.16 in UTC, LA and Kiritimati | `team/verifier/core-verify-s02-r3.md` |
| `yarn test`, `spike/agent-api` @ `fde72196` | 1442/1442 on Node 24 and Node 22.16, in all 4 TZs | `team/verifier/agent-verify-s02-r3.md` |
| All 10 invariants from one command (`run-month.mjs --compare-tz`) | Japan (0 dp) and US: 119/119, re-run 47/47; item 10 identical across TZs. Plus 7 more runs on Node 24 (US and Japan, each in LA, UTC and Kiritimati; India in LA), all 119/119 → 47/47. At the milestone SHA `7500bcae`: US, Japan and India again, all `ALL PASSED` | agent-verify s02 r3; milestone-verify s02 |
| Half a minor unit over HTTP, through approval | JPY 1000.5 → 1001; INR GST 9% of 2.50 = 0.225 → 0.23 (banker's rounding would give 1000 and 0.22) | agent-verify s02 r3 |
| Stress test: about 60 invoices plus credit notes per company | USD, JPY and KWD at `60b1089e` (r2); USD and JPY again at `2d5f223a` (r3, 72 and 73 documents). Every money field is a whole number of minor units. The grand-total identity holds exactly on all non-return invoices | core-verify s02 r2 and r3 |
| Legacy invoice, submitted before rounding, then paid and returned | Amounts unchanged | core-verify s02 r3 |

The milestone verification of the merged `master` is in `team/verifier/milestone-verify-s02-r1.md`.

## What changed in the core

Shared rule 5 still governs everything not listed here.

- **`models/baseModels/Invoice/Invoice.ts` and `InvoiceItem.ts`:** rounding to the minor unit, as authorised by the Human, and no recomputation of submitted invoices.
- **`models/Transactional/LedgerPosting.ts`:** only how the posting date is derived (the calendar date). Amounts, accounts and directions are unchanged.
- **`fyo/core/converter.ts`:** storage of calendar dates.
- **`reports/`:** `pesa` sums and signed amounts.
- **New files:**
  - `utils/currency.ts` and `fixtures/iso4217MinorUnits.json`;
  - `utils/dates.ts`;
  - `schemas/app/AgentApproval.json` (registered in `schemas/schemas.ts`).
- **`fixtures/countryInfo.json` is unchanged.** It still gives JPY `currency_fraction_units: 100`, but rounding uses the ISO 4217 table.

## Risks and open items

1. **Credit notes post with the wrong sign (inherited from Frappe Books, decision needed).**
   - A return posts negative amounts in the already-flipped direction. Read signed, a credit note *raises* receivables and income: invoice 11.28 plus a full credit note leaves Debtors at 22.56 instead of 0.
   - The old report `abs()` hid this. Signed reports, and the dashboard's signed SQL, show it.
   - The agent tools cannot create returns, and the scenario has none, so Spike 02's checks are not affected.
   - The fix changes posting, and repairing existing books means rewriting their return entries. Both need the Human's decision.
2. **Discounted credit notes post their discount to Round Off** (inherited). Fix it together with item 1.
3. **Other inherited invoice bugs that the agent tools cannot reach** (the tools refuse discounts and returns):
   - the invoice-level % discount is taken on the item's discount amount, not on its discounted total;
   - `getReturnDoc` doubles quantities when the same item appears on two lines (reported by core-dev, not reproduced by the verifier);
   - `discountAfterTax` invoices get no tax rows (reported by core-dev from reading the code, not reproduced by the verifier).
4. **The approval gate lives in `agent-tools`, not in `models/`.** The legacy desktop UI, and any code that calls `doc.submit()` directly, bypass it. The threat model also does not protect against an agent running as the same OS user with shell access (it could read the approver token file) or against a compromised approver. See `agent-tools/APPROVALS.md`.
5. **Approvals are not yet linked to RealTimeX.** `approverKind: delegate` is recorded only; there is no Delegate or human-request integration.
6. **Rows written before WP1.3** keep their old stored timestamps. There is no migration, and Pacioli has no production data yet.
7. **Runtime packaging.** One `node_modules` holds one ABI at a time, so the Local App runs from a separate build folder. There is no repo-level Node pin.
8. **Still open from Spike 01:** the dead branch in `ProfitAndLoss.ts:84`, and the Electron binary download (skip it with `ELECTRON_SKIP_BINARY_DOWNLOAD=1`).

## Recommended next spike (proposal; needs the Human's agreement)

**Spike 03: correct returns, and approvals through RealTimeX.**

1. Fix the posting of returns and credit-note discounts (risks 1–2) and the other invoice findings (risk 3). Add agent tools for credit notes. Repairing existing return entries is done only if the Human approves it.
2. Move the posting gate down into the core so that no submit path bypasses it.
3. Let approvals be decided through RealTimeX: a Human approval card, or a Delegate policy, recorded as the approver.
4. Bank statement import and reconciliation, as the next everyday bookkeeping task an agent can take on.
