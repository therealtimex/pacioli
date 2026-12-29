# Vietnam payroll (#40)

> **Bản xem trước, cần kế toán rà soát. Preview, needs local review.** The
> rates, caps, deductions and brackets come from the decrees and resolutions
> named below and have not yet been reviewed by a Vietnamese accountant.
> Every result says `status: "preview"`, and the drafted entry's remark says
> the sheet is a preview. Check the amounts against the BHXH notice and the
> PIT return until the review is done.

Two agent tools calculate a month's payroll for a Vietnamese company and
draft its journal entry for approval:

| Tool | Kind | What it does |
|---|---|---|
| `calculate_vn_payroll` | read | The run: per employee, insurance bases, contributions, income tax and net pay, with totals and the rules applied. Reads nothing from the books. |
| `create_draft_vn_payroll_entry` | write | The same run, recalculated on the server from the same inputs, as one draft journal entry per account. Posts nothing until approved. |

Both refuse a company that is not in Vietnam or does not keep its books in
VND (`BUSINESS_RULE_VIOLATION`).

## What goes in

- `period`: the month, `YYYY-MM`.
- `payrollDate` (optional): the day the pay is paid: its income tax rules
  apply, and the tax returns count the pay in that month (#446). Default for the
  rules: the period's last day; the returns ask.
- `entryDate` (optional): the entry's date. Default: the day of payment, or the
  nearest day of `period` if it is paid in another month, so that the wages stay
  a cost of the month of work. If that month is closed, ask the accountant.
- Insurance goes by `period` (#438), also in the tax calendar.
- `region`: the company's minimum-wage region, `I` to `IV`.
- `tradeUnionFee` (optional): the employer pays KPCĐ.
- `employees`: one row per employee:
  - `code`: an anonymous code such as `NV001`. **Never a name, personal ID
    or bank detail.** The code may hold only letters, digits, `-` and `_`,
    with no spaces (so not a name) and no run of 9 or more digits, even with
    `-` or `_` between them (so not a citizen ID such as `012-345-678-901`,
    tax code or account number); anything else is refused. The
    code appears in the run and in the tool-call log, never in the entry.
  - `grossPay`: the month's gross pay, whole đồng.
  - `insuranceSalary` (optional): the salary insurance is paid on (tiền
    lương tháng đóng BHXH). Default: `grossPay`.
  - `taxExemptPay` (optional): the part of the gross pay exempt from income
    tax, such as an allowance within its limit.
  - `dependants`: registered dependants (người phụ thuộc).
  - `resident` (optional, default `true`): `false` for a non-resident, taxed
    at the flat non-resident rate (20%) on the taxable income, with no
    family deduction (r182, #109).
  - `expenseAccount` (draft only, optional): this employee's expense
    account, instead of the run's.

## How it calculates

For each employee. Insurance goes by the rules in force on the last day of
`period`, the month the pay is for; income tax by those on the payroll date
(#438). So July's pay has July's cap, whenever it is paid. `rulesOf` in the
result says both days.

1. **Insurance bases.** The insurance salary, capped:
   - BHXH and BHYT at 20 × the base salary (mức lương cơ sở);
   - BHTN at 20 × the region's minimum wage (lương tối thiểu vùng).
2. **Contributions**, each rounded to the đồng, half away from zero:

   | | BHXH | BHYT | BHTN | KPCĐ |
   |---|---|---|---|---|
   | Employee | 8% | 1.5% | 1% | |
   | Employer | 17.5% (3% sickness and maternity, 14% retirement, 0.5% occupational accident; from February to December 2027 it is 0.3%, so 17.3%) | 3% | 1% | 2% of the BHXH base, with `tradeUnionFee` |

3. **Income tax.** Taxable income = gross − exempt pay. Assessable income =
   taxable income − the employee's contributions − the family deductions
   (personal + per dependant), not below zero. The tax is assessable income
   through the progressive brackets, rounded to the đồng.
4. **Net pay** = gross − employee contributions − tax.

Every row satisfies gross − deductions = net. Each row warns when the
insurance salary is below the regional minimum wage, when a cap applies, and
when the net pay is negative.

## The rules, as data

The rules are effective-dated tables in
[`regional/payroll/vnRules.ts`](../regional/payroll/vnRules.ts). Each row
holds a start date, its value and its legal source, and applies until the
next row starts. **A change in the law is a new row, not new code.** The
result lists every rule row it applied, with its source and any review note.

| Rule | From | Value | Source |
|---|---|---|---|
| Base salary | 2023-07-01 | 1,800,000 | NĐ 24/2023/NĐ-CP |
| | 2024-07-01 | 2,340,000 | NĐ 73/2024/NĐ-CP |
| | 2026-07-01 | 2,530,000 | NĐ 161/2026/NĐ-CP, **to review** |
| Regional minimum wage (I / II / III / IV) | 2022-07-01 | 4,680,000 / 4,160,000 / 3,640,000 / 3,250,000 | NĐ 38/2022/NĐ-CP |
| | 2024-07-01 | 4,960,000 / 4,410,000 / 3,860,000 / 3,450,000 | NĐ 74/2024/NĐ-CP |
| | 2026-01-01 | 5,310,000 / 4,730,000 / 4,140,000 / 3,700,000 | NĐ 293/2025/NĐ-CP, **to review** |
| | 2027-01-01 | 5,700,000 / 5,080,000 / 4,450,000 / 4,040,000 | NĐ 399/2026/NĐ-CP, **to review** |
| Insurance rates and caps | 2018-01-01 | as the table above; caps 20 × | Luật BHXH, Luật BHYT, Luật Việc làm, NĐ 58/2020, Luật Công đoàn |
| | 2027-02-01 | the employer's work accident part 0.3% instead of 0.5% | NĐ 424/2026/NĐ-CP, **to review** |
| | 2028-01-01 | 0.5% again | NĐ 424/2026/NĐ-CP ended on 31 December 2027, **to review** |
| Family deductions (personal / per dependant) | 2020-07-01 | 11,000,000 / 4,400,000 | NQ 954/2020/UBTVQH14 |
| | 2026-01-01 | 15,500,000 / 6,200,000 | Luật Thuế TNCN 109/2025/QH15, Điều 10 khoản 1 (from the 2026 tax period, Điều 29 khoản 2); NQ 110/2025/UBTVQH15 |
| Income tax brackets | 2009-01-01 | 5% to 5M, 10% to 10M, 15% to 18M, 20% to 32M, 25% to 52M, 30% to 80M, 35% above | Luật Thuế TNCN 2007, Điều 22 (ended for residents' wages from the 2026 tax period: Luật 109/2025, Điều 29 khoản 3) |
| | 2026-01-01 | 5% to 10M, 10% to 30M, 20% to 60M, 30% to 100M, 35% above | Luật Thuế TNCN 109/2025/QH15, Điều 9 khoản 2 (from the 2026 tax period, Điều 29 khoản 2) |
| Non-resident rate | 2009-01-01 | 20% of taxable income, no deduction | Luật Thuế TNCN 2007, Điều 25 |
| | 2026-07-01 | 20% (unchanged) | Luật Thuế TNCN 109/2025/QH15, Điều 21 (in force 1 July 2026, Điều 29 khoản 1) |

The 2026 rows from Law 109/2025 were read in its signed text (Công báo
số 37, 22-01-2026, pp. 37–44). The law is in force from 1 July 2026, but
its rules on residents' wages apply from the 2026 tax period, so they are
dated 1 January 2026. An income tax row is picked by the payroll date, the day the pay
is paid (Điều 8 khoản 3), so December 2025's pay paid in January 2026 is
taxed on the new table.

The first month with a full set of rules is July 2023. An earlier one is
refused, naming the missing rule.

## Months that an older Pacioli calculated (#438)

Before v0.4.82 Pacioli had no base salary after 2,340,000, nor the rules of
2027, and took insurance by the payroll date. For pay above 46.8 million a month
since July 2026, the insurance was too low, and the tax too high.

- **What is posted stays.** `calculate_vn_payroll` for such a month gives
  today's figures and, in `rulesChanged`, the entry that has the older ones and
  how much is missing or too much. So does `create_draft_vn_payroll_entry`.
- **A draft with the older figures** says so on its page and its approval
  (`payrollMonth.older`): discard it and draft the month again. It isn't
  refused.
- **The returns for the tax on wages** (05/KK-TNCN, 05/QTT-TNCN) need the tax
  that was really withheld. The books have it only for the month. Where the
  older calculation comes to the ledger's total, each person's figures are the
  older ones (issue `PAYROLL_OLDER_RULES`, with both amounts). Tax and insurance
  are compared apart, since the insurance may have been put right by hand. Where
  neither fits, today's figures are shown with all three amounts
  (`PAYROLL_RULES_DIFFER`). Books in another currency aren't compared.

**The correcting entry,** for one person at 60 million and one month, Circular
133, without the union fee:

| Account | Debit | Credit |
|---|---|---|
| 6422 (the employer's part) | 779,000 | |
| 3341 (the employee's part) | 361,000 | |
| 3383 (304,000 + 665,000) | | 969,000 |
| 3384 (57,000 + 114,000) | | 171,000 |

When the tax is settled: debit 3335, credit 3341, 72,200. Ask the accountant
when, and in which year the insurance comes off the income. Pay the missing
insurance at once: the tax calendar shows it in the month of the correcting
entry, which is too late.

**A month with a payroll entry already:** a new draft names it (`warnings`), and
so do the draft's page and its approval (`payrollMonth.already`), with how many
of the same people are in it. Another group of staff is normal. The month is the
`period` that the entry was drafted for, so an entry made by hand isn't named,
and of an imported sheet Pacioli can't tell who is in it.

**A bonus, or any second pay in a month (#445):** income tax counts all pay that a
person gets in one calendar month together, whatever month it is for. The family
deduction and the lowest rates count once. A run on its own takes them again, so
too little is withheld: 20 million of salary and 20 million of bonus need
1,740,000 of tax, not 120,000 + 225,000. Pacioli says so on the draft, its page
and its approval (`payrollMonth.together`) when it drafted both. There are two
ways:
- **Nothing is posted yet, and both are for the same `period`:** discard both,
  and draft one run with all pay of the month, `insuranceSalary` without the
  bonus. The same if the salary is posted but nobody has been paid: cancel it
  first.
- **The salary is posted and paid, or is for another month:** give each person
  `paidEarlier` in the new run: `taxablePay`, `employeeInsurance` and
  `taxWithheld` of what is paid in the same month already, and `insuranceSalary`
  if that pay is for the same `period`, so the insurance caps count once.
  `calculate_vn_payroll` gives these figures (`paidTogether.paidEarlier`):
  discard a draft of the bonus first, or it counts as paid itself. The
  tax is that of both together, less what was withheld, and never below zero:
  if too much was withheld, the row says so. `insuranceSalary` has to be given
  then: normally 0 for a bonus on its own. If the contract has it as a fixed part
  of each pay, insurance is due on it: ask the accountant. `dependants` has to
  be the same as in the other run; Pacioli says so if it isn't.

**A day of payment is missing:** Pacioli counts two payrolls together only if both
have their `payrollDate`, in one month. Without one it can't know: December's
salary may have been paid in January. It then asks, on the draft, its page and
its approval (`payrollMonth.dayMissing`), without an amount. The returns need
every day of payment (`PIT_PAYMENT_DAY_REQUIRED`). If both were paid in that month,
calculate the new run with the `paidEarlier` from `paymentDayMissing`.

Never draft the whole month again beside an entry that is posted, and never put
two months' salaries in one run.

What was given as `paidEarlier` decides the tax, so the draft's page and its
approval show it (`payrollMonth.told`): for how many people, the pay and the tax
withheld in all, and whether Pacioli's own payrolls of that month have the same.
No codes, and no amount that would be one person's of several.

If both runs are posted already, leave them as they are. The wage tax returns
name such months (`PAYROLL_PAID_TOGETHER`) and don't add up the deductions:
- **The quarter (05/KK-TNCN)** counts one family deduction for each month of
  payment. [32] is then the assessable income and [35] the tax that had to be
  withheld, while [42] stays what was really withheld.
- **The year (05/QTT-TNCN)** counts one for each month that the pay is for, also
  if two months' salaries were paid in one month.
- Don't file it before the accountant has said how the missing tax is settled. If
  that tax has been booked since: pay for the same `period` is given as one run
  with everything; pay for two periods stays two runs, the second with
  `paidEarlier`. A run drafted with `paidEarlier` is given with it.
- If no tax is missing, as with low pay, the return only says that the deduction
  was counted once (`PAYROLL_DEDUCTION_ONCE`).

A non-resident has one flat rate, so nothing is missing for them.

## The draft entry

`create_draft_vn_payroll_entry` takes the inputs above plus:
- `expenseAccount`: the run's expense account (a leaf, e.g. `6421`, or `64221` under 6422);
- `accounts` (optional): any of `payable` (3341), `bhxh` (3383), `bhyt` (3384), `bhtn` (3385; 3386 on a Circular 99 company, tt99), `tradeUnion` (3382) and `pit` (3335), replaced by a sub-account such as `3383-01`;
- `referenceNumber`: the payroll voucher, e.g. `BL-2026-07`;
- `userRemark` (optional).

It never takes amounts from the caller. It calculates the run itself, then
drafts one journal entry dated the payroll date, **per account, never per
employee**:

| Step | Debit | Credit | Amount |
|---|---|---|---|
| Gross pay | expense account(s) | 3341 | gross |
| Employer contributions | expense account(s) | 3383, 3384, 3385, 3382 | the employer's BHXH, BHYT, BHTN, KPCĐ |
| Employee contributions | 3341 | 3383, 3384, 3385 | the employee's BHXH, BHYT, BHTN |
| Income tax withheld | 3341 | 3335 | the tax |

After it posts, 3341 holds the net pay. The bank transfer clears it (Dr 3341
/ Cr 1121-xx), through the bank line or `create_draft_journal_entry`; 3383 to
3385 and 3335 clear when the BHXH office and the tax are paid
([JOURNAL_RECIPES.md](../agent-tools/JOURNAL_RECIPES.md) sections 1 to 3).

The draft goes through approval like any journal entry: `request_approval`
(or `request_batch_approval`), the approver approves it, then
`submit_document`. The same `idempotencyKey` returns the same draft.

## With the payroll import (#39)

A run is shaped as a payroll sheet the import reads: one row per employee code, with the columns in `columns` and gross − deductions = net on every row.

1. Once: `set_payroll_mapping` with `preset: "vn-tt133"`, the expense account (e.g. `6421`) and the bank account for the net pay (e.g. `1121-01`).
2. Write the run's rows as CSV: `code`, optionally `expenseAccount` (e.g. `64221` for a manager), then the run's ten columns.
3. `import_payroll_run` with that sheet and the period.

It drafts the same entry as `create_draft_vn_payroll_entry` (the same amount on every account; the spec compares them), plus the net pay transfer (Dr 3341 / Cr the bank). Unlike `create_draft_vn_payroll_entry` it takes the amounts from the sheet, so a sheet from a payroll provider or the BHXH notice goes through the same path. See [the README](../agent-tools/README.md#payroll-import-39).

## Not handled

- The flat 10% withholding for contracts under three months. (Non-residents
  are handled since r182: `resident: false`, 20% of the taxable income with
  no family deduction, Luật Thuế TNCN Art. 25; the rule row is pending
  review under the 2025 law.)
- The state sector, where BHTN is capped at 20 × the base salary.
- BHTN for foreign employees (r183, verifier r137 S4): unemployment
  insurance may apply to Vietnamese citizens only (secondary: not checked
  against the signed text of the employment law in force). The calculator
  takes BHTN on every employee's insurance salary and has no switch for
  BHTN alone, so for a foreign employee the caller leaves their insurance
  salary out of BHTN: draft their BHXH and BHYT apart, or have an
  accountant remove their BHTN lines from the draft before approval.
- An occupational-accident rate of 0.3% that one company was granted: it keeps
  it until its decision ends.
- The 0% occupational-accident rate for 12 months of a company made from a
  household business or a cooperative between 1 February 2027 and 31 December
  2030, with 1 to 10 insured employees (NĐ 424/2026/NĐ-CP).
- People without a contract, with one under 3 months, or whose contract has ended
  (such as a bonus to a former employee): 10% of each payment of 5 million or
  more, without deductions. Pacioli would take the table: enter them by hand.
- A person who takes the family deduction at another employer: Pacioli always
  takes it.
- The missing tax of two runs that are posted already, the year-end tax
  finalisation (quyết toán), and the forms: the monthly PIT declaration and the
  insurance contribution list (on the form engine, #32, later).
- Filing anything to a government portal: Pacioli never does.

## For the accountant's review

1. **The base salary from July 2026, the minimum wages of 2026 and 2027, the
   work accident rate in 2027.** NĐ 161/2026, 293/2025, 399/2026 and 424/2026:
   the amounts and the dates. The three from 2026 were read in the press, not in
   the signed texts.
2. **The new personal income tax law (109/2025).** Its brackets and family
   deductions are in, from 1 January 2026, read in the signed text. The
   guidance decree and circular aren't read yet; tell us if they change
   when the 2026 rows apply.
3. **Which date picks the rules.** Since #438 insurance follows the month the
   pay is for, and income tax the day it is paid. Is that right in every case?
4. **The KPCĐ base.** 2% of the BHXH base, capped as BHXH is. The 2024
   Trade Union Law bases KPCĐ on the salary fund used for social insurance:
   does a per-employee cap apply to it?
5. **Rounding.** Each amount to the đồng, half away from zero, per employee.
   Does the BHXH notice round the same way?
6. **The accounts.** 3341, 3383, 3384, 3385, 3382 and 3335, the employer
   contributions on the employee's expense account (6421 or 6422).
7. **December's salary paid in January.** Its cost stays in December, its income
   tax counts in January (#446), and the insurance withheld from it is of
   December. Is the entry on 31 December right for the tax withheld (3335) too?
8. **A year with thirteen months' salaries paid,** because the day of payment
   changed: Pacioli gives twelve family deductions, none for the oldest month.
