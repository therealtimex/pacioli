### Fixed

- **A bill made from a goods receipt for a supplier in another currency has the right price and rate** (Refs #436). Up to v0.4.81 the draft had the price in the currency of your books, as if it were in the supplier's, at a rate of 1: 222,739 dollars instead of 8.79. The same happened with a sales invoice made from a shipment.
  - Pacioli now asks for the rate, and works the price out or takes it from the order. Compare each price with the supplier's invoice before you approve. If one differs, also by very little, the goods receipt has another price or rate, and your agent is told to put that right, not only the bill.
  - What is posted already stays as it is, and so do the drafts. Look at the rate of each.
