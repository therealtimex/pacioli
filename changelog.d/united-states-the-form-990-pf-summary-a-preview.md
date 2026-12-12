### Added
- **United States: the Form 990-PF summary, a preview** ([#105](https://github.com/therealtimex/pacioli/issues/105), tools 105-6; plan-105 §6; Product/UX words-105-6 and 105-6b). `get_form_990pf_summary` (and its view and CSV, which viewers read) puts a private foundation's year on one page:
  - **Part I** by account: column (a) from the books, column (b) from the excise tax, column (d) on the cash basis from the minimum distribution. Unrealized gains (4950) are left off. An account Pacioli doesn't place is listed for the preparer, and a check against the trial balance says whether Part I matches the books. Column (c) is left empty, with when it's needed.
  - **Part II** at book value at the year's start and end, with the fair value for cash and for the recorded year-end investment value.
  - **The rest:** the excise tax (Parts IV–V), the minimum distribution (IX–XII), Part XIV's grants in total until each grant is recorded, the due date with the weekend rule and Form 8868, and the parts left to the preparer.
  - **Form 990 summary:** for a foundation, it now points here (`form990pfSummary`).
