### Fixed

- **A sale in another currency now earns loyalty points on its total in the books' currency** (Refs #290), at the sale's own rate, and its tier goes by that amount too. Example: 762,000 VND on books in USD, 30.00 USD at 25,400, earns 30 points at 1 point per unit. Before, it earned 762,000. A sale in a stronger currency earned too few.
  - Points already earned don't change by themselves. **Loyalty programs** and the customer's points page name the sales whose points differ, with the points by the rule and how many are already used. Your agent can list them too.
  - The customer's points page now shows such a sale's total in the books' currency, with its own amount under it. Before, 762,000 VND looked like 762,000 USD.
