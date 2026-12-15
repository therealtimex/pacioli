### Fixed

- **A shipment or receipt made from a discounted invoice shows the invoice's total after discounting is switched off** (Refs #145). It read today's setting and showed the total without the discount; it now reads the discounting the invoice was posted with. Only the shown total changes: the stock posting never read it.
