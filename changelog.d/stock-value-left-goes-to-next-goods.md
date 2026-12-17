### Fixed

- **A little value left when the last goods went out now goes to the next goods that come in** (Refs #208). It can be left after a document dated back. It stayed in the stock's value, but no goods had it, so with FIFO the cost of later goods didn't count it until the last ones went out.
  - **A till session that couldn't close now does.** Where an older version left a value below zero with no goods, the next goods could be worth less than nothing, and a sale of them was refused: "would cost … less than nothing". No goods go out at a cost below zero any more. They go out at 0, and what is still below zero waits for the next goods. This holds for FIFO and moving average.
  - **A cost of 0 is explained.** Where goods go out at 0 for this reason, the approval, the batch and the document say so.
  - **No posted amount changes.** Where value was left behind, what goes out from now on can cost a little more or less than before, by the value carried. Over all the goods the cost is the same.
