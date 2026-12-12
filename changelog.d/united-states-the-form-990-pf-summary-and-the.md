### Changed
- **United States: the Form 990-PF summary and the minimum distribution read right after their dates have passed** ([#105](https://github.com/therealtimex/pacioli/issues/105), tools 105-6's one follow-up round; Product/UX's notes on 105-6 as built, and verifier-2's r189 S4-2):
  - **Past dates:** once the due date has passed, the summary says the return "was due …, or 6 months later if your preparer asked for more time with Form 8868. The tax was due by … either way." Once the end of next year has passed, it says the amount "was to be distributed by …".
  - **The check:** "Part I matches the books" now shows what makes up the books' revenue and expenses. It names the amount on Part I, the amount left for the preparer to place and the unrealized gains Part I leaves out. A part is named only when it isn't zero.
  - **Unrealized gains (4950):** they have their own sentence and a CSV row.
  - **The CSV:** the Parts IX–XII rows carry the form's printed line titles, and the unplaced row has a label.
  - **Line 23's column (d) row:** it says what it is: expenses not yet paid at the year's end, or earlier years' expenses paid this year.
  - **No investments:** the summary says "No investments at …" rather than a recorded 0.00.
  - **Years before 2025:** the refusal says there's no Form 990-PF summary.
  - **The minimum distribution's words:** "Record it" when only last year's amount is missing, and "values are missing for every month of 2025" rather than all twelve months.
