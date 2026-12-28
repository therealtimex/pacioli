### Fixed

- **India, books from Frappe Books: the last of several credit or debit notes shows its own taxable amount in the GST register** (Refs #133). In v0.4.74 it could be a few paise off, for example 29.99 instead of 30.00, where the invoice has a discount on a line, or one after tax, and all of its goods went back on several notes. Tax, totals and balances were right.
