### Fixed

- **A bill in đồng on books kept in US dollars is worked out at your bank's rate** (Refs #276). Your agent could give the rate with only 6 decimals: 25,400 đồng to the dollar became 0.000039, which is 25,641. A bill of 254,000,000 đồng came to 9,906.00 dollars instead of 10,000.00. Your agent now gives the rate as the bank prints it, "25400", and the amount is the đồng divided by it.
  - It works for sales and purchase invoices, orders and what is made from them, payments, đồng bank lines, and the period-end revaluation. The same goes for books in any other currency than đồng.
  - Approvals, orders and printed invoices show the rate that way too: "25,400 VND for 1 USD".
  - **What is already posted doesn't change.** To correct a bill posted at the wrong rate, have your agent cancel it and make it again. If its goods have been received, the receipt has to be cancelled first and made again too, because the stock has the same wrong amount. If the month is closed, the goods are sold, or the bill is paid or was part of a period-end revaluation, ask your accountant first.
  - Paying such a bill at the bank's rate leaves an exchange difference: 94.00 dollars for the bill above. It comes from the bill's old rate, not from your bank.
  - For a sales invoice, only the amount in your books is wrong. The e-invoice you issued in đồng is right, so don't cancel or issue it again.
  - Two reports can read differently for a past period, though nothing in the ledger changed. The cash flow statement can show another figure for "Realised exchange differences on cash" if you paid a foreign contractor or made very large payments in đồng; the new figure is the more exact one. The book of debts in a foreign currency shows an older bill's rate as 25641.03 instead of 0.000039.
  - A draft you haven't posted keeps its amounts until it's changed. To correct one, have your agent update it with the bank's rate, then approve it again.
  - Each line and each VAT amount is rounded to the cent on its own, as in every other currency. So paying a bill in full can leave an exchange difference of a cent or two, or a few cents when the bill has many lines.
