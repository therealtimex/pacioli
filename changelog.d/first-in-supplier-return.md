### Fixed

- **First in, first out, a return to a supplier no longer leaves an amount on goods received, not yet invoiced (3389) when the supplier's debit note came after you had sold the goods** (Refs #379, Vietnam). It happened when you can't deduct the VAT or the bill had a discount, and a customer then brought goods back that you sent to the supplier. The amount now goes to the goods that stay, by unit: to the stock for those you still have, and to the cost for those that are sold or used.
  - Example: 12 units come in at 100,000 and are billed with 10% VAT that you can't deduct. You sell all 12, the supplier credits 3, a customer brings 3 back, and you send those to the supplier. The debit note credited 300,000, and the return now posts 300,000 too, where it was 322,500. The 9 units you sold cost 990,000, where it was 967,500.
  - A return that takes the last goods in stock, some with a bill and some without, no longer leaves a part of the VAT or discount in the stock's value with no goods left. That could happen without a debit note, too. Example: 4 units come in at 100,000 and 3 are billed with 10% VAT that you can't deduct. You sell all 4, a customer brings 2 back, and you send both to the supplier: 1,667 stayed in the stock, and now goes to the cost of goods sold.
  - In rare cases an amount can still stay, mostly when the same goods came in at different prices: see Known limits (docs/known-limits.md).
  - Month end no longer says it can't check such a delivery when all of it is in the right place.
  - At average cost, a return dated before a later sale of the same goods is refused with the day it can have, and with how to change the date. It said to ask your accountant.
  - An approval given before this version no longer covers a return that now posts differently: Pacioli refuses it and says why, and your agent asks again.
  - Returns you have already posted stay as they are, with what they left on that account.
  - Once such a return is posted, don't open that company with an older version any more: v0.4.55 to v0.4.69 refuse to, and versions before that can show wrong figures.
