### Fixed

- **Vietnam: a supplier bills one goods receipt in several parts, at a price with a fraction of a đồng** (Refs #437). Such a price, 101,851.85 for example, was compared as if it were a whole number of đồng.
  - Where VAT can't be deducted, the VAT of such a bill now goes to the goods. It stayed on goods received, not yet invoiced (3389), and the stock was too low by it.
  - The draft of the next bill now has all goods that are left. If it has to leave some out, your agent is told which. It could leave goods out without a word, or be refused. A next bill in dollars could be refused too, when the goods receipt had the exact price.
  - What is posted already stays as it is. So do drafts: discard one made by an earlier version for the rest of a delivery, and have it drafted again.
