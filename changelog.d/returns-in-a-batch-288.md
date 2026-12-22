### Fixed

- **Several returns of one sale or bill in one batch: the batch no longer stops at the last one because of a leftover cent** (Refs #288). Each return is now worked out after the batch's earlier ones, so you approve what posts. Example: three units sold for 25.00, returned one by one, are now approved as 8.33, 8.33 and 8.34. Before, the last was approved as 8.33, and Pacioli refused to post it.
  - If another return of the sale or bill posts, or is cancelled, before the batch posts, the refusal names it.
  - Returns that together bring back more than was sold or bought are refused when the batch is asked for. Before, the first posted and the batch stopped.
  - A batch asked for before you update can still stop. Have your agent ask for approval of what is left.
