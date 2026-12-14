### Changed

- **Singapore: the agent's refusal for a foreign-currency InvoiceNow file says why** (Refs #120). When the agent prepares InvoiceNow files, a document in another currency is refused with: "Pacioli prepares InvoiceNow files for SGD documents only: a document in another currency needs a file that also gives its totals in SGD, as IRAS asks, and Pacioli doesn’t make that kind of file."
  - A small output change: `check_invoicenow_readiness`'s `notYetInPacioli` entries no longer carry `slice`, an internal work name.
