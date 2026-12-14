### Changed

- **A draft whose line discount amount is more than the rate needs a fix before it is saved or posted** (Refs #133). Such a draft could be saved before the per-unit limit, or by lowering the rate after the discount was set. Saving it now names the line and asks you to lower the discount, raise the rate, or use a percentage. A credit or debit note against an invoice posted that way is refused too, with the way out. Posted documents are left as they are.
