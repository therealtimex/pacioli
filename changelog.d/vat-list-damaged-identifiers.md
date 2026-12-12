### Fixed

- **Importing a VAT invoice list (Bảng kê) no longer leaves out rows whose invoice series or number can't be read.** Before, such rows were skipped without a word and the rest was drafted, which could book an invoice with several VAT rates short. Now nothing is imported, and the message names every such row so it can be corrected first.
