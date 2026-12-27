### Fixed

- **Month end's advice before the year ends could lead to a second invoice, or a second shipment, for the same goods** (Refs #405, Refs #409). An invoice made on its own isn't linked to its shipment, so v0.4.70 names both and says to invoice the goods by the last day. Now it says first to look for an invoice, or a shipment, that is there already.
  - When a shipment without an invoice and an invoice without a shipment have the same customer and the same item, both lists say so: they may be the same sale.
  - When your agent drafts an invoice from a shipment, it now hears of posted invoices to that customer with the same item that aren't linked to any shipment, from 31 days before the shipment on, and asks you before it goes on.
  - **Did you follow the old advice?** Look at the invoices you made from shipments, and the shipments you made from invoices, with v0.4.70. If the same goods were invoiced or shipped already: reject what still waits for approval. If it is posted, ask your accountant how to put it right before you cancel anything or file the VAT return.
