### Fixed

- **"Goods received, not yet invoiced" no longer lists right books as wrong** (Refs #459, #460). Pacioli posted nothing by it, but whoever corrected what it said put a mistake into right books. Now:
  - **Goods receipts of one bill are one row,** with their sum. Before, one could stand there at -240,000 and the other at +240,000, though nothing was left. The same for a goods receipt and a bill that were both made from one order.
  - **"Billed at another rate" goes by the units of each item.** Before, a goods receipt with one item at two prices was listed even if the bill had just the same two, or with too high a difference.
  - **A difference that your accountant has corrected says "Corrected by",** if the journal entry has the number of the goods receipt in its reference or remark, and nothing is left. Corrected without the number, only by taking the goods out and in again, or with two items that even out? Then the list stays as it was: don't correct it twice.
