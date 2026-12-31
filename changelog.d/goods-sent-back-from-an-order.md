### Fixed

- **Month end can now flag goods sent back without a debit note when both the receipt and bill came from the purchase order** (#486, #379). The draft keeps the order quantity. Before approving it, check whether the supplier’s invoice includes the returned units. The draft, approval page and posted bill can now flag them. Month end can still miss them when several bills cover the same order line or a receipt has a separate bill that isn’t linked to that line.
