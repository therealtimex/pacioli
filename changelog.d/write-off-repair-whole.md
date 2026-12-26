### Fixed

- **The repair of old write-offs at opening is done whole or not at all** (Refs #361). It changes ledger rows of payments from Frappe Books that had a write-off. If the computer stopped in the middle, some rows were changed and some weren't. Now the file stays as it was, and the next opening repairs it. A customer with an old email or phone number that Pacioli refuses today no longer stops that opening.
