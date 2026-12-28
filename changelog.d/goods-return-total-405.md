### Fixed

- **A return of all the goods of a receipt or shipment shows its whole total, with tax and discount** (Refs #405). For goods of 2,100,003 with 210,000 VAT, the receipt showed 2,310,003, and its return -1,890,003 instead of -2,310,003. If only a part goes back, its total still counts the tax of all the goods. This is only shown: what is posted is right. Returns that are posted already keep the total they have.
