### Added

- **Vietnam: the statements in VND on the forms page, for books kept in another currency** (Refs #111). On B01-DN, B02-DN and B03-DN of a company on Circular 99 whose books are in USD (or another currency), the forms page has a USD | VND choice.
  - In VND the page offers the fiscal years that have ended, and asks for the year's rates once, in the form's place, for all three statements. The owner can save part now and the rest later.
  - Each typed rate and amount is read the way the page's language writes numbers, and read back with a figure from the books. A rate far from the year's others asks to be confirmed.
  - With the rates complete, the form shows in whole đồng under its rates line, in the page's language, saying when the rates were saved. Change rates keeps the earlier values and warns about statements already printed.
  - The CSV and PDF print the header and rates line in Vietnamese as well as English, and their file names end in `_VND`.
  - Someone who isn't the owner sees what's missing, by name, to tell the owner.
