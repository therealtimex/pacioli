### Fixed

- **After a cancel, Month end goes by when documents were posted** (Refs #467). The check of the last month of your financial year says when stock is off after you cancelled a goods document. It went by the day and time when a draft was first saved. So if a supplier's bill was drafted before a goods return and posted after it, Month end could name a wrong amount after you cancelled that return. Now it says that the value can be wrong, without an amount. It also says so when goods went out in the same moment as the cancel; before, it said nothing. Nothing that is posted changes.
