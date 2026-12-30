# Vietnam pack (TT133)

Pacioli's regional pack for Vietnamese small and medium enterprises. It covers the chart of accounts of Circular 133/2016/TT-BTC (TT133), VAT templates and default accounts. A company created with country `Vietnam` gets it. In the setup wizard, the chart _Vietnam - Hệ thống tài khoản TT133_ is picked automatically. Its organization type (#107) is `tt133`. An enterprise on Circular 99/2025 chooses `tt99` and gets that circular's chart instead (#110, [below](#the-circular-99-pack-tt99-110)). A household business (hộ kinh doanh, Circular 152/2025) chooses `household`: TT133's chart is kept underneath, hidden (`hiddenChart`), with its own revenue books, tax status and threshold (#112, see [docs/statutory-forms.md](statutory-forms.md) and `get_household_threshold`). The other Vietnamese regimes (`micro`, `cooperative`) are refused at setup until their packs land (#116, #113); see `agent-tools/APPROVALS.md`.

## What is in it

| Part                                                     | Where                                                                                                       |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Chart of accounts                                        | `fixtures/verified/vn.json`                                                                                 |
| VAT templates and default accounts                       | `regional/vn.ts` (run by `createRegionalRecords` at setup)                                                  |
| Invoice fields: series, number and date of the e-invoice | `schemas/regional/vn/Invoice.json`                                                                          |
| Fiscal year (calendar), currency (VND, 0 decimals)       | `fixtures/countryInfo.json` (read by `getFiscalYear` in `utils/misc.ts`), `fixtures/iso4217MinorUnits.json` |
| Date format `dd/MM/yyyy`                                 | set by `regional/vn.ts` at setup                                                                            |

### Chart of accounts

- **Levels 1 and 2 of TT133's chart, as published,** with Vietnamese names. Level 3 is included where TT133 publishes it: `33311`, `33312`, `33381` and `33382`. There are 132 accounts under five roots: Tài sản, Nợ phải trả, Vốn chủ sở hữu, Doanh thu và thu nhập, and Chi phí.
- **Accounts are named `<code> - <name>`,** for example `1121 - Tiền Việt Nam`. The code is also stored in `Account.accountNumber`. Look accounts up by code with `getAccountByCode`, not by name.
- **Root types follow the account class:**
  - Asset: classes 1 and 2, including the contra accounts 214 and 229.
  - Liability: class 3.
  - Equity: class 4, plus 911, which is closed into 421.
  - Income: 511, 515, 711.
  - Expense: classes 6 and 8.
- **Account types used by the app:**
  - Cash: 111x.
  - Bank: 112x.
  - Receivable: 131.
  - Payable: 331.
  - Tax: 133x, 333x.
  - Fixed Asset: 211x.
  - Accumulated Depreciation: 214x.
  - Stock: 156x.
  - Cost of Goods Sold: 632.
  - Income Account and Expense Account: classes 5–8.
- **Customary level-2 accounts.** TT133 itself does not split these accounts, but Vietnamese software and practice commonly do, and they are kept because companies post to them. They are listed under `customary` in the JSON:
  - `1561`, `1562` and `1567` under 156;
  - `3341` and `3348` under 334;
  - `4131` and `4132` under 413.
- **Left out on purpose:**
  - codes that belong to TT200 or to vendor charts, not to TT133: `1211`, `1212`, `1521`, `1522`, `441`, `5117`, `6111`, `6112`, `8211` and `8212`;
  - off-balance-sheet accounts (`001`–`007`).
- **No bank account is created at setup.** `1121` is itself a Bank account. Each bank becomes a sub-account, such as `1121-01`.

### Sub-accounts

Sub-accounts are never part of the pack. A company creates its own with `createSubAccount` (`models/baseModels/Account/accountCode.ts`), for example `1121-01`, `3388-02`, or `642280` under `64228` under `6422`.

- A sub-account takes its parent's root type and account type.
- A leaf parent becomes a group when its first sub-account is created. A parent that already has ledger rows cannot take sub-accounts.
- A code is unique across all accounts.

### Balances on either side

Some accounts can carry a balance on either side: 131, 331, 333x, 338x and 421. A debit on 421 is an accumulated loss. The trial balance (_Bảng cân đối số phát sinh_) shows every account's net balance on the side where it falls, and each parent shows the net of its children.

### VAT

| Template                                                            | Rate        | Account            |
| ------------------------------------------------------------------- | ----------- | ------------------ |
| `VAT-10-OUT`, `VAT-8-OUT`, `VAT-5-OUT`, `VAT-0-OUT`                 | 10, 8, 5, 0 | 33311 (output VAT) |
| `VAT-KCT-OUT` (not subject), `VAT-KKKNT-OUT` (not declared or paid) | 0           | 33311              |
| `VAT-…-IN` (same six)                                               | same        | 1331 (input VAT)   |

The app's tax template has one account per line, used by sales and purchases alike, so there are two sets. Use `-OUT` on sales invoices and `-IN` on purchase invoices.

### The 8% rate applies up to 31/12/2026

`VAT-8-OUT` and `VAT-8-IN` belong to the VAT cut of Resolution 204/2025/QH15 and Decree 174/2025/NĐ-CP (01/07/2025 to 31/12/2026). After it, a new sale at `VAT-8-OUT` is refused unless the goods or service were delivered by the last day; suppliers' bills are kept as issued, with a warning. A sale on a tax template of your own at 8% isn't refused: its draft and its approval say that the rate has ended. See agent-tools/README.md, "The end of the 8% VAT rate". The owner records an extension in Settings.

### VAT on an invoice

- **One tax row per rate.** A Vietnam invoice has one row in `taxes` per account and rate, each rounded on its own, as the e-invoice prints it. An invoice with lines at 10% and 8% has two 33311 rows. The ledger still posts one 33311 amount, the sum of the rows. Other countries keep upstream's one row per account.
- **VAT as printed.** A row may carry `statedAmount`, the VAT printed on the e-invoice for that rate. It is accepted when it is within 1 đồng per invoice line at that rate of the computed amount (`|stated − computed| ≤ lines`). Then it is the row's amount: it is posted exactly, it is in the approval hash, and the VAT list shows it.
  - A stated amount further off is refused with `STATED_VAT_OUT_OF_BOUNDS`. A 0% row has nothing to round, so any stated VAT on it is refused.
  - A stated amount for a rate that no line has is refused with `STATED_VAT_NO_ROW`.
  - A stated amount must be whole đồng (`STATED_VAT_NOT_WHOLE_UNITS`): a receivable of x.5 đồng could never be paid.
  - Two rows for the same account and rate are refused (`STATED_VAT_DUPLICATE_ROW`).
  - On a credit note, a positive stated amount means its size; it is posted negative.
- **VAT on an invoice priced in another currency.** Some VND invoices are priced in EUR or USD. The supplier computes the VAT in that currency, rounds it to that currency's minor unit, and converts it, so the đồng VAT can be far from 10% of the đồng net. Such a row gives the **foreign basis** printed on the invoice next to `statedAmount`: `foreignNet` (the net at that rate, in the foreign currency), `foreignCurrency` and `foreignExchangeRate` (đồng per unit). Then, instead of the per-line bound:
  - the lines' net at that rate must be `round(foreignNet × foreignExchangeRate)` ± 1 đồng (`STATED_VAT_NET_OUT_OF_BOUNDS`);
  - the stated VAT must be `round(round(foreignNet × rate, the currency's minor unit) × foreignExchangeRate)` ± 1 đồng (`STATED_VAT_OUT_OF_BOUNDS`).
  - A partial basis, a basis without `statedAmount`, a non-positive amount or rate, the company currency, or a currency with no known minor unit is refused with `STATED_VAT_BASIS_INVALID`.
  - The basis is stored on the tax row, is in the approval hash, and is shown on the VAT list (`foreignBasis`). The invoice, the payable and the ledger stay in VND. Pacioli picks no rate.
  - Example (synthetic): 0.83 EUR at 27,345.5. The net is 22,697. The VAT is 0.08 EUR, which is 2,188 đồng, not 2,270.
- **Never recomputed.** A submitted invoice keeps its stored tax rows. A payment or a return re-syncs it without changing them.
- **Credit notes** (`getReturnDoc()`) start with no `invoiceSeries`, `invoiceNumber`, `statedAmount` or foreign basis. The credit note gets its own e-invoice. A full return takes back each tax row exactly. A stated VAT on a full return (with or without a basis) is kept on the row, but it must equal what the return takes back.

### Discounts on an invoice

- **An invoice-level discount before tax lowers the VAT too** for a Vietnam company: each line's VAT is worked out on its amount after its share of the discount. Upstream computes it on the amounts before such a discount. Who can enter one, and where not yet: “Discounts and write-offs” in the [known limits](known-limits.md).
- **A line discount** reduces the line's amount. For a Vietnam company it is netted into the line's income (or expense) account, with no separate discount row, as Vietnamese invoices show net revenue. `discountAccount` is needed only for a discount after tax. Other countries post the discount to `discountAccount`, as upstream.

### Issuing e-invoices (#114): what the approval signs, and cancelling

E-invoicing is off until the company sets a provider and `einvoiceFrom` (tools r131; `agent-tools/einvoice/`). Once it's on:

- **What the approval signs.** A sales invoice that Pacioli will issue carries `einvoice` in its posting content: the template and series, the seller's name, tax code and email, the buyer's tax code and email, and each line's stock unit. "Will issue" means dated from `einvoiceFrom`, not a credit note, not a till sale, and with no series or number of its own.
  - The values are kept on the invoice (`einvoiceSnapshot`). A draft re-reads them on every save; once posted, they're fixed.
  - A change to any of them after approval makes the approval stale at posting (`APPROVAL_STALE`).
  - Every other invoice's content, and every approval stored before, is unchanged. An approval given before e-invoicing was switched on is asked for again once.
  - **The symbol and its year (core r113).** Settings keep the series without its year (CTAA). The block signs `symbol`, the template then the series with the year of the invoice's own date (`einvoiceSymbolFor` in `models/einvoice/symbol.ts`: 1C27TAA for an invoice dated 2027-01-05), and its `series` is that dated series. One typed with its year or the template in front is stored as CTAA. A series stored with its year before r113 reads without it (`EINVOICE_SERIES_HAS_YEAR` in the settings read) until it is saved again. A block signed before r113 has no `symbol`: its approval reads stale once (`einvoice.symbolUnsigned`). While e-invoicing is on, Settings need a series (`EINVOICE_SERIES_MISSING`). The year as the series' 2nd and 3rd characters is Pacioli's reading of Circular 91/2026 (Q-113-1).
  - Code: `models/einvoice/einvoiceBlock.ts`.
- **Cancelling.** A sales invoice whose e-invoice was issued isn't cancelled in the books (`EINVOICE_ISSUED`): it's corrected by an adjusting or a replacing e-invoice (a later round of #114).
  - One being sent, or whose fate isn't known yet, waits (`EINVOICE_PENDING`).
  - One the provider refused issued nothing, so it can be cancelled.
  - The refusal holds even after e-invoicing is switched off.
- **An invoice number that is used a second time.** After an older company file is put back, the next invoices get numbers that other sales had, and the provider may still hold those sales' e-invoices under them.
  - Before each send Pacioli asks the provider what it holds for the invoice, and compares it: the buyer's tax code (or the name, where neither side has one), date, currency, total, VAT, the lines, and for a credit note the e-invoice it adjusts (`8` and `00000008` are one number). Only what the provider tells can be compared. If it is the same, that e-invoice is noted here and nothing is sent.
  - Without a buyer's tax code the provider has to tell the lines, too: two sales to one name can have the same date and total.
  - A difference can also be the same sale, entered again with a slip. So Pacioli only says that they differ, and asks not to cancel the invoice, enter it again or issue its e-invoice by hand yet.
  - If something differs, or the provider tells too little, the e-invoice is never shown as issued (`unknown`, `PACIOLI_OTHER_INVOICE`). The page shows both sides. **From then on nothing more is sent from this company file,** because a sale may already have its e-invoice under another number. Versions before v0.4.68 can't open the file any more.
  - **Nothing is sent before the provider has answered about every e-invoice record of this file,** the refused ones too. If it doesn't answer about one that was never sent, that one stays queued (`PACIOLI_NO_ANSWER`), and Pacioli asks again by itself.
  - **What this doesn't notice yet:** a number that this file has no e-invoice record of. If the older sale under it had no e-invoice, or the number is a credit note's there and a sale's here, nothing differs, and a sale entered again under another number could get a second e-invoice.
  - That, and a way to settle the question in Pacioli, have to be there before the first provider is installed.
  - Code: `agent-tools/einvoice/sameInvoice.ts`, `issues.ts`.
- **A credit note (round 6a, core part).** A sales credit note against an invoice whose e-invoice Pacioli issued signs an `adjusting` block. It has the company's template and series, the seller and buyer as above, and `original`: the e-invoice it adjusts, with the original's series, number and tax authority's code from its e-invoice record, and the template and date from the original invoice.
  - `adjustingEInvoiceOf` says whether a credit note gets the block, or why not: not a credit note, e-invoicing off, dated before `einvoiceFrom`, a till sale, a series or number of its own, an original Pacioli never issued, an original whose e-invoice is pending, or one the provider refused.
  - **It isn't posted while the original's e-invoice isn't issued**, whatever posts it (`EINVOICE_PENDING`: the original is posted and not sent yet, queued, being sent, its fate unknown, or waiting for the tax authority's code; `EINVOICE_ORIGINAL_NOT_ISSUED`: refused). An adjusting e-invoice names the original's number.
  - A sale partly paid with loyalty points, and its credit note, sign no block and aren't issued (issue 200): whether the points lower the e-invoice's total is a question for an accountant. Both post as usual, and the e-invoice list says why.
  - A credit note against an invoice Pacioli never issued (posted before e-invoicing, or issued elsewhere) posts as before, with no block.
  - A credit note's own cancel follows the rule above, from its own e-invoice record.
  - The sweep then issues the credit note as an adjusting e-invoice (tools r138, `agent-tools/einvoice/adjusting.ts`).
  - The cancel refusal's words now point an issued invoice to a credit note.

### Default accounts

- Round off and write off: 811.
- Exchange gain: 515. Exchange loss: 635.
- Revaluation of foreign-currency balances: 4131.

Set these in Accounting Settings to sub-accounts if the company uses them, for example 515-08.

### Statutory forms B01a-DNN and B02-DNN (#27, preview)

The statement of financial position (B01a-DNN) and the income statement (B02-DNN) are defined as data in `regional/forms/vnTT133.ts` and evaluated by the statutory form engine (`get_statutory_form`; see [statutory-forms.md](statutory-forms.md)). Each line shows the accounts it was built from. They are marked **preview, needs local review** until a Vietnamese accountant has checked the mapping.

### Year-end closing (Spike 08 r3, #35)

`create_draft_closing_entries` drafts the TT133 closing entries (kết chuyển) for the fiscal year, dated on its last day, for approval: 511, 515 and 711 (with their sub-accounts) to 911; 632, 635, 642, 811 and 821 to 911; then 911 to 4212 (Lợi nhuận sau thuế chưa phân phối năm nay), the year's profit, or the loss the other way. 611 and 631 (the periodic inventory method) are not closed to 911: a movement on them is refused until it is transferred to inventory or 632. The entries are of type "Closing Entry"; the P&L leaves them out, so a closed year still shows its revenue and costs. This treatment is built from the circular; the company's accountant is to confirm it. Then, last, the year start (core r100): last year's profit moves from 4212 to 4211 (Nợ 4212 / Có 4211; a loss the other way), dated the next fiscal year's first day, as Circular 133 Điều 55 says (Circular 99 Appendix II TK 421 3(e) and Circular 200 Điều 74.3(e) give the entries). It is approved and posted in the same batch. A year closed without it is named by `get_period_close_check` and drafted alone with `yearStartOnly`, oldest first. B01a-DNN's 417 (all of 421) doesn't move with it. A household business (Circular 152) and a micro-enterprise (Circular 58) keep this chart underneath, so their close and year start are the same; B01-DNSN's 420 (all of 421) doesn't move with it either. On S03b (Sổ Cái), kept a page per first-level account, the year start is two rows on 421's page, each against the other sub-account (core r111). See [APPROVALS.md](../agent-tools/APPROVALS.md#year-end-closing-entries) for the rules it is held to. See [APPROVALS.md](../agent-tools/APPROVALS.md) (closing a period) for the order of the year end and the period lock. A company on Circular 99 closes the same way, with its own accounts ([below](#the-circular-99-pack-tt99-110)).

## The Circular 99 pack (`tt99`, #110)

Circular 99/2025/TT-BTC replaces Circular 200 for enterprises from fiscal years starting on or after 1 January 2026. A Vietnamese company set up with `organizationType: "tt99"` gets its chart, _Vietnam - Hệ thống tài khoản TT99_ (`fixtures/verified/vn-tt99.json`, pack id `vn-tt99`). TT133 stays Vietnam's default; the TT99 chart is offered as optional.

- **The chart is Appendix II's,** as published: 71 level-1 accounts with their level 2 and 3 (184 accounts), under TT133's five roots (911 under Vốn chủ sở hữu, 521 under Doanh thu và thu nhập). The table (section A) was read a second time against section B, where each account is explained with its sub-accounts. They agree, except that section B explains _Dự phòng phải trả khác_ as 3524 (as TT200 numbered it) where the table says 3525. The pack follows the table, 3525, as accounting software does, and notes this under `questions` in the file.
- **Customary accounts (Q-110-1).** Circular 99 gives no level 2 under 111, 112, 156, 334, 413 or 511, and lets an enterprise open detail accounts there. The pack keeps the ones the TT133 pack ships, which Pacioli's defaults use: `1111`–`1113`, `1121`–`1123`, `1561`, `1562`, `1567`, `3341`, `3348`, `4131`, `4132`, `5111`, `5112`, `5113` and `5118`. They are listed under `customary`, with Q-110-1 under `questions`, until an accountant confirms them.
- **Not in it:** TT133's 1386, 2111–2113, 3385, 3524 and 611/631 (Circular 99 has 244, 211/212/213 at level 1, and the perpetual method), and TT200's 161, 417, 441, 461 and 466.
- **Account types** are the TT133 pack's for the same number. New ones: 212 and 213 Fixed Asset; 521 Income Account (a deduction from revenue); 621, 622, 623, 627 and 641 Expense Account.
- **The VAT templates and default accounts are the TT133 pack's,** because the accounts they name (33311, 1331, 811, 515, 635, 4131, 1561, 632, 3381, 1381, 3389) are in both charts. A fresh `tt99` company's settings and templates are a fresh `tt133` company's.
- **Year-end closing:** 511, 515, 521 and 711 go to 911 in the first entry, 632, 635, 641, 642, 811 and 821 in the second, and 911 goes to 4212 in the third (`pack: "TT99"`); the year start moves 4212 to 4211 on the next fiscal year's first day, as on TT133. 621, 622, 623 and 627 are transferred to 154 first: a movement on them is refused, as 611 and 631 are on TT133. Appendix II moves 521 into 511 before 511 is closed. Closing 521 to 911 in the same entry leaves 911 and 4212 where that would. Whether an accountant wants the 521 → 511 entry drafted is an open question.
- **The same code can mean something else.** 6421 is _Chi phí bán hàng_ on TT133 but _Chi phí nhân viên quản lý_ on Circular 99, where selling costs are 641 and 642 is all management. Read a tt99 company's accounts by its own chart, never by TT133's level-2 codes.
- **The statutory forms B01-DN, B02-DN and B03-DN, and the notes B09-DN** (#110 part 2 and core2 r125, previews; see [statutory forms](statutory-forms.md#vietnam-circular-99-b01-dn-b02-dn-and-b03-dn-110-preview)). They apply only to a tt99 company, and a TT133 company is refused them. Circular 133's forms don't apply to a tt99 company: `list_statutory_forms` says `applies: false`, and `get_statutory_form`, `print_statutory_form` and `get_cit_return` (whose A1 is B02-DNN line 50) refuse with `FORM_NOT_FOR_ORGANIZATION_TYPE`. On its chart they would leave out 521, 641 and 621–627, and overstate the profit. The cash flow and equity statements don't yet classify the accounts only Circular 99 has (215, 332, 521, 621–627, 641).

## Foreign-currency accounts

An account can have a currency, for example a USD bank account `1122-01` (`createSubAccount(fyo, { parent: '1122', code: '1122-01', name, currency: 'USD' })`). The ledger stays in VND. Every journal line and ledger row on such an account also records the foreign amount.

- **Journal lines** give `foreignDebit` or `foreignCredit` and the transaction rate `exchangeRate` (VND per unit). Instead of the rate, the line can give the VND amount.
- **A line without a rate keeps its VND amount** in `transactionAmount`, because its debit or credit becomes the posted amount (fixed in Spike 05 r3). So saving, the approval request and submit all give the same rows and hash. Setting the line's debit or credit again sets a new amount. The approval content has `transactionAmount` only where it differs from the posted amount, so no other entry's hash changed.
  - A draft saved before the fix had lost it. If exactly one such line has none and the stored entry balances, the amount is recovered exactly as the one that balances the entry at the transaction rates. Otherwise the draft is left as it was stored and refused at save and submit with `FOREIGN_TRANSACTION_AMOUNT_LOST`, naming the lines: draft it again with `exchangeRate`. Posted entries were never affected, because the unbalanced re-run was refused before posting.
- **Money coming in** posts `round(foreign × rate)`.
- **Money going out** posts at the account's book rate: the moving average of its live ledger rows up to the entry's date. Taking the whole balance posts exactly its VND balance, so no residue is left.
- **Exchange differences.** The difference from the transaction rate goes on one generated line: a gain to 515, a loss to 635. This happens on the draft, so the approval covers it.
- **Only journal entries** post to a foreign account. An invoice or payment to one is refused with `FOREIGN_ACCOUNT_NEEDS_JOURNAL`. Multi-currency invoices are not part of this.
- **The currency is fixed** once the account has ledger rows.
- **Year-end revaluation.** `revalueForeignCurrencyAccounts(fyo, { date, rates: { USD: '25400' } })` builds a draft entry, for approval. It restates each balance at the closing rate against 4131, then moves the net of 4131 to 515 or 635.
- **VND-only lines.** `fxAdjustment` marks a line with no foreign amount on a foreign account, such as a revaluation line.
- **A revaluation draft is checked again at submit.** The draft records what it was built from (`revaluationBasis`: date, rates, accounts). At submit it is rebuilt from that. If the books have moved since it was drafted (another revaluation, a receipt or payment on the account), or its date or lines were edited, it is refused with `REVALUATION_STALE` and stays an editable draft. Nothing is adjusted silently; draft the revaluation again. The check runs before the approval gate, so the approval is not used up. The basis is in the approval hash. Ordinary entries have none, so their hashes are unchanged. Once an entry is written, its basis cannot change: changing or clearing it on a draft, or adding one to an ordinary entry, is refused with `REVALUATION_BASIS_LOCKED`. Re-drafting makes a new entry.
- **No backdating.** A foreign line dated before the account's latest live ledger row is refused with `FOREIGN_LINE_BACKDATED`, because it would change the book rate that later entries already used. Lines on the same day are allowed. Exchange-difference and `fxAdjustment` lines are not checked. The refusal names the later entries to cancel first, the newest first, also those that a transfer between two foreign accounts brings in, and the payments of invoices that a revaluation on the list restates. It names none, and says why, when cancelling isn't the way: a closed day, more than ten entries, one that can't be cancelled or entered again on its date, a credit or debit note dated after a revaluation on the list, or one matched with a bank statement's line.

### Bank statements in the account's currency

A statement for a foreign-currency bank account is imported in that account's currency (`models/bank/bankStatement.ts`). VND statements work as before.

- **Lines.** The amounts are read as printed (USD `500.00`, `-12.50`). Each line keeps `currency` and `foreignAmount`, rounded half away from zero to the currency's minor unit. Its VND `amount` is 0 until the line is booked.
- **Statement.** It keeps `foreignOpeningBalance` and `foreignClosingBalance`. A `currency` given with the import must be the account's (`BANK_CURRENCY_MISMATCH`). Re-importing the same lines creates nothing.
- **Matching.** A line matches a posted journal entry that moved the same foreign amount, with the same sign, on that account, in the same date window as VND. A revaluation moves no foreign amount, so it is never a match.
- **Drafts.** `createDraftFromBankLine` drafts a journal entry: the bank line in the foreign currency at the `exchangeRate` the caller gives (VND per unit, as on the bank advice), and the other line at the foreign amount × rate in VND, with an optional `party` for 131 or 331.
  - Pacioli picks no rate: without one the draft is refused (`BANK_EXCHANGE_RATE_REQUIRED`).
  - A payment is refused (`BANK_FOREIGN_LINE_NEEDS_JOURNAL`), and so is a foreign account on the other side (`BANK_COUNTER_ACCOUNT_FOREIGN`).
  - The bank line posts at the book rate when it takes from the balance, with the difference to 515 or 635, as for any journal entry.
- **Reconciliation.** It is in the account's currency: `ledgerBalance`, `statementBalance`, `difference` and the reconciling items. It also gives `baseLedgerBalance`, the ledger in VND. `difference` is 0 when the foreign ledger balance agrees with the statement's closing balance.

## Parties on journal entries

A journal line on a receivable (131) or payable (331) account may name a `party`. The ledger row carries that party, the approval hash covers it, and the party's outstanding amount includes it: a receivable line counts as sales, a payable line as purchases. The same account with two parties gives two ledger rows.

A payment can't reference a journal entry, so a balance from a journal entry (an opening balance, say) is settled by an ordinary payment with no reference. The party's outstanding amount therefore also counts the part of its payments that is not allocated to an invoice (amount − allocated; the write-off is part of the amount). The side comes from the posting, not from the payment type: a payment always debits its `paymentAccount` and credits its `account`, and whichever of the two is 131 or 331 is the party's. Before #271 `paymentType` followed the party's role, so an older file can hold a payment to a Both party's 331 as a Receive. Then the outstanding amount equals the party's ledger balance on 131 and 331. Upstream left unallocated payments (advances) out of the outstanding amount.

- A party on any other account is refused with `JOURNAL_PARTY_NOT_ALLOWED`.
- The party must exist (`PARTY_NOT_FOUND`). Its role must fit the account (`PARTY_ROLE_MISMATCH`): Customer or Both on a receivable, Supplier or Both on a payable.
- Journal entries without a party are unchanged.

### A journal line that settles an invoice (Spike 06)

A line on a receivable or payable account can name a submitted invoice in `referenceType` (`SalesInvoice` or `PurchaseInvoice`) and `referenceName`. This works like ERPNext's "journal entry against invoice". The line posts exactly as it would without the reference, so no ledger row changes. When the entry is submitted, the line lowers that invoice's outstanding amount, so the invoice shows Paid or Partly Paid. Cancelling the entry restores the amount. This is how a payment's `for` rows behave.

- **Use it** when money that arrived or left on the party's account has to be applied to invoices. For example: Dr 131 (on account) X, Cr 131 against SINV-1 x1, Cr 131 against SINV-2 x2. The entry nets to zero on 131. A bank line can also settle an invoice directly: Dr 1121, Cr 131 against SINV-1.
- **The party's outstanding** leaves out a referenced line, because the invoice now holds that amount. So the outstanding still equals the party's ledger balance on 131 and 331.
- **The approval content** includes `referenceType` and `referenceName` only on lines that have them, so no other entry's hash changes.
- **The invoice lists the entry** among its payments (`getLinkedPayments`, `schemaName: "JournalEntry"`).
- **Cancelling the invoice** is refused while a live entry settles it (`INVOICE_SETTLED_BY_JOURNAL_ENTRY`): cancel the entry first. Issue 353: so it is while linked entries that correct its held VAT move something in total (`INVOICE_HELD_TAX_CORRECTED`): cancel the entry, or reverse it with another one linked to the invoice.
- **The amounts are checked** against the invoice's stored outstanding at save, and again at submit. If the invoice was paid in between, submit is refused and the entry stays a draft.
- **The return repair** (`repairReturnPostings`) counts these lines when it rebuilds an invoice's outstanding amount, just as it counts payments.

A line is refused with a code if:

| Code                                                   | When                                                                                                         |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `JOURNAL_REFERENCE_INCOMPLETE`                         | only one of `referenceType` and `referenceName` is set                                                       |
| `JOURNAL_REFERENCE_TYPE`                               | the reference is not a sales or purchase invoice                                                             |
| `JOURNAL_REFERENCE_NOT_FOUND`                          | the invoice does not exist                                                                                   |
| `JOURNAL_REFERENCE_NOT_POSTED`                         | the invoice is a draft or cancelled                                                                          |
| `JOURNAL_REFERENCE_RETURN`                             | the invoice is a return, and the entry neither ties a refund to it nor is the refund itself (see below)      |
| `JOURNAL_REFERENCE_FOREIGN_CURRENCY`                   | the invoice is not in the company currency, or the line is on a foreign-currency account (not supported yet) |
| `JOURNAL_REFERENCE_ACCOUNT`, `JOURNAL_REFERENCE_PARTY` | the line is not on the invoice's own receivable or payable account, with the invoice's party                 |
| `JOURNAL_REFERENCE_SIDE`                               | the line does not lower the outstanding amount (a sales invoice needs a credit, a purchase invoice a debit)  |
| `JOURNAL_REFERENCE_EXCEEDS_OUTSTANDING`                | the entry's lines against one invoice add up to more than its outstanding                                    |
| `JOURNAL_REFERENCE_PARTIAL`                            | partial payments are off and the lines add up to less than the outstanding (the same rule as for a payment)  |

A line cannot reference a Payment yet.

**A credit or debit note** (issue 317) owes money back, so its line is on the other side: Dr 131 against a credit note, Cr 331 against a debit note. Two entries may have one:

- **A tie:** a refund posted on account is said to be this note's. One line on account, one line against the note for the same amount, and one link (`links`), the refund. No money moves: the balance of 131 or 331 stays, and its debit and credit turnover for the period (B02a, sổ chi tiết 131/331) both rise by the amount, as with any set-off on one account.
- **The refund itself,** from a foreign-currency bank account: the entry's other lines are bank or cash lines, for the whole of what the note's lines take.

A tie is refused if the refund isn't posted (`JOURNAL_REFUND_NOT_POSTED`), is another party's (`JOURNAL_REFUND_PARTY`), is on another account (`JOURNAL_REFUND_ACCOUNT`), went the other way (`JOURNAL_REFUND_DIRECTION`), has less left than the tie takes (`JOURNAL_REFUND_LEFT`), or if the tie is dated before the note or the refund (`JOURNAL_REFUND_DATE`). A tied refund can't be cancelled before its tie (`JOURNAL_REFUND_TIED`).

### A payment is checked again at submit (Spike 06)

Upstream checked a payment's invoice rows only when it was saved. A draft can wait days between approval and `submit_batch`, and another payment or a journal entry may settle the invoice in that time. So at submit each invoice the payment names is checked again, against the outstanding amount stored at that moment. For a return, that is the amount owed back. The rows against one invoice are added up. A refused submit leaves the payment a draft and does not use its approval. In a batch, `submit_batch` stops at that payment. A posted payment is not checked again, so it can still be cancelled.

| Code                                    | When                                                                                                                                |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `PAYMENT_REFERENCE_EXCEEDS_OUTSTANDING` | the rows add up to more than the invoice's outstanding                                                                              |
| `PAYMENT_REFERENCE_PARTIAL`             | partial payments are off, the payment has no write-off, and the rows add up to less than the outstanding (the same rule as at save) |
| `PAYMENT_REFERENCE_NOT_POSTED`          | the invoice has been cancelled since, or is not submitted                                                                           |

## Write-off on a payment (fixed in Spike 05)

A payment settles `amount` with the party, and `writeoff` is the part of it that does not go through the bank, so the money is `amount − writeoff` (`models/baseModels/Payment/writeOff.ts`).

- **A receipt** posts: Dr bank (amount − write-off), Dr the write-off account (811), Cr 131 (amount).
- **A payment out** mirrors it: Dr 331 (amount), Cr bank (amount − write-off), Cr the write-off account.
- So after a fully allocated payment, the invoice's outstanding and the party's 131 or 331 balance are both 0.
- The write-off must lie between 0 and the amount, and the invoices the payment settles cannot add up to more than the amount.

Upstream had the two sides the wrong way round. A receipt debited 131 and credited the write-off account.

**Repairing old files.** When the server opens a company file with payments posted the upstream way, it repairs them (`models/posting/writeOffRepair.ts`, `server/writeOffRepairOnOpen.ts`):

- It first copies the file to `backups/<file>_before-writeoff-repair_<time>.books.db`.
- It then turns the two wrong rows of each payment through `runLedgerMigration`, writing an `AuditRecord` for each row (before and after) and one for the run, each naming the backup. Cancelled payments get their reversal rows turned too.
- It repairs only rows that are exactly the upstream posting. Any other shape is logged and left alone. So is a payment whose invoices add up to more than its amount: upstream allowed the write-off on top of the amount, and no change of rows makes such a payment agree with its invoices, so it needs a person.
- The backup is a plain copy of the file, so it assumes SQLite's rollback journal (`journal_mode = delete`): SQLite's default, which Pacioli never changes. It refuses to copy a company that has a non-empty `-wal` file, because a plain copy would miss it.
- If the books would not balance afterwards, nothing is written and the file is not opened.
- A second open changes nothing.

## Cancelling a payment

A posted payment can be cancelled even when it is larger than its invoice's current outstanding, for example a full payment, or the earlier of two payments. The limit `amount ≤ outstanding` applies only to a new payment. The cancel reverses exactly the rows that were posted, and the invoice's outstanding comes back.

## Payments drafted from a bank line

With no party account given, `createDraftFromBankLine` uses the party's own account: its default account, otherwise the one that all of the party's posted invoices stand on, or, if it has none, the company's only receivable account (a Customer) or payable account (a Supplier). That account must be open and in the company's currency. If there is no such account, or more than one, the account has to be given (`BANK_PARTY_ACCOUNT_NEEDED`). It checks the party's role against that account (`PARTY_ROLE_MISMATCH`). A Both party needs the account given (`BANK_PARTY_SIDE_NEEDED`, #271): money in may be a customer's payment or a supplier's refund, and the bank line doesn't say which. This also works when money moves against the party's role, such as a refund to a customer.

### Discarding a draft made from a bank line (Spike 06)

A line that has a draft is `Drafted` and points at that draft, so the draft can't be deleted as it stands. `releaseDraftedBankLine(fyo, line, { expectedDocument: { schemaName, name } })` sets the line back to `Unreconciled` and clears the link. It writes nothing else: no ledger row, statement total or audit record. After that the line can be matched or drafted again. It must run inside `withDbTransaction` (`models/dbTransaction.ts`), together with the delete, so the two commit or roll back together:

```ts
await withDbTransaction(fyo, async () => {
  await releaseDraftedBankLine(fyo, line, {
    expectedDocument: { schemaName: 'Payment', name: draft.name },
  });
  await draft.delete();
});
```

| Code                                           | When                                                   |
| ---------------------------------------------- | ------------------------------------------------------ |
| `BANK_RELEASE_NEEDS_TRANSACTION`               | called outside `withDbTransaction`                     |
| `BANK_LINE_RECONCILED`                         | the line is reconciled; use `unreconcileBankLine`      |
| `BANK_LINE_NOT_DRAFTED`                        | the line is `Unreconciled`                             |
| `BANK_LINE_DRAFT_MISMATCH`                     | the line points at another document, or another schema |
| `BANK_DRAFT_NOT_FOUND`, `BANK_DRAFT_SUBMITTED` | the document is missing, or has been submitted         |
| `BANK_TARGET_REQUIRED`                         | no valid `expectedDocument`                            |

If anything inside the transaction throws, every write since it started is undone and fyo's document cache is emptied. Use `withDbTransaction` only from code the server runs in its write queue.

## Audit records

`AuditRecord` rows are insert-only. Updating or deleting one is refused with `AUDIT_RECORD_IMMUTABLE`, including from inside the app. The ledger's migration permit works only inside `runLedgerMigration`.

## Reports

Both reports read only live ledger rows. A cancelled document and its reversal are both left out. Dates are calendar dates, `YYYY-MM-DD`.

- **Bảng cân đối số phát sinh.** `getTrialBalanceTT133(fyo, { fromDate, toDate, includeZero? })` (`reports/vn/trialBalanceTT133.ts`).
  - It gives one row per numbered account, in code order across the whole chart (111 … 911), each parent before its children. The chart's unnumbered root groups (Tài sản, Nợ phải trả, …) are not rows and don't affect the order. Each row has its level, its opening, period and closing debit and credit, and whether it is a group.
  - Opening and closing balances are net, on the side they fall. Period columns are gross.
  - Parents are rolled up from their children.
  - The totals are the level-1 rows: debits equal credits, and the period totals equal the ledger's debits and credits.
- **Bảng kê hóa đơn bán ra / mua vào.** `getVatInvoiceList(fyo, { fromDate, toDate, kind: 'sales' | 'purchase' })` (`reports/vn/vatInvoiceList.ts`).
  - It gives one row per submitted invoice and VAT category (`10`, `8`, `5`, `0`, `KCT`, `KKKNT`, or `none` for an item without a VAT template). Each row has the invoice's series, number, date and the party's tax code. Credit and debit notes count negative.
  - `vat` is the invoice's movement on 33311 (sales) or 1331 (purchases). `net` is its movement on the party account less `vat`. So the totals equal the ledger.
  - A company that can't deduct its input VAT (a micro-enterprise in tax group 1 or 2, a household business, a landlord) has nothing on 1331: the VAT is in the cost of what it bought (issue 287). A purchase row then shows the VAT as printed, from the bill's tax rows, with `vatInCost: true`.
  - An invoice with items at several rates takes each category's VAT from its tax row for that rate, so a stated VAT shows as printed. Where a rate does not map to one category (0% is `0`, `KCT` or `KKKNT`), the VAT is split by category from the items, and any rounding left over goes to the category with the largest amount. A discount after tax is spread over the categories in proportion to their base. A row whose stated VAT has a foreign basis carries it as `foreignBasis: { currency, foreignNet, exchangeRate }`.

## Checking the pack against a real trial balance

`node scripts/rta/pack-coverage.mjs [cdsps.csv]` checks that every level-1 and level-2 code used in a CĐSPS extract exists in the pack. It prints codes and counts only, so the extract itself stays outside the repository.
