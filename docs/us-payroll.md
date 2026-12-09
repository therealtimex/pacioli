# US payroll taxes (#103)

Pacioli doesn't calculate US withholding. A payroll provider does that, and Pacioli imports its run (#39's import), holds what's owed on liability accounts by agency, checks the run's figures, and (from round 2) shows 941, 940 and W-2/W-3 totals as previews for a US preparer. Pacioli never files.

**Round 1** (core r97) adds the parts below. The import's `us-payroll` preset and its `basis` columns come in agent-dev's next round.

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

## A run (`PayrollRun`, `models/payroll/payrollRun.ts`)

**What it stores:** the import writes one per run:

- the totals by column;
- the pay date;
- how many employees it paid;
- its checks.

There are no employee codes, no rows and no personal data. The sheet itself stays only as its SHA-256.

**Who reads it:** readers take a run only while its journal entry is posted. A draft, a discarded run or a cancelled one doesn't count.

## The checks on a run (`models/payroll/us/checks.ts`)

They're **listed, never refused**: the provider's figures stand. The tolerance is a cent per employee in the run.

**Checked:**

- each Social Security share is 6.2% of Social Security wages (and tips);
- each Medicare share is 1.45% of Medicare wages, plus 0.9% of Additional Medicare wages on the employee's share;
- FUTA is 0.6% of FUTA wages, plus the state's credit reduction when the run names one state;
- a nonprofit's FUTA is none;
- federal wages are at most gross pay, and Social Security wages at most Medicare wages.

**Not checked,** and said so: the checks that need a person's year-to-date (the wage base, Additional Medicare's $200,000, FUTA's $7,000). Per-employee totals are kept only if the company chooses, which comes later.
