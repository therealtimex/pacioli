# Journal recipes (Vietnam, TT133)

How an agent books the entries that have no invoice or payment behind them: payroll, social insurance, personal income tax, prepaid allocation, depreciation and owner funding. Every entry is a draft until the approver approves it.

Codes are TT133 codes. `xx` stands for the company's own sub-account (create it once with `import_chart_from_trial_balance`, or core's `createSubAccount`):

| Placeholder | Meaning |
|---|---|
| `1121-xx` | the VND bank account |
| `6421x` | a sales-staff expense sub-account under 6421, e.g. `64211` salaries |
| `6422x` | a management expense sub-account under 6422, e.g. `64221` salaries, `64223` tools, `64224` depreciation, `64227` outside services |
| `242-xx` | one prepaid cost (one sub-account per contract or item) |
| `3388-xx` | another payable, e.g. a loan from the director |

## How to book

1. **Build each entry with `create_draft_journal_entry`.** Give `date`, `referenceNumber` (the voucher number), `userRemark`, and `lines` of `{ account, debit }` or `{ account, credit }`. Accounts are codes such as `"3341"` or `"1121-01"`. Amounts are whole đồng. The tool refuses an entry whose debits and credits differ, and an amount with decimals: round first and put any difference on the largest line.
2. **Collect the month's drafts and request one approval:** `request_batch_approval { documents }`. The approver sees the totals per account.
3. **After approval, post with `submit_batch { batchId }`.**

Put the voucher number in `referenceNumber`, so that each entry can be traced to its voucher. Common prefixes are `BL` (payroll), `BH` (insurance), `PC` (cash payment) and `KC` (closing).

## 1. Payroll (monthly, voucher BL)

Take the amounts from the payroll sheet: gross pay per person, each person's insurance share, PIT withheld, and net pay.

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

Book from the month's BHXH notice (thông báo kết quả đóng), not from rates. The statutory rates in 2025–2026, for checking only:
- company: BHXH 17.5% (including occupational accident 0.5%), BHYT 3%, BHTN 1%, KPCĐ 2%;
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

A cost paid for several months (a software licence, rent, an annual service) is not expensed at once.

1. **When it is bought:** the purchase invoice line goes to `242-xx`, not to the expense. With `import_purchase_invoices`, map the supplier's tax code to `242-xx` in `accounts`.
2. **Each month:** debit the expense, credit `242-xx`, for cost ÷ months, using the prepaid register (start month, number of months, cost).

| Debit | Credit | Amount |
|---|---|---|
| the expense: `64223` tools, `64227` outside services, `6421x` for sales use | `242-xx` | cost ÷ months, rounded to whole đồng |

- Round each month half away from zero. The **last** month takes what is left, so `242-xx` ends at exactly zero.
- Use one `242-xx` per item, so each item's balance can be checked against the register.

## 5. Depreciation (214), monthly

Straight line, from the fixed-asset register (cost, start month, useful life in months).

| Debit | Credit | Amount |
|---|---|---|
| `64224` (or `64214` for an asset used in sales) | `2141` (tangible), `2143` (intangible) | cost ÷ months, rounded; the last month takes the remainder |

Set `entryType: "Depreciation Entry"`. The asset's cost stays on `211x`. When the asset is fully depreciated, its `214x` balance equals its cost.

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

## 7. Quarter-end VAT offset (voucher KC)

Each quarter, offset input VAT against output VAT: debit `33311`, credit `1331`, for the smaller of the two balances. What is left on 1331 is the VAT carried forward, and it must equal the VAT return.

## Checks after each month

- 3341, 3382–3385 and 3335 are back to what the notices and returns say is still owed.
- Each `242-xx` and each `214x` equals the register.
- `get_trial_balance` balances, and the bank accounts equal the statements (`get_bank_reconciliation`).
