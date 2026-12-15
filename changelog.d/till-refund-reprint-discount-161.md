### Fixed

- **A till refund reprinted after discounting was switched off shows its line discounts again** (Refs #161). A refund with a discount after tax read as if it had none once discounting was off in Settings, so its reprinted receipt left out the "Discount incl. tax" row. It now reads as it was posted.
