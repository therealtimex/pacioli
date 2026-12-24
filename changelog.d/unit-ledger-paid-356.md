### Fixed

- **Homeowners' associations: a unit's ledger shows what was paid on an invoice that got a credit note later** (Refs #356). It showed "Paid 0.00", or less than was paid. Now:
  - The invoice's row shows what was paid on it.
  - A credit note's row shows, below zero, what of it was paid back or used, when the payment or the entry names that credit note. Until one does, the row shows the amount as outstanding, below zero.
  - Words beside a credit note's row say what the amounts below zero mean, and a unit whose total is below zero reads "Credit balance".
  - A unit's rows add up again: all that was billed, less all that was paid, is what the unit owes. What is outstanding was right before too, and nothing in the books changes.
