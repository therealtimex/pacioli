### Fixed

- **Singapore: a UEN or GST number copied from the page is the number itself** (Refs #169). On "Confirm older invoices’ UEN" and "Correct a customer’s GST registration number", the hyphens shown were a look-alike character, so a copied number didn't match when pasted elsewhere. What Pacioli stored and sent was always right.
