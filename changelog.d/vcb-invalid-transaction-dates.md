### Fixed

- **The VCB statement importer flags impossible transaction dates.** If a transaction has an amount and a date such as `31/02/2026`, the import stops and identifies the row so you can correct the statement. Totals and footers are still skipped.
