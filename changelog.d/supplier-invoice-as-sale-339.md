### Fixed

- **Vietnam: once your tax code is saved, a supplier's e-invoice can no longer be imported as a sale of your own** (Refs #339). Given a supplier's XML file, or the tax portal's list of purchases, the import for sales could draft the supplier's sale to you as your sale, with revenue and VAT to pay that aren't yours. Pacioli now compares the seller with your company's tax code and refuses another company's invoice. A list of purchases is refused as a whole, and your agent is told to import it as purchases.
  - **If your tax code isn't saved in Pacioli,** your agent asks you for it before it imports XML files. Save it once, and it isn't asked for again.
  - **An invoice from your branch,** with your tax code and three more digits, counts as yours. Your agent mentions it, because a branch may file its own VAT return.
  - **A household business that now uses its owner's personal number** can give its older tax code for its older invoices. A supplier's code isn't accepted there. If the older code is still the one saved, your agent is told to ask you for the personal number.
  - **If such a sale was posted and cancelled,** it no longer stops your own invoice with the same series and number.
