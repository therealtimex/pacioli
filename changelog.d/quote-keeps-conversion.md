### Fixed

- **An invoice made from a quote keeps the quantity quoted when the item's unit conversion has changed since** (Refs #190). 2 crates of 4 Kg, quoted as 8 Kg at 80.00, were invoiced as 80 Kg at 80.00 once a crate was set to hold 40. If the conversion had been removed, the invoice was refused. The line now keeps the unit and the conversion of the quote. **If you have changed a conversion,** compare the quantities of invoices made from older quotes with their quotes: correct a draft, and credit a posted one and make it again.
