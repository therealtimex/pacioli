### Fixed

- **Books in a currency with cents: the last goods of a delivery can go back to the supplier again** (Refs #456). With some prices, such as 10.10 and 10.35, drafting that goods return and asking for its approval ended in "Cannot convert ... to a BigInt", when an earlier goods return had been cancelled and some of the goods had been sold.
  - **Did you keep such a draft?** After the update, have your agent ask for its approval again, then approve it. Don't have it made a second time. Is the year of its date closed already? Then have your agent discard the draft and draft the goods return again, with a day in the new year.
  - The same error could come up wherever Pacioli works out a very small part of an amount, less than a millionth, such as the discount on one unit of two million.
