# Spike 04 report: a Vietnam pack, foreign-currency accounts, and a real company's books in parallel

Status: written at master `54dec197` and revised after milestone-verify r1 (REVISE, docs only). The milestone verdict is recorded in the lead's decision log.
Brief: the Spike 04 brief in `team/briefs/` (workspace, not in this repository). Builds on Spike 03 (master `b415039d`).

The real company's figures are not in this report or anywhere in the repository (shared rule 9). Results on its data are described without them.

## Goal

Keep a real Vietnamese company's books in Pacioli in parallel with its official books, and check them against its own accountant's trial balance and tax report:

1. A Vietnam regional pack (TT133/2016): chart, VAT, reports.
2. Foreign-currency (USD, EUR) bank accounts, with exchange differences and year-end revaluation as TT133 requires.
3. Imports that are idempotent and go through approval: chart, opening balances, journal, sales and purchase invoices, bank statements, with one approval for a whole batch.
4. The company's own company file and Local App, with its opening balances approved by the Human.

## What worked

- **Vietnam pack** (core, `docs/vietnam-pack.md`):
  - The TT133 chart, levels 1 and 2, Vietnamese names, root and account types. Sub-accounts under any account (`1121-01`, `6422-01`), never added to the pack.
  - VAT templates for 10%, 8%, 5%, 0%, KCT and KKKNT, output to 33311 and input to 1331.
  - Calendar fiscal year, VND with 0 decimals. A new company's first session already uses its own country's schema (it used India's), and a 500 no longer returns raw SQL.
  - VAT as printed: an invoice posts one tax row per rate. A tax row may carry the VAT printed on the e-invoice (`statedAmount`), accepted within 1 đồng per invoice line at that rate, in the approval hash, never recomputed when fyo re-syncs a submitted invoice. A VAT computed in a foreign currency and converted can declare that basis (`foreignNet`, `foreignCurrency`, `foreignExchangeRate`) and is bounded accordingly.
  - Line discounts net into the income account (TT133 has no 521). An invoice-level discount before tax is refused for Vietnam (`VN_INVOICE_DISCOUNT_BEFORE_TAX`), because upstream doesn't reduce the VAT base with it.
  - `party` on journal lines on receivable and payable accounts, in the ledger, the hash and the outstanding amount. Unallocated payments (advances) now reduce the outstanding amount.
  - Reports: Bảng cân đối số phát sinh (`getTrialBalanceTT133`: opening, period and closing, rolled up) and Bảng kê hóa đơn bán ra / mua vào (`getVatInvoiceList`), both equal to the ledger. Core functions only for now: no agent tool or route exposes them (risk 11).
- **Foreign-currency accounts** (core): the account carries a currency; the ledger stays in VND. Journal lines carry the foreign amount and rate. Money out posts at the book rate (moving average), and differences go to 515/635 on the draft, so the approval covers them. Year-end revaluation goes through 4131. A revaluation draft is re-checked at submit (`REVALUATION_STALE`) and its basis is locked once written (`REVALUATION_BASIS_LOCKED`). Backdated foreign lines are refused (`FOREIGN_LINE_BACKDATED`). Only journal entries post to a foreign account.
- **Safety** (core):
  - Backups taken on open have unique names and never overwrite one another.
  - Spike 03 risk 6 is closed: a direct `AccountingLedgerEntry` insert or change is refused (`LEDGER_WRITE_REFUSED`) unless it comes from a gated `LedgerPosting` or a named, audited migration (`runLedgerMigration`).
  - `AuditRecord` is insert-only (`AUDIT_RECORD_IMMUTABLE`).
  - Also fixed: South Africa's fiscal-year end is derived from its start; a credit note no longer copies its invoice's series and number.
- **Agent tools:**
  - **Batch approval** (`request_batch_approval`, `submit_batch`, `APPROVALS.md`): one approval covers a batch. The approver sees counts, totals per account, the date range and the batch hash. The gate allows a document only if its content hash is in an approved, unconsumed batch. The agent cannot approve.
  - **Imports**, each idempotent: `import_chart_from_trial_balance` (with currencies), `import_opening_balances` (whole-đồng rounding, every change listed; foreign balances required on foreign accounts), `import_journal` (journal layout; vouchers, parties from the tax code, invalid accounts refused and listed), `import_sales_invoices` (e-invoice XML), `import_purchase_invoices` (purchase list; a foreign row on a VND list booked at the list's amounts and reported as `convertedOnList`), `import_bank_statement` with the Vietcombank layout.
  - `create_draft_revaluation` (the caller gives the rates; Pacioli never picks one) and `update_accounting_settings` for the exchange accounts.
  - `JOURNAL_RECIPES.md`: payroll, insurance, PIT, prepaid allocation, depreciation, owner funding, USD receipts, conversion, foreign fees and year-end revaluation, with no company facts.
  - `yarn rta:check`: invariants 15–18 on a real company's files, run locally; it prints to the terminal only.
- **Invariants 15–19** (verifier): 15–18 on synthetic data in the repository from one command (`yarn rta:check --dir agent-tools/tests/fixtures/rta-synthetic`); 19 (no company data in the repository) is a scan run locally against the company's files, since those cannot be in the repository.
- **The real company**, checked with `yarn rta:check` on its own files (local only):
  - 15 Opening: the opening trial balance equals the accountant's closing balances on every account, apart from 7 whole-đồng roundings, each under 1 đồng and listed. The foreign balances of the USD and EUR accounts equal the bank statements', and their đồng amounts agree with the trial balance.
  - 16 Prior-year replay: from the prior year's opening balances and journal, the year-end trial balance equals the accountant's closing balances with no unexplained difference. The 5 vouchers refused for an invalid account explain exactly the difference between the journal and the trial balance.
  - 17 Quarterly VAT: sales, output VAT, purchases, input VAT and VAT carried forward equal the filed VAT return exactly, with no invoice refused. Four foreign-currency rows on the purchase list were booked at the list's đồng amounts.
  - 18 Re-import: importing every source again creates nothing.
- **The company's own Local App** runs a build of `54dec197` on its own port and data directory, separate from the test company. Its chart and exchange accounts are in. The Human approved the opening batch (`kind: human`), and the opening entry is posted: its trial balance equals the accountant's closing balances apart from the listed roundings, and the foreign balances equal the bank statements'.

## Evidence (reproduced by the verifier)

- core-verify s04 r2 PASS `team-ea7d0730e75d5e13f19583fe` (`spike/core` `5801aacc`, WP1): 2412/2412.
- core-verify s04r2 r4 PASS `team-dc490c5a93e925dde6b08bc8` (`fcba6afd`: party, stated VAT, foreign basis, audit, first session, `REVALUATION_STALE`): 2959/2959.
- core-verify s04r3 r1 PASS `team-0c113ba48929af9f7295483f` (`58eecd1e`: basis lock): 2977/2977.
- agent-verify s04 r1 PASS `team-c111171e8c6629f21445a60b`, r2 PASS `team-c45b39622876a566761cf224`, r3 PASS `team-c88e86ff8279bf5485933ee6` (`41ac47a2`, 2799/2799), r4 PASS `team-51d434ba03fa4de51facb474`, r5 PASS `team-a611b14b8c232136f578aebe` (`f0a146bc`, 3007/3007).
- Each verify ran `yarn test` on Node 22.16 and 24, TZ UTC and Asia/Ho_Chi_Minh.
- Merged master `54dec197`: `yarn test` 3025/3025 (Node 24, Asia/Ho_Chi_Minh), run by lead; milestone-verify reproduces it on both Node versions and time zones.
- `yarn rta:check` on the company's data: 15, 16, 17 and 18 PASS (lead, and the verifier at milestone-verify).
- Rule 9: lead's scan of `b415039d..54dec197`, history included, against every number of six or more digits in the company's files found only round multiples of 1,000 and one account code; no tax code and no real invoice series.
- Merged: `spike/core` (`c3b67293`, `84cba00c`, `aaba7b33`), `spike/agent-api` (`b2f94dd6`, `54dec197`), `verify/invariants` (`05fec15f`).

## Risks and open items

1. **Foreign-currency statements are not reconciled.** The core keeps bank lines in VND, so a USD or EUR statement is refused for import (`BANK_FOREIGN_CURRENCY_STATEMENT`). The agent reads it in `dryRun` and drafts journal entries. Reconciling foreign accounts needs bank lines in the account's currency.
2. **`.xls` statements** (Vietcombank DigiBiz, Excel 97–2003) are not read; save them as `.xlsx` or CSV.
3. **Stated VAT bound on the XML path.** The e-invoice import collapses an invoice's lines into one line per rate, so the core's bound of 1 đồng per line becomes 1 đồng per rate. A multi-line invoice whose printed VAT is off by more than that is refused (fails safe). Sending one line per item would restore the full bound.
4. **A converted purchase row at two rates** is refused as `basis-ambiguous`.
5. **Write-off on a receipt** posts on the wrong side (upstream `Payment.applyWriteOffPosting`), so outstanding and the ledger disagree. Not changed, because no agent tool takes a write-off. Don't use write-offs on a Vietnam company until fixed.
6. **Revaluation basis below the model layer.** A raw `fyo.db.update` could clear it; neither agents nor the UI can reach that. Renaming a revaluation entry is untested. The `REVALUATION_STALE` message names an internal core function.
7. **Mixed-rate drafts** need a new approval whenever their content changes, by design.
8. **Bank-line drafts:** `createDraftFromBankLine` checks the party's role against the party account it infers when no `partyAccount` is given.
9. **Behaviour change:** unallocated payments (advances) now reduce a party's outstanding amount, where upstream left them out.
10. **Foreign cash without a foreign amount** can only be booked in đồng, and is then not revalued. It depends on the company's records, not on Pacioli.
11. **The Vietnamese reports are not exposed.** `getTrialBalanceTT133` and `getVatInvoiceList` have no agent tool, route or UI. Comparisons use `get_trial_balance` (leaf accounts, no roll-up), and the per-invoice VAT lists cannot be produced over the API. Candidate for Spike 05.
12. **Still open from Spike 03:** cancelling a payment larger than the invoice's outstanding (Risk 2), the credit-note scope (Risk 3), and the upstream tax findings (Risk 4).

## Next

After the milestone verify: dogfood. An agent books the year's documents for the company, first the months already closed as backfill, then the remaining months as the parallel run, one approved batch per month (`docs/runbook-parallel-books.md`). Each difference from the accountant's figures is a Pacioli bug, an agent booking error, or an accounting question for the company. Candidates for Spike 05: risks 1–5 and 11 above, and payment cancellation.
