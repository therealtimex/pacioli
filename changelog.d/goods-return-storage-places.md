### Fixed

- **At average cost, goods that go back to the supplier leave each storage place at its own value** (Refs #426). A goods receipt can put the same item in two or more places at different prices, or some of it free. When some of it went back, Pacioli used one average for all places: one place was worth too little and another too much, a place could stand below zero, and an amount could stay where no goods were left. Now each place keeps its own average, also when goods were moved, when a customer brought them to another place, and when the bill or the debit note comes later.
  - **The approval page of a goods return says when no paper tells which place the goods came from.** The stock is then right in total, but the value in each place can be off.
  - **Goods returns that are posted already stay as they are.** What to do about them is in the known limits.
  - **At average cost, the last units that go back take what is left of their value, where only rounding makes the difference** (Refs #421). Pacioli refused them, or left a đồng in stock without any goods. The approval page says so, with the account that takes it.
  - **A goods return that was approved before this update and would post another amount now is refused, with the reason.** Ask your agent to request the approval again.
