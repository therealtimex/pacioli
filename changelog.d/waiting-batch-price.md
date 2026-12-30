### Fixed

- **Month end's check stopped with "invalid input 'NaN'" (Refs #379).** This came when a supplier's debit note waited for goods in one batch, goods of the same item in another batch had gone back before any bill was for them, and more of them left the stock later. The whole check gave no answer then. Now it asks whether they are the same goods, as for goods without batches, and says how much of the value can be in the wrong place at most, or that Pacioli can't work it out.
