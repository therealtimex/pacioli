### Fixed

- **Goods that went back before their bill, on a receipt with free goods or several prices** (Refs #371, #355). A company file from Frappe Books can have goods that went back before the bill. When the bill then listed what the supplier delivered, but not the free goods, Pacioli took the free ones for those that went back. An amount stayed on goods received, not yet invoiced, in every country, and the stock or the cost was wrong by as much.
  - **Example:** 10 come in at 100,000 đồng and 2 for free, 2 of the 10 go back, and the bill is for the 10. After the debit note for the 2, nothing stays open now. Before, 200,000 đồng stayed, or 220,000 đồng for a household that can't deduct the VAT.
  - **The same when the goods at another price are billed later.** Pacioli goes by the price on the goods return.
  - **Vietnam, if you can't deduct VAT or a bill has a discount before tax: a further bill beside a debit note.** Version 0.4.55 refused every further bill for such goods while a debit note stood. Now you can enter a bill for goods that no bill was for yet. For goods that the debit note took off a bill, Pacioli still refuses it and says what to do.
  - **You can change the units on a draft bill with free goods.** It keeps one line for each price. Before, Pacioli asked to combine the lines.
  - **A receipt with many bills is quicker:** asking for approval of another bill took about 2.4 seconds with 45 bills on one receipt, and takes about 0.7 now.
  - **Bills and goods returns that are posted already** stay as they are. If one left an amount, Month end names the receipt once the debit note is in. Ask your accountant before anyone cancels something.
