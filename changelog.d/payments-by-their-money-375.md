### Changed

- **A rule on "Payment made" or "Payment received" holds the money, however it is paid** (Refs #375). A journal entry that takes money from a bank or cash account is a payment made, one that brings money in is a payment received, and a payment counts by the way its money moves. Before, money paid by a journal entry passed these rules.
  - **An older Pacioli can't open a company file with rules once this version has opened it.** Approvals made before are then checked again in full when they post, and the rules page says once what the rules hold now that they didn't.
  - Entries add up by the bank or cash account, payments by the party. Credit and debit notes can have rules of their own.
  - An entry that takes more from an account in another currency than it holds counts as above every limit.
  - A till session's shortage or surplus isn't a payment; cash taken out at the close is. When nobody could approve the session with the cash-out, Pacioli enters the cash-out on its own, with its own approval. The approver sees it on the session's page, with any amount asked for before.
