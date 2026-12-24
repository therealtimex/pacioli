### Fixed

- **Vietnam, Month end: a correction of 3389 that two cost accounts share is counted** (Refs #357). Where the goods of a receipt went to two cost accounts, the line stayed after the accountant had corrected everything. One entry for the receipt may now share the amount between those accounts, and the line ends once each account is right.
