### Fixed

- **A refused return in another currency says its amounts in that currency** (Refs #192). Where a return in euros gives back more than was paid, or would charge the customer, the refusal wrote the euros with the sign of the company's own currency, such as "₫ 131.30". The figures were right.
