### Fixed

- **Vietnam, Month end: an entry that corrects several goods receipts at once now counts for each of them** (Refs #366). When your accountant puts goods received, not yet invoiced (3389) right with one entry, and the entry names each receipt and is exactly as much as they need together, Month end says that they are corrected. Before, it could say that 3389 is off, or ask for the entry again.
  - Is the same amount in the books twice, or was the entry taken back? Then each receipt says so, with its own part.
  - When several receipts need the same amount, an entry with the number of one supplier's bill now corrects only the receipt of that bill. Before, Month end could call all of them corrected.
  - An entry on 3389 that has the number of a receipt that needs none, for example one made for an amount that later came right by itself, is now named: with it, 3389 is off. Show it to your accountant, who decides whether it has to be taken back.
  - Nothing that is posted changes, and Pacioli makes no such entry itself.
