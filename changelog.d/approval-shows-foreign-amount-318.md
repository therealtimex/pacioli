### Fixed

- **The approval of a journal entry now shows the bank's amount and the rate** (Refs #318). When an entry has an amount in another currency, its approval showed only the amounts in your books' currency, so you couldn't compare it with your bank's paper. The approval and the batch now say each such amount, the rate as the bank prints it, and what they give: "Bank USD: −400.00 USD at 25,900 VND for 1 USD gives 10,360,000 VND." In a batch you see it without opening the lines.
  - Money that leaves such an account, or pays an invoice in another currency, is posted at the rate it has in your books. When that is another amount, the page says it, with the exchange gain or loss.
  - A linked bank line in another currency shows its own amount instead of "total 0", and you can find it by that amount when you link a record.
  - When your agent asks for a payment from such a line, the refusal now always says to draft a journal entry instead, and which rate to give.
  - Pacioli shows the rate; it doesn't check it. Compare it with your bank's before you approve.
