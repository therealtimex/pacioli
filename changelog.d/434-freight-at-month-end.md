### Fixed

- **Month end, bills with freight or another service (#434):** where a bill had goods at another price than they came in at, or VAT that isn't in their cost, the amount that Month end gave as left on goods received, not yet invoiced was off by the freight. Of a bill with a discount and freight, Month end now also says what the discount left there; before, it said nothing. The books themselves were right.
