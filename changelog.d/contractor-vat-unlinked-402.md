### Fixed

- **Vietnam: the VAT return names an entry that may be the contractor's VAT** (Refs #402). When an entry on 1331 has the amount withheld for a foreign contractor but no link, the month's return names it, so that nobody books that VAT a second time. If both are in the books, it says that the same VAT may be there twice and which entry to cancel. In books kept in another currency than đồng it isn't named.
