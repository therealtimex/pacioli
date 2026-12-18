### Fixed

- **Returning part of a sale now gives back what those goods really cost** (Refs #195, #196). This is about sales with a discount on the whole sale and another on one of its lines. The whole discount was shared by the prices before the lines' own discounts. So returning the full-price item gave back too much, and a free item could cost the customer money. At the till the difference was paid out in cash. Each item now takes its own part of the discount, and a free item gives back 0. The same goes for purchases.
  - **Vietnam:** once everything is returned, nothing is left between two sales or cost accounts any more.
  - **Which sales:** only those where the discount on the whole sale is an amount, or a percentage taken after tax. Pacioli's own pages don't make these. They come from a Frappe Books file or from other software. It is so in every version up to 0.4.29.
  - **Returns you already posted don't change.** If half of a sale went back before this version, the last return gives back exactly what is left. One that an approver had approved but that wasn't posted yet may need a new approval, because its total changed.
  - **To find past ones** that gave back too much, ask your agent for the return tax audit (`get_return_tax_audit`). It only reads.
