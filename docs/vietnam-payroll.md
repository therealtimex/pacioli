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
- `payrollDate` (optional): the date whose rules apply, and the entry's
  date. Default: the period's last day.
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

For each employee, by the rules in force on the payroll date:

1. **Insurance bases.** The insurance salary, capped:
   - BHXH and BHYT at 20 × the base salary (mức lương cơ sở);
   - BHTN at 20 × the region's minimum wage (lương tối thiểu vùng).
2. **Contributions**, each rounded to the đồng, half away from zero:

   | | BHXH | BHYT | BHTN | KPCĐ |
   |---|---|---|---|---|
   | Employee | 8% | 1.5% | 1% | |
   | Employer | 17.5% (3% sickness and maternity, 14% retirement, 0.5% occupational accident) | 3% | 1% | 2% of the BHXH base, with `tradeUnionFee` |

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
| Regional minimum wage (I / II / III / IV) | 2022-07-01 | 4,680,000 / 4,160,000 / 3,640,000 / 3,250,000 | NĐ 38/2022/NĐ-CP |
| | 2024-07-01 | 4,960,000 / 4,410,000 / 3,860,000 / 3,450,000 | NĐ 74/2024/NĐ-CP |
| | 2026-01-01 | 5,310,000 / 4,730,000 / 4,140,000 / 3,700,000 | NĐ 293/2025/NĐ-CP, **to review** |
| Insurance rates and caps | 2018-01-01 | as the table above; caps 20 × | Luật BHXH, Luật BHYT, Luật Việc làm, NĐ 58/2020, Luật Công đoàn |
| Family deductions (personal / per dependant) | 2020-07-01 | 11,000,000 / 4,400,000 | NQ 954/2020/UBTVQH14 |
| | 2026-01-01 | 15,500,000 / 6,200,000 | Luật Thuế TNCN 109/2025/QH15, Điều 10 khoản 1 (from the 2026 tax period, Điều 29 khoản 2); NQ 110/2025/UBTVQH15 |
| Income tax brackets | 2009-01-01 | 5% to 5M, 10% to 10M, 15% to 18M, 20% to 32M, 25% to 52M, 30% to 80M, 35% above | Luật Thuế TNCN 2007, Điều 22 (ended for residents' wages from the 2026 tax period: Luật 109/2025, Điều 29 khoản 3) |
| | 2026-01-01 | 5% to 10M, 10% to 30M, 20% to 60M, 30% to 100M, 35% above | Luật Thuế TNCN 109/2025/QH15, Điều 9 khoản 2 (from the 2026 tax period, Điều 29 khoản 2) |
| Non-resident rate | 2009-01-01 | 20% of taxable income, no deduction | Luật Thuế TNCN 2007, Điều 25 |
| | 2026-07-01 | 20% (unchanged) | Luật Thuế TNCN 109/2025/QH15, Điều 21 (in force 1 July 2026, Điều 29 khoản 1) |

The 2026 rows from Law 109/2025 were read in its signed text (Công báo
số 37, 22-01-2026, pp. 37–44). The law is in force from 1 July 2026, but
its rules on residents' wages apply from the 2026 tax period, so they are
dated 1 January 2026. A row is picked by the payroll date, the day the pay
is paid (Điều 8 khoản 3), so December 2025's pay paid in January 2026 is
taxed on the new table.

The first payroll date with a full set of rules is 2023-07-01. An earlier
one is refused, naming the missing rule.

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
- The reduced 0.3% occupational-accident rate a company may be granted.
- Tax on bonuses paid in another month, the year-end tax finalisation
  (quyết toán), and the forms: the monthly PIT declaration and the
  insurance contribution list (on the form engine, #32, later).
- Filing anything to a government portal: Pacioli never does.

## For the accountant's review

1. **The 2026 minimum wages.** Regional minimum wages (NĐ 293/2025): the
   amounts and the date they apply from.
2. **The new personal income tax law (109/2025).** Its brackets and family
   deductions are in, from 1 January 2026, read in the signed text. The
   guidance decree and circular aren't read yet; tell us if they change
   when the 2026 rows apply.
3. **Which date picks the rules.** One date serves both: the payroll date.
   Insurance follows the contribution month and income tax the date the
   pay is paid; tell us if they should differ.
4. **The KPCĐ base.** 2% of the BHXH base, capped as BHXH is. The 2024
   Trade Union Law bases KPCĐ on the salary fund used for social insurance:
   does a per-employee cap apply to it?
5. **Rounding.** Each amount to the đồng, half away from zero, per employee.
   Does the BHXH notice round the same way?
6. **The accounts.** 3341, 3383, 3384, 3385, 3382 and 3335, the employer
   contributions on the employee's expense account (6421 or 6422).
