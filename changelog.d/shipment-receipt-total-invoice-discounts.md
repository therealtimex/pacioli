### Fixed

- **A shipment or receipt made from an invoice shows the invoice's discounts in its Grand Total** (Refs #145). A percentage off after tax, a discount per unit and an amount off the whole invoice were left out, or a per-unit discount was counted once, so its Grand Total could be more than the invoice's. It now matches the invoice when it carries every unit. The stock and ledger figures shipments and receipts post were already right and don't change, and a posted one keeps the Grand Total it was posted with.
