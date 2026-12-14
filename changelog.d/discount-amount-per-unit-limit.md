### Fixed

- **A line discount given as an amount can't be more than the rate** (Refs #133). The amount is taken off each unit, but it was checked against the whole line, so 1,500 off each of 2 units at 1,000 was accepted and the line went to −1,000. It is now refused as it is entered, on invoices, quotes and credit or debit notes; up to the rate (a free line) is still accepted. Documents already saved or posted are left as they are.
