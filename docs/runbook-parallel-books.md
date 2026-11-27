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

```sh
# from any checkout; node_modules may be built for any Node
node local-app/build.mjs --ref <milestone sha> --out $BOOKS/app
```

The app gets a `node_modules` of its own, and the build refuses otherwise. A symlinked `node_modules` is cloned from the directory it points to. Before Spike 06, the build copied the link and rebuilt the linked checkout's `better-sqlite3`. Check with `ls -ld $BOOKS/app/current/node_modules` (a directory, not `->`).

Register `$BOOKS/app/current` as a Local App (see `local-app/README.md`) with this environment. The host replaces the whole environment on every update, so always give every variable:

| Variable | Value |
|---|---|
| `PACIOLI_NODE` | the path to Node 22.16 |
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
5. After the Human approves: `submit_batch`. Check the trial balance on the opening date against the accountant's closing balances (section 4).

A foreign-currency account whose foreign amount you don't know (foreign cash, for example) can only be booked in đồng. It is then not revalued. Ask the company's accountant, and note it with the batch.

## 2. Monthly cycle

Work through the month in date order. Foreign-currency lines dated before the account's latest line are refused (`FOREIGN_LINE_BACKDATED`), so book each foreign account's entries in date order.

1. **Collect** the month's documents into `$BOOKS/source/<year>/`:
   - issued e-invoices as XML, exported from the e-invoice software (read and export only: never issue, edit or cancel there);
   - the purchase invoice list (Bảng kê mua vào, or the tax portal's list);
   - bank statements for every account: VND, USD and EUR;
   - payroll and the insurance (BHXH/BHYT/BHTN) statements;
   - anything else the accountant books: allocations, depreciation, owner funding.
2. **Convert** what the tools can't read:
   - a bank statement exported as `.xls` (Excel 97–2003) must be saved as `.xlsx` or CSV first;
   - convert `.xlsx` to CSV with `yarn xlsx:csv`.
3. **Import sales.** `import_sales_invoices` with `layout: "einvoice-xml"`. Pass the revenue account, the leaf account when the revenue account has sub-accounts. The VAT printed on each invoice is kept per rate. A refused invoice is listed with the reason: fix the cause, never the figures.
4. **Import purchases.** `import_purchase_invoices` with `layout: "vat-list"` and an expense account per supplier (`accounts: [{ taxId, account }]`). A USD or EUR row on a list that states its amounts in VND is booked at the list's VND amounts and reported in `convertedOnList`. Check those rows against the invoices.
5. **Bank.**
   - VND accounts: `import_bank_statement` with `layout: "vcb"` (Vietcombank) or a `mapping`, then `suggest_matches` and `reconcile_bank_line`. Unmatched lines become draft payments or journal entries with `create_draft_from_bank_line`.
   - USD and EUR accounts: the statement is refused for import (`BANK_FOREIGN_CURRENCY_STATEMENT`), because bank lines are kept in VND. Read it with `dryRun: true` and draft a journal entry per movement, with the foreign amount and the rate printed on the bank advice (`agent-tools/JOURNAL_RECIPES.md`). Exchange differences go to 515/635 automatically.
6. **Journal entries** for payroll, insurance, PIT, prepaid allocation (242), depreciation (214), owner funding and fees, following `agent-tools/JOURNAL_RECIPES.md` and the accountant's own patterns. A line on 131 or 331 names its `party`.
7. **One batch per month** (or per kind of document if that is easier to review): `request_batch_approval` with every draft. Put the month and what it holds in the reason.
8. **The Human approves** (section 3), then **`submit_batch`**.
9. **Compare** (section 4) and write down every difference.

**Year end:** `create_draft_revaluation` with the closing rates the company uses (Pacioli never picks a rate), approve it, submit. If anything moved on the account after the draft was made, the submit is refused with `REVALUATION_STALE`: draft it again.

## 3. Approvals

The Human approves on the approver surface, never the agent. With the approver token file:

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

The Vietnamese reports (`getTrialBalanceTT133`, `getVatInvoiceList`, `docs/vietnam-pack.md`) are core functions only: no agent tool, route or UI exposes them yet. Until one does, compare with `get_trial_balance`:

- **Trial balance.** `get_trial_balance` for the period gives, per leaf account, the net opening balance, the period debits and credits, and the net closing balance. Compare it with the accountant's Bảng cân đối số phát sinh for the same period, account by account at leaf level. Parents are not rolled up. Allowed differences: the opening roundings, each listed when it was imported.
- **VAT.** `get_trial_balance` for the quarter gives the period movements on 33311 (output VAT) and 1331 (input VAT), and on the revenue and expense accounts the invoices post to. Compare them with the filed VAT return (01/GTGT): sales, output VAT, purchases, input VAT, VAT carried forward. Keep the return's figures in `$BOOKS/expected.json`. The per-invoice VAT lists (Bảng kê) cannot be produced over the API yet.
- **Foreign balances.** Each USD or EUR account's foreign balance against the bank statement's closing balance on the same date.
- **Bank.** `get_bank_reconciliation` for every VND account.

For a check that rebuilds the company from the source files in memory, see `scripts/rta/check.ts` (`yarn rta:check --dir $BOOKS`). Its output contains the company's figures, so print it to the terminal only.

Each difference is one of:
- a booking error by the agent: correct it with a new draft and a new batch;
- a Pacioli bug: report it without the company's figures (describe it with synthetic numbers);
- an accounting question for the company's accountant: write it down with the voucher, and book as the accountant does until they answer.

## 5. Backups and restarts

- Opening the company file takes a backup with a unique name in `$BOOKS/company/backups/`, and never overwrites one. Back up the whole `$BOOKS/company/` directory (company file and approver token) as well.
- No restart is needed after the company is created: its first session already uses the Vietnam schema.
- To move to a new Pacioli version, build it into `$BOOKS/app` with `--ref <new sha>` (only the `current` symlink moves), then restart the app.

## 6. Not covered

- Issuing e-invoices, and any write to the official accounting software or a government portal.
- Reconciling USD and EUR statements: drafted from the statement as journal entries for now.
- Reading `.xls` statements directly.
- The Bảng cân đối số phát sinh (TT133, rolled up to parents) and the VAT invoice lists as agent tools: they exist in the core only.
- Write-offs on receipts (known upstream issue, `docs/vietnam-pack.md`).
