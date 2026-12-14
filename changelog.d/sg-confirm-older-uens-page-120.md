### Added

- **Singapore: confirm older invoices' UEN on one page** (Refs #120). Invoices posted before Pacioli kept the customer's or supplier's UEN with each one need the owner to confirm it from the original invoice before InvoiceNow can use them. The owner now does it at `/invoicenow/confirm?party=…`, one party at a time, both sides together: tick the documents, say a business with its UEN (or an individual), give a reason, and the page says what will be stored before Confirm. Up to 200 at once; it's final. Only the owner sees the page.
