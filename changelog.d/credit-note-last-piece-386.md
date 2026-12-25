### Fixed

- **An assistant can return the last piece of a line whose discount didn't divide evenly** (Refs #386). With 33.3333% off three at 30,000, the first two credit notes gave back 30,000 each and the third was refused, though 29,999 is right: it takes what rounding left. It is now made at that amount, and you see it before you approve.
  - **With the same item on two lines at one price, the next return proposes the right line.** After the last units of the line with a discount in percent had come back, a return in the app could propose a unit of that line again, at its discount, in place of the other line's. The refund could then be too small or too large, until all the goods were back.
