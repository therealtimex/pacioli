### Fixed

- **A credit or debit note after tax no longer over-credits when one line has an amount off and another a percentage off** (Refs #158). Returning part of such an invoice, at the till or as a note, set the two discounts against each other: 219.00 credited for goods sold for 199.00, with a Round Off line. It now credits what the returned goods were sold for. Notes posted before keep their figures, and reports read the discount they posted.
