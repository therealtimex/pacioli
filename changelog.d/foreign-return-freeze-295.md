### Fixed

- **A return in another currency can no longer stop Pacioli** (Refs #295). Version 0.4.60, which was never published, could stop answering for good. It happened where an earlier return of the invoice had another line discount than the invoice, or none, as versions before 0.4.26 could post it: when the last goods came back, or when the VAT pages or that return were opened.
