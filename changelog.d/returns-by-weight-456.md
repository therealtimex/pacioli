### Fixed

- **Goods sold by weight that come back in parts: the next return of the same sale works again** (Refs #456). Had all of one line come back at the till in two or more parts, such as 0.1 and 0.7 of 0.8 kg, then a later return of other goods from that sale could end in "Cannot convert ... to a BigInt", at the till and as a credit note by your agent. Nothing was recorded then: enter that return now, as usual.
  - The same when the goods are on two lines of the sale, or in batches.
  - A right return of goods that are on two lines could be refused, with "only ... is left to give back". It goes through now.
