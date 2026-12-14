### Changed

- **Singapore: the agent's InvoiceNow readiness check says when credit notes reverse a document in full** (Refs #120). When posted credit notes reverse in full an invoice that needs a correction (or debit notes a purchase), the agent's check names it as reversed, with its notes and what they credit, and counts it apart, with those of its notes it lists. Neither gets an InvoiceNow file while what it lacks stands. An invoice with something you can still add, such as a supplier's GST registration number, stays where it is.
  - With nothing else left to fix, the check now says "Ready, except 2 reversed documents that get no InvoiceNow file", where it used to say not ready. It never says ready without naming them.
  - For a partly credited invoice, it gives what isn't credited yet. A cancelled credit note brings the invoice back as it was.
  - The GST F5 page doesn't show this yet.
