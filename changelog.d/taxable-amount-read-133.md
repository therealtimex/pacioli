### Changed

- **Company files from Frappe Books: the taxable amount of some posted invoices and bills is now the one their tax was charged on** (Refs #133). It is about invoices with a discount. Frappe Books charged the tax on the full price, but from v0.4.19 on Pacioli showed the price after the discount as the taxable amount. It is now higher in the tax lists and returns of India, Singapore and the United States, also for past periods. The invoice's tax in all, its total and your accounts don't change.
  - **Did you file a return with figures from Pacioli?** Compare its taxable amounts, and the tax for each rate, with the list now, and show your accountant the difference. They decide whether the return has to be corrected. Don't file it again on your own.
  - The list names these invoices.
  - If an invoice has several rates, the tax shown for each rate can change too. Together they are what you charged, as before.
  - Whether tax should have been charged on the price after the discount is another question: ask your accountant that too.
  - Fewer credit and debit notes for invoices from Frappe Books are refused (Refs #412), except in Vietnam. Once your accountant has recorded what was given back on such an invoice, don't return those goods in Pacioli as well: they would count twice.
