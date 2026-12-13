### Fixed

- **Singapore: the GST listings take each discount off once** (Refs #120). On a foreign-currency invoice with a discount before or after GST, the "Amount excluding GST in currency" column took the discount off twice: a USD 100 and 50 sale less 10 listed 86.66 and 43.34 instead of 93.33 and 46.67. A line with no GST code and its own discount also lost that discount twice, which moved the other lines' rows: an SR 100 and an uncoded 50 at 20% off listed 107.69 and 32.31 instead of 100.00 and 40.00. The GST F5 preview was already right.
