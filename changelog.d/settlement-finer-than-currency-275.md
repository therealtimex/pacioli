### Fixed

- **Settling an invoice from money on account no longer takes a fraction of a đồng or a cent** (Refs #275). Your agent could settle 1,000.5 đồng of an invoice, which then owed half a đồng. That amount is now refused, with the nearest amounts to use instead. If an invoice already owes such a fraction, your agent can still settle exactly what is left, down to zero.
