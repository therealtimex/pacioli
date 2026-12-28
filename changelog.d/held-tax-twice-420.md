### Fixed

- **Company files from Frappe Books: tax that waits for the payment is moved only once** (Refs #420). This is about taxes with a "Tax Payment Account", in files from Frappe Books v0.20 or newer. Frappe Books moved the whole tax with the first part payment. When you paid the rest in Pacioli, it moved a share again: for a sale of 239.14 with 23.33 of tax, 17.36 too much. Now a payment never moves more than still waits, and the last one takes back what was too much, also when less than a cent stays open. What is posted already stays as it is.
  - **Month end names the invoices where the wrong tax was moved,** in every country, not only in Vietnam. For an invoice that is paid in full it says what is right, and which entry corrects it. Your agent can draft these entries, and you can approve them together. If a tax return has already been filed with one of these payments, ask your accountant first.
  - **If an invoice isn't paid in full yet,** you don't have to correct anything: the last payment does it.
  - **For some invoices Pacioli can't tell how much is right,** for example with a credit note. Month end names them, and your accountant compares them.
