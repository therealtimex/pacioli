### Changed

- **Singapore: the agent's InvoiceNow readiness check says when credit notes reverse a document in full** (Refs #120). When posted credit notes reverse an invoice in full (or debit notes a purchase), the agent's check names the invoice as reversed, with its notes and what they credit, and counts it apart, with any of those notes that lack data themselves. The invoice still gets no InvoiceNow file, nor does a note that lacks data.
  - With nothing else left to fix, the check now says "Ready, except 2 reversed documents that get no InvoiceNow file", where it used to say not ready. It never says ready without naming them.
  - For a partly credited invoice, it gives what isn't credited yet. A cancelled credit note brings the invoice back as it was.
  - The GST F5 page doesn't show this yet.
