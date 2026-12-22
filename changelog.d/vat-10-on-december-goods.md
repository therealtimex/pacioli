### Fixed

- **Vietnam: the approval says when December's goods are invoiced at 10%** (Refs #264, #258). Goods left on 29 December at 8%, their item was moved to 10% on 1 January, and the invoice made on 5 January came out at 10% with no warning to the person approving it.
  - The approval, a batch and the draft's own page now say which day the goods left, what in the books shows 8% (the order or quote, the item, or its last sale), and what to do. The approvals list marks a single invoice's request.
  - It is a warning, not a stop. Goods with nothing at 8% in the books get no note.
  - When only part of a line left by 31 December, it says to invoice that part by itself at 8%.
  - A draft's own page also shows the note on 8% lines that the approval already had.
  - An order shipped on both sides of 31 December: the approval of December's part no longer says "don't approve it" once the rest is drafted.
