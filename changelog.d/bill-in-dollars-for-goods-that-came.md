### Fixed

- **A supplier's bill in dollars, for goods that came before it, puts its VAT on the goods** (Refs #434). Where VAT can't be deducted and the goods receipt had the price rounded to whole đồng, the VAT stayed on goods received, not yet invoiced (3389 in Vietnam), and the stock was too low by it. The same goes for other foreign currencies.
