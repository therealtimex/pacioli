### Fixed

- **A bill in đồng on books kept in US dollars is worked out at your bank's rate** (Refs #276). Your agent could give the rate with only 6 decimals: 25,400 đồng to the dollar became 0.000039, which is 25,641. A bill of 254,000,000 đồng came to 9,906.00 dollars instead of 10,000.00. Your agent now gives the rate as the bank prints it, "25400", and the amount is the đồng divided by it.
  - It works for sales and purchase invoices, orders and what is made from them, payments, đồng bank lines, and the period-end revaluation. The same goes for books in any other currency than đồng.
  - Approvals, orders and printed invoices show the rate that way too: "25,400 VND for 1 USD".
  - **What is already posted doesn't change.** To correct a bill posted at the wrong rate, have your agent cancel it and make it again. If the month is closed or the bill is paid, ask your accountant first.
  - A draft you haven't posted keeps its amounts until it's changed. To correct one, have your agent update it with the bank's rate, then approve it again.
  - Each line and each VAT amount is rounded to the cent on its own, as in every other currency. So paying a bill in full can leave an exchange difference of a cent or two.
- **Large đồng payments on books in US dollars post.** Paying a bill of about 150,000 dollars or more from a đồng account could be refused because the two sides were a few cents apart.
- **A supplier or customer in another currency can have your own payable or receivable account.** Bills made from their orders were refused because the account couldn't be set, and a bill without one said only "Value missing for Account". It now says which account to name.
