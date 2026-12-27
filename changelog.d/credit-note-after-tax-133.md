### Added

- **Your agent can draft a credit or debit note for an invoice or bill whose discount is taken after tax** (Refs #133), for all of it or for a part. Until now it refused and sent you to your accountant. The note takes the discount as the invoice did, with its tax, so an invoice and its notes come to zero on every account.
  - The Amounts box of such an invoice or note now goes from the lines to the total: the discount without the tax in it, the amount before tax, and the tax. Before, it only showed the discount as entered.
  - An invoice posted before v0.4.19, or brought from Frappe Books, can have its tax on the full price. Its notes give back that same tax, and the box says so.
  - Two kinds are still refused, both from Frappe Books, and the agent says which one it is. Ask your accountant how much to give back and how to record it.
    - An invoice that has no tax because its discount was after tax. A note for it would give back tax you never charged.
    - An invoice whose amounts, or those of a return of it, Pacioli can't work out again exactly. A note for it could give back a wrong amount.
