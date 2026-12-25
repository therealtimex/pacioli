### Fixed

- **A rejected cancellation can't be got round through a Delegate** (Refs #389). After you had rejected cancelling an invoice, your agent could draft a credit note for it, or an entry the other way round, and your Delegate could approve that. Now only a person can approve what undoes such a document, and the page and your agent say whose cancellation was rejected, by whom and why.
  - **That is:** a credit or debit note for it, a return of the goods of that receipt or delivery, an entry linked to it, and an entry or a payment that settles it with anything but money in a bank or cash account that was there before.
  - **At the update,** such a draft that a Delegate approved and that isn't posted yet stops posting; your agent has to ask again, and a person decides.
  - **Not recognised:** an entry that isn't linked to the document, even if its text names it; paying back the money of a payment; returning the goods of an invoice, which itself stays as it is; and money booked on a bank account that was there before but never came in. Matching your bank statement shows that last one.
