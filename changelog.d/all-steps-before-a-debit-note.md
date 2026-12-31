### Fixed

- **Cancelling a debit note when a supplier return depends on it** (Refs #485). With first in, first out (FIFO), Pacioli could name the goods return first and only later tell you that another document had to be cancelled before it. It now lists the required cancellations together, in order. If a document blocks those steps, cancel nothing and ask your accountant.
