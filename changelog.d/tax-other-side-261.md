### Fixed

- **Orders, quotes, bills and sales no longer take a tax meant for the other side** (Refs #261). In Vietnam and Singapore, a purchase order could be saved and confirmed with a sales tax, and a bill or a sale could use a company's own template that posts to the other side's VAT account. The VAT return was then wrong. Pacioli now refuses it when you save, ask for approval or approve, and says which tax to use. Nothing changes for reverse charge, import VAT, VAT held until payment, 0% templates, or credit and debit notes, which keep their invoice's tax.
  - **An order, quote or draft saved before the update** still opens. Correct its tax, then go on. A request that waits for approval can always be rejected. An order already confirmed can still be delivered, billed, closed or cancelled.
  - **A recurring bill or sale** on such a tax stays due until you correct the line's tax in the recurring document. It is then drafted once.
  - **A customer's own invoice for goods they returned** (Vietnam) isn't a bill: record a credit note against the sale.
- **Vietnam's VAT return now names the invoices it gets wrong because of their tax** (Refs #261, #289, #291): bills whose VAT is on 33311, on 1332 or held on 1388, and sales on your own template or on a purchase tax. Its figures don't change yet. Each invoice is listed under "To look at" with its amount and what to do. Many of them are right in your books, so don't cancel anything before you read it.

### Changed

- **Close your tills before you update** (Vietnam and Singapore; Refs #261). A till now refuses an item whose tax is for purchases before the customer pays; the rest of the sale can be rung up without it. The page Tax templates lists those items beforehand, and your agent can correct them.
  - **If a till was open, or its closing was waiting or approved,** and it holds such a sale, the session's page says so. Correct the item's tax, discard the sale and ring it up again with the same lines, day and payments. If the till was counted already, ring it up in the next session: the first count is then over by the cash, and the next one short by it.
  - If the closing was already approved, discarding the sale ends that approval, and the closing has to be approved again.
