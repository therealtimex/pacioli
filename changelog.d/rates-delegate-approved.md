### Fixed

- **The approval page shows the books' exchange rate also when only a Delegate approved it** (Refs #378). In a company without approval rules it said that the books had no rate in that currency, though documents with one were posted, until a person had approved one. Now it shows the highest rate in the books, says that no approval by a person was found for it, and warns when the document is more than 5 percent away from it. For approval rules such a rate still doesn't count.
