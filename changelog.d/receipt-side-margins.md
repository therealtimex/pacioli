### Fixed

- **A saved till receipt keeps clear of the edges an 80 mm printer can't reach** (Refs #203). Many of these printers leave 4 mm blank on each side, and the receipt's text began 3.5 mm in. It now keeps 4.6 mm on each side, in the PDF you save and in what you print from Pacioli. A very long name or code with no spaces now goes on to the next line; before, it ran off the paper. We checked the PDF files, not a real receipt printer: print one receipt on yours first. There is no layout for 58 mm paper yet.
