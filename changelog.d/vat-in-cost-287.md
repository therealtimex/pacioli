### Changed

- **Vietnam: VAT you can't deduct now goes into the cost** (Refs #287). This is for micro-enterprises in tax groups 1 and 2, household businesses and landlords. A supplier's bill still shows its VAT as printed, and you owe the same. But the VAT is posted to what you bought, not to account 133. Example: a service at 1,000,000 with 100,000 VAT is now a cost of 1,100,000.
  - **Goods:** the VAT goes into the stock, or into the cost of sales for what is already sold. For that, the bill has to be made from its goods receipt, at the same price. If an amount would be left on goods received not yet invoiced (3389), the approval says so, and what to do.
  - **Cancelling:** a sale, transfer or issue that the bill's VAT followed can be cancelled after the bill. Pacioli names both, in order. If the bill can't be cancelled, as it is paid or in a closed month, it says so.
  - **Fixed assets and prepaid costs** are at the price with VAT.
  - **VAT you hold until a bill is paid,** on a tax template of your own (such as on 1388), goes into the cost too. Paying the bill then moves no VAT.
  - **The day that counts** is the invoice's own date. A debit note does what its bill did.
  - **Requests waiting for approval from before the update** have to be asked for again. Pacioli says so when you open them.
  - **Bills already posted don't change.** If their VAT is on 133, or held on another account such as 1388, see the steps in [issue 287](https://github.com/therealtimex/pacioli/issues/287), and ask your accountant if the month is closed or you have filed.
  - **The purchase list** keeps the VAT and says that it is in the cost. The VAT return 01/GTGT leaves it out of the deductible VAT, and isn't given to a household or a landlord, as it isn't their return.
  - **Journal entries** post as you write them. One that puts VAT on 133 still gets a warning.
  - **Known limit (#312):** goods a customer sends back can come back without this VAT, when you entered the bill after all of them were sold. If they are still in stock at the year end, ask your accountant.
  - **Known limit (#301):** when a bill dated in December is entered after some of its goods were sold in January, its VAT or discount for those goods counts in December's costs, not January's. Enter December's bills before January's sales, or tell your accountant before you file the year.
  - **Not covered yet:** a micro-enterprise with no tax group set, and other companies on the direct method. Pacioli doesn't know their VAT method, so their VAT still goes to 133.
