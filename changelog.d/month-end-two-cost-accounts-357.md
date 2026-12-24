### Fixed

- **Vietnam, Month end: a correction of 3389 that two cost accounts share is counted** (Refs #357). Where the goods of a receipt went to two cost accounts, the line stayed after the accountant had corrected everything. One entry for the receipt may now share the amount between those accounts, and the line ends when that one entry gives each account its right amount. If 3389 was corrected with two entries, or with another split, the line stays, and Month end says not to make the entry again.
