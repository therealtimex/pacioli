<div align="center" markdown="1">

<h1>Pacioli</h1>

**Open-source accounting that an AI agent can run**

![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)
![Status: preview](https://img.shields.io/badge/status-preview%20v0.4.101-orange)

</div>

> **Forked from [Frappe Books](https://github.com/frappe/books) (AGPL-3.0), © Frappe Technologies Pvt. Ltd.**
> Pacioli builds on Frappe Books v0.37.0. Its double-entry core, schemas, models, reports and regional packs are Frappe's work. See [`NOTICE`](NOTICE) and [`LICENSE`](LICENSE).

## What Pacioli is

Pacioli is open-source double-entry accounting for small and medium businesses, built for AI agents to operate. An agent does the day-to-day bookkeeping, such as drafting invoices, recording payments and reconciling, through a small, explicit tool API. A human, or a policy acting for them, approves anything that posts to the ledger. Every write is a draft until it is submitted, repeating a call with the same idempotency key changes nothing, and each change records who made it and why. Pacioli is designed to run locally as a [RealTimeX](https://realtimex.ai) Local App, and your books stay in a SQLite file on your own machine.

## Where Pacioli stops

Pacioli keeps the books of a business. That business can be a company or another organization, or a person or household with a business: a sole proprietor, a freelancer, a Vietnamese household business (hộ kinh doanh) or a landlord who keeps books for their rentals.

- **What it prepares:** your business's figures for your tax return. Examples are the profit or loss for Schedule C in the United States, a household business's books and revenue in Vietnam, and the business figures for a Vietnamese household's PIT settlement (02/CNKD-TNCN-QTT, preview).
- **What it doesn't prepare:** your personal tax return itself. That includes wages from a job, dependants, personal deductions and allowances, investments, and Vietnam's yearly personal income tax finalisation for wages and salaries. Your tax preparer or accountant does these, using the business figures from Pacioli.
- **It never files.** Pacioli sends nothing to a tax authority or a government portal. Every tax figure it gives is a preview until your accountant or tax preparer has checked it.

### Pacioli dừng ở đâu

Pacioli giữ sổ sách cho hoạt động kinh doanh. Đó có thể là một công ty hay tổ chức, hoặc một cá nhân hay hộ gia đình có kinh doanh: cá nhân kinh doanh, người làm tự do, hộ kinh doanh, hoặc người cho thuê nhà có ghi sổ cho việc cho thuê.

- **Pacioli chuẩn bị:** số liệu kinh doanh để bạn kê khai thuế. Ví dụ: lãi hoặc lỗ cho Schedule C ở Hoa Kỳ, sổ sách và doanh thu của hộ kinh doanh ở Việt Nam, và số liệu kinh doanh cho tờ khai quyết toán thuế TNCN của hộ kinh doanh (02/CNKD-TNCN-QTT, bản xem trước).
- **Pacioli không chuẩn bị:** tờ khai thuế cá nhân của bạn. Gồm tiền lương, tiền công từ nơi làm việc, người phụ thuộc, các khoản giảm trừ cá nhân, thu nhập từ đầu tư, và quyết toán thuế thu nhập cá nhân hằng năm từ tiền lương, tiền công. Kế toán hoặc người làm thuế của bạn làm những việc này, dựa trên số liệu kinh doanh từ Pacioli.
- **Pacioli không bao giờ nộp tờ khai.** Pacioli không gửi gì đến cơ quan thuế hay cổng thông tin của nhà nước. Mọi số liệu thuế Pacioli đưa ra chỉ là bản xem trước, cho đến khi kế toán hoặc người làm thuế của bạn kiểm tra.

## Status

**Preview, v0.4.101.** Not ready for official books yet: run it beside them (`docs/runbook-parallel-books.md`). [`CHANGELOG.md`](CHANGELOG.md) lists what is in this release and its known limits. To try it, follow [`docs/getting-started.md`](docs/getting-started.md) (about ten minutes). What works today:

- The Frappe Books accounting core runs headless, as a local Node server with no Electron.
- Agents use a tool API (`/api/agent-tools/*`) for sales and purchase invoices, credit notes, payments, cancellations, outstanding lists, the trial balance, and bank statement import and reconciliation.
- No invoice, payment, journal entry or stock transfer is submitted or cancelled without an approval that the agent cannot grant itself. The check sits in the core, immediately before a posting document is written, so it also covers direct `doc.submit()` calls. If no approval gate is registered, posting is refused. Two exceptions, both outside the UI and the agent tools: the one-time repair of return entries when an old company file is opened (after a backup, with an audit record), and ledger rows written directly as `AccountingLedgerEntry` documents by in-process code (see the risks in `docs/spike-03-report.md`).
- Credit notes post in the correct direction. Opening a company file made before this fix repairs its return entries, after a backup and with an audit record.
- Sales and purchase invoices in the company currency are rounded to the currency's minor unit (ISO 4217).
- Pacioli runs as a RealTimeX Local App.
- A Vietnam pack (TT133): chart of accounts, sub-accounts, VAT at every Vietnamese rate posted as printed on the e-invoice, and the Bảng cân đối số phát sinh and VAT invoice-list reports (`docs/vietnam-pack.md`).
- Charts of accounts for 13 countries and a standard chart for the rest. India and the United States have tax reports too. `docs/adding-a-country.md` describes how to add a country's chart, statements and tax returns.
- USD and EUR bank accounts: journal lines carry the foreign amount and rate, exchange differences go to 515/635, and the year-end revaluation goes through 4131. The ledger stays in the company currency.
- Ledger rows can no longer be written directly, outside a gated posting or a named, audited migration. Audit records are insert-only, and backups never overwrite one another.
- Agents import a chart and opening balances from a trial balance, a general journal, e-invoice XML, a purchase invoice list and Vietcombank statements. Every import is idempotent, and one approval can cover a whole batch.
- Pacioli can keep a real company's books in parallel with its official books (`docs/runbook-parallel-books.md`).
- An approval UI at `/`: the Human signs in with the approver token, reads what each document or batch will post, and approves or rejects it, as the Human or as a Delegate. Read-only pages show the trial balance, ledgers, documents, VAT lists, bank accounts and agent activity.
- Foreign-currency statements are imported and reconciled in the account's currency, and Vietcombank `.xls` files are read as exported.
- Invoices can be settled from an amount already on the party's account (an advance), and payments and settlements are re-checked against the live outstanding when they post.

Since v0.1.0, parity with Frappe Books without its desktop app, and more (each in [`CHANGELOG.md`](CHANGELOG.md)):

- **Running a company (v0.2):** profit and loss, balance sheet, general ledger, cash flow and changes in equity; Vietnam's B01a-DNN and B02-DNN from one statutory-forms engine; invoices in a foreign currency; PDF prints; the chart of accounts, tax templates, number series, addresses and contacts through tools; drafts started from the UI and self-approved with a record.
- **Selling and buying (v0.3):** quotes, leads, price lists, pricing rules and coupons, loyalty programs, units of measure.
- **Inventory and point of sale (v0.4):** stock locations, movements and reports under one valuation rule; receipts and shipments, linked to invoices both ways; batches and serial numbers; a till with sessions, closed into one batch for the approver.
- **Also from Frappe Books:** CSV import for any document type, more interface languages, a setup page, dashboard charts, India's GST reports.
- **Beyond Frappe Books:** period close and year-end closing, source documents attached to drafts, fixed assets and depreciation, prepaid and deferred schedules, payroll runs and Vietnam's payroll, recurring documents, sales and purchase orders, cost centres and projects, budgets against actuals, expense claims, customer statements and payment terms, several companies in one installation, cashier sign-ins and till returns by line; also US sales tax by jurisdiction and 1099 totals, and India's exports.

Known limits (no e-filing or e-invoice issuing, one bank line per document, credit-note scope, previews awaiting local review) are listed in [`CHANGELOG.md`](CHANGELOG.md#known-limits).

## Under the hood

- **Accounting core** (from Frappe Books): `schemas/` (record types), `fyo/` (the framework), `models/` (business rules and ledger posting), `backend/` (the database layer and patches), `reports/` (general ledger, trial balance, P&L, balance sheet), `regional/` (country packs) and `setup/` (creating and opening a company file).
- **Server** (`server/`): the local Node HTTP server that owns the open company file.
- **Agent tools** (`agent-tools/`): the tool API agents call, the approvals and the imports.
- **Approval UI** (`ui/`): Vue 3, built with Vite into static files the server serves at `/`.
- **Local App** (`local-app/`): the RealTimeX Local App launcher and build.
- **SQLite** via `better-sqlite3` and `knex`: one `.books.db` file per company.
- **Money** handled with [`pesa`](https://github.com/frappe/pesa) (no floating-point arithmetic).

Pacioli is a RealTimeX Local App and nothing else. Frappe Books' Electron desktop app (`main.ts`, `main/`, `src/`) has been removed. Company files made with Frappe Books v0.37.0 still open: the schemas and models are unchanged.

## Development setup

New to Pacioli? [`docs/getting-started.md`](docs/getting-started.md) walks from a clone to a running server, the approval UI and an agent posting an approved batch.

You need Node.js and [yarn](https://classic.yarnpkg.com/lang/en/docs/install/) (classic).

```bash
git clone https://github.com/therealtimex/pacioli.git
cd pacioli
yarn
yarn test
```

Start the server (Node 24.22.2, the RealTimeX host's and the only one Pacioli supports):

```bash
PACIOLI_DB=/tmp/acme.books.db PACIOLI_COMPANY_NAME="Acme" yarn server
curl -s http://127.0.0.1:7430/health
```

If `PACIOLI_DB` does not exist, a new company is created there; otherwise it is opened. The server only listens on `127.0.0.1`. See [`server/README.md`](server/README.md) for all settings.

Agent tools are served under `/api/agent-tools/<tool>` (see [`agent-tools/README.md`](agent-tools/README.md)). An agent that reaches Pacioli through a web address or a web server needs its own key (Connect your agent). Agents on the same computer work as before. Postings need an approval, which the Human gives in one of two ways, both with the approver token described in [`agent-tools/APPROVALS.md`](agent-tools/APPROVALS.md):

- **In the browser:** build the approval UI once with `yarn ui:build`, then open `http://127.0.0.1:7430/`. Sign in with the approver token, read what each batch or document will post, and approve or reject it with a reason.
- **On the command line:** `yarn approvals list|show|approve|reject`.

 `yarn agent:scenario --month 2026-10` runs a sample month of bookkeeping over HTTP, and `node tests/invariants/run-month.mjs` checks that the books stay right.

To run Pacioli as a RealTimeX Local App, see [`local-app/README.md`](local-app/README.md).

## Contributing

Report bugs and propose ideas in [GitHub Issues](https://github.com/therealtimex/pacioli/issues). Please don't take Pacioli issues to the Frappe Books tracker. That repository is archived, and Frappe is not responsible for this fork.

## Credits

Pacioli is named after Luca Pacioli, who described double-entry bookkeeping in 1494.

It is built on [Frappe Books](https://github.com/frappe/books) by Frappe Technologies Pvt. Ltd. and its contributors. We thank them, and the translators who contributed to Frappe Books:

| Language              | Contributors                                                                                                                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arabic                | [taha2002](https://github.com/taha2002), [Faridget](https://github.com/faridget), [Osama Muhammed](https://github.com/osama1998H)                                                                                                                 |
| Albanian              | [xoniks](https://github.com/xoniks)                                                                                                                                                                                                               |
| Catalan               | Dídac E. Jiménez                                                                                                                                                                                                                                  |
| Chinese - Simplified  | [wcxu21](https://github.com/wcxu21), [wolone](https://github.com/wolone), [Ji Qu](https://github.com/winkidney)                                                                                                                                   |
| Chinese - Traditional | [Ethan Deng](https://github.com/ethandengs)                                                                                                                                                                                                       |
| Danish                | [Tummas Joensen](https://github.com/slang123)                                                                                                                                                                                                     |
| Dutch                 | [RijckAlex](https://github.com/RijckAlex), [Stan M](https://github.com/stxm)                                                                                                                                                                      |
| French                | [DeepL](https://www.deepl.com/), [mael-chouteau](https://github.com/mael-chouteau), [joandreux](https://github.com/joandreux)                                                                                                                     |
| German                | [DeepL](https://www.deepl.com/), [barredterra](https://github.com/barredterra), [promexio](https://github.com/promexio), [C2H6-383](https://github.com/C2H6-383), [0xflotus](https://github.com/0xflotus), [Tim](https://github.com/Rocket-Quack) |
| Gujarati              | [dhruvilxcode](https://github.com/dhruvilxcode), [4silvertooth](https://github.com/4silvertooth)                                                                                                                                                  |
| Hindi                 | [bnsinghgit](https://github.com/bnsinghgit)                                                                                                                                                                                                       |
| Indonesian            | [Aji Prakoso](https://github.com/jipraks)                                                                                                                                                                                                         |
| Korean                | [Isaac-Kwon](https://github.com/Isaac-Kwon)                                                                                                                                                                                                       |
| Portuguese            | [DeepL](https://www.deepl.com/), [Valdir Amaral](https://github.com/valdir-amaral)                                                                                                                                                                |
| Spanish               | [talmax1124](https://github.com/talmax1124), [delbertf](https://github.com/delbertf), [Ignacio Chemes](https://github.com/ignaciochemes)                                                                                                          |
| Swedish               | [papplo](https://github.com/papplo), [Crims-on](https://github.com/Crims-on)                                                                                                                                                                      |
| Turkish               | Eyuq, [XTechnology-TR](https://github.com/XTechnology-TR)                                                                                                                                                                                         |

## License

[GNU Affero General Public License v3.0](LICENSE), the same licence as Frappe Books. If you run a modified Pacioli as a network service, the AGPL requires you to offer your users its source code.

**Fonts are not AGPL.** The Noto Sans fonts in [`agent-tools/print/fonts/`](agent-tools/print/fonts/), which printed PDFs embed, are licensed under the [SIL Open Font License 1.1](agent-tools/print/fonts/OFL.txt), © The Noto Project Authors. They are bundled unmodified and keep their own names and licence.
