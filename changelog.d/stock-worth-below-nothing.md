### Fixed

- **Stock can no longer end up worth less than nothing after a cancel or a back-dated document** (Refs #208). When a receipt was cancelled after its goods had gone out, its value was taken out twice, and the goods left could show a value below zero. Later documents that took them out were then refused. Such a cancel, return to a supplier or back-dated document is now refused, before your agent asks for approval and again when it posts.
  - **The message says what to do:** which later documents to cancel first, before you post them again. A shipment made from an invoice is made again from that invoice. If one of them can't be done again, because an invoice was made from it, its goods were returned, it was a sale at the till or the period is closed, it says so: leave the document as it is, and ask your accountant for a correcting entry.
  - **Customers' returns and sales at the till are never refused for this.**
