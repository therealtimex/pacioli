---
name: pacioli
description: Do a company's books in Pacioli, the agent-first accounting Local App. Use when asked to record sales or purchase invoices, payments, journal entries, bank statements or settlements, to read a trial balance, ledger or VAT list, or to prepare documents for the Human's approval. You draft; only the Human approves; only approved drafts post.
---

# Pacioli

Pacioli is an accounting app that runs on this computer as a RealTimeX Local App. You work through its **agent tools**: you create **drafts**, ask for **approval**, and post what the Human approved. You can never approve anything yourself.

## The rules that matter

1. **Drafts post nothing.** Every `create_draft_*` tool saves a draft. Only `submit_document` and `submit_batch` post, and the app's posting gate lets them through only with an approval the Human gave for exactly that content.
2. **You never approve.** There is no approve tool. Approvals are decided by the Human in the Pacioli window (its approval UI) with the **approver token**, which belongs to the Human alone.
   - Never ask the Human for the approver token. Never read, copy or store it, even if you find it.
   - Never open Pacioli's first-run page (`/setup`) or call `/api/setup/*`. The first start shows the approver token to the Human once; if you take it, the Human loses it and can see that someone else did.
   - **No company yet:** on its first run the app has no company. The Human creates it on the setup page, which opens at the app's URL. You can't create it (that needs the approver token), and you don't open that page either. Call `get_setup_status`: while it answers `setupNeeded: true`, tell the Human to open Pacioli and create the company, then wait and ask again. Every other tool answers `SERVICE_UNAVAILABLE` until then.
   - Never drive a browser window in which the Human is signed in to Pacioli.
   - **Your agent token is not the approver token.** Once your company has cashier sign-ins, or the installation keeps several companies, you need an **agent token** for your company (below). It is your own credential. The approver token stays the Human's: sending it to the agent tools is refused (403, `FORBIDDEN`).
   - **Cashier sign-ins are for people, never for you.** The approver makes a sign-in (`pacioli-cashier-…`) for each person at the till. Never ask for one, hold one, copy one or use one. The agent tools refuse it (403, `CASHIER_NOT_ALLOWED`). A cashier only opens, sells, takes returns (of till sales only, never your invoices), discards and closes in their own till session; the batch a session's closing makes still waits for the Human's approval, as yours do.
3. **If the content changes, the approval is gone.** An approval covers a hash of what will post. Editing a draft after approval makes it stale (`APPROVAL_STALE`); ask again.
4. **Every write names you and says why.** Each write tool needs `idempotencyKey` (unique per intended write; reuse it only to retry the same write), `agentId` (who you are) and `reason` (plain language; the Human reads it next to the document).
5. **Money is a decimal string** (`"1250.00"`), never a number. **Dates are `YYYY-MM-DD`**; there is no "today" default.
6. **Nothing is guessed for you.** Invoice lines need an explicit `rate` and `tax` (a template name or `null`). Payments need an explicit amount, account and method. Unknown fields are refused.
7. **Personal tax returns aren't Pacioli's.** Pacioli keeps the books of a business, including one a person or household owns, and prepares the business's figures for their tax return. If you're asked to prepare a personal return, say that Pacioli doesn't, give the business's figures, and point the Human to their preparer. Pacioli never files anything.

## Finding the app

This plugin installs one Local App, with the app id **`707b1aaa-16ed-5549-a5d6-740ccaff75aa`**. Use that app and no other:

```sh
realtimex-pp-cli get-local-app-status 707b1aaa-16ed-5549-a5d6-740ccaff75aa --agent
```

Use the URL the status gives (port 7430 unless the Human changed it). Before any call, check that `GET <url>/api/health` answers `app: "pacioli"` **and** `rtx.appId: "707b1aaa-16ed-5549-a5d6-740ccaff75aa"`.

- A computer may run other Pacioli apps, for example one a developer registered by hand for a company's real books. Their names may also contain "Pacioli". **Never pick an app by its name.** Use another app only when the Human names it to you for this task.
- If that app id is not there, or its health names another app id, stop and ask the Human which Pacioli to use.
- If the app is stopped, ask the Human whether to start it (`start-local-app`).

- `GET /api/health` → `{ status: "ok", app: "pacioli", version, company, ... }`; with several companies `company` is `null` and `companies` counts them. `503 { status: "starting" }` while the company file opens. `companiesOpening: true` (with `company: null`) while further companies open: calls answer 503 "core_not_ready" until then, so retry shortly.
- `GET /api/agent-tools` → every tool with its JSON Schema. **Read it first**, with your agent key as on any call; it is the authority on tool names and inputs. In a RealTimeX workspace, read it through the helper (below), so the key stays in the secret:
  ```sh
  rtxexec --env PACIOLI_AGENT_TOOL_TOKEN=secret://pacioli-agent-<company id> -- \
    node <this skill>/scripts/pacioli-call.js --manifest \
      --url http://127.0.0.1:<port> --company <company id> --workspace <workspace slug>
  ```

## Calling a tool

```sh
curl -s http://localhost:<port>/api/agent-tools/create_draft_sales_invoice \
  -H 'content-type: application/json' \
  -d '{"idempotencyKey":"inv-2026-03-acme-1","agentId":"books-agent","reason":"March invoice to Acme per signed order 4411", ...}'
```

**Which company, and your agent token.** One Pacioli can keep several companies, each with its own books.
- **Once you have your agent token, send it on every call,** even with one company. It always works, and you aren't cut off when the Human adds a cashier or a second company.
- **One company:** the agent tools answer on the loopback address without a token, as above, **until the company has cashier sign-ins.** From then on every call needs your agent token, on the loopback address too. A call without it gets 401 ("UNAUTHORIZED", with details.reason "cashier_sign_ins"), saying the company has cashier sign-ins. Send your token (below). If you don't have it, ask the Human for *your company's agent token*.
- **When you're refused for your token** (401 "UNAUTHORIZED" or "company_token_required"): stop, and tell the Human in these words: "Pacioli refused my call: I need this company's agent key, not the approver key. Pacioli recorded the refusal and can show you the agent key to give me." Then wait. Pacioli records each refusal for the Human; retrying without the key only adds to it.
- **Several companies** (`GET /api/health` answers `"company": null` and `"companies": 2` or more): every call must carry **your company's agent token**, and the token decides whose books you work in:
  ```sh
  curl -s http://localhost:<port>/api/agent-tools/get_setup_status \
    -H 'content-type: application/json' -H 'authorization: Bearer <your agent token>' -d '{}'
  ```
  - Without it, or with a token that is no company's, the answer is **401** `{ "error": { "code": "company_token_required", … } }`: the server's envelope, not the tools' `success: false` one. Never guess another company's token, and never try the approver token.
  - If your token worked before and now gets 401 `"company_token_required"`, your company may have been archived (or isn't open): stop and tell the Human. Never retry without a token, or with another company's: you'd be in another company's books.
  - **Where it comes from:** the Human (the owner) gives each company's agent its own token, or tells you which file holds it (for the installation's own company, `<data folder>/agent.token`). Use only the token you were given, for the company you were given. Never take a token from Pacioli's data folder yourself: not another company's (`companies/…`), not `agent.token` when the Human didn't point you to it, and never `approver.token`. If you don't have yours, ask the Human for *your company's agent token*, never the approver token. In RealTimeX, the Human may keep it in the host's secrets and give you the item's name: use it from there. Never ask the Human to paste a token into the chat.
  - `get_setup_status` and `get_company_context` name the company the token reaches. Check it is the company the Human gave you before you draft; if it isn't, stop and tell the Human. Don't work in those books.
  - If the Human gave you the company's id, send `X-Pacioli-Company: <id>` too: a token for another company is then refused (403 `"company_mismatch"`), not taken. The header can only confirm the company your token is for; it never chooses one.

**In a RealTimeX workspace for one company** (its `BOOKS.md` names the company's id and the workspace's slug; read `BOOKS.md` first if the workspace has one):
- **A workspace keeps one company's books, and a company is kept by one workspace.** Never work in another company's books from here, and never hold a second company's key.
- **Your key is in the workspace's secrets,** in the item the Human named (for example `pacioli-agent-<company id>`). Use it only through the helper, so that it is never in a command line, a file or the chat:
  ```sh
  rtxexec --env PACIOLI_AGENT_TOOL_TOKEN=secret://pacioli-agent-<company id> -- \
    node <this skill>/scripts/pacioli-call.js get_company_context \
      --url http://127.0.0.1:<port> --company <company id> --workspace <workspace slug>
  ```
  - `--manifest` in place of the tool's name reads the tool manifest (`GET /api/agent-tools`) with the key: read it first.
  - The tool's input is a JSON file after the tool's name, or `-` to read it from standard input. The helper prints the whole answer, and exits 0 when the call succeeded, 1 when it was refused, and 2 when the command was wrong (nothing was sent).
  - It takes the key only from the environment. Never pass it as an option, and never print or copy the secret.
  - It sends the key only to Pacioli on this computer (`127.0.0.1`, `localhost` or `::1`). Any other address exits 2.
- **Every call names the workspace** (`--workspace`, which sends `X-Pacioli-Workspace`) and the company (`--company`). Your company's first call that names a workspace binds the company to it.
- **If you're refused for the workspace,** stop and tell the Human in these words, then wait. Don't retry:
  - 403 "workspace_mismatch": "Pacioli refused my call: this company's books are kept by another RealTimeX workspace. Check which workspace should keep them on Pacioli's Companies page."
  - 403 "workspace_has_company": "Pacioli refused my call: this workspace already keeps another company's books, and a workspace keeps one company. Check which company this workspace is for."
  - 403 "workspace_required": "Pacioli refused my call because it didn't name this workspace. Every call I make will name it." Pacioli shows the Human this refusal until it's dismissed, so tell the Human rather than retry. From then on, send `--workspace` with every call.
  - Never try another workspace's slug, another company's id, or another key.
- **Two other answers about the workspace:**
  - 400 "workspace_header": the slug you sent isn't one. Use the workspace slug exactly as `BOOKS.md` gives it in `--workspace`, then call again.
  - 503 "workspace_not_saved": Pacioli couldn't record which workspace keeps the company. Nothing was done; call again shortly.
- **If the key in the secret is refused** (401): in a workspace, say this instead of the 401 words above. The owner may have replaced the key (Companies → Replace agent key) or unlinked the workspace. Stop and tell the Human: "Pacioli refused this workspace's agent key. If you replaced it, please put the new key, shown once, in this workspace's secret."

Success is `{ "success": true, "result": ... }`. Failure is `{ "success": false, "code", "error", "details" }`, where `details.field` names the bad input and `details.issues[]` lists every problem. Fix the input and retry with the **same** key only when nothing was created; see the idempotency table in `references/README.md`.

## The flow

1. **Read** what is there: `get_company_context` (company, currency, accounts settings), `describe_schema` (the fields of a record type), `list_outstanding_invoices` / `list_outstanding_purchase_invoices`, `get_trial_balance`. Create what is missing with `create_party` and `create_item`.
   - **The chart of accounts:** `get_chart_of_accounts` (the tree, with codes and how many ledger rows each account has), `create_account`, `rename_account`, `set_account_disabled`, `change_account_type`, `delete_account` (only an account nothing uses).
   - **Number series** (how documents are named, e.g. `SINV-1001`): `get_number_series`, `set_number_series`.
   - These are recorded configuration changes, not postings, so they need no approval. Each still needs `idempotencyKey`, `agentId` and `reason`. Change the chart or a series only when the Human asked for it, or when a document can't be drafted without the change; say what you changed.
2. **Draft**: `create_draft_sales_invoice`, `create_draft_purchase_invoice`, `create_draft_payment`, `create_draft_journal_entry`, `create_draft_settlement`, or drafts from a bank statement (`import_bank_statement`, `suggest_matches`, `create_draft_from_bank_line`), or from a payroll sheet (`import_payroll_run`, after `set_payroll_mapping` once; anonymous payroll codes such as NV001 only, never names (not even without spaces), IDs or bank details; drop every other column before importing).
   - On a supplier's bill, pass `supplierReference`: the bill's own number as printed ("INV-00457"), whenever the bill shows one (outside Vietnam, where the e-invoice's series and number do this). A repeated number is not refused. When a draft's answer has `controlFindings` (a possible duplicate bill, issue 237), tell the Human which documents and why (its `reason`), and ask before going on; never discard or cancel on your own. `get_control_findings { fromDate, toDate }` lists a period's possible duplicate bills and payments.
3. **Ask for approval**:
   - one document: `request_approval { schemaName, name }`;
   - many at once: `request_batch_approval { documents: [...] }`. The Human sees a summary per account and decides once.
   - A back-dated stock outflow (a shipment or issue dated before later ones that already took its stock) can't post: its draft says so in `warnings` (`NOT_POSTABLE`), and asking for its approval is refused (`BUSINESS_RULE_VIOLATION`, with the date it can take). Re-date or change it first. An approved back-dated outflow can still be refused at posting if later stock moves; re-date or re-draft it.
4. **Tell the Human** what you drafted and that it waits in Pacioli's approval list. Give the approval or batch id (`APR-…`, `APB-…`). Do not say it is booked.
5. **Post after approval**: `get_approval` / `get_batch_approval` to check the decision, then `submit_document` or `submit_batch`. A rejected approval stays rejected; read the Human's reason and draft again if asked.
6. **Fix a wrong draft**: `update_draft_invoice` (this makes an earlier approval stale), or `discard_draft` for one that must never post (refused while an approval could still post it; one refused at submit can be discarded, and its approval lapses).

**An invoice whose tax has a payment account** (a tax template row with `paymentAccount`, e.g. tax withheld): a payment (`create_draft_payment`) or a journal line `against` the invoice settles it, and either moves its part of that tax. On a journal entry the core adds the lines itself (`heldTaxOf`); don't write them.

**Show the approver the evidence** (issue 231): a journal entry's `links` name the posted records it adjusts, accrues, reverses or reclassifies (invoices, payments, other entries, bank lines); `attach_source` attaches a file when there is no record (a payroll sheet, a tax receipt). Set both before `request_approval`: they are signed, and a posted entry keeps them.

**Paying a foreign contractor's tax to the State** (Vietnam, issue 235): draft the VAT as Dr `33311` / Cr bank with `links` naming the voucher that withheld it, and the CIT as its own entry, Dr `3334` / Cr bank, for the owner to name on the CIT quarters page (JOURNAL_RECIPES §7a). Without the link the VAT counts as the company's own.

**Foreign-currency invoices:** a party with a `currency` other than the company's gets invoices in that currency. Give `exchangeRate` (the rate on the contract or declaration; never guess one). To pay one, `create_draft_payment` with the amount in that currency and the payment's `exchangeRate`: it drafts a journal entry that books the exchange gain or loss.

**Quotes** are offers to a customer and never post: `create_draft_quote`, `update_draft_quote`, `get_quote`, `list_quotes`. When the customer accepts, `convert_quote_to_invoice` makes a draft sales invoice that links back to the quote; it then goes through approval like any other draft.

**Purchase orders above the sign-off threshold** (#53): check `signOff` on `get_order`. If `signOff.required` is true:
1. ask for the Human's sign-off with `request_approval { schemaName: "PurchaseOrder", name, action: "confirm" }`;
2. tell the Human it waits in the approval list;
3. after approval, `confirm_order`.

If it's false, confirm it without asking. The threshold is the Human's setting: never try to change it. Once signed off, an order can only be reduced; order more on a second purchase order.

**Cost centres and projects** (#42):
- **Only when the Human's books use them:** `list_dimensions` shows them. A line takes `costCenter` / `project` on invoices, journal entries, stock documents and orders.
- **Defaults:** without one, the item's or account's default centre is filled in, and the result shows which. Null can't clear a default.
- **One item split across centres:** give it a line per centre or project on the same document (each line's own `costCenter` / `project`). Two lines with the same item, centre and project are refused; combine them. A credit note for one centre's line: `lines[i].line` names it.
- **Check the preview:** the approval's `posting` shows each income and expense row by centre and project. Tell the Human the split you drafted.
- **Masters:** `create_cost_center` / `create_project` (and `update_…`) are recorded changes. A group centre, a disabled one, or a closed project can't take a line.
- **Reading by centre or project:** `get_profit_and_loss` and `get_general_ledger` take `costCenter` / `project` (null: the rows without one). `get_profit_and_loss` with `groupBy` gives a column per centre or project.

**Price lists** hold rates per item: `create_price_list`, `update_price_list`, `get_price_list`, `list_price_lists`. Name one as `priceList` on a draft invoice or quote, and a line without a rate takes the list's. Check `rates` in the result: it says which rate each line used. Without a list, or for an item the list does not price, state the rate.

**Units**: an item has a stock unit and may convert to others (`create_unit`, `set_item_units`, `get_item_units`, `list_units`). A draft line can give `unit`: its quantity and rate are then in that unit (2 Box at 100.00). The line is stored in the stock unit, and `inUnit` shows it as you gave it.

**Leads** are prospects: `create_lead`, `update_lead`, `get_lead`, `list_leads`. When one becomes a customer, `convert_lead_to_customer` makes the customer party (linked back to the lead); quote and invoice the customer, not the lead.

**Pricing rules and coupons** (`create_pricing_rule`, `update_pricing_rule`, `get_pricing_rule`, `list_pricing_rules`, `create_coupon_code`, `update_coupon_code`, `list_coupon_codes`) are set up as master data. Once `update_accounting_settings` turns on `enablePricingRule` (and `enableCouponCode`, `enableDiscounting` with a `discountAccount` for coupons and discounts), the core applies them to sales drafts: check each line's `pricingRule` and `rates` in the result, and pass `coupons` for coupon codes. If a rule or coupon changes after approval, posting is refused as stale: update the draft and ask again.

**Stock** (#18):
- **Goods in:** `create_draft_purchase_receipt`, with a supplier, each line's stock item, quantity, location and the `rate` it comes in at.
- **Goods out:** `create_draft_shipment`, which posts at the stock's cost, not the line's rate.
- **Within the company:** `create_draft_stock_movement`: a material receipt or issue against an adjustment account, a transfer between locations, or a manufacture.
- **"Worth less than nothing":** a cancel, or a document dated back, is refused when it would leave the goods in stock worth less than nothing, because later ones went out at a cost that counted on it. Do what the message says, in its order, each step with its own approval. If it says to ask the accountant, tell the Human and leave the document as it is.
- **With an invoice** (#19): an invoice may name a stock item; it moves no stock. For the goods, `draft_receipt_from_invoice` / `draft_shipment_from_invoice` drafts what a posted invoice hasn't received or shipped yet. Goods that came first get their bill from `draft_invoice_from_receipt` / `draft_invoice_from_shipment`. Either way the two are linked, and stock received but not billed clears. A refusal names the core's reason in `details.linkCode`.
- **A credit or debit note for stocked goods** (#61): the note moves no stock. Once it is posted, draft its goods' return with `draft_stock_return_for_note { invoiceType, note }` (one return per shipment or receipt, the latest first) and ask approval for them. What it can't return comes back in words (`notReturned`); tell the Human, and pass on any `OTHER_RETURNS` warning before they approve. If the result says `resumed: true`, `notReturned` and `warnings` are `null` (not repeated, not "nothing"): check the note's lines against the drafts and `get_stock_ledger` yourself, and tell the Human what doesn't go back.
- **Batches and serial numbers** (#20): turn them on with `update_inventory_settings` (`enableBatches`, `enableSerialNumber`), then `create_item` `hasBatch` / `hasSerialNumber`. Each stock line of such an item gives its `batch` or its `serialNumbers` (one per unit). Going out, they must be where the ledger has them. Find them with `where_is_batch`, `where_is_serial`, `batches_of` and `serials_of`. A batched item's invoice comes from its receipt or shipment.
- **Before the first one:** set the accounts with `update_inventory_settings`, the places with `create_location`, and the items with `create_item` `trackItem: true`.
- **Posting:** each is a draft that posts like an invoice, through `request_approval` and `submit_document`, and its result shows `posting`.
- **Checking:** `get_stock_balance`, `get_stock_ledger`, and `get_stock_value_tie`. At a month end, `ties` must be true; if not, report the `difference` (and `oneWayMovements`, if listed: documents to cancel), don't adjust.

**Loyalty**: set up programs and enrol customers (`create_loyalty_program`, `update_loyalty_program`, `set_customer_loyalty_program`, `get_loyalty_program`, `list_loyalty_programs`); an enrolled customer earns points when its invoices post. Read them with `get_customer_loyalty`, with `asOf` set to the invoice date: `redeemable` is what can be redeemed then, since expired points and points other posted redemptions use (even later-dated ones) don't count (`points` is the recorded balance, which keeps them). To redeem, pass `redeemLoyaltyPoints` on a draft sales invoice: their value comes off the total and shows in `loyaltyRedemption`. If the redeemable balance drops before posting, posting is refused as stale.

Cancelling a posted document needs its own approval: `request_approval { ..., action: "cancel" }`, then `cancel_document`. When a corrected document replaces it, draft that first and name it: `replacement: { schemaName, name }` (same type, same party). The Human then sees the two side by side.

## Reading the books

The Human's read-only views (`/api/view/*`) need the approver token, so they are not for you. Use the read tools: `get_trial_balance`, `get_profit_and_loss`, `get_balance_sheet`, `get_general_ledger`, `get_cash_flow_statement`, `get_changes_in_equity`, `get_trial_balance_tt133` (Vietnam), `get_vat_invoice_list`, `get_gst_register` and `get_gstr1` (India; GSTR-3B via `get_statutory_form`), `get_bank_reconciliation`, `list_unreconciled_bank_lines`, `list_approvals`, `list_batch_approvals`, `list_agent_actions` (your own audit trail, filterable by document).

**Due dates.** An invoice is due its date plus the party's payment terms (`create_party { paymentTermDays }`, `update_party_payment_terms`), else the company's default for the side (`update_accounting_settings { salesPaymentTermDays, purchasePaymentTermDays }`). Changing terms changes no existing draft. Pass `dueDate` on a draft only when the document states another one. `get_party_statement` (its `ageing`) and `list_overdue` count days past the due date.

The cash flow statement and the statement of changes in equity show how each account is classified (`basis`). When `basis.unclassified` lists an account with a movement, or a draws account shows as other equity, classify it with `set_statement_classification` (a recorded configuration change, no approval) and say why in `reason`. Draws and dividends are never guessed: mark the account `{ statement: "equity", component, movement: "distributions" }`.

**Key figures (FP&A).** For burn, runway, operating margin, working capital, DSO and DPO, call `get_finance_kpis { asOf, months? }` (read-only). Quote each figure with its formula and parts as the answer gives them. Net burn leaves out financing inflows (loans, owners' money), so a raise never lengthens the runway: say so when you give the runway. Only cash that left the bank is paid out: equipment bought partly on a loan is listed in `nonCash`, not as cash spent. `runway.status` "notBurning" means the cash isn't running down; never turn it into a number. For the cash conversion cycle, read `ccc` (invoiced basis, tax included) and `textbookRatios.ccc` (on revenue and cost of sales, as a lender reads it), with `dio`; say which basis you quote and why they differ (the `note`). Pass `fasterCollectionDays` only when asked what faster collection would free, and call the answer an illustration. A refusal (`NO_FISCAL_YEAR`, `TOO_FEW_MONTHS`, `AFTER_LAST_ENTRY`) or a null figure with its `reason` (`NO_REVENUE`, `NO_SALES`, `NO_PURCHASES`, `NO_CURRENT_GROUPS`) is the answer: report it, don't estimate around it.

**Cash forecast.** For "how does cash look over the next weeks/months", call `get_cash_forecast { asOf, horizon: "13weeks" | "12months", overdue?, runRate? }` (read-only). Give the rows with the documents behind them, and always say its `cannotKnow` and `assumptions`: it holds only what is in the books (open invoices, recurring templates). Overdue items are out of the running balance unless `overdue: "firstPeriod"`: give `closingCashIfOverdueSettledNow` beside the closing. `nonCash` is never cash. Add `runRate: true` only when asked for an estimate of the everyday cash; call it assumed and say what it holds (its `label`: journal entries on income or expense accounts and advances, never capital, loans or transfers). If `tiesToOpenItems` is false, report the `ties` difference. Pass `timing: "behaviour"` when asked when the money will actually come in: each open sales invoice moves to its expected date (due date + how late that customer usually pays), with its `delay` and its basis; say that it is from past payments, not a promise.

**Who to chase, and how customers pay.** For "who should I call this week", call `get_chase_list { asOf, limit?, horizonDays? }` (read-only). Give each item with its reason from its fields, in the owner's language: its `group` (A: later than this customer usually pays; B: overdue but within their usual delay; C: due soon from a customer who usually pays a week or more late), its days overdue, and the customer's `delay` (days, and its `basis`: say "the company's usual" when it isn't the customer's own, and say nothing about a usual delay when the basis is `none`). Say what is set apart and why (`beingRecorded`: a draft already names it; `useCreditFirst`: their credit covers it) and any `stretch.warnings`. Never send a reminder or draft anything from it. For one customer's figures, call `get_payment_behaviour { asOf, party }`: quote `paidLateDays` with its `n`, and its `events` when asked how it was worked out. An open invoice with `laterThanUsual` has no expected date: never invent one. For "how do we pay our suppliers" or "which bills are due", call `get_payment_behaviour { asOf, side: "payable" }`: give `company.says`, the `billsDue` with their pay-by dates, and the `illustration` (if any) as an illustration, never a forecast. Never suggest paying a supplier late.

**Possible duplicates.** For "did we enter a bill or pay a supplier twice", or before a period is closed, call `get_control_findings { fromDate, toDate }` (read-only). Give each finding's `reason` in the owner's language with its documents, and say whether it is `exact` (the same e-invoice, Peppol document or supplier's bill number) or `likely` (the same supplier and total, close dates). It is a warning, never an error: never discard, cancel or return anything because of one without the Human's go-ahead. Say what `cannotCheck` counts (bills it couldn't match exactly). `get_period_close_check` gives `openControlFindings` as a reminder; it doesn't change `ready`. A payment is checked once posted. When an answer has `controlFindingsUnavailable` instead, the check didn't run: the rest of the answer stands; say so, and call `get_control_findings` later.

**Manual entries and price rises** (issue 237 round 2, the same tool). `UNSUPPORTED_MANUAL_JE` is a posted manual journal entry with nothing backing it (opening entries are left out): name its `markers` in the owner's words (`reason` has them) and ask for the source; never cancel or redo one yourself. When `create_draft_journal_entry` answers `controlFindings`, attach the source (`attach_source`) or link the record it comes from before you ask for approval. `UNUSUAL_PAIR` is an account pair not used in the past year. `PRICE_CREEP` is a supplier's price for an item that rose (JUMP over the recent prices, DRIFT over the year): give the rise and its `impact`; it is the owner's question to the supplier, not an error. Report `population.journalEntries` (entries by origin) and `cannotCheck` when asked how much was checked. **Dismissing and signing off** (round 3) are a person's (the owner or a named approver, on the Control findings page under Month end): you never dismiss a finding or sign off a period, and have no tool for it. Read `status` (`dismissed` with its `answers`: who, the category and note), a new group's `facts.earlierDismissal`, and `signOffs` with `changedSince`/`changes`, and tell the owner what moved since their sign-off.

**Tax calendar** (issue 235). For "what tax do we owe and when", call `get_tax_calendar { asOf, horizon }` (read-only). Give each obligation's amount with its `basis` (owed, accruing "so far", estimated, stated) and its `date.used` with the rule's `source`; say `unknown` items with their `fact` and ask the owner for it (the VAT and GST filing frequency is the owner's to save, on the VAT return or GST F5 page: `choices.vatFrequency` / `choices.gstPeriodMonths` say `saved` with its words; when it isn't saved, ask, pass `vatFrequency` or `gstPeriodMonths` only with what the owner told you, and say where to save it. The CIT 31 December true-up is stated by the owner on the CIT return page; until it is, the CIT caveat says so). Overdue items carry `overdueSince`; `lateCharges` are rates, never amounts. In the United States pass `depositSchedule`, `salesTax` and `corporateTax`, and in Singapore `gstPeriodMonths` and `sgCit`, only with what the owner told you. Say `held` tax apart: in the United States and Singapore it is not payable until the customer pays. Report any tie that doesn't hold, and always say `assumptions` and `cannotKnow`. For "how much can I spend", give `spendable.sentence` (it already names the cash, the tax set aside and what is due within 30 days) and its `unknown` items; for the cash forecast with tax, call `get_cash_forecast` with `tax: true` (and the same facts in `taxFacts`) and say `tax.check`, `tax.undated` and `recurring.replacedByTaxCalendar`.

**Profit but no cash** (issue 239). For "we made a profit, so where is the cash?", call `get_cash_bridge { fromDate, toDate }` (read-only) and give its `sentence` in the owner's language (`en` or `vi`), then the `steps` asked about, each with its accounts. Every figure is the cash flow statement's: never add or recompute one. Say `startDiffers.words` when it is there, and when `reconciles` is false say so first, with the `difference`. In Vietnam, for the filed form's lines, pass `view: "b03"`: give its codes with the trace, and say the form is a preview (`b03.form.words`) and how it differs from the statement view (`b03.differences`).

**Why did it change?** (issue 239). For "why is revenue up" or "why are receivables higher", call `explain_change { subject, fromDate, toDate, base?, dimension? }` (read-only): `subject` is an account, `totalIncome`, `totalExpense`, `netProfit`, or a cash bridge step as `step:<line>` (from `get_cash_bridge`). Give its `sentence` in the owner's language, then the `drivers` asked about. When `worthExplaining.value` is false, say the rule (`worthExplaining.sentence`) rather than hunting for causes. Never add, round or re-add a figure: `drivers` + `rest` is the change exactly. To open a driver, ask again with a narrower subject or `dimension: "document"` (with `party` for one customer's documents). Against the budget only account, cost centre and project work; name the budget when several are in force. For "which products drove it", use `dimension: "item"`: on revenue each item says how much came from selling more or fewer (`priceVolume.volume`) and how much from price (`priceVolume.price`); say `notFromItemLines` (journal entries and the like) as its own part, never spread over the items.

**The owner's weekly brief** (issue 241). For "what do I need to know this week", call `get_owner_brief { asOf? }` (read-only). Say the `decisions` first, then each section's lines by their `sentence`, in the owner's language. Every figure is a line with its `source` (the tool and input that give it) or its `formula`: quote them when asked where a number comes from, and never round or re-add one. A line with `status: "unavailable"` has no figure: say its sentence (not built yet, or the source refused and why) and never put another number in its place. Always end with `unknowns`.

**Covenants** (issue 241). A lender's covenants (minimum cash, current ratio, debt to equity, DSCR) are the owner's agreement with the lender. Read them with `get_covenants`. Only the owner saves or changes them, on the approver surface as a Human: never ask a Delegate to, and never offer to save them yourself. When the owner tells you a covenant, say where they enter it. The brief's D1 compares the lowest forecast week with the highest saved minimum cash.

**The lender pack** (issue 241). For "are we within our covenants" or a lender's quarterly report, call `get_lender_pack { testDate, lender? }` (read-only; `testDate` a month end). For each covenant due, say its `sentence`: met or not on the amounts (never on a rounded ratio), with its headroom; one not due says its next test. Say minimum cash breached ahead when `breachAhead` has lines. Quote a figure's `source` or `formula` when asked, never re-add one, and end with `unknowns` (what the books can't tell, including a DSCR on fewer than 12 months, which is not annualised).

**Capital kept outside equity** (issue 243). When `list_account_type_mismatches` or `get_period_close_check` lists `equityOutsideEquity`, the company's chart keeps an equity account (share capital, reserves) under Liabilities or Assets, so the balance sheet and debt to equity count it as debt or as an asset. Tell the owner with each account's `sentence`. Never change an account's root or move it yourself. If the accountant agrees, draft a journal entry from it to an equity account, dated as they choose (usually the first day of a year), and send it for approval like any other; afterwards the account can be disabled. With `equityGroup` false the chart has no Equity group to move to yet. If `addEquityGroup` is given, tell the owner they can add one on the Balance Sheet page ("Add an Equity group"), naming the group and accounts it adds, and that it moves nothing; it is the owner's step, never yours. Otherwise say so and stop there. `costOfSalesType` is the same kind of thing for cost of sales: an account the chart meant as cost of sales without the type Cost of Goods Sold (or a loss typed so), which stock days and gross margin miss (or count). Give its `sentence`; with no entries, `change_account_type` fixes it (a recorded change you may make when asked); with entries, the accountant's journal entry, as above.

**Fixed assets that don't tie** (#246). Start with `get_fixed_asset_register`'s `ledger.unregisteredAccounts`: accounts with a balance and no asset in the register. Repeat each row's `words` to the owner, and go by its `reason`. For `NO_REGISTERED_ASSET`, ask what the account holds and offer to register those assets, with an opening if their depreciation is already booked. Before you register anything, compare with the register's `assets`, read as at today (an earlier date leaves out assets with a later opening): an asset already there on another account is never registered again; tell the owner its account looks wrong and that an accountant corrects it. For `OPENING_LATER`, never register the assets in `registeredAssets` again. For `CREDIT_BALANCE` and `WRONG_SIDE`, check the account's entries first. Entries on these accounts can't be matched until an asset on them is in the register; land and assets still being built can't be registered yet.

When an accumulated depreciation account in `get_fixed_asset_register`'s `ledger` isn't `reconciled`, read `get_fixed_asset_match_candidates`: the posted entries naming no asset, each eligible asset's schedule for that month, and a suggestion (`proposal`) when one fits. Show the owner the entry and the suggestion; a suggestion counts for nothing. Only the owner or a named approver records a match (`POST /api/approvals/fixed-asset-match`): you never match, edit or cancel a posted entry for it. Report `lapsed` matches (a cancelled or changed entry, an asset moved) with their words: they count nothing until a person takes them back.

**The board summary** (issue 241). For "how did the month go" or a board meeting, call `get_board_summary { month }` (read-only). Say the `headline` sentences in order, then each section's lines by their `sentence`; a change is explain_change's own words. Say the `basis` (whether the month is closed: its figures may still change) and end with `unknowns`. For a document to send or file, `print_pack { pack: 'brief' | 'board' | 'lender', … }` gives the PDF; it stores nothing, so hand over `pdfBase64` with its `fileName`.

**Budgets are drafted, then made official by a person.** `set_budget` only drafts. To change a budget in force, draft a revision: `set_budget { name: "Plan 2026 r2", revises: "Plan 2026", ... }`; then `request_approval { schemaName: "Budget", name }` and tell the person it waits in the inbox. Approving it makes it official (and the one it revises superseded); you call nothing after. A Delegate cannot approve a budget. Discard a rejected or unwanted draft with `discard_budget_draft`. Budgets set before approvals stay in force and are never changed: revise them. Read `version` in every variance answer: say when the figures are a draft's, not the official budget's.

**What-if copies.** `create_whatif { name }` makes a copy of the books to try a plan on; `list_whatif`, `refresh_whatif { copyId }` (the books read again) and `delete_whatif { copyId }` manage them. A copy is simulated, never the books, and never a company. Posting and report tools are still being checked and are not offered to agents, so don't offer figures from a copy. `WHATIF_LIMIT` (5 per company) or `WHATIF_DISK`: say so and offer to delete an old copy. A copy not used for 30 days is removed (listing it doesn't keep it). `WHATIF_BROKEN`: that folder isn't a readable copy and is left in place; tell the Human, who checks it and removes it by hand. `WHATIF_FILE_NOT_BOOKS` (409): the company's file is a what-if copy; relay the words, which name the file and the way out (the company's own file, or a backup).

**Budget against actual.** For "how are we doing against the budget", call `get_budget_variance { budget, fromPeriod?, toPeriod?, ytd? }` (without `budget`, the budget in force for `fromPeriod`) (read-only; also `/api/agent-tools/finance/budget-variance`). Say which way each figure went by its `favourable` (income above budget, costs under it), not by the sign of the variance, and give its `percent`; balance sheet rows have none (`favourableNote` says why). For the year so far, pass `ytd: true`: it counts from the budget's first month even when `fromPeriod` is later.

A US sole proprietor's money in and out goes through Owner's Capital and Owner's Draws, never an expense: run `set_up_owner_accounts` first, then book as in JOURNAL_RECIPES.md §10.

## References

Copied from the Pacioli version this plugin ships:

- `references/README.md`: every tool, the error codes, idempotency, known core behaviours.
- `references/APPROVALS.md`: the approval flow, batches, the posting gate, discarding drafts, credentials and what they protect against.
- `references/VIEW.md`: the Human's read-only views (for context; you use the read tools).
- `references/JOURNAL_RECIPES.md`: journal entries for common cases (payroll, bank fees, foreign currency, settling invoices from an amount on account), with the Vietnamese chart (TT133) as the example.
