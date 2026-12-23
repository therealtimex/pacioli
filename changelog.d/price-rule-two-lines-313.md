### Fixed

- **A price rule reaches every line of its item** (Refs #313). When a sale had the same item on two lines or more, one or more of them could keep the full price, and nothing said so. The sale now costs what it would with that item on one line of the whole quantity, except for the limit below. A rule with a smallest or largest amount looks at all lines of the item together.
  - One limit stays: for an item without a price of its own, a rule that sets a fixed price and has a largest quantity or amount can still reach only some of its lines, or apply when it shouldn't. Give the item a price; then the rule is right on every line.
  - A draft made before the update keeps the price it shows. If the same item is on more than one of its lines, have your agent update the draft, so that the rule is applied again, and compare the prices before you approve it.
  - Sales already posted don't change. If a customer paid the full price on such a line, ask your accountant how to give back the difference.
  - In a file from Frappe Books with a rule that gives goods for free, those goods are counted once for each item, from all its lines. Pacioli makes no such rules, and doesn't approve a sale with them.
