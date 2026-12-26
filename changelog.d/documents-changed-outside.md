### Added

- **Pacioli can notice when something other than Pacioli changed a document in the company file** (Refs #361). The record under Settings, "Changes outside Pacioli", now has invoices, bills, payments, entries and stock documents too, with their lines and tax, not only their ledger and stock rows. The VAT return uses these. What was changed is named by document, with the part of it: the document itself, its lines, its tax or its ledger rows. Drafts aren't compared: they aren't in the books yet.
  - **The record is on already?** It goes on as before, without the documents. The page offers "Add the documents to the record". After that, don't open the company with a version before v0.4.70 any more. So stop Pacioli first and copy its whole data folder. The page now says that beside the button, and the line in Settings while the record is off.
  - **The document and its ledger rows can differ.** The page then says that one of them can be right and the other wrong, and to compare each with the approval.
  - **Turning it on makes the company file larger,** by up to half. The page says so beforehand when the disk has little room.
  - **What it still doesn't show:** that a return is right. An invoice that was entered wrongly is no finding, and accounts, tax rates, customers, suppliers and the tax settings aren't compared yet.
  - **The day of a finding is now the day that the pages show.** East of London it could be the day before, so a change on the first of a month was said for the month before it.
