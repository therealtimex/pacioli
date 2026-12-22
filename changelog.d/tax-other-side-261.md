### Fixed

- **Orders, quotes, bills and sales no longer take a tax meant for the other side** (Refs #261). In Vietnam and Singapore, a purchase order could be saved and confirmed with a sales tax, and a bill or a sale could use a company's own template that posts to the other side's VAT account. The VAT return was then wrong. Pacioli now refuses it when you save, ask for approval or approve, and says which tax to use. Nothing changes for reverse charge, import VAT, VAT held until payment, 0% templates, or credit and debit notes, which keep their invoice's tax.
  - **An order, quote or draft saved before the update** still opens. Correct its tax, then go on. A request that waits for approval can always be rejected. An order already confirmed can still be delivered, billed, closed or cancelled.
  - **A recurring bill or sale** on such a tax stays due until you correct the line's tax in the recurring document. It is then drafted once.
  - **A customer's own invoice for goods they returned** (Vietnam) isn't a bill: record a credit note against the sale.
