### Fixed

- **Vietnam, Month end: how to correct "goods received, not yet invoiced" (3389)** (Refs #357). Where the VAT or discount of a supplier's bill is in the wrong place, Month end said how to correct the stock, but not which account to use for it, nor how to correct 3389.
  - It now names the other account for the stock, and says how to make the entry on 3389, in a paragraph of its own. Where 3389 isn't off by that amount any more today, it says to make no entry.
  - For goods sold or used in an earlier year it names that year's cost account.
  - **Goods that went out and in again with 3389 as the other account** count as a correction of 3389 too: one amount is named for it, or the line ends when all is right. Until now Month end named two amounts for 3389 that contradicted each other.
