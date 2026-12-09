# View API: read-only pages for the Human

`/api/view/…` (Spike 06 WP4) is what the UI's read pages show: the company, the trial balance, an account's ledger, the financial statements (Spike 08), one document, the VAT lists, the bank, the agent's actions, the chart of accounts and the number series (#7, #9). The handler is `agent-tools/viewHttp.ts`, mounted by `server/routes/view.ts`.

- **Read-only.** Every route is GET. Any other method answers 405. Nothing is written, not even an `AgentToolCall` row: the agent tools it reuses are read tools, which are never logged. The test hashes every table before and after calling every route.
- **The approver's token.** `Authorization: Bearer $PACIOLI_APPROVER_TOKEN`, as on `/api/approvals` (see [APPROVALS.md](APPROVALS.md#credentials)). There is no loopback exemption. The agent token is refused with 403 `FORBIDDEN`. No token or any other token gets 401 `UNAUTHORIZED`.
- **Who reads** (#95): the owner's key and a named approver's sign-in read every view; a viewer's sign-in (`pacioli-viewer-…`) reads only `VIEWER_VIEWS`: `company`, `trial-balance`, `ledger`, `general-ledger`, `profit-and-loss`, `balance-sheet`, `cash-flow`, `changes-in-equity`, `statutory-forms`, `statutory-form`, `period-close`, `accounts`, `dimensions`, `budgets`, `budget-variance`, `project-comparison`, `fixed-assets`, `allocations`, `document`, `vat-invoices`, `vat-return`, `pit-return`, `cit-quarters`, `cit-return` (#109), `gst-register`, `gstr-1`, `bank`, `bank-lines`, `stock-ledger`, `stock-balance`, `stock-value-tie`, `overdue`, `received-not-billed`, and (#91, lead) `donors`, `donor-check`, `donor-restrictions` (#90, GET only; the release draft stays refused). A viewer also signs in with `GET /api/session` (`role: "viewer"`, `person`): the page's own call, which reads nothing from the books (lead, `core-r93-95-calls-answer.md`). Any other view (the till's, `print`, `party-statement` and its PDF, `sources` and source files, `contacts`, …) is 403 `VIEWER_NOT_ALLOWED`. A viewer's and a named approver's reads are recorded before they're answered, a named approver's source files and statement PDFs included (routes `source-file` and `party-statement.pdf`, agent-dev's reading S3-2) (503 `READ_NOT_RECORDED` if that fails; [APPROVALS.md](APPROVALS.md#named-approvers-and-viewers-95)).
- **The envelope.** The same as the approver routes: `{ "success": true, … }`, or `{ "success": false, "error", "code", "details" }` with the HTTP status of the code. Wrong input gives 400 `VALIDATION_ERROR` with `details.field` named as in the query (`from`, `to`, `account`, …). An unknown query parameter is refused too. A missing account or document gives 404 `NOT_FOUND`.
- **Money.** Decimal strings in the company currency (`"48768550.00"`). Foreign amounts are in the account's currency, in fields named `foreign…`. Dates are `YYYY-MM-DD`.

| Route | Returns |
|---|---|
| `GET /api/view/company` | `{ company }`, as `get_company_context` returns it. |
| `GET /api/view/trial-balance?from&to&format=plain\|tt133` | `{ format, trialBalance }`, from `get_trial_balance` (`plain`, the default) or `get_trial_balance_tt133` for `from`..`to`, both inclusive. |
| `GET /api/view/ledger?account&from&to` | `{ ledger }`. See below. |
| `GET /api/view/profit-and-loss?from&to&periodicity&compare&includeClosingEntries&format` | `{ profitAndLoss }`, as `get_profit_and_loss` returns it for `from`..`to`. `periodicity` is `monthly` (the default), `quarterly` or `yearly`; `compare` is `previousPeriod` or `previousYear`; `includeClosingEntries=true` counts posted closing entries (left out by default: the ones the cash flow and equity statements recognise, #49). #42: `&costCenter&project&unassigned&groupBy`: a cost centre (its descendants too) or a project; `unassigned=costCenter` (or `project`) for the rows without one, since a query can't say null (not with a name of the same; 400); `groupBy=costCenter` (or `project`) for a column per value, then Unassigned, then the total (closing entries left out unless asked). See below. |
| `GET /api/view/statutory-forms` | `{ statutoryForms }`, as `list_statutory_forms` returns it. |
| `GET /api/view/statutory-form?form&asOf\|from&to&format` | `{ statutoryForm }`, as `get_statutory_form` returns it: `asOf` for a position form (B01a), `from` and `to` for a period form (B02). Each line has its `trace`, for showing an accountant where a figure comes from; `form.status` says `preview` until the mapping is reviewed. See [docs/statutory-forms.md](../docs/statutory-forms.md). |
| `GET /api/view/period-close?from&to` | `{ periodClose }`, as `get_period_close_check` returns it: drafts, open approvals and unreconciled bank lines dated in the period, whether the trial balance balances, the lock and, at a fiscal year end, its closing entries; `ready`. The lock itself is changed on the approver surface (`POST /api/approvals/period-lock`, APPROVALS.md). |
| `GET /api/view/balance-sheet?date&periodStart&compare&compareDate&format` | `{ balanceSheet }`, as `get_balance_sheet` returns it as at `date`; `periodStart` is optional; `compare` (`previousPeriodEnd`, `sameDateLastYear`) or `compareDate` adds a comparative column. See below. |
| `GET /api/view/general-ledger?from&to&account&party&referenceType&referenceName&limit&offset&format` | `{ generalLedger }`, as `get_general_ledger` returns it: lines across accounts, paged. #42: `&costCenter&project&unassigned&groupBy`, as on the P&L view; each line has its `costCenter` / `project` when set, and `groupBy` adds `byDimension`. See below. |
| `GET /api/view/cash-flow?from&to&periodicity&compare&format` | `{ cashFlow }`, as `get_cash_flow_statement` returns it for `from`..`to`; `periodicity` and `compare` as for the profit and loss. See below. |
| `GET /api/view/allocations?asOf` | `{ allocations }`, as `get_allocation_schedules` returns it as at `asOf`: each prepaid or deferred schedule's monthly amount, posted and remaining, and how the balance accounts tie. |
| `GET /api/view/fixed-assets?asOf` | `{ fixedAssets }`, as `get_fixed_asset_register` returns it as at `asOf`: each asset's cost, accumulated depreciation, net book value and status, the totals, and how the register ties to the ledger. |
| `GET /api/view/changes-in-equity?from&to&compare&format` | `{ changesInEquity }`, as `get_changes_in_equity` returns it for `from`..`to`; `compare` is `previousPeriod` or `previousYear`. See below. |
| `GET /api/view/document/:schemaName/:name?asOf` | `{ document, approvals, batches, history }`. See below. `asOf` (YYYY-MM-DD, default today) dates an invoice's `daysOverdue` (#69). |
| `GET /api/view/dimensions` | #42: `{ costCenters: [{ name, parentCostCenter, isGroup, disabled }], projects: [{ name, party, status, disabled }] }`, as `list_dimensions` has them: the centres flat, a group before its children, disabled ones included and marked. A line takes a centre that isn't a group or disabled, and an open, enabled project. |
| `GET /api/view/vat-invoices?kind=sales\|purchase&from&to` | `{ vatInvoices }`, as `get_vat_invoice_list` returns it. |
| `GET /api/view/vat-return?period&carriedForwardIn&adjustmentDown&adjustmentUp&takenOver&investmentOffset&refundRequested` | `{ vatReturn }`, as `get_vat_return` returns it (#109). A refusal is the tool's envelope, `details.reason` with it (e.g. `VAT_RETURN_FORM_NOT_VERIFIED`). |
| `POST /api/view/pit-return` with the JSON body `{ period, runs, pitAccount? }` | `{ pitReturn }`, as `get_pit_return` returns it (#109). It reads only, and has the same door as the GET views (owner, named approver, viewer; the agent key 403). The read record keeps its kind only (`{ view: 'pit-return', params: {} }`), never the body. `GET` answers 405 `METHOD_NOT_ALLOWED`, `details.reason` `USE_POST` (r183: runs in a URL hit 414 at about 29 employees). A month: `PIT_RETURN_QUARTERLY_ONLY`. |
| `GET /api/view/cit-return?year&rate&nonDeductibleAccounts&priorYearInQ1&citAccount` | `{ citReturn }`, as `get_cit_return` returns it (#109 part 3, r184): 03/TNDN from the books. `nonDeductibleAccounts` is comma-separated (`811-01,6428`). Refusals: a year before 2026, `CIT_RETURN_FORM_NOT_VERIFIED`; a fiscal year not from 1 January, `CIT_RETURN_CALENDAR_YEAR_ONLY`. |
| `GET /api/view/cit-quarters?year&annualEstimate&annualFinalised&priorYearInQ1&citAccount` | `{ citQuarters }`, as `get_cit_quarters` returns it (#109). r183: no deadline date (`deadline.confirmed` false); `priorYearInQ1` leaves an earlier year's tax booked in Q1 out of the 80%. |
| `GET /api/view/gst-register?kind=sales\|purchase&from&to&format` | `{ gstRegister }`, as `get_gst_register` returns it (India, #24). |
| `GET /api/view/gstr-1?from&to&format&table` | `{ gstr1 }`, as `get_gstr1` returns it (India, #24); GSTR-3B is `/api/view/statutory-form?form=IN-GSTR-3B&from&to`. |
| `GET /api/view/1099-totals?year&format&t.<box>` | `{ form1099 }`, as `get_1099_totals` returns it (US, #31); `t.NEC-1a=2000.00` etc. give a box's threshold. |
| `GET /api/view/form-990-summary?fiscalYear&firstTaxYear&firstTaxYearShort&format&stated.<year>&duesOnLine1b` | `{ form990 }`, as `get_form_990_summary` returns it (US nonprofits, #94); `stated.2025=41000.00` gives a year's gross receipts as stated on the page; `duesOnLine1b=4220` (numbers separated by commas) puts those accounts' dues on Part VIII line 1b; `firstTaxYearShort` is `true` or `false`. |
| `GET /api/view/donors?year&party&format` | `{ donors }`, as `get_donor_contributions` returns it (#91, preview): per donor, the year's contributions with value in return, deductible and whether a letter covers them; `format=csv` adds `csv`. |
| `GET /api/view/donor-check?year` | `{ donorCheck }`, as `get_donor_acknowledgment_check` returns it (#91): missing acknowledgments and disclosures. |
| `GET /api/view/donor-restrictions?asOf&status` | `{ donorRestrictions }`, as `list_donor_restrictions` returns it (#90): each restriction, what was contributed, released and is left, in the company's currency; `status` open (default), released or all. A US nonprofit pack company only. A viewer reads it too. |
| `GET /api/view/sales-tax?from&to&format&table` | `{ salesTax }`, as `get_sales_tax_liability` returns it (US, #30). |
| `GET /api/view/bank` | `{ count, accounts }`. See below. |
| `GET /api/view/bank/lines?account&status&from&to&limit` | `{ count, total, truncated, lines }`. See below. |
| `GET /api/view/accounts?account&rootType&includeDisabled` | `{ chart, history }`: `chart` as `get_chart_of_accounts` returns it (`includeDisabled` is `true` or `false`). With `account` (name or code), the tree under it, and `history`: its `AuditRecord`s oldest first (`tool`, `kind`, `before`, `after`, `note` with the agent and reason); otherwise `history` is `null`. |
| `GET /api/view/number-series?schemaName` | `{ numberSeries }`, as `get_number_series` returns it: each document type's default prefix and series, with the next name. |
| `GET /api/view/number-series-history?schemaName&prefix&from&to` | `{ numberSeriesHistory }`, as `get_number_series_history` returns it (#81): the series' draft, posted, cancelled and discarded numbers, in numeric order. Required dates select the original document date, inclusively. |
| `GET /api/view/contacts?party` | `{ contacts, history }`: `contacts` as `get_contacts` returns it (the company's, and with `party` that party's). `history`: the `AuditRecord`s of the party's (or, without `party`, the company's) contact changes, oldest first. An unknown party is 404. |
| `GET /api/view/tax-templates?name` | `{ taxTemplates, history }`: `taxTemplates` as `get_tax_templates` returns it (all, or with `name` that one: rows, total rate, `usedBy`, `frozen`, `defaultFor`). `history`: with `name`, the `AuditRecord`s of its changes, oldest first; otherwise `null`. An unknown name is 404. |
| `GET /api/view/payroll-mappings?name` | `{ payrollMappings, history }`: `payrollMappings` as `get_payroll_mappings` returns it (all, or with `name` that one: the payable, expense and bank accounts, each column with its kind and account, and `sheetHeader`). `history`: with `name`, the `AuditRecord`s of its changes (`PayrollMappingAdded`, `PayrollMappingChanged`), oldest first; otherwise `null`. An unknown name is 404. |
| `GET /api/view/budgets?name` | `{ budgets }`, as `get_budgets`: each budget's name, dates, description, line and account counts; with `name`, that budget with its `lines` and `history` (each change: kind, the lines before and after, `agentId`, `reason`, `at`). An unknown name is 404. |
| `GET /api/view/project-comparison?projects&budgets&format` | As `get_project_comparison` (#93): `{ projects, currency, budgets, budgetsByProject, overlaps, note, income, expense, net }` (`budgetsByProject`: per project, the budgets summed, each `{ name, fromDate, toDate }`; `overlaps`: each set of overlapping budgets, with the one `counted`); each section's `accounts` (per project `budget` or null, `actual`, `percentOfBudget`, `change`) and `total`. `projects` and `budgets` are names separated by commas, or a JSON array of strings. An unknown project is 404; two budgets of overlapping years naming a project are 409 (`details.overlaps`) until `budgets` chooses one of each overlap; overlaps are per project, so a budget that overlaps none for a project always counts for it, and an unchosen budget's lines for other projects still count. |
| `GET /api/view/budget-variance?budget&fromPeriod&toPeriod&account&cumulative&costCenter&project&unassigned&format` | #93: `costCenter` / `project` narrow the lines and rows (a centre with its descendants), `unassigned=costCenter` or `project` those without one; `filters` echoes them. As `get_budget_variance` (#43): `{ budget, fromPeriod, toPeriod, currency, note, rows }`, each row an account (leaf or group, with `level`, `isGroup`, `disabled`, `postedOnGroup`) with per-month `budget`, `actual`, `variance` and its `total`; rows posted on a group itself are their own actual-only row first under the group (`postedOnGroup` true, `isGroup` false; the same `account` as the group row, so key rows by `account` + `postedOnGroup`). `cumulative=true` adds the running figures; `format=csv` adds `csv`. An unknown budget is 404, a month outside it 400. |
| `GET /api/view/expense-claims?employee&status&paidFrom&asOf&advanceAccount&payableAccount&format` | As `get_expense_claims` (#44): `{ asOf, advanceAccount, payableAccount, employees, paidFrom, paidClaimsHidden, note }`, per employee `openAdvance`, `owed`, `inDraft`, `claims` (reference, date, receipts, total, state: awaiting approval / awaiting settlement / posted / cancelled / incomplete, and documents with status and approval: a claim's VAT purchase invoices, its entry, then the entry settling the invoices) and `salaryDeductions` still to take off a salary payment; `flags` (`ADVANCE_CANCELLED`, lead r40: a claim crediting an advance that was cancelled, or an advance credited below zero; `openAdvance` is then 0, never negative); `format=csv` adds `csv` (one row per employee). |
| `GET /api/view/csv-imports?mapping&limit` | `{ mappings, fields, imports, history }`: the CSV import mappings and each document type's fields (as `get_csv_mappings`); `imports`, the completed `import_csv` calls, newest first (at most `limit`, default 100): the mapping, document type, `dryRun`, the file as `{ sha256, characters, lines }`, the totals and the documents made. `history`: with `mapping`, its `AuditRecord`s; otherwise `null`. |
| `GET /api/view/print/:schemaName/:name?language` | `{ print }`, as `print_document` returns it: the PDF of a `SalesInvoice`, `PurchaseInvoice`, `Payment`, `SalesOrder` (an order confirmation) or `PurchaseOrder` (#47) as `pdfBase64`, with `fileName`, `bytes`, `pages`, `sha256` and the print model. `language` is `en`, `vi` or `pl` (the labels; default the company's, #59). Another `schemaName` is 400, an unknown document 404, and text without a font `FONT_MISSING` (400). |
| `GET /api/view/till-receipt/:invoice?language&cashTendered` | `{ receipt }`, as `print_till_receipt` returns it: a till sale's 80 mm receipt as `pdfBase64`, with `fileName`, `bytes`, `sha256` and the receipt model (number, session, lines, totals, coupon, loyalty, payments, change). `language` is `en`, `vi` or `pl`. Cash shows as tendered with the change from the cash payment's stored `cashTendered`, on every reprint; the `cashTendered` parameter is no longer needed, and if sent must equal the stored value (else 400 on the field); with nothing stored it is 400 too (`CASH_TENDERED_NOT_STORED`), and the receipt of such a sale shows cash as recorded with no change. A sale without a till session is 400 (`NOT_A_TILL_SALE`), an unknown one 404. |
| `GET /api/view/statutory-form.pdf?form&asOf\|from&to` | A statutory form (`print_statutory_form`, #108) as a PDF, **the bytes, not JSON**, as the statement PDF below: approver only (a viewer 403), the read recorded first (route `statutory-form.pdf`), `application/pdf`, `Content-Disposition: inline; filename="<form>-<dates>.pdf"`, `nosniff`, `no-store`. Errors are the JSON envelope: an unknown form 404, `to` before `from` 400. |
| `GET /api/view/party-statement.pdf?party&from&to&side&language` | The statement of account (`print_party_statement`, #45) as a PDF, **the bytes, not JSON**: `application/pdf`, `Content-Disposition: inline; filename="statement-<party>-<from>-<to>.pdf"`, `nosniff`, `no-store`. `language` is `en`, `vi` or `pl`. Errors are the JSON envelope: an unknown party 404, `to` before `from` 400. |
| `GET /api/view/sources/:schemaName/:name` | `{ sources, history }`: the source files attached to a `SalesInvoice`, `PurchaseInvoice`, `Payment` or `JournalEntry` (#36), as `list_sources` gives them, and the `AuditRecord`s of their changes. Another `schemaName` is 400, an unknown document 404. |
| `GET /api/view/source-file/:sha256` | The bytes of an attached source file, not JSON: PDF and images inline as their type, XML, CSV and Excel as an `application/octet-stream` download; always `nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, `no-store`. Only a hash some document's `sourceFiles` row names, or one the signed snapshot of a live request names (a pending or approved `AgentApproval` or batch item, not consumed, its document still a draft, and verified by the approval core: not `invalid`, posted or lapsed; the version approved before the file was replaced); 404 otherwise, including after that request is rejected or superseded. Only while the stored file has that hash (409 `FILE_CHANGED`). `X-Source-State` says `attached` (on the document now) or `approved` (only in what the request signed), so a page can show the approved file and the current one side by side. Errors are the JSON envelope. |
| `GET /api/view/quotes?party&invoiced&ordered&limit` | `{ quotes }`, as `list_quotes` returns it: the quotes, newest first, each with the invoices made from it, the sales orders made from it (#75) `orderedAs` (the order it became: the newest confirmed or closed one, else the newest draft; null: none, or all cancelled), `orderedAsStatus` (its status: confirmed, closed or draft; null) and `orderedMore` (how many other orders not cancelled). `invoiced` and `ordered` are `true` or `false`; a draft order counts as ordered. |
| `GET /api/view/quotes/:name` | `{ quote }`, as `get_quote` returns it: one quote's lines, totals and terms, its invoices with their status, and (#75) its `orders` with their status and state (as `get_order` gives it), `orderedAs`, `orderedAsStatus` and `orderedMore`. 404 for an unknown quote. |
| `GET /api/view/orders?side&filter&party&limit` | `{ orders }` (#47), as `list_orders` returns it: `filter` open (default: confirmed with something left), toDeliver, toBill or all; each order with party, dates, status, state, `deliverySide` (#75), total, `signOff` (#53: null on a sales order) and per line what is left to deliver and to bill |
| `GET /api/view/order/:name` | `{ order }` (#47), as `get_order` returns it: header, lines, totals, status, progress per line (ordered, delivered, billed, returned, in drafts, toDeliver, toBill), state (#75: an order with no stock-tracked line, `deliverySide` false, is to bill, partly billed or completed; a closed or cancelled order's is `closed` or `cancelled`, whatever its lines say), the documents made from it, and `signOff` (#53: `{ required, threshold, companyTotal, approval }`, null on a sales order) |
| `GET /api/view/price-lists?for&includeDisabled` | `{ priceLists }`, as `list_price_lists` returns it: each list, what it is for, enabled, and how many rates. `for` is `Sales` or `Purchases`; `includeDisabled` is `true` or `false`. |
| `GET /api/view/price-lists/:name` | `{ priceList }`, as `get_price_list` returns it: the list's rates by item and unit. 404 for an unknown list. |
| `GET /api/view/units` | `{ units }`, as `list_units` returns it: each unit and whether it is whole, and every item conversion (item, stock unit, unit, factor). |
| `GET /api/view/leads?status&limit` | `{ leads }`, as `list_leads` returns it: leads by name, with status, email, mobile and the customer made from each. |
| `GET /api/view/leads/:name` | `{ lead }`, as `get_lead` returns it. 404 for an unknown lead. |
| `GET /api/view/recurring?asOf&template` | `{ recurring }` (#41): as `list_recurring_templates` returns it (each template's type, party or first account, schedule and in words, disabled, ended, next due, `dueAsOf`, the last drafted and its status); with `template`, as `get_recurring_template` (its body and every run). `asOf` defaults to today. Each template also gives `lastChange`: its last `RecurringTemplateChanged` record (`{ auditRecord, tool, note, at }`), or null (lead r66). |
| `GET /api/view/pricing-rules?item&includeDisabled` | `{ pricingRules }`, as `list_pricing_rules` returns it. |
| `GET /api/view/coupon-codes?pricingRule&includeDisabled` | `{ couponCodes }`, as `list_coupon_codes` returns it: each code with its rule, dates, use limit, uses and remaining. |
| `GET /api/view/loyalty-programs?includeDisabled` | `{ loyaltyPrograms }`, as `list_loyalty_programs` returns it. |
| `GET /api/view/customer-loyalty/:party` | `{ customerLoyalty }`, as `get_customer_loyalty` returns it: the customer's program, `redeemable` points as at `asOf`, the recorded `points`, and the entries. `?asOf=YYYY-MM-DD` is the day redeemable points are counted at (give the invoice date: expired points and points other posted redemptions use don't count); it defaults to today on the server, and the answer says which day it used (`asOf`). |
| `GET /api/view/agent-actions?limit&before&referenceType&referenceName` | `{ count, actions, nextBefore }`, as `list_agent_actions` returns them, newest first (calls in the same millisecond by key, in code-unit order), without request or response bodies. `limit` defaults to 50 (at most 1000). For the next page, pass `nextBefore` as `before`; it is `null` on the last page. `referenceType` and `referenceName` (either or both) keep only the calls on that document, e.g. `?referenceType=JournalEntry&referenceName=JV-1004` for the draft and the posting of one entry, with their `reason`; paging works the same under them. A name with no calls gives an empty list, not an error. |
| `GET /api/view/party-statement?party&from&to&side&format` | `{ partyStatement }`, as `get_party_statement` returns it (#45): the opening balance at `from`, each document in date and posting order with a running balance, the closing balance at `to` (the party's ledger balance on its control accounts), and `ageing` as at `to` (buckets, `onAccount`, `total`, `difference` 0, `items`). `side` only for a party in both roles. `format=csv` gives `csv` (the lines, then the ageing) in place of the lines. |
| `GET /api/view/overdue?asOf&minDaysOverdue&side` | `{ overdue }`, as `list_overdue` returns it: open documents past due as at `asOf`, by party, with days overdue and outstanding. Customers by default; `side=payable` for suppliers. |
| `GET /api/view/stock-ledger?toDate&fromDate&item&location` | `{ stockLedger }`, as `get_stock_ledger` returns it (#18): every stock entry to `toDate` (from `fromDate`), in valuation order, with the value it adds and the item's balance quantity and value at that location after it, and its document. `item` and `location` narrow it. |
| `GET /api/view/stock-balance?asOf&item&location` | `{ stockBalance }`, as `get_stock_balance` returns it: quantity and value per item and location as at `asOf`, the `total`, and the `valuationMethod`. |
| `GET /api/view/batch?batch&asOf` | `{ batch }`, as `where_is_batch` returns it (#20): the batch's quantity and value per location as at `asOf`, the totals, and its movements. 404 for an unknown batch. |
| `GET /api/view/serial?serialNumber&asOf` | `{ serial }`, as `where_is_serial` returns it: its location, `inStock`, `status`, `consistent` and movements. |
| `GET /api/view/item-batches?item&asOf` / `GET /api/view/item-serials?item&asOf` | `{ itemBatches }` / `{ itemSerials }`, as `batches_of` / `serials_of` return them. |
| `GET /api/view/group-account-references` | `{ groupAccountReferences }`, as `list_group_account_references` returns it: the settings and masters that name a group account, each with its fix, and the entries already on groups. |
| `GET /api/view/received-not-billed?asOf` | `{ receivedNotBilled }`, as `get_received_not_billed` returns it: goods received not yet invoiced by receipt as at `asOf`, the price differences, the unattributed, the balance and `ties`. |
| `GET /api/view/stock-value-tie?asOf` | `{ stockValueTie }`, as `get_stock_value_tie` returns it: the stock's value against the stock in hand accounts' ledger balance as at `asOf`, each account's balance, the `difference`, and `ties`. |
| `GET /api/view/tills` | `{ tills }` (#21): each till (a `POSProfile`; with none, one till with `name: null`), its cash account, location, customer, denominations of the company currency, payment methods with their accounts and types, weight-barcode settings, its `openSession`, and (#73) its `lastClose` `{ session, closingTotal, cashOut, expected }`: its last posted or closed session and the cash it left in the till, which the next opening count is measured against (null: the till has had none). Also `signedIn`: `{ role: "approver" }` or `{ role: "cashier", cashier: { id, fullName } }`, as `/api/session` says. See "The till" below. |
| `GET /api/view/till-sessions?status&till` | `{ sessions }`, as `list_till_sessions` returns it, newest first, each with `takings` and `takingsTotal` (#73, as the session gives them). `status`: `open`, `closingRequested`, `approved`, `posted`, `rejected`, or `closed` (nothing to post). |
| `GET /api/view/till-sessions/:name` | `{ session }`, as `get_till_session` returns it: counts, sales (returns and discarded ones with who and why), expected cash per method while open, `closingTotal`, `difference`, the batch's till `section`, and the `tie` once posted (or closed with nothing to post). #73: `takings` per payment method at every status (`method`, `type`, `account`, `taken`, `refunded`, `net`; a Cash row's `account` is the session's cash account, where its payments post, as in `expected`) and `takingsTotal`; the opening as measured, `expectedFrom`, `expectedAtOpen` and `openingDifference`, against the till's last close and null for a till's first session (`ledgerAtOpen`, the cash account's balance, is information only). 404 `TILL_SESSION_NOT_FOUND`. |
| `GET /api/view/till-items?till&search&barcode` | `{ items }`: sellable items whose name contains `search`, or whose barcode, item code or name is `barcode` exactly (the page splits a weight barcode by the till's `weightBarcode` first), at most 200, with rate, unit, tax, `stocked`, `trackedBy` and, for a stocked item, `available` at the till's location net of the open session's shipments not yet posted. |
| `GET /api/view/till-return-source?session&invoice` | `{ source }`: a sale to return: `posted`, `sameSession`, its customer, and its lines with `sold` and `returnable` quantities (less earlier returns, posted and draft, counted per line the core's way: #66) and rate. A sale of this session not yet posted is discarded instead. 404 for an unknown invoice. #65 P2: for a cashier's sign-in, only a posted, uncancelled till sale (any session's), and only in their own session (another's 403, an unknown one 404); anything else is the unknown invoice's 404 (lead r122b). |

## Number series history (#81)

`schemaName`, the exact series `prefix`, `from` and `to` are required. The answer's shape is `NumberSeriesHistoryView` in `viewTypes.ts`: `numberSeriesHistory` has the query fields and `numbers`. Each number gives `schemaName`, `prefix`, numeric `number`, document `name`, `date`, `status` (`draft`, `posted`, `cancelled`, `discarded`) and `discarded` (null for a document).

A discarded number's `discarded` gives `at` (ISO time), `by`, the stated `reason`, and `auditRecord`. The original document date selects the range, so discarding a backdated draft today explains the gap in that document's period. The event is an insert-only `AuditRecord` (`NumberSeriesDiscarded`), committed with the deletion. This includes a till sale's invoice, payment and shipment drafts. The number is never freed, nothing posts, and discarded drafts stay out of document lists and the ledger. Reading writes nothing; it uses the same owner authentication as the other views.

Replacing a till's closing-entry draft also records its old journal number, with reason "the closing entry was drafted again". A payment or credit-note draft deleted because the core changed it after saving records "the core changed the draft after saving"; a VAT import's deleted draft records the source-total mismatch. Each records the caller and commits its event with deletion. Blank or absent discard reasons read as `null`.

Existing company files open without rewriting names or approval content. Events are recorded for discards made from this version onward; this view does not invent explanations for earlier unrecorded gaps or unused numbers skipped by a series configuration change. An unknown series, or one belonging to another document type, gives `404 NOT_FOUND` on `prefix`; invalid or reversed dates give `400 VALIDATION_ERROR`.

Direct model calls and scripts are outside the recorded discard tools: in particular, the legacy `Invoice.afterDelete` payment cascade and `Invoice._deleteCancelledStockTransfers` cleanup do not supply a caller or reason and create no series event of their own. The latter deletes cancelled transfers, not draft discards. Master-data deletions (accounts and statement classifications) consume no number-series number.

## The ledger

`account` is an account name or code (`1121-02`, `64227`, or a name starting with its code). `from` and `to` are required.
- **A group account** (`1121`, `642`) gives the lines of all its leaf accounts together, so a TT133 trial balance row can open its ledger. `accounts` lists the leaves, and each line names its `account`. Rows posted on the group itself or on a subgroup are included too, as the trial balance counts them. Older books can have them, from an account that became a group after it was posted to.
- **Only posted, live rows:** `reverted = false`, as the trial balance sums them. A cancelled document and its reversal are both left out. Each row is dated by the calendar day of its ledger date, the way the trial balance buckets it.

```json
{
  "account": "1121-02 Ngân hàng B (VND)", "isGroup": false, "accounts": ["1121-02 Ngân hàng B (VND)"],
  "rootType": "Asset", "currency": "VND", "foreignCurrency": null,
  "from": "2026-02-01", "to": "2026-02-28",
  "openingBalance": "50003117.00",
  "totals": { "debit": "0.00", "credit": "1234567.00" },
  "closingBalance": "48768550.00",
  "count": 1,
  "lines": [
    { "date": "2026-02-10", "referenceType": "JournalEntry", "referenceName": "JV-1003",
      "account": "1121-02 Ngân hàng B (VND)", "party": null, "remark": "remark FEE-1",
      "debit": "0.00", "credit": "1234567.00", "balance": "48768550.00" }
  ]
}
```

- **Balances** are net, debit positive (a credit balance is negative). `openingBalance` covers every live row before `from`. `closingBalance` = opening + debits − credits, and equals the trial balance's closing for the same period (`closingDebit − closingCredit`). The test checks this for every account in the trial balance.
- **Lines** are in date order, then in the order they were posted. `remark` is a journal entry's `userRemark` or a payment's `referenceId`. An invoice has no remark, so it is null.
- **A foreign-currency account** (or a group whose leaves share one currency other than the company's) also gives `foreignCurrency`, `foreignOpeningBalance` and `foreignClosingBalance`, and on each line `foreignDebit`, `foreignCredit` and `foreignBalance`.
- There is no paging. A year of a busy account is a few thousand lines.

### From a statement figure (#72)

A statement figure opens this ledger with the query its column gives (see "Drill-down" below). These optional parameters select rows as the statements do:
- **`costCenter`, `project`, or `unassigned=costCenter|project`:** only the rows of that cost centre (a group centre takes the centres under it) or project, or the rows with none. This is the general ledger's and the P&L's filter. An unknown name gives 404 `NOT_FOUND`, and naming a centre together with `unassigned=costCenter` gives 400.
- **`closingEntries=excluded`:** leaves out posted closing entries, the ones the P&L, cash flow and equity statements leave out (#49). The default is `included`, as the trial balance counts them.
- **`since=fiscalYear`:** the opening counts from the start of the fiscal year that contains `from`, so an income or expense account opens at its year so far, not at every year before it. The default is `all`: every row before `from`.

The answer also has:
- `label` on the account and on each line (#48);
- `movement` = debits − credits;
- `filters`: `{ costCenter, project, closingEntries, since }`, where a centre or project is its name, `"unassigned"`, or null for none;
- `openingFrom`: null, or the fiscal year's start under `since=fiscalYear`;
- for a group, `accountBalances`: one row per leaf (and per group or subgroup with rows of its own), each with `account`, `label`, `openingBalance`, `debit`, `credit` and `closingBalance`. They add up to the group's figures.

Without the new parameters it is the ledger above, and it equals the trial balance. testStatementDrillDown checks every combination against a recompute from the raw ledger rows.

## The financial statements

The routes return the agent tools' results; `format=csv` (default `json`) gives the CSV layout described in [README.md](README.md#financial-statements). All use live rows only and amounts in the company currency.

**Their shapes (#77)** are declared in `agent-tools/viewTypes.ts`, which imports nothing, so a page can import it: each tool's answer (`ProfitAndLossAnswer`, `CashFlowCsvAnswer` and the rest, pinned to core's own types) and each view's (`ProfitAndLossView`, `ProfitAndLossByDimensionView`, `BalanceSheetView`, `CashFlowView`, with the drill-down below). `testStatementKeyWalk` checks real answers against them key by key.

**Defaults (#72).** The views, but not the agent tools, fill in missing dates. "Today" is the server's clock.
- **Profit and loss, cash flow:** without `to`, today; without `from`, the start of the fiscal year that contains `to`. So with no dates, the year to date.
- **Balance sheet:** without `date`, today.
- The dates used are in the answer (`fromDate`, `toDate`, `date`).

**One column (#72).** `periodicity=none` (P&L and cash flow) gives one period, the whole range, whatever its length. `yearly` splits a range longer than a year.

**Drill-down (#72).** In `json`, every column carries `ledger`: the query that opens a row's ledger (`/api/view/ledger?account=<the row's account>&<ledger>`). The ledger adds up to the figure.
- **Profit and loss:**
  - Each `periods[i]` and `comparative.periods[i]` has a `ledger`. The whole range has the top-level `ledger`, and the comparison's whole range `comparative.ledger`.
  - With `groupBy`, each `columns[i]` has a `ledger`: the centre or project, or `unassigned` for Unassigned.
  - The query carries the dates, the request's centre or project, `closingEntries=excluded` (`included` with `includeClosingEntries=true`) and `since=fiscalYear`.
  - The figure is the ledger's `movement` for an expense, and −`movement` for income.
  - `income.totalAccount` and `expense.totalAccount` name the root account whose row equals the section total, when there is one root, else null. Net profit opens no ledger.
- **Balance sheet:**
  - `ledger` (and `comparative.ledger`) is `{ from: periodStart, to: date }`. A row's balance is the ledger's `closingBalance` for an asset, and −`closingBalance` for a liability or equity.
  - The period's profit opens the P&L instead: `equity.profitAndLoss` (and `equity.comparative.profitAndLoss`) is a `/api/view/profit-and-loss` query that counts closing entries, as the balance sheet does. Profit brought forward opens nothing.
  - `asset.totalAccount` and `liability.totalAccount` work as for the P&L.
- **Cash flow:** each period's `ledger` (and the top-level and comparative ones) is `{ from, to, closingEntries: 'excluded' }`, as the statement leaves closing entries out.
  - **Cash lines:** it opens the ledgers of `basis.cashAccounts`. Their openings and closings add up to `openingCash` and `closingCash`. An opening entry dated the period's first day (`basis.openingEntries`, #85) is in `openingCash` but on the ledger's first day, so there the openings plus its rows on cash make `openingCash`, and an account row's `moved` includes its rows.
  - **Account rows** (r81): it opens the row's `account`. Each account row also has `moved` (`amounts`, `total`, and `comparative`), and its figure is −`movement` − `moved` for that period. `moved` is the part of the account's movement the statement shows somewhere other than this row, so it is 0 unless the statement splits the account: a fixed-asset disposal's cost, accumulated depreciation and gain go to the disposals line (and the gain out of operating), an income or expense account's movement is in net profit, and a revaluation's difference on a non-cash balance-sheet account (a foreign loan, receivable or payable) goes to the `unrealisedExchange` adjustment, so the account's own row and its row on that adjustment both show a `moved`: a EUR loan received at 5,500 and revalued to 6,000 shows 5,500 on `borrowings` (`moved` 500) and 500 on `unrealisedExchange` (`moved` 5,500): on each row the figure + `moved` is 6,000, the loan's whole −`movement`. An account classified on `unrealisedExchange` itself shows on it once, with nothing moved. A realised difference on an investing or financing item (#78) is split the same way: a EUR 1,000 loan booked at 25,000,000 and repaid at 26,000,000 shows −26,000,000 on `borrowings` (`moved` 1,000,000) and 1,000,000 on `realisedExchange` (`moved` −26,000,000): on each row the figure + `moved` is −25,000,000, the loan's whole −`movement`.
  - **The rows themselves:** line totals open nothing, and neither does the exchange effect. A revaluation on cash is the exchange effect, not an account row.

**Profit and loss.** Each period has a `label` for its column (`2026-10` for a calendar month, otherwise `from..to`). A page shows `income.accounts`, then `income.total`, then `expense.accounts`, `expense.total`, and `netProfit`. Each account has `level` (0 for a root) for its indent, `isGroup` (a group includes the accounts under it), `amounts[i]` for `periods[i]` and `total`, and `rootType`, `accountType` and `accountNumber`. With `compare`, the top-level `comparative` gives `compare`, `fromDate`, `toDate` and `periods`, and every account, section total and `netProfit` has `comparative: { amounts, total }` for those periods (0 where the comparison period has nothing); without it, `comparative` is `null`.

```json
{
  "fromDate": "2026-10-01", "toDate": "2026-12-31", "periodicity": "monthly", "currency": "USD",
  "periods": [{ "label": "2026-10", "fromDate": "2026-10-01", "toDate": "2026-10-31" }, …],
  "income": {
    "accounts": [{ "account": "Income", "parentAccount": null, "level": 0, "isGroup": true,
                   "amounts": ["1200.00", "300.00", "0.00"], "total": "1500.00" }, …],
    "total": { "amounts": ["1200.00", "300.00", "0.00"], "total": "1500.00" }
  },
  "expense": { "accounts": […], "total": { "amounts": ["450.00", "0.00", "0.00"], "total": "450.00" } },
  "netProfit": { "amounts": ["750.00", "300.00", "0.00"], "total": "1050.00" }
}
```

**Balance sheet.** `asset`, `liability` and `equity` each have `accounts` (as above, with one `balance`) and `total`. `equity` also has `accountsTotal` (its accounts only), `profitBroughtForward` and `profitForPeriod`; its `total` includes both. Then `totalAsset`, `totalLiability`, `totalEquity`, `totalLiabilityAndEquity` and `balanced`. With a comparison, each account also has `comparativeBalance`, each section `comparativeTotal`, `equity.comparative` the equity figures, and the top-level `comparative` gives `compare` (`date` for a given `compareDate`), `date`, `periodStart` (the start of the fiscal year containing it) and the comparative totals with `balanced`; without one, `comparative` is `null`. Some charts have no Equity root (India's capital is a liability): `equity.accounts` is then empty and the equity section holds only the profit.

**General ledger.** The same lines as the ledger view (`date`, `account`, `party`, `referenceType`, `referenceName`, `remark`, `debit`, `credit`, `balance`), across accounts.
- **Filters** are optional and combine. `account` is a name or code, and a group takes every account under it (`filters.accounts` lists its leaves). `referenceType` is one of `SalesInvoice`, `PurchaseInvoice`, `Payment`, `JournalEntry`, `Shipment`, `PurchaseReceipt` or `StockMovement`: every type that posts (the posting gate's `POSTING_SCHEMAS`).
- **Balances.** `openingBalance` covers the matching rows before `from`, `totals` every matching line in the period, and `closingBalance` = opening + debits − credits.
- **Paged.** `limit` defaults to 500 (at most 5000) and `offset` to 0; pass `nextOffset` as `offset` for the next page (`null` on the last). `count` is all the lines. `broughtForward` and `carriedForward` are the running balance before and after the page.
- An unknown `account` or `party` gives 404 `NOT_FOUND`.

**Cash flow.** `periods` and `comparative` as the profit and loss. `operating.netProfit`, then `operating.adjustments` (non-cash items) and `operating.workingCapital`, each a list of lines; `investing.lines`, `financing.lines`; each section has a `total`. A line has `line` (its key), `label`, `amounts[i]` for `periods[i]`, `total` (and `comparative`), and its `accounts`, each with its own amounts: indent them under the line. `unclassified.accounts` is normally empty; show it when it is not, with `basis.unclassified`. Then `netCashFromActivities`, `exchangeEffect` (the effect of exchange rate changes on cash), `netChange`, `openingCash` and `closingCash` (`amounts` per period; `total` is the first opening or the last closing), and `reconciles`. `basis` is the classification behind the page: `chart`, `cashAccounts`, `accounts` (each balance-sheet account's `section`, `line` and `source`: `company`, `chart`, `accountType` or `equity`), `unclassified`, `settings`, `closingEntries` and `revaluationEntries`.

```json
{
  "fromDate": "2026-01-01", "toDate": "2026-12-31", "periodicity": "yearly", "method": "indirect", "currency": "USD",
  "periods": [{ "label": "2026-01..2026-12", "fromDate": "2026-01-01", "toDate": "2026-12-31" }],
  "operating": {
    "netProfit": { "amounts": ["795.75"], "total": "795.75" },
    "adjustments": [{ "line": "depreciation", "label": "Depreciation and amortisation", "amounts": ["600.00"], "total": "600.00",
                      "accounts": [{ "account": "Accumulated Depreciation", "amounts": ["600.00"], "total": "600.00" }] }],
    "workingCapital": [{ "line": "receivables", "label": "Trade receivables", … }],
    "total": { … }
  },
  "investing": { "lines": [{ "line": "fixedAssets", … }], "total": { … } },
  "financing": { "lines": [{ "line": "borrowings", … }, { "line": "ownerContributions", … }], "total": { … } },
  "unclassified": { "accounts": [], "total": { "amounts": ["0.00"], "total": "0.00" } },
  "netCashFromActivities": { … }, "exchangeEffect": { … }, "netChange": { … },
  "openingCash": { … }, "closingCash": { … }, "reconciles": true,
  "basis": { "chart": "Standard", "cashAccounts": ["Bank", "Cash", "EUR Bank"], "accounts": [ … ], "unclassified": [], … }
}
```

**Changes in equity.** `columns` lists the components the chart has, then `unclosedProfit` (the profit not yet closed into an equity account), each with a `label`. `rows` in order: `opening`, `profit`, `contributions`, `distributions`, `other`, `profitClosed`, `closing`; each has `label`, `amounts` by column key and `total`. `accounts` gives each equity account's component, movement and its figure on each row, and `closingEntries` the closing entries in the period. With `compare`, `comparative` has the comparison's `fromDate`, `toDate`, `rows`, `accounts` and `closingEntries`; without it, `null`. `basis.accounts` shows each equity account's `component`, `movement` and `source`.

## One document

`schemaName` is one of `SalesInvoice`, `PurchaseInvoice`, `Payment`, `JournalEntry`, `Shipment`, `PurchaseReceipt` or `StockMovement` (#18), or (#53) `SalesOrder` / `PurchaseOrder`.

- **How an invoice came to owe what it owes** (#69, sales and purchase invoices, credit notes included). It is derived from stored rows; nothing is stored for it.
  - **`settlements`**, oldest first, each `{ date, kind, schemaName, name, method, amount }`. `amount` is what it took off what's owed, in the company currency. `kind` is one of:
    - `payment`: a posted payment's row for it; `method` is the payment's method;
    - `creditNote`: a posted credit note, by what it took off the invoice. That is min(what was owed then, the note's total): the rest stays on the note, owed back. It isn't stored, so it is derived as the note's |total| − its |outstanding| − what was refunded or settled against the note. On a foreign invoice it is the note's whole total, as `foreignInvoicePosition` counts it;
    - `journal`: a posted journal line naming it, net (a sales invoice's credit − debit, a purchase invoice's debit − credit);
    - `revaluation`: the same, for a line of an Exchange Rate Revaluation entry (`create_draft_revaluation` with `invoices`): what restating it at the closing rate moved. On an invoice it is negative when it raised what is owed. No foreign amount moves (`foreignAmount` "0.00");
    - `loyalty`: the loyalty points it redeems.
  - **On a foreign invoice** (#5), each row also gives `foreignAmount`, in the invoice's currency. Foreign invoices are settled by journal entries, never payments.
  - **On a credit note**, every row's `amount` is a magnitude (`abs()`): what it took off what is owed back. A revaluation row there doesn't say by its sign whether it raised or lowered it.
  - **`waitingPayments`:** the drafts that would settle it, each `{ date, kind, schemaName, name, method, amount, approval }`. `kind` (r145) is what `settlements` will list it as once posted: `payment`, `creditNote` (a draft note, for its whole total: what it takes off is decided when it posts), `journal` or `revaluation` (a restatement waiting to post is still the owner's to approve). `approval` is its newest approval, open or not (D1 (a), lead r162): `{ id, kind: "single" | "batch", status, effectiveStatus }`. It is a single approval in any status, or the batch holding the draft unposted (not a superseded one: its replacement is newer), whichever was asked last. `status` is as stored (`pending`, `approved`, `rejected`); `effectiveStatus` is what the approval's detail says (`stale` once the draft changed, `lapsed`, `unused`, `invalid`, `unverifiable` when it was approved with an approver key replaced since (#87), or the status). null means it was never sent for approval. On a foreign invoice (r146) a waiting row also gives `foreignAmount`, as the row it becomes once posted: a draft note's whole total, a journal line's foreign net (a revaluation's "0.00"). A draft payment can't name a foreign invoice.
  - **`stillOwed`:** its outstanding, as a positive figure (null for a draft).
  - **`owedTies`:** whether the base grand total less every settlement equals `stillOwed`. On a foreign invoice the check is in its currency, against `foreignOutstanding`. Null for a draft.
  - **`daysOverdue`:** the days past its due date (else its date, as `list_overdue` ages) as at `asOf`. Null when nothing is owed or it isn't past due.
  - **A credit note also gives `appliedToOriginal`** `{ name, amount }`. Its `settlements` are its refunds, and `owedTies` checks |total| − applied − refunds = what is owed back.
- **`history`** (#69), oldest first, each `{ at, event, by, ref }`:
  - `drafted`: by the first agent call that named it, else the person who drafted it in the UI, else unknown (`by` null);
  - for each single approval and batch: `requested` (with `effectiveStatus`, so an unused or lapsed one says so), `approved` or `rejected`, then `posted`, `cancelled` (a cancel's) or `confirmed` (#53). `ref` is the APR or APB.
    - A single's `requested` also has `again: true` when it was asked again in the approval UI (`by` is who pressed), and `askedAgainAs`, the newer request for the same document and action, when there is one and this one didn't post (#87).

- **An order** (#53) is as `get_order` gives it, without its progress and documents (`GET /api/view/order/:name` has those). It includes its `signOff`, and its `approvals` are its `confirm` approvals, each with `order`: what it signed (party, date, currency, `exchangeRate`, line count, `netTotal`, `grandTotal`, `companyTotal`) and the order's `status` now. No ledger entries: an order posts nothing.

- **A stock document** (Shipment, PurchaseReceipt, StockMovement, #18) has its own shape: `status` (`Draft`, `Posted`, `Cancelled`; no payment status), `date`, the party (a receipt or shipment) or `movementType`, each line's `item`, `location` (or `fromLocation` / `toLocation` and `account` on a movement), `quantity` and `unit` (and `inUnit` for a line given in another unit), `rate` and `amount`, the `total`, `posting` (the accounts and amounts it posts or will post, as its approval signs them: amounts rounded to the currency's minor unit, as the core keeps them), `ledgerEntries` and `stockLedgerEntries` (each entry's quantity and value). No taxes, net total or outstanding amount.
- **The links between invoices and receipts or shipments** (#19), present only when there are any:
  - **An invoice:**
    - `madeFrom`: the receipt or shipment it was drafted from (`{ schemaName, name }`);
    - `stockTransfers`: those drafted from it, each `{ schemaName, name, status }` with status `Draft`, `Posted` or `Cancelled`;
    - once posted, `notTransferred`: per item, `{ item, quantity }`, the quantity not yet received or shipped, in the stock unit (`[]` once all of it has). #42: an item on lines of different cost centres or projects has an entry per centre and project, with `costCenter` / `project` (each only when set).
  - **A receipt or shipment:** `madeFrom` (its invoice), else `invoices` (the invoices drafted from it, with status).
- **`document`** is the document as the agent tools serialise it. It has its status (`Draft`, `Submitted`, `Cancelled`, or an invoice's payment status), its fields and lines, a journal entry's generated exchange-difference line (`isExchangeDifference`), and `ledgerEntries` for a posted document (with `reverted` on a cancelled one). A payment also gives its `for` rows. #42 P4: each line, and each ledger row, has `costCenter` and `project` when set (the default a line took included), and no key when not.
- **`approvals`**: the single approvals for it, with the action (`submit`, `cancel`, or `confirm` for an order, with its `order`), status and `effectiveStatus`, `unused` (for an approved one never used, `effectiveStatus: "unused"`: `{ because: posted | cancelled | discarded, by, message }`, `by` the approval used when it was a single one; else null), request, decision and `posted`. Snapshots are not included; read them at `/api/approvals/:id`.
- **`settledBy`** (invoices only): the posted journal entries that settle it from an amount on account (`against` lines, see JOURNAL_RECIPES.md §9), by name.
- **`contacts`** (invoices only, #10): `{ party, company }`, the party's and the company's email, phone and address as `get_contacts` gives them (`party` is `null` if the invoice names none). They are the current values. **`document.addresses`** (#50) is what the invoice itself shows: `{ source, party, company }`, the addresses it was posted with (`source: "posted"`, kept on the invoice and unchanged by a later change to the party's or company's address), or for a draft (or an invoice posted before #50) the live ones (`source: "live"`); each with its postal fields, `lines` and `formatted`.
- **`sources`** (#36): the source files attached to it, `[{ fileName, mediaType, bytes, sha256 }]` sorted by file name; each is at `/api/view/source-file/:sha256`.
- **`importSource`** (#22): where `import_csv` made it from, `{ mapping, number, importedAt }` (`number` is the source invoice number, or null without one), or `null` for a document not imported. It's read from the import record, outside the document's content, so it is never signed and never makes an approval stale. The approver batch detail (`GET /api/approvals/APB-…?items=1`) carries the same `importSource` on each item.
- **`batches`**: the batches it is an item of, with the batch status, its decision, the item id and position, and `postedFromBatch`.

**A foreign-currency invoice** (#5) also gives `exchangeRate`, `companyCurrency`, `baseGrandTotal` (the company amount) and `foreignOutstanding` (still owed in its currency); its other amounts are in its `currency`, except `outstandingAmount` (company currency). A page shows both currencies and the rate.

## The bank

`/api/view/bank` gives one entry per leaf account of type Bank, by name:

```json
{ "account": "1121-02 Ngân hàng B (VND)", "currency": "VND", "foreign": false,
  "ledgerBalance": "48768550.00", "baseLedgerBalance": "48768550.00",
  "latestStatement": { "name": "BST-…", "date": "2026-02-20", "closingBalance": null,
                       "ledgerBalance": "48768550.00", "difference": null, "reconciled": null },
  "unreconciledLines": 1 }
```

- **`ledgerBalance`** is the account's balance over all its live rows, in its own currency: the foreign balance on a foreign account, where `baseLedgerBalance` is the same rows in the company currency.
- **`latestStatement`** is the statement with the latest end date, through `get_bank_reconciliation`: the ledger at its date, its closing balance and the difference. It is `null` when the account has no statement. `closingBalance`, `difference` and `reconciled` are `null` for a statement imported without balances.
- **`unreconciledLines`** counts the account's lines that are not reconciled yet (`Unreconciled` or `Drafted`), on all its statements.

`/api/view/bank/lines` lists statement lines oldest first, as `list_unreconciled_bank_lines` serialises them, plus `match`: `{ schemaName, name }` for the payment or journal entry the line is reconciled or drafted to, or `null`.
- `account` is optional; when given, it is a bank account by name or code.
- `status` is `unreconciled` (`Unreconciled` or `Drafted`), `reconciled`, or `all` (the default).
- `from` and `to` are optional, and inclusive.
- `limit` defaults to 500 (at most 5000). `total` is the number of lines matching, and `truncated` says when there are more than `limit`.

## The till (#21)

**Setting up a till** is done through agent tools (README): `set_till_settings` (default customer, location, weight barcode, payment methods' accounts, cash and over/short accounts), `update_party_account` (a customer's receivable account), and `create_item` / `update_item` (`barcode`). A sale's lines may be in a fractional unit (a Kg item at 1.25): its shipment takes the stock unit, or the unit it was sold in when that is a conversion. The price answer's parts add up: lines = `netTotal`; `netTotal` − `discountTotal` + `taxTotal` − `loyalty.amount` = `grandTotal`.

The till's pages write through `POST /api/till/...` on the approver token, as the approval routes do (pos decision 3: a till is the Human's), or (#65 P2) a cashier's sign-in of the company: in their own sessions only, the server setting who acted, and the approver never selling or taking a return in a cashier's session (`docs/several-companies.md`, "Cashier sign-ins", has the rules and codes: `SESSION_NOT_YOURS`, `SESSION_CASHIER_ONLY`). The till's views take a cashier too; their `till-sessions` lists their own, and each session gives `cashierLogin` / `closedByLogin`. No token is 401; the agent token is 403. Agents only read: `list_till_sessions`, `get_till_session`. Every write takes an `idempotencyKey` and runs in the tools' queue. A repeat with the same key and body (two at once included) answers what the first did with `replayed: true`. The same key with another body is 409 `IDEMPOTENCY_CONFLICT`. Each write runs in one transaction: a refusal records nothing.

| Route | Body | Answer |
|---|---|---|
| `POST /api/till/sessions` | `openedBy`, `openingCount: {denomination, count}[]`, `till?` (a POS profile's name; omitted: the only profile, or the company's unnamed till when there is none; with several, 400 `VALIDATION_ERROR` on `till`, listing them in `details.tills`) | `{ replayed, session: { name, cashAccount, openingTotal, ledgerAtOpen, openingDifference, expectedAtOpen, expectedFrom, lastClose, message } }`. #73: measured against the till's last close (`lastClose`, as `tills` gives it); for a till's first session `openingDifference`, `expectedAtOpen`, `expectedFrom` and `lastClose` are null |
| `POST /api/till/sessions/:name/price` | `customer`, `lines: {item, quantity, rate?}[]` (a `rate` left out is the item's, as `till-items` shows it; also on `…/sales`), `coupon?`, `redeemLoyaltyPoints?` | `{ priced }`: lines, totals, coupon, loyalty and `grandTotal` as core prices them; nothing saved |
| `POST /api/till/sessions/:name/sales` | as `price`, plus `draftedBy`, `payments: {method, amount}[]` (cash net of change; they sum to the total), `cashTendered?` (the cash handed over: only with a cash payment, and at least the cash part; else 400 `CASH_TENDERED_NOT_CASH` / `CASH_TENDERED_SHORT`. Stored on the sale's cash payment, as core's `Payment.cashTendered`: what was handed over less any other cash payments), `expectedGrandTotal?` | `{ replayed, sale: { invoice, payments, shipment, change, cashChange, receipt } }`. The invoice, its payments and its shipment (stock lines, at the till's location) are drafted together. `cashChange` is the change read from the stored payments (core's `Payment.cashChange`); with a split tender it comes from the cash part only. `receipt` is the till receipt's model (`print_till_receipt`) plus `pdf`, the link the page prints: `/api/view/till-receipt/<invoice>`. It carries no `cashTendered`: the cash handed over is stored on the sale's cash payment, and the receipt reads it from there, so every reprint shows the stored change |
| `POST /api/till/sessions/:name/sales/:invoice/discard` | `discardedBy`, `reason` | `{ replayed, sale: { discarded } }`: the sale's drafts deleted, an `AuditRecord` keeps them with who and why |
| `POST /api/till/sessions/:name/returns` | `draftedBy`, `returnAgainst` (a posted sale; for a cashier, a posted till sale, else the unknown invoice's 404), `lines: {item, quantity}[]` (#66: an item's quantity is shared over its lines on the sale in line order, each up to what it has left, on the credit note and the goods return; an item given twice is summed), `refundMethod` | `{ replayed, sale: { invoice, isReturn, payments, creditedToAccount, shipment, receipt } }`: the credit note, the goods back, and the refund. As the core applies a return when it posts, a return first lowers what the sale still owes (its outstanding, less what this session's earlier returns of it apply first), and only the rest is refunded. The part not refunded is `creditedToAccount`. So a sale paid half and returned in parts refunds no more than was paid. At most what is left to return (`till-return-source`'s `returnable`); more is `RETURN_EXCEEDS_SOLD` |
| `POST /api/till/sessions/:name/close-preview` | `closingCount`, `cashOut?: {account, amount}` | `{ preview: { expected, closingTotal, difference, overShort, warnings, section } }`; nothing saved. `warnings` says when expected cash is below zero (refunds above what was taken plus the float) |
| `POST /api/till/sessions/:name/close` | as the preview, plus `closedBy`, `expectedDifference?` (as previewed) | `{ replayed, session, batch: { id } | null, closingEntry, closed, preview }`: the count, the closing entry (over/short and cash out), and the session's batch, requested. Again after a rejected or stale batch, with the same count, requests it again. **An empty session** (nothing sold, counted even, no cash out) closes with nothing to post: `batch: null`, `closed: { closedAt, closedBy, closingTotal, auditRecord, message }`, status `closed`; closing it again is `SESSION_POSTED` |

The batch is decided and posted through the approval routes (`POST /api/approvals/batches/:id/decide`, `…/post`). A till batch is a Human's: a Delegate is 403. The kind is the one the decision sends (`approverKind`); Pacioli never reads it from the id (APPROVALS.md, "Who may decide").

**The opening in the batch (#73).** The batch's till section (`summary.till` of `GET /api/approvals/APB-…`, on the approver token like the rest of the batch) also gives the session's opening as measured: `expectedFrom` (the session the opening was measured against), `expectedAtOpen` (the cash that session left) and `openingDifference` (the opening count − `expectedAtOpen`), as `till-sessions/:name` gives them, and all null for a till's first session. They are read from the session, not from the signed header: the opening is recorded once, when the session opens, and the batch's hash doesn't cover it.

**A count by total (#97).** A count (`openingCount`, `closingCount`, in the till session view, the batch's till section and the routes above) may be the cash's total instead of its notes: one row, the total counted once (`{ denomination: "3456000", count: 1 }`). When reading a count, a row whose `denomination` isn't one of the till's `denominations` is a count by total (the `tills` view lists them): say "Counted as a total: 3,456,000", never "1 × 3,456,000". Its sums, the over/short, the batch's signature and the posting are those of any count (Σ denomination × count). To count by total through the routes, send that one row.

**Refusals** use the approval routes' envelope, `{ success: false, error, code, details }`, with the core's code in `details.coreCode`. The till codes the page names:

| Code | Status | When |
|---|---|---|
| `SESSION_OPEN` | 409 | The till's last session isn't posted yet (open, closing, approved or rejected): it must post, or close with nothing to post, before another opens |
| `SESSION_NOT_OPEN` | 409 | A sale, return or discard on a session that is not open |
| `CUSTOMER_REQUIRED` | 400 | A price or sale names no customer (lead r160) |
| `CUSTOMER_UNKNOWN` | 400 | A price or sale names a customer that is no party |
| `CUSTOMER_NO_RECEIVABLE` | 409 | A price or sale names a party with no receivable account |
| `SESSION_NOT_FOUND`, `TILL_NOT_FOUND` | 404 | |
| `PRICE_CHANGED` | 409 | The total is not `expectedGrandTotal` (what the customer was shown) |
| `PAYMENT_MISMATCH` | 400 | The payments don't sum to the total |
| `PAYMENT_REFUSED` | 409 | At the close: a payment would stop the batch at posting. A sale's payments are judged together, so a split tender that settles the sale passes with partial payments off; short (or a refund above what the return leaves owed, as posting applies it) is refused, naming the amounts. Through the routes payments always add up to the sale, so this comes from a payment changed outside them. Fix or discard the sale |
| `DIFFERENCE_CHANGED` | 409 | The close's difference is not `expectedDifference`: preview again |
| `COUNT_RECORDED` | 409 | A re-request with another count: the recorded count stands |
| `RETURN_SOURCE_NOT_POSTED` | 409 | A return of a sale not posted: discard it instead |
| `RETURN_EXCEEDS_SOLD` | 409 | More asked back than is left to return (`details.returnable`) |
| `ACCOUNT_DISABLED` | 409 | At the close: a session document, or the closing entry's cash out, posts to a disabled account (`details.accounts`). Nothing is recorded; close again with another account, or enable it |
| `CASH_TENDERED_NOT_CASH`, `CASH_TENDERED_SHORT` | 400 | `cashTendered` with no cash payment, or below the cash part of the sale |
| `HUMAN_ONLY` | 403 | A Delegate deciding a till batch |
| `IDEMPOTENCY_CONFLICT`, `IDEMPOTENCY_IN_PROGRESS` | 409 | |
| `CASHIER_REQUIRED`, `INVALID_COUNT`, `INVALID_CASH_OUT` | 400 | |
| `CASH_ACCOUNT_MISSING`, `CASH_ACCOUNT_IS_GROUP`, `OVER_SHORT_ACCOUNT_MISSING`, `SESSION_LOCKED`, `SESSION_NOT_COUNTED`, `SESSION_POSTED`, `SESSION_DOCUMENTS`, `BATCH_APPROVED`, `OVER_SHORT_MISMATCH`, `SUPERSEDED`, `IN_APPROVAL`, `NOT_IN_SESSION`, `PAYMENT_SHARED`, `SALE_POSTED` | 409 | The core's till refusals, by name |

**The wall.** A session's documents are the till's: `discard_draft`, `update_draft_invoice` and `update_draft_stock_document` refuse them (`CONFLICT`, `details.reason: TILL_SESSION_DOCUMENTS`, `draftCode: DRAFT_IN_TILL_SESSION`). The draft tools take no `tillSession`.

**The sale's customer (lead r160).** A price or a sale that names no customer, a name that is no party, or a party without a receivable account is refused by its own code (`CUSTOMER_REQUIRED`, `CUSTOMER_UNKNOWN`, `CUSTOMER_NO_RECEIVABLE`, also in `details.reason`), never by the core's message (`Value missing for Account`, the same for the last two). `details` (`TillCustomerRefusalDetails`): `field: "customer"`, `customer` as named, and `tillDefault`, true when it is the till's default customer. The words are for whoever asks: a cashier is told to ask the owner; the owner is told what sets it, the agent's `set_till_settings` (a till's default customer), `update_party_account` (a receivable account) or `create_party`, as no page sets these yet.

**The closing wait (#80).** Each `tills` row includes `waitingSession`: null when another session can open (or a session is still open), otherwise `{ name, status }` for the unposted closing (`closingRequested`, `approved` or `rejected`). Approval alone does not clear it: the closing must post. Only an approver also receives `batch` (its id, or null), for a link to the closing review; a cashier receives no batch id or details here. `openSession` still names only an open session. An empty closing with nothing to post (`closed`) leaves no wait.

**The receipt** (`GET /api/view/till-receipt/:invoice?language&cashTendered`, tools-dev's) refuses a sale that is not a till sale (`receiptCode: NOT_A_TILL_SALE`), a cancelled one (`CANCELLED`), a `cashTendered` that disagrees with the stored one or is sent when nothing is stored (`VALIDATION_ERROR` on the field; `CASH_TENDERED_NOT_STORED` for the latter) and a payment shared with another sale (`PAYMENT_SHARED`), in `details.receiptCode`.
