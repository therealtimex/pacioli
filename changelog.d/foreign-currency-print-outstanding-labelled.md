### Fixed

- **A foreign-currency invoice's print labels what is outstanding with its currency.** The amount still owed is kept in the company's currency, but it was printed as "Outstanding" right under the total in the invoice's currency, so a USD invoice could read "Grand total (USD) 109.02, Outstanding 146.70" as if they disagreed. It now prints last, set apart, as "Outstanding (VND)" (or your company's currency), in English, Vietnamese and Polish. Invoices in the company's own currency, and Singapore tax invoices, print as before.
