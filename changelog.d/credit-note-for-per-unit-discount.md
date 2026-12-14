### Changed

- **The agent can draft a credit or debit note for an invoice whose line takes an amount off each unit** (Refs #133). It used to refuse ("only percentage discounts can be returned"). The note now keeps the line's amount off each unit, so returning part of the line takes its share of the discount and tax, and returning the rest nets the invoice to zero. The printed note says the discount is per unit. An invoice-level discount given as an amount is still refused.
