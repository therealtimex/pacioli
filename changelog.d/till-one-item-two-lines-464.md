### Fixed

- **The till: a return takes back what you type, also when the sale has one item on two lines** (Refs #464). A sale has two lines of the same item when one of them has its own price or a discount. In "Return of an earlier sale", a quantity typed for one line also showed at the other, and both were recorded: 1 piece came back, 2 were recorded, and twice the money was paid back. This was so since v0.4.0. Now each line has its own box, shows its discount, and comes back at its own price.
  - **Did you type half of what came back until now, because of #464? Stop that when you have this version, and type the real number.** Half a piece is now recorded as half a piece, with half the money.
  - **Pacioli shows the goods and the refund before it records a return.** Press "Check what to pay back" first, compare it with the receipt, and then record the return.
  - If the till page was open during the update, load it again: until then, it can't return a sale with one item on two lines. Nothing is recorded or paid.
