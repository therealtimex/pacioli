### Fixed

- **Vietnam: goods that were never billed leave no VAT or discount behind when they go back to the supplier** (Refs #346). When a bill was for only a part of a delivery, you sold some of it, and the goods without a bill went back, a part of the bill's VAT was left in the wrong place.
  - **Example:** 10 come in at 100,000 đồng with 10% VAT, the supplier bills 6, you sell 2, and the other 4 go back. The 2 sold should cost 220,000 đồng and the 4 left should be worth 440,000 đồng. First in, first out, 20,000 đồng stayed on goods received, not yet invoiced (3389). At average cost, the goods left were 8,000 đồng too high.
  - **Now the goods return puts that part on the goods you keep:** in stock, used or sold. When some goes on the cost of goods sold or used, the approval says how much, and why.
  - **A return waiting for approval** that would now post something else has to be asked for again.
  - **Goods sold in an earlier year:** their part goes on the cost of the year in which the goods went back.
  - **Returns posted before** stay as they are. Month end now names the right amounts for them at average cost too; it called the wrong ones right.
  - **A debit note entered before these goods go back:** they still go back as before. Ask your accountant about what is left on 3389 or, at average cost, on the stock account.
