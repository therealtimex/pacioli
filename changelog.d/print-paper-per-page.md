### Fixed

- **Printing a page from Pacioli uses your printer's own paper again** (Refs #202). Since v0.4.10, every page printed from the app came out on A4 landscape, such as a tax return, a customer's statement or a till receipt, because one report's paper rule applied to the whole app. Now only Projects compared sets landscape paper, for its wide table, and so does the new contractor tax return (01/NTNN). The figures were never affected, nor the PDF files Pacioli saves.
