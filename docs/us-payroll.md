# US payroll taxes (#103)

Pacioli doesn't calculate US withholding. A payroll provider does that, and Pacioli imports its run (#39's import), holds what's owed on liability accounts by agency, checks the run's figures, and shows what's owed and when, a Form 941 preview (round 2), and 940 and W-2/W-3 totals (round 3), each a preview for a US preparer. Pacioli never files.

**Round 1** (core r97) adds the rates, the accounts, the run record and its checks. **Round 2** (core r98) adds the liabilities by agency, the deposit schedule and the Form 941 preview. The import's `us-payroll` preset and its `basis` columns come in agent-dev's round F. The agent tools, the views and the Payroll taxes page come in round 4 (task 103p): see [Reading it](#reading-it).

## The rates, by year (`models/payroll/us/rates.ts`)

|                                     | 2025                                                                                                                                                         | 2026                             | Source                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- | ------------------------------------------------- |
| Social Security, each share         | 6.2%                                                                                                                                                         | 6.2%                             | IRS Topic 751; Pub 15 §9                          |
| Social Security wage base           | $176,100                                                                                                                                                     | $184,500                         | Pub 15 (2026) §12 Table 3 and §9; Topic 751       |
| Medicare, each share (no base)      | 1.45%                                                                                                                                                        | 1.45%                            | Topic 751                                         |
| Additional Medicare (employee only) | 0.9% over $200,000                                                                                                                                           | the same                         | IRS Topic 560 ("without regard to filing status") |
| FUTA                                | 6.0% on $7,000, credit up to 5.4%                                                                                                                            | the same                         | Pub 15 §14                                        |
| FUTA credit reductions              | CA 1.2%, VI 4.5%                                                                                                                                             | CA 1.5% (final; VI repaid: none) | US DOL, FUTA Credit Reductions                    |
| Deposits                            | monthly at or under $50,000 in the lookback period, semiweekly over it; next day at $100,000; payment with the return under $2,500; FUTA deposited over $500 | the same                         | Pub 15 §11, §14                                   |

- **The pay date picks the year.** Wages count when they're paid.
- **A year that isn't in the table is refused, in words.** Nothing is guessed.
- **Each new year** is added from that year's Publication 15 (published each December) and the DOL's final list (after November 10), with its sources and a pin.
- **About the wage base:** the SSA's own page (ssa.gov/oact/cola/cbb.html) refused an automated read, so the bases are Publication 15's.

## The accounts (`models/payroll/us/accounts.ts`)

**They're made only when a US company sets up payroll** (`ensureUsPayrollAccounts`, called by the preset). Setup makes none, and opening a company makes none. So a company without payroll, in the US or anywhere else, is unchanged.

| Role                                    | Standard chart                                    | US nonprofit chart                  |
| --------------------------------------- | ------------------------------------------------- | ----------------------------------- |
| Net pay payable                         | Payroll Payable (exists)                          | 2200 - Payroll liabilities (exists) |
| Federal income tax withheld             | Federal Income Tax Withheld                       | 2210                                |
| Social Security, employee and employer  | Social Security Payable - Employee and - Employer | 2220, 2230                          |
| Medicare, employee and employer         | Medicare Payable - Employee and - Employer        | 2240, 2250                          |
| FUTA                                    | FUTA Payable                                      | none (a 501(c)(3) owes no FUTA)     |
| State unemployment, per state           | SUTA Payable - ST                                 | 2261 onward                         |
| State income tax withheld, per state    | State Income Tax Withheld - ST                    | 2271 onward                         |
| Local income tax withheld, per locality | Local Income Tax Withheld - code                  | 2281 onward                         |
| Payroll tax expense                     | Payroll Tax Expense                               | 5110, 6110, 7110, by function       |

- **On the Standard chart,** the liabilities sit in a group _Payroll Liabilities_ under _Current Liabilities_, not under _Duties and Taxes_: that group's Tax type is what the sales-tax templates use.
- **Clashes:** an account that exists with another meaning (another parent, or a group, or the number taken) is reported in `clashes` and left alone.
- **The nonprofit chart is for 501(c)(3) organizations only** (the lead's decision, 2026-12-10). A 501(c)(3) organization owes no FUTA (IRC §3306(c)(8); Pub 15 §15, "Exempt organizations"), so the chart has no FUTA account and payroll computes none. Another 501(c) organization, such as a 501(c)(4) or (6), owes FUTA. Pacioli doesn't support it yet, and will when there is demand (as with #100–#105). The setup help says so, and so do the payroll answers: `US_NONPROFIT_NO_FUTA` in `notes` of `usPayrollLiabilities` and `usDepositSchedule`, and the `us-payroll` preset's description.

## A run (`PayrollRun`, `models/payroll/payrollRun.ts`)

**What it stores:** the import writes one per run:

- the totals by column;
- the pay date;
- how many employees it paid;
- its checks.

There are no employee codes, no rows and no personal data. The sheet itself stays only as its SHA-256.

**Per employee, only by the company's choice** (plan §1d, core r104): with `set_payroll_mapping`'s `keepEmployeeTotals: true` (us-payroll only, recorded in the mapping's audit record), each run imported from then on also keeps every anonymous code's totals of the W-2 columns: the wage bases (`fit_wages`, `ss_wages`, `ss_tips`, `medicare_wages`, `addl_medicare_wages`, `futa_wages`, `state_wages_ST`, `suta_wages_ST`, `local_wages_CODE`) and the taxes withheld (`fit_withheld`, `ss_employee`, `medicare_employee`, `addl_medicare`, `state_withheld_ST`, `local_withheld_CODE`). Gross and net pay, employer taxes and other deductions aren't kept, and a code is never a name or an ID. Runs imported before the choice keep none.

**Who reads it:** readers take a run only while its journal entry is posted. A draft, a discarded run or a cancelled one doesn't count.

**Deleting its entries:** deleting a run's draft accrual removes the run; deleting its draft net-pay entry clears `netPayment` and keeps the run (`JournalEntry.beforeDelete`). A posted entry can't be deleted; cancel it first.

## The checks on a run (`models/payroll/us/checks.ts`)

They're **listed, never refused**: the provider's figures stand. The tolerance is a cent per employee in the run.

**Checked:**

- each Social Security share is 6.2% of Social Security wages (and tips);
- each Medicare share is 1.45% of Medicare wages, plus 0.9% of Additional Medicare wages on the employee's share;
- FUTA is 0.6% of FUTA wages, plus the state's credit reduction when the run names one state;
- a nonprofit's FUTA is none;
- federal wages are at most gross pay, and Social Security wages at most Medicare wages.

**Not checked,** and said so: the checks that need a person's year-to-date (the wage base, Additional Medicare's $200,000, FUTA's $7,000). Per-employee totals are kept only if the company chooses, which comes later.

## What's owed, by agency (`models/payroll/us/liabilities.ts`)

`usPayrollLiabilities(fyo, { from, to })` gives, for the IRS (Form 941: federal withholding, Social Security, Medicare), the IRS (Form 940: FUTA), each state (unemployment and withholding) and each locality. On the nonprofit chart there is no Form 940, and `notes` says why. For each it gives:

- the balance at the start;
- what accrued and what was paid in the period;
- the balance at the end;
- the deposits: entries that debit these accounts from a bank or cash account.

A debit without a bank or cash account (a correction) lowers the liability; it isn't a deposit.

## When it's due (`models/payroll/us/schedule.ts`, `usDepositSchedule`)

Publication 15 §11, for Form 941's taxes. **Taxes are dated by pay date**: an imported run's, or the entry's own date.

- **Monthly or semiweekly:** from the lookback period's taxes in the books (July 1 two years back to June 30 last year): at or under $50,000 is monthly, over it semiweekly. Where the books don't go back to July 1 two years back, the company states it (`stated`); until then no due date or late flag is given.
- **Monthly:** by the 15th of the next month.
- **Semiweekly:** Wednesday to Friday pay dates by the following Wednesday; Saturday to Tuesday by the following Friday. That's the third business day after the period ends, so a legal holiday adds a day. A period across two quarters is two deposits.
- **Not a business day** (a weekend, or a District of Columbia legal holiday from the year's Publication 15): the next business day. A year whose holidays aren't in the table is moved past weekends only, and says so.
- **$100,000 next day:** taxes reaching $100,000 in a deposit period are due the next business day. A monthly depositor becomes semiweekly for the rest of the year and the next (one already semiweekly by its lookback carries nothing into the next year).
- **$2,500:** a quarter whose taxes, or the prior quarter's, are under $2,500, with no next-day deposit, may be paid with the return (by April 30, July 31, October 31 or January 31). A prior quarter with no taxes isn't counted as under $2,500; the schedule says so when that decides it.
- **Deposits clear the dues in order,** each its own quarter's or earlier ones, never a later quarter's. What a deposit pays beyond them is its quarter's overpayment (941 line 15a).
- **Late flags:** Each due shows what cleared it and when: `paid`, `late` (with its days), `short` or `unpaid` (days past due as of `asOf`), or `open`. No penalty is computed, and the accuracy-of-deposits rule ($100 or 2%) isn't applied: that's the preparer's call. `asOf` defaults to the company's today, in its time zone (#84), as for the 940.

## Form 941, a preview (`models/payroll/us/form941.ts`, `usForm941Preview`)

For a quarter, by pay date, under the Instructions for Form 941 (Rev. March 2026):

| Line                   | From                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1                      | the largest run for the quarter's third month (runs are kept by month, not pay period; said when there are several)                                          |
| 2, 5a to 5d (column 1) | the runs' bases: `fit_wages`, `ss_wages`, `ss_tips`, `medicare_wages`, `addl_medicare_wages`                                                                 |
| 5a to 5d (column 2)    | 12.4%, 12.4%, 2.9%, 0.9% of column 1                                                                                                                         |
| 3                      | the ledger's federal income tax withheld                                                                                                                     |
| 7                      | fractions of cents: the ledger's Social Security and Medicare less line 5e                                                                                   |
| 5f, 8, 9, 11           | 0: not in the books                                                                                                                                          |
| 13                     | the deposits that cleared this quarter's taxes, whenever made, plus what a deposit paid beyond them                                                          |
| 14, 15a                | the balance due, or the overpayment                                                                                                                          |
| 16                     | under $2,500; the months (monthly for the entire quarter); or the days, for Schedule B (semiweekly for any part of it, so from the day after a $100,000 day) |

**Ties:**

- line 3 against the runs' `fit_withheld`;
- line 7 within rounding (2 cents per employee per run);
- postings to the 941 accounts outside an imported run, named;
- runs missing a basis column, named.

## Form 940, a preview (`models/payroll/us/form940.ts`, `usForm940Preview`)

A calendar year's Form 940 by pay date, from the runs and FUTA Payable (Instructions for Form 940 (2026)). On the US nonprofit chart there is none: the answer says the chart is for 501(c)(3) organizations, which owe no FUTA.

| Line           | From                                                                                                                                                                                                           |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1a / 1b, 2     | the states the runs paid in (`suta_ST` or `suta_wages_ST` not zero; with none reported, a mapping's only state): one, or several; a credit-reduction state among them                                          |
| 3              | the runs' `gross_pay`                                                                                                                                                                                          |
| 4, 5           | null: they need each employee's year (exempt payments, and what passed $7,000); line 6 is line 3 less line 7                                                                                                   |
| 7              | the runs' `futa_wages` (the provider stops each employee at $7,000)                                                                                                                                            |
| 8              | line 7 × 0.6%                                                                                                                                                                                                  |
| 9, 10          | 0: Pacioli assumes the wages were subject to state unemployment tax, paid on time (it holds no state returns)                                                                                                  |
| 11, Schedule A | each credit-reduction state's FUTA wages × its reduction (2026: California 1.5%); a run that paid in several states, or in none named, isn't given one and is listed                                           |
| 12 to 15       | the total; the deposits that cleared this year's line 12 (earlier years' forms first), whenever made, plus what one made by the fourth quarter's due paid beyond it; a credit reduction paid late still counts |
| 16a–16d, 17    | Part 5, by quarter of pay date at 0.6%, the credit reduction in the fourth quarter; only when line 12 is over $500                                                                                             |

**Deposits:** a quarter's FUTA plus what was carried, when over $500, is due by the last day of the next month (the fourth quarter's, with the credit reduction, by January 31, moved to the next business day: February 1, 2027 for 2026); $500 or less is carried. Each quarter's due is paid, late, short, unpaid, open or carried.

**Ties:** line 12 against FUTA Payable's postings for the year (a gap of exactly the credit reduction is named: the provider accrued 0.6% only); the runs' entries against their `futa` columns; postings outside a run; runs missing `gross_pay` or `futa_wages`; runs whose FUTA wages have no one state.

**Earlier years first:** FUTA is paid oldest first. An earlier year the rates table holds is owed the larger of its form's line 12 and its FUTA Payable postings (FUTA journalled outside the runs is owed; a credit reduction accrued by journal is already in line 12), each year floored at 0 on its own. When an earlier year's form is above its FUTA Payable postings (a credit reduction the books didn't accrue) and this year shows a balance due, a note names the year, its whole 940 (`form`), the shortfall inside it, what of it was paid by its due date and isn't named (`paid`, with `due`; said only when above 0) and how much of this year's deposits it took (`took`): the sum of what the quarters' notes name for that year (below), so the two never disagree. When more went to that year than this year's quarters owe, the rest finds no quarter's note; the year names it (`rest`, '0.00' otherwise), so `took` + `rest` is every share of this year's deposits that went to it (core r110). A year whose shares all find no quarter (an older year's took what the quarters owe, possible with two earlier years in the rates table) is still named, with `took` 0.00 and the rest alone (core r111). A deposit made by an earlier year's Form 940 due date (January 31, or the next business day: weekends, and the legal holidays of the rates table's years) pays that year's own FUTA Payable postings first; that part is its normal deposit and is named nowhere, and only what it paid beyond them is named. A deposit made after the due date is named in full (core r108).

**Notes as codes:** the 940's and the W-2's `notes` come with `noteCodes`, index by index: a stable `code` and its `params` (amounts as strings, rates as fractions, years, states, runs), so a page words each note in its own language. A tie whose words depend on the case (`futa_account` short by exactly the credit reduction, `states` with runs listed) carries `code` and `params` too. A quarter still owing whose deposit went to an earlier year's unpaid FUTA first (FUTA is paid oldest first) has its own `notes` and `noteCodes`: `f940_deposit_to_earlier_year` with the deposit's `amount`, `date` and the `year` it went to, oldest first. A quarter without one has neither field.

## W-2 and W-3 totals, a preview (`models/payroll/us/w2.ts`, `usW2Totals`)

A calendar year's W-3 by pay date (General Instructions for Forms W-2 and W-3 (2026)): boxes 1, 3, 5 and 7 from the runs' bases, boxes 2, 4 and 6 from the ledger's withheld accounts, boxes 16 to 19 by state and locality. Boxes 8 to 14 aren't in the books.

- **The four quarters tie to the W-3:** box 1 to the 941s' line 2, box 2 to line 3, box 3 to line 5a, box 5 to line 5c, box 7 to line 5b (exactly); boxes 4 and 6 to the employee's half of lines 5a–5c (and 5d) within a cent per employee per run. Box 2 is also tied to the runs' `fit_withheld`. Every difference is named.
- **States and localities:** a row only where there are wages or tax: a mapping with several states gives every run each one's columns.
- **Each W-2, by anonymous code**, only when the company keeps employee totals, and only from the runs that kept them: boxes 1 to 7 and 16 to 19, the W-3's box c (how many), and per code the checks a W-2 needs (Social Security wages at most the year's base, FUTA wages at most $7,000, Additional Medicare wages over $200,000). The W-2s add up to the W-3, or the runs without codes are named. Never a name, address or SSN: the W-2s themselves stay with the provider.

## Reading it

Round 4 (task 103p) wires round 2's readers to the agent, the views and a page. Each answer is a read-only **preview** for a US preparer: Pacioli never files a return or pays a tax.

| Agent tool                | View                                                      | Reads                                                                 |
| ------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------- |
| `get_payroll_liabilities` | `GET /api/view/payroll-liabilities?from&to`               | what's owed by agency over a period, with deposits and corrections    |
| `get_deposit_schedule`    | `GET /api/view/deposit-schedule?year&quarter&stated&asOf` | a year's (or a quarter's) schedule and why, each due with its state   |
| `get_form_941`            | `GET /api/view/form-941?year&quarter&stated&asOf`         | a quarter's lines, line 16, the quarter's dues, the ties and notes    |
| `get_form_940`            | `GET /api/view/form-940?year&asOf`                        | a year's Form 940, Schedule A, Part 5, the FUTA deposits and ties     |
| `get_w2_totals`           | `GET /api/view/w2-totals?year`                            | a year's W-3 totals, tied to the four 941s (the view: no W-2 by code) |

- **US companies only.** Elsewhere: `BUSINESS_RULE_VIOLATION`, `details.reason` `PAYROLL_NOT_US`. For the 941 and the deposit schedule, a year the rates table lacks (2025 and 2026 today): `VALIDATION_ERROR` on the field that gave it, `details.reason` `PAYROLL_YEAR_UNKNOWN`, in core's words. The liabilities read only the ledger, so they read any year.
- **A stated schedule** (`stated`: monthly or semiweekly) is a call input, used only where the books don't reach the lookback period. It isn't stored.
- **A $100,000 day on a quarter's last day** (March 31) makes the company semiweekly the next day, in the next quarter: that quarter keeps the monthly box and no Schedule B (Instructions for Schedule B: "If you became a semiweekly schedule depositor during the quarter, you must complete Schedule B for the entire quarter").
- **Who reads the views:** the owner, a named approver and a viewer (#95's rule: summaries yes, people's pay no). None carries a person: the 941 is totals, the schedule is dues by date, and the liabilities view keeps each deposit's date and amount only (no voucher, so no memo, reference or party). The agent key is refused (403) and reads through the tools.
- **The page:** Reports → Payroll taxes, for a US company. Pick a year and quarter (the last quarter ended by default); when the books don't reach the lookback, pick the schedule too. It shows:
  - the schedule in force for the quarter shown and why: the lookback amount against $50,000, a stated schedule, or, once taxes reached $100,000 on a day, semiweekly ("Monthly until 2026-05-15, semiweekly from 2026-05-16" in the quarter of the switch), as line 16 has it;
  - what's still unpaid and past due from the year's other quarters, with a link to each, above the quarter (the page reads the year's schedule);
  - the quarter's deposits due, each paid on time, late (by its days), short, unpaid (days past due) or not yet due; when the quarter before had no taxes, the $2,500 caveat (`priorQuarterZero`): if the preparer counts that quarter as under $2,500, these may be paid with the return and none is late;
  - Form 941 by line, the balance due or overpayment, and line 16's box with the months or Schedule B's days;
  - the ties to the books, said plainly (line 3 against the runs, line 7's rounding, postings outside a run, runs missing a wage column);
  - what's owed by agency: at the start, added, paid or corrected, owed at the end, with the deposits by date and amount;
  - CSV and Print. "Preview, not filed" is on top and at the balance.
