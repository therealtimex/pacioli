### Fixed

- **A bank line whose entry was cancelled can be drafted again properly** (Refs #276). On books kept in US dollars, a line in đồng didn't take your bank's rate the second time. Your agent was asked for a rounded rate instead, and 254,000,000 đồng at 25,400 came to 9,906.00 dollars again, not 10,000.00. It now takes the bank's rate as it did the first time. On an account in your books' own currency, such a line can now also become a payment where it was a journal entry before, or the other way round.
  - An entry already posted at the rounded rate doesn't change by itself. Have your agent cancel it and draft it again from its bank line. If the month is closed, ask your accountant.
