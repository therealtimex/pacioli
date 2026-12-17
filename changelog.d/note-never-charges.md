### Fixed

- **A credit note can't charge the customer any more** (Refs #210). It could when a sale had a percentage off the whole invoice, taken after tax, and you returned only a line with a big discount of its own. The credit note's total then came out above zero, and the ledger no longer matched what was open on the invoice. This could happen in versions up to 0.4.28. Now Pacioli refuses such a credit note and says to return the goods together with others of the sale.
  - **The same for a return to a supplier,** which could add to what you owe.
  - **You may already have one:** run `yarn books:outstanding`, which now names such a credit note and its sale. Cancel it, then return the goods together with others of that sale.
