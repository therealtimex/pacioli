### Fixed

- **Cancelling a debit note: Pacioli names every document to cancel first** (Refs #485). With first in, first out (FIFO), it named only the goods return that depended on the note. When that goods return needed another document cancelled before it, you learned that only on the next request. Pacioli now lists all of them at once, in order. If one of them can't be cancelled, it tells you to cancel nothing and to ask your accountant.
