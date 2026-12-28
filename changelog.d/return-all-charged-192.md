### Fixed

- **Company files from Frappe Books: one credit or debit note for everything on an invoice may give back exactly what the invoice charged** (Refs #192). Some older invoices charged a little more than their prices, discounts and taxes come to in Pacioli, for example 24.13 instead of 23.44. Pacioli then refused to return all of it, and said that less was paid.
