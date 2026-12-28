### Fixed

- **Vietnam: VAT that you can't deduct goes into the cost of the goods, also when the supplier's bill has more of the same item still to come (#421).** This is about household businesses, micro-enterprises that pay VAT as a percentage of revenue, and companies on the direct VAT method. The bill is made from a goods receipt that has the item at two or more prices, or some of it free.
  - **Now** the VAT of the goods that came in goes into their cost, or into the cost of goods sold for those already sold. The VAT of the others waits on goods received, not yet invoiced (3389), and goes into their cost when you receive them from this bill. Up to now, the VAT of the goods that came first stayed there.
  - **New before you approve such a bill:** Pacioli says how many units haven't come in yet, and what would stay on 3389 if they got a goods receipt of their own. If the supplier has another goods receipt for the item without a bill, Pacioli asks whether they came in with that one.
  - **Goods receipts with the VAT in their prices:** the goods receipt for the rest is now drafted at the right price also when that price is the same as one on the first goods receipt.
  - **Is such a bill waiting for approval?** Pacioli asks for the approval again, as the bill now posts something else.
  - **Have you posted one already?** It stays as it is. [Issue 421](https://github.com/therealtimex/pacioli/issues/421) says how to see it and what to do.
  - **Once such a bill is posted, the company file needs v0.4.76 or later.** Update Pacioli wherever you open this file.
