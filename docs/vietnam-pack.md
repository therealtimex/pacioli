# Vietnam pack (TT133)

Pacioli's regional pack for Vietnamese small and medium enterprises. It covers the chart of accounts of Circular 133/2016/TT-BTC (TT133), VAT templates and default accounts. A company created with country `Vietnam` gets it. In the setup wizard, the chart _Vietnam - Hệ thống tài khoản TT133_ is picked automatically.

## What is in it

| Part                                                     | Where                                                                                                       |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Chart of accounts                                        | `fixtures/verified/vn.json`                                                                                 |
| VAT templates and default accounts                       | `src/regional/vn/vn.ts` (run by `createRegionalRecords` at setup)                                           |
| Invoice fields: series, number and date of the e-invoice | `schemas/regional/vn/Invoice.json`                                                                          |
| Fiscal year (calendar), currency (VND, 0 decimals)       | `fixtures/countryInfo.json` (read by `getFiscalYear` in `utils/misc.ts`), `fixtures/iso4217MinorUnits.json` |
| Date format `dd/MM/yyyy`                                 | set by `src/regional/vn/vn.ts` at setup                                                                     |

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

- **An invoice-level discount before tax is refused** for a Vietnam company (`VN_INVOICE_DISCOUNT_BEFORE_TAX`). Upstream computes VAT on the line amounts before such a discount, so the VAT would be wrong. Discount each line instead, or set `discountAfterTax`.
- **A line discount** reduces the line's amount. For a Vietnam company it is netted into the line's income (or expense) account, with no separate discount row, as Vietnamese invoices show net revenue. `discountAccount` is needed only for a discount after tax. Other countries post the discount to `discountAccount`, as upstream.

### Default accounts

- Round off and write off: 811.
- Exchange gain: 515. Exchange loss: 635.
- Revaluation of foreign-currency balances: 4131.

Set these in Accounting Settings to sub-accounts if the company uses them, for example 515-08.

## Foreign-currency accounts

An account can have a currency, for example a USD bank account `1122-01` (`createSubAccount(fyo, { parent: '1122', code: '1122-01', name, currency: 'USD' })`). The ledger stays in VND. Every journal line and ledger row on such an account also records the foreign amount.

- **Journal lines** give `foreignDebit` or `foreignCredit` and the transaction rate `exchangeRate` (VND per unit). Instead of the rate, the line can give the VND amount.
- **Money coming in** posts `round(foreign × rate)`.
- **Money going out** posts at the account's book rate: the moving average of its live ledger rows up to the entry's date. Taking the whole balance posts exactly its VND balance, so no residue is left.
- **Exchange differences.** The difference from the transaction rate goes on one generated line: a gain to 515, a loss to 635. This happens on the draft, so the approval covers it.
- **Only journal entries** post to a foreign account. An invoice or payment to one is refused with `FOREIGN_ACCOUNT_NEEDS_JOURNAL`. Multi-currency invoices are not part of this.
- **The currency is fixed** once the account has ledger rows.
- **Year-end revaluation.** `revalueForeignCurrencyAccounts(fyo, { date, rates: { USD: '25400' } })` builds a draft entry, for approval. It restates each balance at the closing rate against 4131, then moves the net of 4131 to 515 or 635.
- **VND-only lines.** `fxAdjustment` marks a line with no foreign amount on a foreign account, such as a revaluation line.
- **A revaluation draft is checked again at submit.** The draft records what it was built from (`revaluationBasis`: date, rates, accounts). At submit it is rebuilt from that. If the books have moved since it was drafted (another revaluation, a receipt or payment on the account), or its date or lines were edited, it is refused with `REVALUATION_STALE` and stays an editable draft. Nothing is adjusted silently; draft the revaluation again. The check runs before the approval gate, so the approval is not used up. The basis is in the approval hash. Ordinary entries have none, so their hashes are unchanged. Once an entry is written, its basis cannot change: changing or clearing it on a draft, or adding one to an ordinary entry, is refused with `REVALUATION_BASIS_LOCKED`. Re-drafting makes a new entry.
- **No backdating.** A foreign line dated before the account's latest live ledger row is refused with `FOREIGN_LINE_BACKDATED`, because it would change the book rate that later entries already used. Lines on the same day are allowed. Exchange-difference and `fxAdjustment` lines are not checked.

## Parties on journal entries

A journal line on a receivable (131) or payable (331) account may name a `party`. The ledger row carries that party, the approval hash covers it, and the party's outstanding amount includes it: a receivable line counts as sales, a payable line as purchases. The same account with two parties gives two ledger rows.

A payment can't reference a journal entry, so a balance from a journal entry (an opening balance, say) is settled by an ordinary payment with no reference. The party's outstanding amount therefore also counts the part of its payments that is not allocated to an invoice (amount + write-off − allocated). The side comes from the posting, not from the payment type: a payment always debits its `paymentAccount` and credits its `account`, and whichever of the two is 131 or 331 is the party's. Upstream's `paymentType` follows the party's role, so a payment to a Both party's 331 can be stored as a Receive. Then the outstanding amount equals the party's ledger balance on 131 and 331. Upstream left unallocated payments (advances) out of the outstanding amount.

- A party on any other account is refused with `JOURNAL_PARTY_NOT_ALLOWED`.
- The party must exist (`PARTY_NOT_FOUND`). Its role must fit the account (`PARTY_ROLE_MISMATCH`): Customer or Both on a receivable, Supplier or Both on a payable.
- Journal entries without a party are unchanged.

## Known issue: write-off on a receipt (upstream, not changed)

A Payment's `writeoff` on a **Receive** is posted by upstream as a debit to the party account (`Payment.applyWriteOffPosting`), not a credit. After a receipt fully allocated to an invoice with a write-off, the invoice's outstanding is 0, but 131 still shows a debit for the party (core-verify s04r2 r2 reproduced it at the write-off amount). So outstanding and the ledger disagree. This is expected to fail until the posting is fixed. It was left as is in Spike 04 (lead's decision), because no agent tool takes `writeoff`. Don't use write-offs on a Vietnam company until it's fixed.

## Audit records

`AuditRecord` rows are insert-only. Updating or deleting one is refused with `AUDIT_RECORD_IMMUTABLE`, including from inside the app. The ledger's migration permit works only inside `runLedgerMigration`.

## Reports

Both reports read only live ledger rows. A cancelled document and its reversal are both left out. Dates are calendar dates, `YYYY-MM-DD`.

- **Bảng cân đối số phát sinh.** `getTrialBalanceTT133(fyo, { fromDate, toDate, includeZero? })` (`reports/vn/trialBalanceTT133.ts`).
  - It gives one row per numbered account, in code order, each parent before its children. Each row has its level, its opening, period and closing debit and credit, and whether it is a group.
  - Opening and closing balances are net, on the side they fall. Period columns are gross.
  - Parents are rolled up from their children.
  - The totals are the level-1 rows: debits equal credits, and the period totals equal the ledger's debits and credits.
- **Bảng kê hóa đơn bán ra / mua vào.** `getVatInvoiceList(fyo, { fromDate, toDate, kind: 'sales' | 'purchase' })` (`reports/vn/vatInvoiceList.ts`).
  - It gives one row per submitted invoice and VAT category (`10`, `8`, `5`, `0`, `KCT`, `KKKNT`, or `none` for an item without a VAT template). Each row has the invoice's series, number, date and the party's tax code. Credit and debit notes count negative.
  - `vat` is the invoice's movement on 33311 (sales) or 1331 (purchases). `net` is its movement on the party account less `vat`. So the totals equal the ledger.
  - An invoice with items at several rates takes each category's VAT from its tax row for that rate, so a stated VAT shows as printed. Where a rate does not map to one category (0% is `0`, `KCT` or `KKKNT`), the VAT is split by category from the items, and any rounding left over goes to the category with the largest amount. A discount after tax is spread over the categories in proportion to their base. A row whose stated VAT has a foreign basis carries it as `foreignBasis: { currency, foreignNet, exchangeRate }`.

## Checking the pack against a real trial balance

`node scripts/rta/pack-coverage.mjs [cdsps.csv]` checks that every level-1 and level-2 code used in a CĐSPS extract exists in the pack. It prints codes and counts only, so the extract itself stays outside the repository.
