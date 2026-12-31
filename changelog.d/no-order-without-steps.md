### Fixed

- **A refused cancel no longer gives steps that can't be finished** (Refs #484). For goods whose cost includes VAT, Pacioli could say to cancel a goods return and a debit note first, and then that it found no steps. It now says why the document can't be cancelled and to ask your accountant, and your agent gets no list of documents to cancel.
