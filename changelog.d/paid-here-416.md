### Fixed

- **Open amounts from Frappe Books: an invoice that you paid in Pacioli is described as it was** (Refs #416). If you entered a payment of the amount shown and the rest as a journal entry, as we advised for v0.4.75, the page said that the invoice counted as paid in Frappe Books with 0.00 open, and asked how much had come in. Now it says what Frappe Books showed and which payment you posted in Pacioli, and asks only whether the entry on account is for this invoice.
