### Fixed

- **A goods return for a second debit note goes back at its own price** (Refs #379, companies that value stock first in, first out, with VAT that they can't deduct, or a discount on the bill). When goods at two prices came in on one receipt and you entered two debit notes for them, the goods return for the second note could leave a small difference on goods received, not yet invoiced (3389 in Vietnam). New returns are right now, except in the cases that the known limits name (#379).
  - **A receipt that already had such a return stays as it was:** its difference doesn't go away by itself. Month end names it once all goods of the receipt are billed. Ask your accountant how to clear it.
  - **Older versions can't open the company file any more** once such a goods return, or a debit note after it, is posted: they would go on at the wrong price. Before you update, stop Pacioli and copy its whole data folder.
  - The page of some goods returns that were posted before any bill now says rightly that no bill was for those goods. What was posted stays as it is.
