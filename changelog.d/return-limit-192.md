### Fixed

- **Company files from Frappe Books: a draft credit or debit note that gives back too much is refused also where the invoice has a percentage off the whole** (Refs #192). If somebody had lowered or taken off a line's discount in such a draft, Pacioli compared it with the price before the percentage and could let it post: 90.00 for goods that cost 82.80. Now it asks for no approval and says what was paid for the goods. Notes that Pacioli makes itself were right.
  - **Did you post a draft from Frappe Books with v0.4.77 or older?** Have your agent review your credit and debit notes (`get_return_tax_audit`). It now names these too, and says how much was too much. Show them to your accountant: the VAT may be on a return that you filed.
