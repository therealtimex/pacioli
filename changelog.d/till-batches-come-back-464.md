### Fixed

- **The till: goods in batches come back into their own batch** (Refs #464). An invoice with one item in two batches, returned at the till: 1 piece of one batch also put 1 piece of the other into stock. If both came back whole, the till session couldn't be closed. The money was right. The till now also shows the batch of each line, before the return is recorded and on its receipt. If another batch was sent than the invoice says, or only some of the item's serial numbers come back, the till now records nothing and says who can record it.
