### Fixed

- **Credit notes for invoices with goods in batches** (Refs #457).
  - An invoice that begins with goods in a batch and has anything else on it gets its credit note now. It was refused, with "the core's return document has 1 lines for 2 returnable invoice lines".
  - With two batches of one item at the same price, a credit note has the batch of the line that is given back. A second one could name the batch that had gone back already; the amount was right, but the goods of the other batch didn't come back into stock, and a credit note for them could be refused.
  - A draft credit note made before this version can still have the wrong batch. If you have one for an invoice with two batches of the same item, discard the draft and make it again.
