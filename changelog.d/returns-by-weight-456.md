### Fixed

- **Goods sold by weight that come back in parts: the next return of the same sale works again** (Refs #456). Had all of one line come back at the till in two or more parts, such as 0.1 and 0.7 of 0.8 kg, then a later return of other goods from that sale could end in "Cannot convert ... to a BigInt", at the till and as a credit note by your agent. Nothing was recorded then: enter that return now, unless you have recorded it in another way since.
  - The same when the goods are on two lines of the sale, or in batches.
  - A right return of goods that are on two lines could be refused, with "only ... is left to give back". It goes through now.
  - **Did you pay the customer from the drawer already?** Record the return at the till with a refund in cash, but don't pay again. When you close that session, the cash is over by that amount (3381 in Vietnam), and the session of that day was short by as much (1381). Your accountant can set the two off.
  - v0.4.88's known limits said that one till return for the last part together with the other goods avoids this. That wasn't so in every case. Where it failed, nothing was recorded. After this update you don't need it any more.
