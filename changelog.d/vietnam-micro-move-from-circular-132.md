### Fixed

- **Vietnam, micro-enterprises: moving from Circular 132 now takes every balance, and stock is counted once** (Refs #116). Stock brought in as a total and then received item by item was in the books twice. A new step takes the total out, and corrects books where that already happened; any difference is shown with the items, not written off.
  - Until that step is posted, Month end says the stock is still counted twice. If the opening changes first, the step is refused and drafted again; if it changes afterwards, Month end says so and how to correct it.
  - A balance can be on its other side: last years' loss, a customer's prepayment, overpaid tax. Loans, advances, prepaid costs and term deposits have their own accounts. Fixed assets come in as cost and depreciation, as the asset register keeps them.
  - Where Circular 58 doesn't say which account to use, you choose and Pacioli marks it to check with your accountant.
