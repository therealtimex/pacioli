# Runbook: keeping a company's books in parallel

This runbook covers keeping a real company's books in Pacioli **next to** its official books, which stay with its accountant and its usual software. Pacioli files nothing. Each month an agent books the company's documents, a Human approves them in batches, and the result is compared with the accountant's figures.

It assumes a Vietnam company (TT133 pack, VND). The steps are the same for other countries, with their own pack.

**Keep the company's data out of this repository** (shared rule 9). Source files, the company file, check output and notes about the company stay in a private directory on the machine, mode 700. Below it is called `$BOOKS`, for example `~/.pacioli/<company>/`:

| Path | What |
|---|---|
| `$BOOKS/source/` | the documents as received: trial balance, journal, e-invoices, VAT lists, bank statements, payroll. Read only. |
| `$BOOKS/derived/` | extracts you make from them (CSV, the foreign opening balances) |
| `$BOOKS/expected.json` | the reference figures from the accountant's reports |
| `$BOOKS/company/` | the company file, its backups and its `approver.token` |
| `$BOOKS/app/` | the Local App build |

## 1. One-time setup

### Build and register the company's own Local App

Give the company its own app instance, data directory and port. Never use the test company's.

> **Several companies in one Pacioli (#46).** One installation can also keep further companies, each in its own folder with its own tokens, approvals and backups (`docs/several-companies.md`). This runbook keeps one real company per Local App, so its file, tokens and backups stay apart from anything else. That stays the advice for a company whose books are kept in parallel: a separate app instance and data directory.

```sh
# from any checkout; node_modules may be built for any Node
node local-app/build.mjs --ref <milestone sha> --out $BOOKS/app
```

Before building, `node local-app/check-build.mjs --ref <sha>` builds the same ref in a temporary directory and fails if the build would touch the checkout's own `better-sqlite3`. The app gets a `node_modules` of its own, and the build refuses otherwise. A symlinked `node_modules` is cloned from the directory it points to. Before Spike 06, the build copied the link and rebuilt the linked checkout's `better-sqlite3`. Check with `ls -ld $BOOKS/app/current/node_modules` (a directory, not `->`).

Register `$BOOKS/app/current` as a Local App (see `local-app/README.md`) with this environment. The host replaces the whole environment on every update, so always give every variable:

| Variable | Value |
|---|---|
| `PACIOLI_NODE` | the path to Node 24.22.2 (or leave it unset when the host's `npm` runs Node 24.22.2) |
| `PACIOLI_DATA_DIR` | `$BOOKS/company` |
| `RTX_PORT`, `PORT`, `PACIOLI_PORT` | a free port, not the test company's. Set all three: the host may set `PORT` itself. |
| `PACIOLI_COUNTRY` | `Vietnam` |
| `PACIOLI_CURRENCY` | `VND` |
| `PACIOLI_COMPANY_NAME` | the company's name |
| `PACIOLI_FISCAL_YEAR_START` / `_END` | the first fiscal year you will book, e.g. `2026-01-01` / `2026-12-31` |
| `PACIOLI_BANK_NAME` | the main bank |

Start it and check `GET http://127.0.0.1:<port>/api/health`: `status: ok`, the country and the currency. If the app exits at once, read its log. With a port already in use, the app exits before it creates the company file (it may already have created `approver.token`), so fix the port and start again.

The first start creates the company file with the Vietnam pack and `approver.token` (mode 0600). **The approver token belongs to the Human who approves.** The agent uses the agent tools only and never reads the token.

### Chart, exchange accounts and opening balances

Take the accountant's trial balance (Bảng cân đối số phát sinh, CĐSPS layout) for the year before the first year you book.

1. `import_chart_from_trial_balance` with `dryRun: true`. Check `unplaced` and `blocked`. Then run it without `dryRun`. Pass `currencies: [{ code, currency }]` for every foreign-currency bank or cash account, so it is created in its currency.
2. Exchange differences post to 515 and 635 by default. If the company keeps them on sub-accounts, set those with `update_accounting_settings { exchangeGainAccount, exchangeLossAccount }`. No other tool changes them.
3. `import_opening_balances` from the closing columns, dated the first day of the year. Each balance is rounded to whole đồng, half away from zero, and the remainder goes on the line with the largest rounding. Every changed line is listed: keep that list with the batch. Every non-zero line on a foreign-currency account needs its foreign balance in `foreignBalances: [{ code, currency, foreign }]`. Take it from the bank statement on that date. Without it the line is refused.
4. `request_batch_approval` with the opening entry. Give the batch id to the Human (section 3).
5. After the Human approves: `submit_batch`. Then `compare_old_trial_balance` with the same file and the opening date: it compares every account with the accountant's closing balances, and keeps the result with the file. The Human sees it under the Trial balance. It corrects nothing, and what it doesn't show is in `notProven`.

A foreign-currency account whose foreign amount you don't know (foreign cash, for example) can only be booked in đồng. It is then not revalued. Ask the company's accountant, and note it with the batch.

## 2. Monthly cycle

Work through the month in date order. Foreign-currency lines dated before the account's latest line are refused (`FOREIGN_LINE_BACKDATED`), so book each foreign account's entries in date order. The refusal says which later entries to cancel first, or that the accountant has to be asked.

1. **Collect** the month's documents into `$BOOKS/source/<year>/`:
   - issued e-invoices as XML, exported from the e-invoice software (read and export only: never issue, edit or cancel there);
   - the purchase invoice list (Bảng kê mua vào, or the tax portal's list);
   - bank statements for every account: VND, USD and EUR;
   - payroll and the insurance (BHXH/BHYT/BHTN) statements;
   - anything else the accountant books: allocations, depreciation, owner funding.
2. **Convert** what the tools can't read:
   - Vietcombank's `.xls` (Excel 97–2003), `.xlsx` and CSV statements are read as exported (`layout: "vcb"`);
   - convert other `.xlsx` files (payroll, purchase lists) to CSV with `yarn xlsx:csv`.
3. **Import sales.** `import_sales_invoices` with `layout: "einvoice-xml"`. Only the invoices the company issued: a supplier's is refused. The company's tax code has to be saved in Pacioli first (`update_accounting_settings` with `taxCode`). Pass the revenue account, the leaf account when the revenue account has sub-accounts. The VAT printed on each invoice is kept per rate. A refused invoice is listed with the reason: fix the cause, never the figures.
4. **Import purchases.** `import_purchase_invoices` with `layout: "vat-list"` and an expense account per supplier (`accounts: [{ taxId, account }]`). A USD or EUR row on a list that states its amounts in VND is booked at the list's VND amounts and reported in `convertedOnList`. Check those rows against the invoices.
5. **Bank.**
   - VND accounts: `import_bank_statement` with `layout: "vcb"` (Vietcombank) or a `mapping`, then `suggest_matches` and `reconcile_bank_line`. Unmatched lines become draft payments or journal entries with `create_draft_from_bank_line`.
   - USD and EUR accounts: the same tools. Lines are kept in the account's currency and matched on the foreign amount. `create_draft_from_bank_line` needs the rate printed on the bank advice (`exchangeRate`); Pacioli never picks one. Exchange differences go to 515/635 automatically (`agent-tools/JOURNAL_RECIPES.md`). A journal entry booked earlier is matched to its line, not booked again. Always give `exchangeRate` on a foreign outflow.
   - Two lines with the same date and amount (two monthly fees, say) are told apart by their full description: read it from `GET /api/view/bank/lines`.
   - Every line should end the month reconciled, and the foreign balance should equal the statement's closing balance.
6. **Journal entries** for payroll, insurance, PIT, prepaid allocation (242), depreciation (214), owner funding and fees, following `agent-tools/JOURNAL_RECIPES.md` and the accountant's own patterns. A line on 131 or 331 names its `party`.
7. **Settlements and clean-up.**
   - An invoice paid by an amount already on the party's account (an advance, or several receipts) is settled with `create_draft_settlement`. It moves no money and nets to zero on 131 or 331. It is refused when the amount on account doesn't cover the invoices (`INSUFFICIENT_ON_ACCOUNT`), and checked again when it posts.
   - A draft that should never post is removed with `discard_draft`, which also releases a bank line drafted to it. A rejected batch's drafts don't go away by themselves.
8. **One batch per month** (or per kind of document if that is easier to review): `request_batch_approval` with every draft. Put the month and what it holds in the reason.
9. **The Human approves** (section 3), then **`submit_batch`**.
10. **Compare** (section 4) and write down every difference.

**Year end:** `create_draft_revaluation` with the closing rates the company uses (Pacioli never picks a rate), approve it, submit. If anything moved on the account after the draft was made, the submit is refused with `REVALUATION_STALE`: draft it again.

## 3. Approvals

The Human approves on the approver surface, never the agent. The usual place is the approval UI, served by the app at `http://127.0.0.1:<port>/`: sign in with the approver token, open the batch, read its summary and documents, then Approve or Reject with a reason. The decision is signed and shown with the batch.

A Delegate deciding for the Human chooses "Delegate" and gives its id and on whose authority it decides. It is recorded as `kind: delegate`, never as the Human. The approved batch is then posted by the agent with `submit_batch`.

The same decisions from a terminal, with the approver token file:

```sh
cd $BOOKS/app/current
export PACIOLI_URL=http://127.0.0.1:<port>
export PACIOLI_APPROVER_TOKEN_FILE=$BOOKS/company/approver.token
node agent-tools/approvals-cli.mjs list
node agent-tools/approvals-cli.mjs show APB-0001 --items
node agent-tools/approvals-cli.mjs approve APB-0001 --kind human --reason "<why>"
node agent-tools/approvals-cli.mjs reject  APB-0001 --reason "<why>"
```

Before approving, look at the summary: the number of documents, the date range, the totals per account, and the list of roundings or converted rows the agent attached. A batch approves the exact content it was requested with. A draft changed afterwards no longer matches its hash and is refused at submit; the agent requests a new batch. See `agent-tools/APPROVALS.md`.

## 4. Comparison

Compare Pacioli with the accountant's figures, not with what the agent expected:

- **Trial balance.** `get_trial_balance_tt133` for the period gives the Bảng cân đối số phát sinh: opening, period and closing, Dr and Cr, rolled up to parents. With `format: "csv"` it uses the accountant's column layout, so it compares line by line. Allowed differences: the opening roundings, each listed when it was imported. The approval UI shows the same trial balance read-only.
- **All accounts at once.** `compare_old_trial_balance` with the accountant's trial balance of the month, `fromDate` and `toDate`: opening, debit, credit and closing of every account, kept with the file. Documents that are still drafts are named, since they aren't in the figures. If the accountant closes to 911 every month, the result says so: compare the whole year once it is closed. When it doesn't match, give the month's journal too (`journal`, `journalFileName`), the same file that `import_journal` took: `causes` then names each voucher that isn't posted, or is posted on another day, account or amount, and each entry that the journal doesn't have. `rest` is what the accountant's journal and trial balance differ by themselves: ask the accountant.
- **VAT.** `get_vat_invoice_list` (sales or purchases, per period, `format: "csv"` for the Bảng kê layout) lists every invoice with its category and VAT. Compare its totals with the filed VAT return (01/GTGT): sales, output VAT, purchases, input VAT, VAT carried forward. Keep the return's figures in `$BOOKS/expected.json`.
- **Foreign balances.** Each USD or EUR account's foreign balance against the bank statement's closing balance on the same date.
- **Bank.** `get_bank_reconciliation` for every VND account.

For a check of the whole company, see `scripts/rta/check.ts`:

```sh
yarn rta:check --dir $BOOKS --db <a copy of the company file> \
  --sales-account <leaf revenue account> --bank VND=<main VND bank account> --blank-rate KCT --only 23
```

- Run it on a `sqlite3 .backup` copy, never the live file, under Node 24.22.2.
- Invariant 23 checks:
  - every bank account's balance at each month end against its statement;
  - each quarter's VAT against `expected.json`;
  - that the trial balance balances;
  - that re-importing every source creates nothing.
- Give `--bank` when the chart has more than one VND bank or cash-equivalent account.
- Give `--sales-account` when the revenue account has sub-accounts.
- Give `--seller-tax-id`, the company's tax code, or write it into `expected.json` as `sellerTaxId`. Take it from the tax registration, not from the XML files.
- `--blank-rate` sets the category of purchase rows with no rate and no VAT.
- Give `--only 23`: with `--db` the default set also runs 15–18, and 15 compares the opening against a fresh rebuild, so it fails on a copy (17 is then skipped). Without `--only`, the run exits 1 on books that pass.
- Its output contains the company's figures, so print it to the terminal only.

Each difference is one of:
- a booking error by the agent: correct it with a new draft and a new batch;
- a Pacioli bug: report it without the company's figures (describe it with synthetic numbers);
- an accounting question for the company's accountant: write it down with the voucher, and book as the accountant does until they answer.

## 5. Backups and restarts

- Opening the company file takes a backup with a unique name in `$BOOKS/company/backups/`, and never overwrites one. The attached source files (`$BOOKS/company/sources/`) are kept with the backups in `backups/sources/`, each copied once. Back up the whole `$BOOKS/company/` directory (company file, approver token, `sources/` and `backups/`) as well.
- **Restoring a backup:** stop Pacioli, put the backup in place as the company file, and start it again. Then go through "You put something back from a backup" in the [known limits](known-limits.md#everybody-approvals-sign-ins-passkeys-copies-and-the-company-file): sign-ins that you ended and older approvals work again. On opening, a file a document names that is missing from `sources/` is put back from `backups/sources/`, when the copy there matches its hash; a file that is there is never replaced. `list_sources` marks a file still missing `missing: true`, and `get_period_close_check` lists it (`missingSourceFiles`), with any file no backup keeps yet (`sourceFilesNotKept`).
- No restart is needed after the company is created: its first session already uses the Vietnam schema.
- To move to a new Pacioli version:
  - run `check-build.mjs` on the new ref;
  - back up the company file (`sqlite3 <file> ".backup <backup>"`, then `pragma integrity_check`);
  - build it into `$BOOKS/app` with `--ref <new sha>` (only the `current` symlink moves);
  - restart the app.
  Then confirm that `current/node_modules` is a directory and that the running process loads `better_sqlite3.node` from it (`lsof -p <pid>`).
- An approval UI tab opened before a rebuild offers to reload when it notices the new build. Reload before judging new screens.

## 6. Not covered

- Issuing e-invoices, and any write to the official accounting software or a government portal.
- Multi-currency invoices: foreign purchases on a VND list are booked at the list's VND amounts.
- Allocating one bank line to several documents: book it as one journal entry on the party, then settle the invoices with `create_draft_settlement` when the amount on account covers them.
- Payroll, fixed-asset and e-filing modules: payroll, insurance, PIT and depreciation are journal entries (`agent-tools/JOURNAL_RECIPES.md`).
