# Spike 05 report: the gaps from Spike 04, and a real company's year so far

Status: written at master `5b4feb06`, before milestone-verify. The milestone verdict is recorded in the lead's decision log.
Brief: the Spike 05 brief in `team/briefs/` (workspace, not in this repository). Builds on Spike 04 (master `6d063141`).

The real company's figures are not in this report or anywhere in the repository (shared rule 9). Results on its data are described without them.

## Goal

Make a real Vietnamese company's books in Pacioli complete and checkable without workarounds:
- foreign-currency statements import and reconcile;
- Vietcombank's `.xls` files are read as exported;
- agents can produce the Vietnamese reports;
- the known posting bugs are fixed.

The proof is on real data: January–September 2026 booked in the company's own Pacioli, one approved batch at a time, reproducing the bank statements and the filed VAT returns.

Spike 06 (the approval UI) started before this spike closed. The last months of the backfill were decided in that UI, and its settlement tool closed two open differences. Both are noted below.

## What worked

### Core
- **Bank lines in the account's currency.**
  - A USD or EUR statement keeps its lines in the account's currency. They are matched on the foreign amount, with the same sign and the VND date window.
  - The reconciliation gives each account's balance in its currency and in VND.
  - Drafting from a foreign line needs a rate from the caller; Pacioli never picks one.
  - VND statements are unchanged.
- **Write-off on a receipt** (Spike 04 risk 5) now clears the receivable on the right side, and Pay mirrors it.
  - Payments posted the old way are repaired after a backup: through `runLedgerMigration`, with an `AuditRecord` per change, idempotently. The repair is refused if the books wouldn't balance.
  - A payment's references may not exceed its amount, and a mis-repair of that case was fixed in review.
- **Cancelling a payment** larger than its invoice's current outstanding (Spike 03 risk 2) reverses exactly what was posted. Over-allocation on a new payment is still refused.
- **TT133 accounts in code order** across the chart.
- **Foreign journal lines without a rate** keep their transaction amount on every re-run. Before this, the exchange-difference row was dropped and the approved content couldn't post.
  - Old drafts with one such line are recovered exactly.
  - Old drafts with two or more are refused at submit, with a message.
- Small items: `createDraftFromBankLine` checks the party's role against the account it will actually use (Spike 04 risk 8), and `REVALUATION_STALE` no longer names an internal function.

### Agent tools
- **Vietnamese reports** (Spike 04 risk 11):
  - `get_trial_balance_tt133` gives the Bảng cân đối số phát sinh, rolled up to parents.
  - `get_vat_invoice_list` gives the Bảng kê for sales or purchases, with categories, totals and the foreign basis.
  - Both take `format: "csv"` in the accountant's column layouts, and both equal the ledger.
- **Vietcombank `.xls`** (Excel 97–2003) is read as exported, by a small BIFF8 reader of our own with no dependency, giving the same lines as `.xlsx` and CSV (Spike 04 risk 2).
- **Foreign statements** (Spike 04 risk 1) are imported, matched, drafted and reconciled with the VND tools. `BANK_FOREIGN_CURRENCY_STATEMENT` is gone, and a journal entry booked earlier is matched to its line instead of being booked again.
  - The tools refuse unknown bank accounts.
  - An ambiguous account is refused (`BANK_ACCOUNT_AMBIGUOUS`).
- **E-invoice XML keeps one line per item** (Spike 04 risk 3), so the stated-VAT bound is ±1 đồng per line again.
- **`cancel_document` cancels a payment**, using the core change above.
- **Unbalanced drafts are refused at request time.** A batch also says whether it balances, and lists any unbalanced document from its stored snapshots. This closes a gap where an approved batch could never post.
- **`yarn rta:check --db <copy>`** runs invariant 23 on a copy of a company file and prints status lines only. Flags cover a chart with several VND bank accounts, a revenue account with sub-accounts, and purchase rows with no rate.

### Invariants (verifier)
- 1–19 still hold.
- New:
  - **20** foreign reconciliation (synthetic USD and EUR statements, one as `.xls`);
  - **21** the reports equal the ledger;
  - **22** write-off, repair and payment cancel;
  - **23** the real company's backfill, run locally.

## The real company

Checked locally with `yarn rta:check --db` on a copy of its company file. The output is printed to the terminal only.
- **January–September 2026 is booked** in the company's own Pacioli: sales from e-invoice XML, purchases from the tax lists, every VND, USD and EUR statement, payroll, insurance, PIT, prepaid allocation and depreciation.
- **How the batches were decided.** The Human approved the first batches. From 2026-11-26, at the Human's instruction, lead approved as `delegate` after checking each batch against the sources. From Spike 06 onwards this was done in the approval UI. Every decision is recorded with its kind, and none of lead's as the Human's.
  - One batch was rejected because two of its drafts didn't balance. The problem was found by review, fixed in core, and booked again in a new batch.
- **Invariant 23 PASS:**
  - every bank account's balance at every month end, January–September, equals the statement's, in its currency and in VND;
  - VAT for Q1, Q2 and Q3 equals the filed returns;
  - the trial balance balances;
  - re-importing every source creates nothing.
- **Every statement line is reconciled.**
- **Every difference from the accountant's books** is in the company's local backfill log as a booking correction, a Pacioli bug (fixed in a round, with synthetic numbers), or a question for the company's accountant. None is unexplained.
  - Two receivable and payable differences were closed after the spike's last round with Spike 06's `create_draft_settlement`: a customer's advance, and bank-fee invoices settled from amounts on account.
- **The company's Local App** runs a build of the milestone code on its own port and data directory. Its company file was backed up before each rebuild.

## Evidence (reproduced by the verifier)

- core-verify s05 r2 PASS `team-a41165285da7645da4440761` (`a60966a5`, WP1: 3129/3129); s05r2 r1 PASS `team-7b53742506b86d38d6dc780e` (`430b2299`, TT133 order: 3214/3214); core r3 PASS `team-4448b1a7581953210335dd01` (`944f37ff`, rate-less foreign lines: 3403/3403).
- agent-verify s05 r2 PASS `team-4e7e184e3ca362eae324a7a0` (`14697a23`, 3102/3102); r3 PASS (`7194805c`); r4 PASS `team-ecf7bd6740387c40eaa1a875` (`2d5da9e2`, 3329/3329); r5 PASS `team-22263044241dbceb5d109918` (`8e78cd67`, 3340/3340); r6 PASS `team-cac4b82d315f5e855f3ac64a` (`1c88511d`, unbalanced drafts).
- Each verify ran `yarn test` on Node 22.16 and 24, under TZ UTC and Asia/Ho_Chi_Minh.
- Merged master `5b4feb06` (with Spike 06 so far): `yarn test` 4144/4144 (Node 22.16, UTC), run by lead; the milestone verify reproduces it on both Node versions and time zones.
- `yarn rta:check --db` 23 PASS on a copy of the company file (lead).
- Rule 9: each merge's history was scanned against the company's files with 0 hits. A full scan of the unpushed history is a separate release gate.

## Risks and open items

1. **One bank line reconciles to one document.** A transfer paying several invoices is booked as one journal entry on the party, then the invoices are settled from the amount on account (Spike 06). There is no split of one line across documents.
2. **Foreign outflows need a rate.** A rate-less foreign outflow keeps its amount now, but always give `exchangeRate` (`JOURNAL_RECIPES.md`). Old rate-less drafts with two or more such lines are refused at submit; refusing them already at request time is still to do.
3. **Revaluation drafts and moving balances.** `REVALUATION_STALE` re-checks at submit. Other drafts that depend on a balance (settlements, payments) are re-checked at posting since Spike 06. Keep the period between approval and `submit_batch` short.
4. **Write-off rule.** The posting is fixed and old files are repaired. A stricter rule on when a write-off is allowed is optional and not done.
5. **Multi-currency invoices** are out of scope. Foreign rows on a VND purchase list are booked at the list's VND amounts.
6. **Still open from Spike 03:** the credit-note scope (Risk 3) and the upstream tax findings (Risk 4).
7. **Accounting questions** for the company's accountant are the company's to answer, not Pacioli's. They are listed in its local log.

## Next

The company's books continue as a parallel run from October, once that month's documents are collected, one approved batch per month (`docs/runbook-parallel-books.md`). Spike 06 continues the approval UI from what dogfooding it on this company turns up.
