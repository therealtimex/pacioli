### Fixed

- **Vietnam, Month end: a correction of 3389 that two cost accounts share is counted** (Refs #357). Where the goods of a receipt went to two cost accounts, the line stayed after the accountant had corrected everything. Now one entry for the receipt may share the amount between those accounts, or there may be an entry for each. The line ends when each account has its right amount. If 3389 was corrected with another split, the line stays, and Month end says not to make the entry again.
