### Fixed

- **Homeowners' associations: a unit's page no longer says receivables don't agree when the books are right** (Refs #334). It could say so after a payment was settled with its invoice later, after a receipt or refund entered as a journal entry, or after a refund that named no credit note. These are now counted, and it shows a difference only when an invoice's amount doesn't fit what was posted.
  - **New: what is owed without an invoice.** An amount that a unit owner owes, but that no unit shows, now has its own figure and a sentence on what it can be. One example is a payment that the bank returned: its invoice still shows as paid.
  - **An invoice in another currency:** its outstanding and paid amounts on the unit's page were worked out at the exchange rate twice, for example 121.00 instead of 110.00. They are now right. Nothing posted changes.
