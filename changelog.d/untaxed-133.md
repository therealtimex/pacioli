### Fixed

- **Company files from Frappe Books: the tax lists name every invoice on which no tax was posted because “Apply Discount After Tax” was ticked** (Refs #133). Later versions of Frappe Books, such as v0.37, posted no tax at all on such invoices and bills, though their lines have a rate, and also where there was no discount. v0.4.76 named only some of them in India, Singapore and the United States, and showed the taxable amount of some others too low, for example 239.99 for goods of 300.00. Now it is shown in full on all of them. Totals, balances and postings don't change.
  - **Did you check this list with v0.4.76 already? Look once more, also at periods that you have filed:** it now names every such invoice, and some taxable amounts are higher than they were there.
  - **For a supplier's bill the question is another one:** compare it with the supplier's paper, and ask your accountant if the supplier charged tax.
