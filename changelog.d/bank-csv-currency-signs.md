### Fixed

- **Bank CSV imports keep the minus sign after a currency symbol or code.** A withdrawal written as `$-42` or `USD −42` could appear as a deposit. A row with conflicting signs now stops the import and identifies the row.
