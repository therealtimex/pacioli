# Journal recipes (Vietnam, TT133; §10 the United States)

How an agent books the entries that have no invoice or payment behind them: payroll, social insurance, personal income tax, prepaid allocation, depreciation, owner funding, and money in a foreign currency. §10 is a US sole proprietor's contributions and draws. Every entry is a draft until the approver approves it.

Codes are TT133 codes. `xx` stands for the company's own sub-account (create it once with `import_chart_from_trial_balance`, or core's `createSubAccount`):

| Placeholder | Meaning |
|---|---|
| `1121-xx` | the VND bank account |
| `1122-xx` | a foreign-currency bank account, created with its currency (e.g. USD, EUR) |
| `515-xx`, `635-xx` | the company's exchange gain and loss sub-accounts, if it keeps them apart from other financial income and costs |
| `6421x` | a sales-staff expense sub-account under 6421, e.g. `64211` salaries |
| `6422x` | a management expense sub-account under 6422, e.g. `64221` salaries, `64223` tools, `64224` depreciation, `64227` outside services |
| `242-xx` | one prepaid cost (one sub-account per contract or item) |
| `3388-xx` | another payable, e.g. a loan from the director |

## How to book

1. **Build each entry with `create_draft_journal_entry`.** Give `date`, `referenceNumber` (the voucher number), `userRemark`, and `lines` of `{ account, debit }` or `{ account, credit }`. Accounts are codes such as `"3341"` or `"1121-01"`. Amounts are whole đồng. The tool refuses an entry whose debits and credits differ, and an amount with decimals: round first and put any difference on the largest line.
2. **Collect the month's drafts and request one approval:** `request_batch_approval { documents }`. The approver sees the totals per account.
3. **After approval, post with `submit_batch { batchId }`.**

Put the voucher number in `referenceNumber`, so that each entry can be traced to its voucher. **Link the records it comes from** (issue 231): `links: [{ schemaName, name }]` names the posted invoices, payments, journal entries or bank lines the entry adjusts, accrues, reverses or reclassifies (an accrual's reversal links the accrual; a write-off, the invoice; an FX adjustment, the invoices; a reclassification, the entry it corrects). With nothing in Pacioli to link (a payroll sheet, a tax receipt, a bank advice), attach the file (`attach_source`). Both are optional, signed with the entry, and set before approval. A line on 131 or 331 may name its `party` (the customer or supplier, by name or tax code); it counts in their outstanding. So may a line on an untyped asset or liability account such as 141 (an employee's advance) or 3388 (#44): any party, read per party in the ledger, in no outstanding, ageing or statement. A party on income, expense, equity or another typed account is refused. Common prefixes are `BL` (payroll), `BH` (insurance), `PC` (cash payment) and `KC` (closing).

## 1. Payroll (monthly, voucher BL)

Take the amounts from the payroll sheet: gross pay per person, each person's insurance share, PIT withheld, and net pay.

No payroll sheet? `calculate_vn_payroll` calculates the insurance, PIT and net pay from gross pay and dependants, and `create_draft_vn_payroll_entry` drafts the entry below (sections 1 to 3 in one entry, per account). Both are a **preview** until a Vietnamese accountant has reviewed the rules: check the amounts against the BHXH notice. See [docs/vietnam-payroll.md](../docs/vietnam-payroll.md). A payroll sheet from a provider or a spreadsheet: set the company's mapping once (`set_payroll_mapping`, `preset: "vn-tt133"` for these accounts) and `import_payroll_run` drafts the same entry per account, plus the net pay transfer (section 2); it checks every row adds up.

| Step | Debit | Credit | Amount |
|---|---|---|---|
| Gross pay, sales staff | `6421x` (e.g. 64211) | `3341` | gross |
| Gross pay, management | `6422x` (e.g. 64221) | `3341` | gross |
| Employee insurance share | `3341` | `3383`, `3384`, `3385` | from the BHXH notice (section 2) |
| PIT withheld | `3341` | `3335` | from the payroll sheet (section 3) |
| Net pay transferred | `3341` | `1121-xx` | net, as on the bank statement |

- After the transfer, 3341 is zero for the month. If it is not, the payroll sheet and the bank differ: report it, and don't force it.
- Which person is sales (6421x) and which is management (6422x) is the company's decision. Use the list you were given, and don't guess.

## 2. Social insurance: BHXH, BHYT, BHTN, KPCĐ (monthly, voucher BH)

Book from the month's BHXH notice (thông báo kết quả đóng), not from rates. The statutory rates in 2025–2027, for checking only:
- company: BHXH 17.5% (including occupational accident 0.5%; from February to December 2027 that is 0.3%, so 17.3%), BHYT 3%, BHTN 1%, KPCĐ 2%;
- employee: BHXH 8%, BHYT 1.5%, BHTN 1%.

| Step | Debit | Credit |
|---|---|---|
| Company share | the person's expense sub-account (`6421x` / `6422x`) | `3383` BHXH, `3384` BHYT, `3385` BHTN, `3382` KPCĐ |
| Employee share (with payroll) | `3341` | `3383`, `3384`, `3385` |
| Payment to the BHXH office | `3383`, `3384`, `3385` | `1121-xx` |
| KPCĐ payment to the union | `3382` | `1121-xx` |

One entry per step. When the payment equals the notice, 3382–3385 are zero after it.

## 3. Personal income tax (PIT)

| Step | Debit | Credit |
|---|---|---|
| Withheld from pay (with payroll) | `3341` | `3335` |
| Paid to the tax office | `3335` | `1121-xx` |
| Late-payment interest | the company's sub-account for other expenses under `6422` | `3339` |

The PIT withheld in a quarter must equal the quarter's PIT return.

## 4. Prepaid costs (242), monthly allocation

A cost paid for several months (a year's insurance, rent, a software licence) is not expensed at once. Pacioli keeps its months: don't keep a register of your own, and don't draft the monthly entries by hand.

Do it only when the document, the Human or their accountant says that the cost is for later months, never to move a cost out of a month or a year. **Ask the Human for the months, the first month and the cost account, from the contract.** Never choose them yourself. For some costs, tax allows at most 3 years: for more than 36 months, ask the accountant.

1. **The bill:** name the account on its line, `items[].account: "242"` in `create_draft_purchase_invoice` (with `import_purchase_invoices`, `account`, or `accounts` for the supplier's tax code). The VAT stays in the bill's month. Put the months, the first month and the cost account in `request_approval`'s `reason`, as the Human gave them. A cost with no bill is a journal entry that debits `242`.
2. **The schedule, once the bill has posted:** `create_allocation_schedule` with `code` (a short name of your own that no other schedule has, for example `INS-2026`), `sourceType: "PurchaseInvoice"`, `sourceName`, `kind: "Prepaid Expense"`, `balanceAccount: "242"`, `targetAccount` (for example `64223` tools, `64227` outside services, `6421x` for sales use), `months` and `startMonth`. It posts nothing.
3. **Each month:** `create_draft_allocations { month }` drafts one entry for all schedules: debit the expense, credit `242`. The approval says which month it is and which bill it spreads. Each month is rounded to whole đồng, and the last month takes the rest, so `242` ends at exactly zero.

- **Was part of it already spread by hand?** Then don't make a schedule for the whole bill: it would draft those months again. Bring in what is left: `openingDate` (the last month end that is done), `total` = what is left on `242` for it, `months` = the months left, and the bill as the source, so that each month's approval names it and who approved it.
- **A month that is closed** gets no draft: the first open month takes what is still due. A month before the bill's own gets none either: the bill's month takes it.
- **Months of an earlier year.** If that year is closed, or ended before the bill's date, `create_allocation_schedule` refuses and says how much it is: the Human asks the accountant. Small enough for this year: `earlierYear: "thisYear"`. If not, the accountant books it (a closed year: debit `4211`, credit `242`; a year that is open but ended before the bill: in that year debit the cost, credit `335`, and in the bill's month debit `335`, credit `242`), and the schedule is made for the rest, with the same bill as the source and the `total`, `months` and `startMonth` that the refusal gives. If that year is still open, draft its last month before January.
- `get_allocation_schedules { asOf }` (a date, always needed: today, unless the owner asks about another day) names bills on `242` that no schedule spreads (`billsWithoutSchedule`), and so does `get_period_close_check`.

### 4a. Income paid ahead (3387), monthly

A customer who pays for several months ahead (a year's rent, a subscription): the same three steps, with a sales invoice.

1. **The invoice:** `items[].account: "3387"` in `create_draft_sales_invoice`, only when the document, the Human or their accountant says the income is for later months. The VAT stays in the invoice's month.
2. **The schedule, once it has posted:** `create_allocation_schedule` with `code` (as in 4), `sourceType: "SalesInvoice"`, `kind: "Deferred Revenue"`, `balanceAccount: "3387"`, `targetAccount` (for example `5113`), `months` and `startMonth`, all from the contract.
3. **Each month:** `create_draft_allocations { month }`: debit `3387`, credit the income.

- **Not where VAT or income tax is a percentage of revenue** (the direct method, a household business, micro-enterprise groups 1 to 3, a cooperative that chose it): those taxes go by `511`, so the invoice stays there, and Pacioli refuses the line. A journal entry on `3387` instead has the same fault: tell the Human, who asks the accountant. Its approval says so too (`deferredLines`).
- **`3387` is only for money received.** While the customer hasn't paid, Pacioli names the amount: the Human asks the accountant. A set-off or a write-off counts as paid: the customer no longer owes it. Never record a payment or move the line only to make that go away.

## 5. Depreciation (214), monthly

Straight line, from the fixed-asset register (cost, start month, useful life in months).

| Debit | Credit | Amount |
|---|---|---|
| `64224` (or `64214` for an asset used in sales) | `2141` (tangible), `2143` (intangible) | cost ÷ months, rounded; the last month takes the remainder |

Set `entryType: "Depreciation Entry"`. The asset's cost stays on `211x`. When the asset is fully depreciated, its `214x` balance equals its cost.

### 5a. Buying a fixed asset: a bill, not a journal entry (issue 381)

**Enter the supplier's VAT invoice as a purchase invoice.** The VAT return and the list of purchase invoices read bills only: VAT that a journal entry puts on 1331 or 1332 is on neither.

1. **Once per company:** `create_tax_template` with `VAT-10-IN-TSCD`, 10% on `1332`, or `VAT-8-IN-TSCD` for an invoice at 8%. Without it the VAT goes to `1331`; the return counts both alike.
2. **The bill**, one of two ways. The account is `2111` under Circular 133 and `211` under Circular 99.
   - `create_draft_purchase_invoice` with the seller, the invoice's series and number, and a line with `account: "2111"` and `tax: "VAT-10-IN-TSCD"`.
   - `import_purchase_invoices` with `layout: "vat-list"`, `account: "2111"` and the list from the tax portal, or one line written from the invoice, under this header: `Ký hiệu,Số hóa đơn,Ngày lập,MST,Tên,Tiền chưa thuế,Thuế suất,Thuế GTGT,Tiền tệ,Trạng thái`. If the list has other invoices too, name only this seller: `accounts: [{ taxId, account: "2111" }]`.
3. **After it has posted:** `create_fixed_asset`, when the Human says so. For a car as below, only after step 4, with the cost that is then on `2111` (2,040 million in the example).

**A passenger car with up to 9 seats that costs more than 1.6 billion đồng before VAT:** only the VAT on the first 1.6 billion of each such car can be deducted, with exceptions (Decree 181/2025 Art. 24(4)). `get_vat_return` asks about such bills (`BILLS_CAR_LIMIT`) and applies no limit itself. **Ask the accountant before you do any of this:**

4. **The VAT over the limit usually goes into the cost of the car,** by an entry in the same period: debit `2111`, credit `1332` (or `1331`, where the bill put it), with the bill in its `links`. For a car of 2 billion with 200 million VAT, that is 40 million: 200 less the 160 on 1.6 billion. For corporate income tax, neither that part nor the depreciation of what is above 1.6 billion can be deducted.
5. **On the form for that period,** the accountant corrects [25] by hand, to 160 million in the example, and the lines worked out from it. The return goes on asking about the bill and says that the ledger differs: both are expected. The next period is right without a correction, as [22] comes from the ledger. **Until the return applies the limit itself, use the corrected figures** for the offset in section 7 and for the payment: the return's [25], [40] and [43] and the tax calendar still count all of the VAT.

**Already entered as a journal entry?** If the return for that period isn't filed yet, cancel the entry (`request_approval` with `action: "cancel"`, then `cancel_document`) and start at step 1. If the asset is paid already, match the payment with the bill. If the return is filed, ask the accountant first. Don't split the bill to stay under the limit.

## 6. Owner funding

Money the owner puts into the company can be booked in three ways. Which one is right depends on what the owner and the company agreed, and that is not the agent's decision. **Book the variant that lead or the Human has confirmed for this company. Never pick one yourself.**

| Variant | When it fits | Debit | Credit |
|---|---|---|---|
| A. Deposit of cash on hand | cash the company already holds is paid into its bank account ("Nộp tiền mặt") | `1121-xx` | `1111` |
| B. Loan from the owner or director | the owner lends the money and the company will repay it | `1111` or `1121-xx` | `3388-xx` |
| C. Capital contribution | the owner adds to the charter capital, under a decision to raise it | `1121-xx` | `4111` |

- A moves money between the company's own accounts and adds nothing to its funds. It is only correct if cash on hand (1111) really holds that much. If 1111 would go negative, stop and report it.
- B is a debt to the owner. A repayment debits `3388-xx`.
- C changes the charter capital, so it needs the decision behind it.
- **A household business** (organization type `household`) has no charter capital: use §11 instead.

## 7. Period-end VAT offset (voucher KC)

At the end of each period for which the company files VAT (a month or a quarter), offset input VAT against output VAT: debit `33311`, credit `1331` (and `1332` for the VAT on fixed assets that is there). The amount is [35] less [40a] from `get_vat_return` for that period; without adjustments that is the smaller of [35] and [22] + [25]. What is left on 1331 and 1332 is the VAT carried forward, [43], and a refund asked for, [42], until it is received.

**With foreign contractors, don't go by the two balances** (issue 390). `33311` also holds the VAT withheld for them, which input VAT can't pay. First book the deduction of that VAT (7b). `1331` can also hold VAT on their bills that the return leaves out (`CONTRACTOR_BILL_VAT`). It stays there until the bill is corrected, so 1331 is higher than [43] by it. The return's [22] from the books and the tax calendar leave it out (issue 391). An entry that takes it off `1331` should name the contractor on a payable line, or have a link to the bill: `links: [{ schemaName: "PurchaseInvoice", name: <the bill> }]`. Without that, `get_tax_calendar` and `get_vat_return` ask whose VAT it was (`CONTRACTOR_VAT_ENTRY_UNNAMED`). The same goes for the entry that puts the VAT withheld on `1331`: name the contractor on a payable line, or link the entry that withheld it or the contractor's bill.

Never credit more than 1331 and 1332 hold, nor debit more than the company's own VAT on 33311. If the amount is more than that, something in the return isn't on these accounts yet, such as VAT held until payment: ask the accountant before posting.

### 7a. Paying a foreign contractor's tax to the State (voucher BN, issue 235)

The contractor's VAT and CIT are withheld when the contractor is paid (`create_draft_payment` drafts one voucher: Cr bank, Cr `33311`, Cr `3334`). Paying that tax to the State is two entries:

- **The VAT:** debit `33311`, credit the bank account, with `links: [{ schemaName: "JournalEntry", name: <the voucher that withheld it> }]`. The link is what tells it from a payment of the company's own VAT. A party can't go on the `33311` line (a tax account), so the link carries it. `get_tax_calendar` then counts it against the contractor's tax; without the link it counts as the company's own VAT as far as some was due, and only then as the contractor's, and says so (`FCT_VAT_PAYMENT_UNNAMED`; on the VAT return `CONTRACTOR_TAX_PAYMENT_UNNAMED`).
- **The CIT:** debit `3334`, credit the bank account, in an entry of its own. The owner names it on the CIT quarters page (`fctPayments`), so it stays out of the company's provisional CIT and G2.

Keep each entry to the tax account and the bank: a payment's other lines are all money. A `1331` line in it makes it neither the contractor's payment nor the company's.

### 7b. Booking the deduction of a foreign contractor's VAT (issue 402)

**Look first:** does an entry linked to the withholding or to the bill debit `1331` already? Then don't book it again. If none does: debit `1331`, credit the account that holds the VAT as a cost, dated in the period whose [24] has it, with `links: [{ schemaName: "JournalEntry", name: <the entry that withheld it> }]`.

- **Which account to credit:** the bill line's when the price includes the taxes. When it doesn't, the contractor's account for the tax that the company bears (`borneTaxAccount`).
- **Only the VAT,** never the corporate tax. **Never credit `33311`:** the withholding credited it already, so the VAT would be owed twice. If an entry did, cancel it: `get_vat_return` names it until then.
- **Example:** 20,000,000 with the taxes in it, on `6422`, VAT 1,000,000: debit `1331` 1,000,000, credit `6422` 1,000,000.
- **Ask the accountant** when the cost isn't an expense of this year: goods in stock or partly sold, an asset (its VAT goes to `1332`), a cost being spread, or a bill of a closed year. No entry where the VAT can't be deducted.

`get_vat_return` counts such an entry by its link, when it has no money, no other tax account and nobody but the contractor on it. `FCT_VAT_NOT_ON_1331` then goes, or says that more is on 1331 than was withheld: it was booked twice. `maybe` names an entry without a link that has the same amount: ask the Human whether it is this deduction before you book one.

### 7c. VAT on imports, paid at customs (issue 403)

The supplier abroad charges no Vietnamese VAT: customs does. **Enter the supplier's bill without that VAT,** and never with a tax template on `33312`: Pacioli refuses one, as it puts the VAT on what the supplier is owed. Then:

| Step | Debit | Credit |
|---|---|---|
| The VAT on the customs declaration, on its date | `1331` (`1332` for a fixed asset) | `33312` |
| Customs is paid | `33312` | the bank |
| A forwarder paid customs for the company | `33312` | what is owed to the forwarder |

- **Example:** goods 300,000,000, import duty 30,000,000, VAT 10% of 330,000,000: debit `1331` 33,000,000, credit `33312` 33,000,000.
- **The VAT return leaves it out.** `get_vat_return` names the amount in the month in which it can be deducted, the later of the two dates (`IMPORT_VAT_NOT_ON_RETURN`). With `asks43` it names none yet: ask the Human for [43] of the return filed for the period before, also when it is 0 (0 if they never filed one), and pass it as `carriedForwardIn`; never work the amount out yourself. Then tell the Human that the accountant adds it by hand to [24], [24a] and, what of it can be deducted, [25], and the value on the customs declaration to [23] and [23a]. They need the slip that shows it was paid.
- **A later month's [22]** can have that VAT from the books though no return did (`IMPORT_VAT_IN_22`): ask for [43] in the same way. The message then names what no return has: only the accountant decides what of it goes in [38] (`adjustmentUp`).
- **Better than asking each month:** the owner records on the VAT return page what was filed. Then [22] is that [43], and both messages go by the filed [24a]. You can't record it for them.
- **The tax calendar** gives the return's amount and, in `ask`, the amount with that VAT added: say both before anyone pays.
- **A company that can't deduct VAT** (direct method, tax groups 1 and 2) debits what the goods or the cost are booked on instead of `1331`. For goods in stock, ask the accountant first.
- **Import duty** is a cost, credit `3333`. For goods kept in stock by item, ask the accountant first: an entry on the stock account makes the books differ from the stock.

## 8. Foreign currency (USD, EUR)

A `1122-xx` account carries its currency. Each line on it records the foreign amount as well as the VND amount, so the account keeps a foreign balance. Pacioli never picks a rate: the rate comes from the voucher, usually the bank advice (giấy báo Có / Nợ), which prints the rate the bank applied. If the voucher prints no rate, give the VND amount it prints with the foreign amount instead. If it prints neither, ask, and don't look one up.

**Setup, once per company.** The core posts exchange differences to `exchangeGainAccount` and `exchangeLossAccount` (515 and 635 by default), and the year-end revaluation goes through `exchangeRevaluationAccount` (4131). If the company keeps its exchange differences on sub-accounts, set them with `update_accounting_settings { exchangeGainAccount: "515-xx", exchangeLossAccount: "635-xx" }`. The call returns the settings before and after. No other tool changes them.

**A line on a `1122-xx` account** gives `foreignDebit` or `foreignCredit` (one of them) and either:
- `exchangeRate`, the rate on the voucher. The VND amount is then round(foreign × rate), and you may leave it out; or
- the VND amount on the same side (`debit` with `foreignDebit`), with no rate. **Only on a line that adds to the foreign balance.** A line that takes from it needs `exchangeRate`: give VND ÷ foreign, at most 6 decimals. Without a rate, the core loses the exchange-difference line when it re-applies the entry before posting, so the entry would post unbalanced. `request_approval` and `request_batch_approval` therefore refuse it (`VALIDATION_ERROR`, naming the entry), until the core fixes it.

The entry must balance in VND at those amounts. A line that **takes from** the foreign balance is then posted at the account's book rate (its VND balance ÷ its foreign balance), and the core adds one line for the difference, on 515 (gain) or 635 (loss). The draft shows that line (`isExchangeDifference`) and `exchangeDifference` before you request approval. That line also takes a rounding gap of up to one minor unit per foreign line (issue 230): the core rounds `foreign × rate` half away from zero, and a bank amount rounded the other way (7.77 × 78.5 = 609.945, shown as 609.94) is accepted. Write the bank's own amount; an entry off by more is still refused. The book rate is read from the ledger, so put the entries on one account **in one approval batch, in date order** (`request_batch_approval`): each is computed as it will post after the ones before it in the batch, and `submit_batch` posts them in that order (APPROVALS.md, batch approval). With single approvals, post each such entry before you request the next one on the same account.

### 8a. Receipt from a customer in USD (voucher BC)

Needed from the bank advice: the USD amount credited, and the rate (or the VND amount) printed on it.

| Debit | Credit |
|---|---|
| `1122-xx` with `foreignDebit` = USD received, `exchangeRate` = the advice's rate | `131` (the customer), VND = USD × rate |

If the customer's invoice was booked in VND at another rate, the difference between that invoice and this VND amount is a receivable difference: book it as a separate line to `515` or `635` and say so in `userRemark`.

### 8b. Converting USD to VND (voucher BN / BC)

Needed from the bank advices: the USD amount sold, and the rate the bank bought it at (or the VND amount credited).

| Debit | Credit |
|---|---|
| `1121-xx`, the VND credited | `1122-xx` with `foreignCredit` = USD sold, `exchangeRate` = the bank's buying rate |

The USD leave `1122-xx` at its book rate, and the core puts the difference on 515 or 635.

### 8c. A bank fee charged in EUR (voucher BN)

Needed from the bank advice: the fee and its VAT in EUR, and the rate printed on it. The VAT invoice for the fee may also be on the purchase VAT list. If so, import it from there and don't book it twice: `import_purchase_invoices` passes the list's stated EUR amount and rate to the core as the VAT's basis, so the VAT posts as printed.

| Debit | Credit |
|---|---|
| `64227` (or the company's bank-fee sub-account), the fee × rate | |
| `1331`, the VAT × rate | |
| | `1122-xx` with `foreignCredit` = fee + VAT in EUR, `exchangeRate` = the advice's rate |

The fee and VAT lines must add up to round((fee + VAT) × rate). If rounding each one separately makes them differ by 1 đồng, put the difference on the fee line.

### 8d. Year-end revaluation (voucher KC, 31 December)

Needed: one closing rate per currency held, given by lead or the Human. Pacioli does not choose the rate, and a currency with no rate refuses the whole revaluation.

**Which rate, for a Vietnamese company on TT133 (Art. 52) or TT99 (account 413):** one rate for both sides, assets and liabilities alike. It is the average of the transfer buying and selling rates, at the closing date, of the bank the company usually deals with. Don't use the buying rate for assets and the selling rate for liabilities.

- **TT99, foreign-currency demand deposits (`1122-xx`):** the same average, but of the bank that holds the account. When deposits are at several banks, make one draft per bank, each with that bank's rate and its accounts in `accounts`. The usual bank's draft also names every other foreign-currency account (cash `1112-xx`, term deposits, loans `3411-xx`) and has `invoices: true`; no other draft does. `accounts` doesn't limit the invoices. An account no draft names isn't revalued; the year-end check then lists it.
- A revaluation already posted with buying and selling rates keeps its figures. Ask the accountant whether to redo it.

1. `create_draft_revaluation { date, rates: [{ currency, rate }], accounts? }`. For each foreign-currency account with a balance, it computes round(foreign balance × rate) − the book value against `4131`, then moves the net of 4131 to 515 (gain) or 635 (loss). It returns every account's foreign balance, book value, revalued amount and difference, and the draft (null when nothing changes).
   - **Open foreign invoices too:** add `invoices: true`. Each sales invoice in a currency other than VND is revalued at the USD (or other) amount it still owes at the date, at the receivable rate; each purchase invoice at the payable rate. Give one `rate` for both, as TT133 and TT99 do (above). `rates: [{ currency, receivable, payable }]` is for a company whose accounting rules use a different rate for each side. The line is on the invoice's own 131 or 331, names it and its party, and moves its book value (company amount only); what it owes in its currency stays. A payment in January then books only the difference since 31 December. No reversal on 1 January.
   - **Payments from Frappe Books**, recorded without the foreign amount, count at the invoice's own rate. `first` names each such invoice that no rates have counted that way before, and `byHand` the entries that can be a gain or loss booked by hand for them: give the Human both notes before they approve, as such an entry would count twice. `leftOut` names an invoice whose payment is dated after the rates: it has no line, and its `note` is for the accountant. Never draft a line for it on your own.
   - **Order:** revalue before posting the new year's documents that settle those invoices (a January receipt for a December invoice). An invoice with a live settlement, credit note or revaluation dated after the revaluation date is refused (`fxCode: REVALUATION_LATER_SETTLEMENT`, naming them): its book value has already been taken from. Post the revaluation first, or cancel the later documents, revalue, and post them again. There is no reversal on 1 January (TT200 / TT133, IAS 21). `get_period_close_check` for a period ending on the fiscal year end lists the open foreign invoices not revalued yet (`yearEnd.foreignInvoicesNotRevalued`), and the foreign-currency accounts that no revaluation at that day covers or that changed since one (`yearEnd.foreignAccountsNotRevalued`), as reminders. An account already at the closing rate leaves no entry, so it stays listed as "no revaluation found"; if its rate hasn't changed, there's nothing to do.
2. Request approval and post it like any entry. The core rebuilds the revaluation at submit; if anything on those accounts moved since the draft, the submit is refused as stale (`fxCode: REVALUATION_STALE`) and the draft stays a draft. Then draft it again with a new `idempotencyKey` and approve the new draft.

After posting, 4131 is 0. Each `1122-xx` is valued at foreign balance × closing rate, and its foreign balance is unchanged.

### 8e. Reconciling a USD or EUR bank statement

The statement is imported in the account's currency: each line keeps its USD or EUR amount (`foreignAmount`; its `amount` is 0, because the VND value is fixed when the line is booked, at the rate on the advice), and the statement's balances are in that currency.

1. Convert the export if it is `.xls` or `.xlsx` (`yarn xlsx:csv <file>`), then `import_bank_statement { account: "1122-xx", layout: "vcb", content }`. The statement's currency must be the account's (`BANK_CURRENCY_MISMATCH`). Importing it again creates nothing.
2. For each line, `suggest_matches { line }`. It compares the line's foreign amount with what each journal entry posted to the account in its currency (`foreignDebit − foreignCredit`), with the same sign. An entry already booked for the movement (for example from the statement read with `dryRun` before foreign statements could be imported) is suggested, reference first. `reconcile_bank_line { line, journalEntry }`. That creates nothing.
3. A line nothing matches: `create_draft_from_bank_line { line, type: "JournalEntry", account, exchangeRate, party? }`.
   - `exchangeRate` is the rate on the bank advice. Pacioli never picks one; without it the draft is refused (`BANK_EXCHANGE_RATE_REQUIRED`). For a line in đồng on books kept in another currency, give `vndRate` instead, the đồng for one unit of the books' currency (#276).
   - `account` is the VND side: a fee (`64227`), a customer receipt (`131` with `party`, as in 8a), a conversion (`1121-xx`, as in 8b). It must be a VND account (`BANK_COUNTER_ACCOUNT_FOREIGN`): for a transfer between two foreign accounts, book the entry with `create_draft_journal_entry` and reconcile the line to it.
   - A payment can't be drafted from a foreign line, for a party in any currency (`BANK_FOREIGN_LINE_NEEDS_JOURNAL`): only a journal entry records the foreign amount. The refusal says which rate to give.
   - The approval shows the foreign amount and the rate (`foreignLines`, #318), for the Human to compare with the bank's paper. `posted` differs from `worked` when money leaves at the book rate: that isn't a mistake.
   - The bank side is posted as in 8a–8c: money out takes from the balance at the book rate, with the exchange difference on 515 or 635.
4. Approve and post the drafts **in date order**, then reconcile them. Lines that take from the balance (money out) post at the book rate, which the entries before them change. So request a statement's drafts in **one batch**, in date order: `request_batch_approval` computes each one after the drafts before it in the batch, so one approval covers the month, and `submit_batch` posts it in one go. Approved one at a time instead, an approval given before an earlier entry on the account posted is stale (`APPROVAL_STALE`): request it again.
5. `get_bank_reconciliation { statement }`. On a foreign account `ledgerBalance`, `statementBalance` and `difference` are in the account's currency (`foreign: true`, `currency`), and `baseLedgerBalance` is the same account in VND, as the trial balance has it. `reconciled: true` when the foreign balance equals the statement's closing balance and every line is reconciled.

### Imports with no foreign amounts

A general journal or trial balance kept elsewhere (an NKC, a CĐSPS) has VND only. `import_opening_balances` takes the foreign balances as `foreignBalances [{ code, currency, foreign }]` and refuses a foreign account left without one. `import_journal` refuses vouchers on foreign accounts. Both accept `foreignAccountLines: "fxAdjustment"` to post such lines in VND only (`fxAdjustment`). That **leaves the foreign balance untouched**, so use it only where the foreign balances don't matter, such as replaying a past year to check its closing. The result counts these lines (`fxAdjustmentLines`).

### 8f. Settling an invoice in a foreign currency (#5)

An invoice in đồng on books kept in another currency is paid with `vndRate`, the đồng for one unit of the books' currency (#276), from a đồng account or one in the books' currency.

A USD invoice in a VND company (party in USD, `exchangeRate` on the invoice) is paid with `create_draft_payment`: `amount` in USD and the bank advice's `exchangeRate`. It drafts the journal entry; written by hand it is:

```json
{ "date": "2026-03-20", "entryType": "Bank Entry", "lines": [
  { "account": "1121-02", "debit": "25600000" },
  { "account": "131", "party": "Harbor Imports LLC", "foreignCredit": "1000.00",
    "exchangeRate": "25600", "against": { "schemaName": "SalesInvoice", "name": "SINV-1001" } }
] }
```

The core posts the 131 line at the invoice's book value (USD 1,000 of what it still owes, at the invoice's rate) and adds the difference to 515 (gain) or 635 (loss). The last settlement takes exactly what is left, so the invoice and the party owe nothing in VND or USD after it.

## 9. Settling invoices from an amount on account

When one bank line is one document, money that came in or went out often lands on the party's account (131 or 331, with the party) rather than on the invoice it pays. The party's balance is then right, but its invoices still say Unpaid. Two common cases:
- **A customer's advance and the final receipt** together equal two invoices.
- **A bank fee** booked on the bank's supplier account (331), with the bank's fee invoice still open.

**At booking time**, a receipt or payment that pays a known invoice can settle it at once: give its 131/331 line `against: { schemaName, name }` in `create_draft_journal_entry`.

```json
{ "account": "1121-01", "debit": "11800000" },
{ "account": "131", "credit": "11800000", "party": "Công ty A", "against": { "schemaName": "SalesInvoice", "name": "SINV-1001" } }
```

**Afterwards**, for amounts already booked on account, use `create_draft_settlement { party, date, invoices: [{ schemaName, name, amount? }] }`. It drafts a journal entry that moves no money:

| Account / party | Debit | Credit | Against |
|---|---|---|---|
| 131 / Công ty A | 17,700,000 | | (on account) |
| 131 / Công ty A | | 11,800,000 | SINV-1001 |
| 131 / Công ty A | | 5,900,000 | SINV-1002 |

For purchase invoices the sides are reversed: the amount on account is credited, and each invoice line debited.
- **The amount on account** is what the party's ledger on that account holds beyond its posted invoices' outstanding, less other unposted settlement drafts. Asking for more is refused with `INSUFFICIENT_ON_ACCOUNT`, with the figures. The check runs again when the settlement posts, so a settlement whose advance was cancelled in between is refused then. Its approval stays unused.
- **Posting it** lowers each invoice's outstanding. The party's balance and the ledger stay as they were.
- **Cancelling it** (cancel approval) reopens the invoices. A settled invoice can't be cancelled until its settlement is.

**Limits of the first step:**
- company-currency invoices only;
- a credit or debit note only with `refund` (9b);
- **an invoice whose tax has a payment account** (a tax template row with `paymentAccount`, e.g. tax withheld) is settled too: the core adds two generated lines per payment account that move the entry's part of the tax (`heldTaxOf`, `heldTaxFrom`; issue 229), as a payment does. Don't write them yourself: they are rebuilt each time the entry is saved. It was refused before (`JOURNAL_REFERENCE_PAYMENT_ACCOUNT_TAX`);
- with partial payments off, each invoice is settled in full.
- **An advance that came as a Payment** (not a journal entry) stays "unallocated" on the payment's side after a settlement uses it. The party's balance is still right, but the payment itself is not marked as used. Referencing a payment from a settlement line is planned, not yet built.

### 9a. Writing off what is owed without a payment (issue 245)

**When part of it is paid**, it isn't a journal entry: `create_draft_payment` takes `writeoff`, the part of `amount` that is no money. For example, a 1,000.00 invoice paid 971.00 after a 29.00 bank fee is `amount: "1000.00", writeoff: "29.00"`. The invoice is settled by 1,000.00, the bank moves 971.00 (the answer's `amountPaid`), and 29.00 goes to the company's write-off account (`update_accounting_settings { writeOffAccount }`; 811 by default in Vietnam).

**When no money moves at all**, write the balance off with a journal entry against the invoice. A Payment would need a cash account and a method for money that never moved, so `create_draft_payment` refuses a write-off of the whole amount (`WRITE_OFF_WHOLE`):

```json
{ "date": "2026-06-30", "referenceNumber": "KC-0601", "userRemark": "Write off SINV-1007: the customer has closed",
  "links": [{ "schemaName": "SalesInvoice", "name": "SINV-1007" }],
  "lines": [
    { "account": "811", "debit": "2500000" },
    { "account": "131", "credit": "2500000", "party": "Công ty B", "against": { "schemaName": "SalesInvoice", "name": "SINV-1007" } }
  ] }
```

- **For a supplier's bill** let go, the sides are reversed: Dr 331 against the bill, Cr the account the gain goes to.
- **A credit or debit note** can't be written off this way: tie its refund (9b), or ask the accountant.
- **Which account** is the accountant's call: a bad debt may go to a provision rather than 811. Ask the owner when it isn't clear.
- **US nonprofits:** the donor letter counts such an entry as written off. Until the owner says on the Donors page whether it was a fee or a forgiven amount, letters for that gift are held.

### 9b. A refund booked on account, tied to its credit note (issue 317)

A refund posted without naming its credit note leaves the note at `RefundDue`, though the customer's balance is right. Ask the owner that the refund was this note's, then:

```json
{ "party": "Công ty A", "refund": { "schemaName": "Payment", "name": "PAY-1004" },
  "invoices": [{ "schemaName": "SalesInvoice", "name": "SINV-1012" }] }
```

`create_draft_settlement` drafts the tie, which moves no money:

| Account / party | Debit | Credit | Against |
|---|---|---|---|
| 131 / Công ty A | 1,180,000 | | SINV-1012 |
| 131 / Công ty A | | 1,180,000 | (on account) |

For a supplier's debit note the sides are reversed: Dr 331 on account, Cr 331 against the note.
- **The amount** defaults to the smaller of what the note still owes and what of the refund isn't tied yet.
- **Posted,** the note says `Refunded` with the refund's own number and date. The balance and every other account stay; 131's debit and credit turnover both rise by the amount.
- **Held tax** (a tax template row with `paymentAccount`) moves on the tie's date, as for a settlement.
- **Never refund a second time to clear the note.** If the money already left, tie it.

## 10. A sole proprietor's contributions and draws (United States)

These are for a company whose organization type is `sole-proprietor` (issue 170). The Standard chart has no account numbers, so the accounts are named.

**First, `set_up_owner_accounts`.** It gives the two accounts by name: `capital` (Owner's Capital) and `draws` (Owner's Draws). Setup and a change to the type make them; for a company that is a sole proprietor already, this call makes them, or adopts the company's own accounts if it already classified them. Use the names it returns, never names you guess.

| Booking | Debit | Credit |
|---|---|---|
| **Contribution:** the owner puts money (or an asset) into the business | the bank account (or the asset's account) | the `capital` account |
| **Draw:** the owner takes money out, or the business account pays a personal cost | the `draws` account | the bank account |

```json
{ "account": "Business Checking", "debit": "5000" },
{ "account": "Owner's Capital", "credit": "5000" }
```

```json
{ "account": "Owner's Draws", "debit": "1200" },
{ "account": "Business Checking", "credit": "1200" }
```

- **Book each one with `create_draft_journal_entry`** (no party on these lines), then `request_approval` and `submit_document`, or collect the month's drafts in one `request_batch_approval`. It goes through the approval like any other entry.
- **A personal cost the business account paid** (groceries, a personal phone, the owner's own health insurance) is a draw, never an expense: it isn't a business deduction, and it must stay off Schedule C. `get_schedule_c_summary` lists draws under `draws`, by the account's classification.
- **Money the owner lends the business,** to be paid back, is not a contribution. Book it on a liability account, and ask the owner which it is if it's unclear.
- **At the year end** `create_draft_closing_entries` closes the year's result and the draws into Owner's Capital, in one entry. Retained Earnings is refused: a sole proprietorship has none.

## 11. A household owner's own money (Vietnam)

These are for a company whose organization type is `household` (issue 138). Decree 68/2026 Art. 6(2) keeps the owner's own money out of the costs.

**First, ask the owner: "Is this your own money, or the business's?"** Never decide it yourself, whatever the description says. Then use `create_draft_household_owner_money` with the kind they give, from the bank line when there is one:

| What the owner says | `kind` | Debit | Credit |
|---|---|---|---|
| I put my own money in | `putIn` | cash or bank | `4111` |
| I took cash out | `takenOut` (point a) | `4111-01` | cash or bank |
| The business paid something personal or for the family | `personalSpending` (point g) | `4111-01` | cash or bank |
| The business paid me, or a household member, for our work | `ownerPay` (point c) | `4111-01` | cash or bank |

The tool makes `4111-01` on first use. Then `request_approval` and `submit_document`, as for any entry, and `reconcile_bank_line` for a bank line.

- **The owner's and members' compulsory insurance is a cost.** Point c leaves it out of the ban. Book it through 338x so that it lands with the insurance in S2c-HKD (kind b): debit `6422`, credit `3383` (or `3384`, `3385`), then debit `338x`, credit the bank when it is paid. Don't put the owner in the payroll run.
- **A business bill the owner paid from their own pocket** is two entries: `putIn` for the amount, into cash (`1111`), then the bill paid from that cash. One entry, debit the cost and credit `4111`, is a cost too, but S2c-HKD shows it under "other" (kind e).
- **Already posted as a cost or as revenue?** `get_household_owner_money` lists entries whose words suggest it, under `toCheck`. They are questions, so ask the owner about each. If one is theirs: `request_approval` with `action: "cancel"`, `cancel_document`, then draft it again with the tool. If a bank line is reconciled to it, `unreconcile_bank_line` first; the line can then be used again. In a closed period an approver has to reopen it first. Don't correct it with an entry from `4111` to `6422`: the total comes right, but the cost stays in its S2c-HKD kind with a negative line in another.
- **The owner can also answer on the Household page.** `answer.answer` is then `owner` (correct it as above) or `business` (it moves to `answered`: leave it). You can't set an answer, and an answer changes nothing in the books.
- **The PIT effect in `toCheck`** is for all the entries of one group together: `costs.effect` for the costs, `revenue.effect` for the sales. Quote it that way, never as tax the owner owes, and never add or net the two.
- **Nothing is drafted at the year end** for `4111` and `4111-01`, and a household has no year start (4212 to 4211).

## Checks after each month

- 3341, 3382–3385 and 3335 are back to what the notices and returns say is still owed.
- Each `242-xx` and each `214x` equals the register.
- `get_trial_balance` balances, and the bank accounts equal the statements (`get_bank_reconciliation`).
- Each `1122-xx` holds the foreign balance on the bank statement: import the statement and reconcile it (8e); `get_bank_reconciliation` shows `reconciled: true`.
