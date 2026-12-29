### Changed

- **A shipment that is invoiced only in part: Pacioli now says what is left, and your agent can invoice the rest (Refs #405).** Example: 7 left, 4 are on the invoice. Up to v0.4.83, nothing named the other 3, and your agent couldn't make a second invoice from the shipment.
  - **The next invoice from the shipment has the rest:** what left, less what came back and what is invoiced already. Your agent gives it a date of its own.
  - **You hear of it early:** the approval of an invoice says when it leaves out goods of its shipment, or has more than the whole order has left to invoice. Month end at the year's end and Vietnam's VAT return name the shipment too, with "3 of 7".
  - **Did you give goods away, or agree on one price for all?** Then don't invoice them as a sale. In Vietnam, goods given away and samples need an invoice too: ask your accountant what goes on it.
  - **Goods sold by weight or measure:** less than 1% is usually rounding, so it isn't named by itself. The year's end has one line for all of it, with the amount.
  - **Shipments from before the update are named too.** That includes periods whose VAT return is filed already: ask your accountant about those. Look at them before you close the year or file. The [known limits](https://github.com/therealtimex/pacioli/blob/master/docs/known-limits.md) say which cases are left.
