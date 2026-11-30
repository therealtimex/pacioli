# Changelog

Pacioli's version is `pacioliVersion` in `package.json`. The internal `version`, 0.37.0, stays as Frappe Books left it, because it decides which patches a company file runs (see [`docs/versioning.md`](docs/versioning.md)).

## Unreleased

### Added
- **The till session core** ([#21](https://github.com/therealtimex/pacioli/issues/21); lead r11, rule B). A `TillSession` record (till, cashier, opening and closing counts by denomination, status open → closing requested → approved → posted, or rejected) and core functions: open (the count against the cash account's ledger balance, the difference stated; a group cash account and a second open session refused), session drafts (`tillSession` on sales invoices, payments and shipments; after the closing count a new draft belongs to the next session), discarding a same-session sale (recorded), expected cash per method, the closing count, and reads that count the session's pending drafts (stock available, a coupon's uses, loyalty redeemable). Denominations per till, or the company's, or a built-in set per currency. `POSSettings.cashAccount` is a non-group cash account for new companies.
  - **Closing and posting** (rule B): the closing entry (one journal entry draft: the over/short against `POSSettings.cashSurplusAccount` / `cashShortageAccount`, Vietnam 3381 / 1381, elsewhere one "Cash Over/Short" expense made at setup; optionally the cash taken out to a safe or bank), then one batch per session with every session draft in posting order and the till header (session, accounts, both counts) signed with the decision (batch-3). Its summary carries a till section computed from the batch alone (sales, returns, discounts, taxes, loyalty, per method, expected cash, the counts, the difference, over/short, cash out); the request is refused when a session document is missing or another is in it, or when the closing entry's over/short isn't closing − expected cash. Only a Human decides it (no Delegate); an agent's `submit_batch` can't post it. Split tender (cash + card for one sale) is accepted with partial payments off when the sale's payments together settle it; a sale paid short is refused at request, naming the shortfall and the setting. After posting, `tillSessionTie` compares the ledger with the approved section, row by row. A session with no documents, counted even and with no cash taken out, closes with nothing to approve and nothing posted (status `closed`, a `TillSessionClosed` audit record, the tie equal); with a difference or a cash-out its batch holds the closing entry alone. `TillSession.closingEntry` holds the journal entry's name (a Data field, not a Link: the entry links the session, and the two loading each other from an empty cache ran out of memory); a value that isn't the session's own journal entry is refused. No migration: no company has a till session yet. A test keeps new Link cycles between document schemas out (`schemas/tests/testLinkCycles.spec.ts`). At request, a draft return in the session's batch is applied to the invoice it returns as posting will apply it (the invoice's outstanding first, the rest refunded), in posting order, so a partly paid sale's return is refunded only what the sale doesn't still owe; before, its draft value (the return, up to what was paid) refused the right refund and passed one the posting then refused. A session payment's amount can be corrected after the count: the save-time partial-payment rule no longer applies to it (its batch request and posting judge it).
- **Cash tendered at the till** ([#21](https://github.com/therealtimex/pacioli/issues/21); lead r13 item 2). A till session's cash payment stores the cash the customer handed over (`Payment.cashTendered`, set by the one-sale route), and the change is computed from it (`cashChange`, not stored). Neither is in the posting content, so content hashes are unchanged, and neither posts: the payment posts its amount, the cash kept. Refused below the payment's amount, on a payment outside a till session, on a refund and on a method that isn't cash. A reprinted receipt can read it instead of being passed the amount again. **Migration:** the column is added when a company is opened; existing payments have none.
- **Goods received not yet invoiced, by receipt** (lead r9 item 4; [#18](https://github.com/therealtimex/pacioli/issues/18)). A read-only core read gives the open amount on "Stock Received But Not Billed" (Vietnam 3389) by receipt at a date, the receipts whose purchase invoice was at another price, and what isn't from a receipt; together they equal the account's balance.
- **Where each batch and serial number is** ([#20](https://github.com/therealtimex/pacioli/issues/20)). Core reads give a batch's quantity and value per location and a serial number's location, status and movements, as at a date, from the stock ledger.
- **Receipts and shipments from invoices, and the reverse** ([#19](https://github.com/therealtimex/pacioli/issues/19)). Core functions draft a receipt or a shipment for what a posted invoice hasn't transferred, or the invoice for a posted receipt or shipment, dated the source's day, at the source's rates. An invoice can't be drafted twice from one receipt. A chart now names its own inventory accounts. In Vietnam that's 1561, 632, and 3389 for goods received not yet invoiced; a company whose stock in hand was picked by row order is corrected on open while no stock has posted.
- **Stock in the books, one valuation rule** ([#18](https://github.com/therealtimex/pacioli/issues/18)). A material receipt posts Dr stock in hand / Cr the receipt adjustment account, and a material issue Dr the issue adjustment account / Cr stock in hand. A line may name its own account; the defaults are 3381 / 1381 in Vietnam and Stock Adjustment elsewhere (`InventorySettings.stockReceiptAdjustment`, `stockIssueAdjustment`). Transfers and manufacture post nothing. Every stock ledger entry stores its value, computed once by the company's method (`InventorySettings.valuationMethod`, FIFO or moving average, fixed once stock has posted) as at the document's calendar date, with that day's entries in posting order, and rounded to the minor unit. Postings, the stock ledger, the stock balance and the tie all read it, so stock in hand equals the stock's value exactly. Existing posted shipments stay as posted; for FIFO companies the cost of new postings changes only by the float noise and the date cut-off of Frappe Books' computation.
- **Stock documents go through approvals** ([#18](https://github.com/therealtimex/pacioli/issues/18)). Shipments, purchase receipts and stock movements are drafted, approved and posted like the other documents (`request_approval`, `submit_document`, `cancel_document`; the same hash, stale and self-approval rules). A stock movement's submit or cancel is now gated too, so the stock ledger changes only with an approval. Core reads for the stock ledger, the stock balance and the tie between the stock's value and the stock in hand accounts.
- **Bringing in existing assets and schedules.** A fixed asset with depreciation already booked (by hand, before it was registered) is registered as at a month end with its accumulated depreciation and remaining life, and a prepaid or deferred balance with its remaining amount and months; nothing is posted, the register and schedules tie to the ledger from that date (refused when the ledger doesn't hold it), and the next monthly draft continues from it.
- **Disposals in the cash flow** per IAS 7 / TT133 B03: the sale proceeds on their own investing line, the gain or loss taken out of operating, the depreciation line the charge alone.
- **Prepaid expenses and deferred revenue** ([#38](https://github.com/therealtimex/pacioli/issues/38)). A schedule linked to its source document spreads an amount over its months (rounding in the last month); a tool drafts each month's allocations for approval (a second run drafts nothing); the remaining balances tie to the prepaid or deferred account; the source cannot be cancelled while allocations are posted.
- **Fixed assets** ([#37](https://github.com/therealtimex/pacioli/issues/37)). An asset register (cost, in-service date, residual value, useful life, straight-line, its accounts), a tool that drafts each month's depreciation for all assets as one entry for approval (a second run drafts nothing), and disposal with the depreciation to the date and the gain or loss. The first month follows the region (by day in Vietnam, from the next month elsewhere). The register ties to the ledger, and the cash flow adds the depreciation back.
- **Statutory forms** ([#32](https://github.com/therealtimex/pacioli/issues/32), [#27](https://github.com/therealtimex/pacioli/issues/27)).
  - **The engine:** one engine renders a country's prescribed statements from data in the regional pack (`list_statutory_forms`, `get_statutory_form`, `/api/view/statutory-form`).
  - **Sources:** line figures come from the trial balance (by party where accounts split by sign) and from the statement tools, never from the ledger directly.
  - **Traceable:** every line shows the accounts it was built from, and a coverage report lists the accounts no line takes.
  - **The first forms:** Vietnam's B01a-DNN and B02-DNN under TT133, as previews until a local accountant reviews them.
  - Guide: [`docs/statutory-forms.md`](docs/statutory-forms.md).
- **`get_trial_balance`:** `byParty` (a row per account and party), `excludeClosingEntries`, and each row's `accountNumber`.
- **Financial statements for agents and the approval UI** ([#2](https://github.com/therealtimex/pacioli/issues/2), [#3](https://github.com/therealtimex/pacioli/issues/3), [#4](https://github.com/therealtimex/pacioli/issues/4)). `get_profit_and_loss` (a date range in monthly, quarterly or yearly periods), `get_balance_sheet` (as at a date, with the profit not yet closed carried into equity) and `get_general_ledger` (across accounts, filtered by account or group, party and document, paged, with opening and closing balances). Each has a read-only view: `/api/view/profit-and-loss`, `/api/view/balance-sheet` and `/api/view/general-ledger`. JSON or CSV. The P&L and the balance sheet take a comparative column: the previous period or the same period a year earlier, and the previous period's end, the same date a year earlier or a given date.

- **Period close and year end** ([#35](https://github.com/therealtimex/pacioli/issues/35)).
  - **The period lock:** nothing dated on or before the lock date posts, is cancelled or is approved. Only an approver sets the lock; reopening is its own action, with a reason; every change is in the audit log.
  - **`get_period_close_check`** (and `/api/view/period-close`): what is still open in a period.
  - **`create_draft_closing_entries`:** the year-end closing entries from the regional pack (TT133: to 911, then 4212; other charts: to retained earnings), for approval. The P&L leaves posted closing entries out: the same ones the cash flow and equity statements recognise, a close made by hand or into a sole proprietor's capital included ([#49](https://github.com/therealtimex/pacioli/issues/49)).
- **Invoice line descriptions** are in the approved content, so an approver sees what each line of an e-invoice is. Approvals recorded before still post.
- **A batch of foreign-currency entries** on one account is computed in posting order, so a month's statement is approved once and posts once.
- **Cash flow statement and statement of changes in equity** ([#28](https://github.com/therealtimex/pacioli/issues/28), [#29](https://github.com/therealtimex/pacioli/issues/29)). `get_cash_flow_statement` (indirect method: operating from net profit with non-cash adjustments and working capital, investing, financing, and the effect of exchange rate changes on foreign-currency cash; closing cash equals the balance sheet's cash and bank) and `get_changes_in_equity` (a column per equity component and the profit not yet closed; opening, profit, contributions, draws and dividends, other movements, profit closed, closing; each column ties to the balance sheet, before and after a year-end closing entry). Views `/api/view/cash-flow` and `/api/view/changes-in-equity`, JSON or CSV, with a comparative period. Which accounts are cash and where each other account falls is data, from the chart and the account type, shown with each report and overridable per company with `set_statement_classification`.

- **Invoices in a foreign currency** ([#5](https://github.com/therealtimex/pacioli/issues/5)). A party's `currency` makes its sales and purchase invoices foreign-currency invoices: the caller gives the rate (`exchangeRate`, never looked up), amounts are rounded in the invoice's currency, and each ledger row is round(amount × rate) in the company currency. Payment is a journal entry at the payment's rate that settles the invoice at its book value and books the exchange gain or loss; after the last part the invoice and the party owe nothing in either currency. Credit notes at the invoice's rate. A settlement can be cancelled, which restores what the invoice owes in both currencies. At the year end, `create_draft_revaluation { invoices: true }` revalues open foreign invoices at the closing rate for their side (receivable or payable), so a later payment books only the difference since then. The rate and currency are part of what an approval signs.

### Security
- **A single approval signs what it posts** (lead r13 item 1). Since #21 a batch item has stored what its document posts and refused a difference at posting; a single approval now does the same. `request_approval` stores the draft's posting (debit and credit per account and party, at the minor unit) on the `AgentApproval` (a new `posting` column), and the decision signs it with the rest (signature payload v4 for an agent's request, v5 for one drafted in the approval UI). Approving is refused when the draft no longer posts what was requested, and so is posting (`APPROVAL_STALE`, naming the first differing account, approved vs now: the batches' message). This catches what the content hash doesn't hold, such as a write-off or round-off account changed after the approval. A new request takes a fresh preview and posts. `get_approval` shows `posting` and `postsDifferently`. The approval lists (`list_approvals`, the approver API's list) don't re-check each draft's posting (`postingChecked: false`); the detail, the decision and posting always do. An approved approval never used whose document has posted under another approval, been cancelled or been discarded shows `effectiveStatus: unused` (with `unused: { because, by, message }`), read-side only. A request that needs the write-off or round-off account while it isn't set is refused `VALIDATION_ERROR` with `field` (`writeOffAccount` / `roundOffAccount`) and the setting named, single or batch. **Approvals stored before** have no posting: their signature is v2 / v3 byte for byte, and they verify and post as before (pinned, including an agent request decided by a Delegate). A cancel approval stores no posting. **Migration:** the column is added when a company is opened; existing rows keep it empty.

### Fixed
- **A posting could go into a group account** (inherited from Frappe Books). Every posting document is refused at submit, before anything is written, naming the account and where the document took it from; it stays a draft. Entries already on a group still cancel, and a read-only list (`entriesOnGroupAccounts`) shows them; another (`groupAccountReferences`) lists settings and masters that name a group. A payment's default cash or bank account is never a group (Frappe Books took the first of the type, the group "Cash In Hand"). Posting content and hashes are unchanged.
- **Stock in hand that is a group was stuck once stock had posted** ([#18](https://github.com/therealtimex/pacioli/issues/18)). It may now be set to an account under the group, and the stock value tie reads the same before and after. A group setting is logged once per change of state instead of on every open, and `get_inventory_settings` shows it (`groupSettings`).
- **Stock lines** (inherited from Frappe Books): a stock quantity entered on a line in another unit is converted to that unit, or refused at save when it doesn't divide (it was copied: 7 units = 7 Box); the stock unit itself is accepted as the line's unit with no conversion row; a cancelled return no longer blocks cancelling its receipt or shipment.
- **A Netherlands company couldn't be set up, and five chart packs typed accounts against their root** ([#1](https://github.com/therealtimex/pacioli/issues/1); inherited from Frappe Books). Setup deleted an existing account with the bank account's name, and the Netherlands pack has a "Bank" group with accounts under it. Setup never deletes an account now; the bank account takes the next free name ("Bank 2"). The ae, gt, id, ni and nl packs are corrected for new companies, and France, the Netherlands, Nicaragua and the U.A.E. name their stock in hand and cost of goods sold (Canada's are left for the company to set); France's stock adjustment accounts are 6037 (goods), not 6031 (raw materials). Account names a pack wrote with leading or trailing whitespace (ca, hu, id, mx, ae, fr) are trimmed, so the tools can name them. Every shipped pack is set up in the tests. Existing companies are unchanged.
- **Stock in hand stayed on a row-order pick when an imported Vietnam chart holds 1561 as a group** ([#18](https://github.com/therealtimex/pacioli/issues/18)). The chart's goods account was used only when it was a leaf, so with 1561 a group (1561-01…) a stock in hand of 1562 or 1567 stayed, silently. Now its one Stock leaf is used (632's one Cost of Goods Sold leaf likewise), under the same conditions (an empty setting, or a row-order pick with no stock posted), and logged; with none or several the setting is left and the open logs why. A setting that is itself the group (1561 made a group after it was set, so stock posted into the group account) is moved to its one Stock account while no stock has posted, and otherwise logged on every open; cost of goods sold likewise, at any time. This runs for every company, whatever its chart.
- **A stock line in an item's second unit was saved, and posted, with the first unit's conversion** ([#17](https://github.com/therealtimex/pacioli/issues/17), [#18](https://github.com/therealtimex/pacioli/issues/18); inherited from Frappe Books). Receipt, shipment and stock movement lines took the item's first conversion row whatever their unit, so with Pack (5) listed before Box (10) a receipt of 2 Box posted 10 units, not 20; and a change of unit alone (1 Box over the default quantity of 1) left the quantity as it was. They now take the row for the line's unit, as invoice lines do, and the quantity follows the unit. A unit the item has no conversion for is refused, naming the unit and the item, with no fall back to the first row or to 1. `stockLinesWithWrongFactor` lists posted lines whose stored factor is not their unit's row (read-only; a correction is a new document through approval).
- **A coupon-only pricing rule applied with no code, and a valid code was refused next to another rule** ([#15](https://github.com/therealtimex/pacioli/issues/15); inherited from Frappe Books). A line's rule is now decided once, for the invoice's rule and the line's rate and discount alike. The candidates are the enabled rules covering the item whose conditions hold, with a coupon-only rule counting only when one of its own codes is on the invoice; the highest priority wins, and a tie at the top applies none. Both judge a rule's quantity and amount limits on one basis: the item's quantity on the invoice at its rate before any rule (the invoice's rule used the item master's rate times the line's quantity, the line's the line's amount after the rule's own rate, so a coupon-only rule whose own rate took the line under its minimum lost its code and stayed the invoice's rule). A line whose rule is replaced or dropped no longer keeps the previous rule's discount, an amount off or a percentage. A code dropped at save (its own limits no longer met) takes its rule with it; the rule was kept with no code. The agent tools' pricing check judges a rule's limits on the core's basis too. `couponRulesWithoutCode` lists posted invoices affected before the fix (read-only).
- **A back-dated loyalty redemption can't spend points a later-dated redemption already used** ([#16](https://github.com/therealtimex/pacioli/issues/16)). Redemptions are checked by replaying every posted one in date order; the redemption is refused on save and at submit, naming the later redemption. `loyaltyRedemptionShortfalls` lists books posted before this rule that can't be covered (read-only). A redeeming invoice no longer counts the points it would earn, since it earns none.
- **Frappe Books' Profit and Loss, Balance Sheet and General Ledger reports.**
  - Profit and Loss showed nothing for a period with income and no expense.
  - The Balance Sheet summed only each column's last months instead of the balance to date, and left the profit out of equity, so it did not balance.
  - The General Ledger left out the rows of its last day, and showed nothing under a group account.
  - Rows posted on a group account could drop out of its totals.

- **A back-dated purchase return can no longer leave stock negative** ([#18](https://github.com/therealtimex/pacioli/issues/18); lead r11): it gets an issue's check, at its date and every later one, naming the item, the date and the later entry it would leave short. Upstream checked only the "from" location, which a purchase return doesn't have.

### Removed
- **The Electron desktop app.** Pacioli is a RealTimeX Local App and nothing else: the Node server, the approval UI, the agent tools and the Local App build. The renderer (`src/`), the main process (`main/`, `main.ts`), electron-builder, the desktop scheduler (`jobs/`), the desktop's translations and print templates, and their dependencies are gone. Company files open as before: the schemas and models are unchanged.
- **ERPNext sync.** It ran only in the desktop app. Submitting a document no longer adds it to the ERPNext sync queue, which nothing in Pacioli read. The ERPNext settings and any stored values stay in the file.
- **Report export actions** (CSV and JSON through the desktop's save dialog). This resolves the v0.1.0 notes that report exports and the legacy Electron app still reported the internal version 0.37.0.

### Changed
- **A batch approval's summary is exact** ([#21](https://github.com/therealtimex/pacioli/issues/21); lead r11 item 7). Each item stores what its document posts, projected in the batch's posting order and signed with the batch; the summary reads it, so documents with discounts, loyalty, write-offs, payment taxes or foreign lines are itemised, not listed as `partial`. A document that would post differently than its stored preview is refused at posting, naming the account. Batches requested before keep their summary and post as before.
- **A purchase return reverses its receipt at the receipt's rate** ([#18](https://github.com/therealtimex/pacioli/issues/18); lead r10). It goes out of that receipt's lot (FIFO) or recomputes the average from what's left (moving average). Under FIFO it is refused when the receipt's lot has fewer units left than are returned, naming the receipt and what's left; units a customer returned go back into the lots their shipment took (next item), so they can be sent back against those receipts; units returned against a shipment posted before shipments recorded their lots can't (the message says so). Under moving average it may take up to the receipt's quantity less its earlier returns (ERPNext's check; lead r11), and is refused when its value at the receipt's rate is more than the stock value on hand at its location and date (naming both), so the stock never goes negative at zero quantity. It took the valuation method's cost before (#18's rule), so a partial return could leave its receipt open on "Stock Received But Not Billed". Returns posted before keep what they stored. This is ERPNext's rule, and TT133's (a return goes out at the cost it came in at).
- **A customer return goes back into its shipment's lots** ([#18](https://github.com/therealtimex/pacioli/issues/18); lead r12). A shipment's stock entries record the lots they took (`lots`), and a return linked to that shipment puts its units back into them at the shipment's stored cost, last-taken first, less what its earlier returns put back; its entries record those lots too. Under FIFO they then go out again from those receipts' lots, so a purchase return can send them back to the supplier. Before this, a customer return made a lot of its own. Shipments and returns posted before keep what they stored; units returned against a shipment that recorded no lots still can't go back against the receipt.
- **A sub-account made under a leaf takes over what named the leaf** ([#18](https://github.com/therealtimex/pacioli/issues/18)): settings and the item, party, tax-row (account and payment account), payment-method, loyalty-program, fixed-asset and allocation-schedule accounts move to it, each logged and returned; drafts are listed, not changed; a tax template a posted invoice uses is left.
- **`scripts/test.sh` fails when a test fails**: it exited with tap-spec's status. It now exits with tape's or tap-spec's, whichever failed, in POSIX sh (dash too).
- The code that creates and opens a company file moved from `src/` to `setup/`, and the regional records to `regional/`.
- CI runs `yarn test` on Node 22.16 and 24, under UTC and Asia/Ho_Chi_Minh, and builds the approval UI.
- A foreign-currency invoice is now rounded to its currency's minor unit (upstream left it unrounded), and its exchange rate is never fetched online (upstream looked one up when none was set).

## v0.1.0 (preview), 2026-11-27

The first public preview. **Not ready for real books**: keep your official books elsewhere and use Pacioli beside them, as in [`docs/runbook-parallel-books.md`](docs/runbook-parallel-books.md).

Pacioli is built on [Frappe Books](https://github.com/frappe/books) v0.37.0 by Frappe Technologies Pvt. Ltd. and its contributors (AGPL-3.0). The double-entry core, schemas, models, reports and regional packs are their work. Everything below is what Pacioli adds or changes. See [`NOTICE`](NOTICE).

New here? Start with [`docs/getting-started.md`](docs/getting-started.md).

### Headless core
- The Frappe Books core runs as a plain Node server on `127.0.0.1`, with no Electron (`yarn server`).
- One SQLite `.books.db` file per company. A missing file becomes a new company with a chart of accounts.
- The port is bound before the company file opens, so a busy port never leaves a half-made file.
- A backup is taken before every migration. Each backup has its own name and never overwrites another.
- Sales and purchase invoices round to the currency's minor unit (ISO 4217).
- Reports sum signed amounts, and dates don't shift with the machine's time zone.
- Credit notes post on the correct side. Opening an older file repairs return entries, after a backup and with an audit record.
- Ledger rows can't be written directly, only through a gated posting or a named, audited repair.
- Audit records are insert-only.

### Agent tools and API
- A JSON-over-HTTP tool API at `/api/agent-tools`, with a manifest giving each tool's input schema.
- Every write takes an idempotency key, the agent's id and a reason, recorded before anything changes. Repeating a call with the same key changes nothing.
- Money is a decimal string, never a float. Dates are explicit. No default moves money silently.
- Draft sales and purchase invoices, credit and debit notes, payments and journal entries. Drafts post nothing.
- `discard_draft` deletes a draft that must never post. It also frees the bank line the draft was made from.
- Imports: a chart and opening balances from a trial balance, a general journal, e-invoice XML, purchase invoice lists and bank statements. Each import is idempotent.
- Reads: outstanding receivables and payables, the trial balance, and the agent's own action log (paged).
- Read-only views for the Human at `/api/view/…`: company, trial balance, account ledger, document, VAT lists, bank and agent activity.
- `yarn agent:scenario` runs a sample month of bookkeeping over HTTP.

### Approvals
- Nothing posts or is cancelled without an approval the agent can't grant itself. The check sits in the core, just before a posting document is written, so it covers every code path. With no approval gate registered, posting is refused.
- An approval is bound to the exact content and action (submit or cancel). Any change to the draft makes it stale.
- Decisions are signed with the approver token (HMAC). A tampered status or reason no longer verifies.
- Batch approval: one decision for up to 5000 drafts, posted in order by `submit_batch`. A batch says whether it balances.
- Unbalanced drafts are refused when approval is requested.
- A pending batch whose drafts changed is flagged as stale, in the list as well as the detail.
- Each decision records who decided: a Human, or a Delegate acting on a named authority. A Delegate's decision is never recorded as the Human's.
- `yarn approvals list|show|approve|reject` on the command line.

### Approval UI
- A web page at `/`, signed in with the approver token. It shows what each document or batch will post, line by line, for an approve or reject with a reason.
- It records Human and Delegate decisions honestly, and warns when a Human's name looks like an agent id.
- Each document in a batch has a one-line summary from its approved content. The agent's reason may sit beside it, marked as the agent's words, never instead of it. A settling entry lists the invoices it settles.
- It shows read-only pages for the trial balance, ledgers, documents, VAT lists, bank accounts and agent activity.
- After approval it shows posting progress. When a new build is served it offers a reload.
- English and Vietnamese.

### Vietnam
- A TT133 chart of accounts with sub-accounts, in account-code order.
- VAT at every Vietnamese rate, posted as printed on the e-invoice.
- The Bảng cân đối số phát sinh (trial balance) and the Bảng kê (VAT invoice lists, sales and purchases), as tools with CSV output in the accountant's layouts. Both equal the ledger.
- E-invoice XML import, one line per item.
- Purchase lists from the tax portal.
- Vietcombank statements as CSV, `.xlsx` and `.xls` (Excel 97–2003, read without a dependency).
- Bank tools take accounts by TT133 code.

### Bank import and reconciliation
- Import a statement into a bank or cash account. Importing a line again creates nothing, and a re-import that conflicts is refused.
- Match suggestions, reconcile and unreconcile. Drafts can be made from a line nothing matches. Reconciliation reports the statement against the ledger.
- Foreign-currency accounts (e.g. USD, EUR): statement lines stay in the account's currency and are matched on the foreign amount. Balances are given in both currencies.
- Journal lines carry the foreign amount and rate. Exchange differences post automatically. Year-end revaluation is a draft that is re-checked at posting.
- A draft made from a foreign line needs a rate from the caller. Pacioli never picks one.

### Settlements and payments
- `create_draft_settlement` settles a party's posted invoices from an amount already on its account, such as an advance. It moves no money and goes through approval.
- A journal-entry line can settle a posted invoice, and cancelling it restores the outstanding.
- Payments and settlements are re-checked against the invoice's live outstanding at posting, so an approved batch can't overpay an invoice paid in the meantime.
- Unallocated payments (advances) count in a party's outstanding, so it equals the ledger balance.
- A payment larger than its invoice's current outstanding can be cancelled.
- A write-off on a receipt posts on the right side. Older files are repaired.

### Local App
- Pacioli runs as a [RealTimeX](https://realtimex.ai) Local App (`npm run start`), with a health check at `/api/health` and the approval UI as its home page.
- `local-app/build.mjs` builds a separate app folder for the host's Node 22.16. The folder gets its own `node_modules`, never a link to another checkout's. `local-app/check-build.mjs` checks this.

### Checks
- Accounting invariant checks (`tests/invariants/`) that work on any company file, read-only, with exact decimal sums. They cover:
  - balanced vouchers;
  - receivables and payables equal outstanding;
  - income equals what was invoiced;
  - idempotency on replay;
  - drafts post nothing;
  - rounding;
  - every posting approved and signed;
  - credit notes;
  - the gate on every code path;
  - the same results in any time zone.
- `yarn test` runs on Node 22.16 and 24.

### Known limits
- **Preview.** Not for official books yet. File formats and tool inputs may still change.
- **Multi-currency invoices** are not supported. Invoices are in the company currency, and foreign amounts are handled on bank accounts and journal lines only.
- **No e-filing or e-invoice issuing.** Pacioli reads e-invoices and tax lists, but it doesn't issue invoices or write to any government portal or other accounting software.
- **No payroll or fixed-asset module.** Payroll, insurance and depreciation are booked as journal entries (`agent-tools/JOURNAL_RECIPES.md`).
- **One bank line reconciles to one document.** There is no split of one line across documents. Book one journal entry on the party, then settle the invoices from it.
- **Credit notes:** amount discounts and discounts after tax aren't accepted on notes. A note can't lower the price of goods the customer keeps. Over-return is checked for invoices only.
- **Upstream tax behaviour:** an invoice discount before tax doesn't reduce the tax base, and a partial credit note rounds its own tax.
- **Foreign outflows need an exchange rate** on every journal line that takes from a foreign balance.
- **Balance-dependent drafts** (revaluation, settlements, payments) are re-checked at posting. Keep the time between approval and posting short.
- **Approval cards in RealTimeX** aren't wired. Approvals use the approver token, in the approval UI or on the command line.
- **The legacy Electron desktop app** is still in the tree but not maintained. It can't post, because it registers no approval gate.
