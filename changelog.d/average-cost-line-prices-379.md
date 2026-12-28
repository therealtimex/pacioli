### Fixed

- **At average cost, a supplier's bill takes a discount off the right goods, and a goods return posts the right value (#379).** Both faults are older. What is posted already stays as it is.
  - **The bill** (up to now only one that was still a draft in Frappe Books): it was made from a goods receipt and also had more of the same item that was still to come, at another price. A discount could then come off the goods in stock though it was for the ones to come, or the other way round. Now each line's discount goes to the goods at that line's price.
  - **The goods return:** a bill had the same item on three or more lines, two of them at one price but not with the same quantity, and what a unit costs wasn't a whole amount. The goods return after it could post too much or too little, though its draft had the right prices.
  - **Do you have a draft of either?** You needn't draft it again. **Three kinds of bills can still go wrong:** see "A bill posted with v0.4.75 or older" in the known limits before you approve one.
  - **Have you posted one?** Month end names such a goods return. If none of the goods were sold or used since, it can still be cancelled, and your accountant has made no entry for it, have your agent cancel it and draft it again. Otherwise, and for a bill, ask your accountant: the known limits say how to see it.
  - **Once such a bill is posted, the company file needs v0.4.76 or later.** An older version would read the bill the old way, so it doesn't open the file. Update Pacioli wherever you open this file.
