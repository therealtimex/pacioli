### Changed

- **More cost warnings when one receipt shows the same item at several prices** (Refs #440). If you cancel a sale or stock issue, the approval page and Month end can now flag cost differences that Pacioli recorded on earlier documents, such as a supplier return. This applies at average cost and with first in, first out (FIFO). The warning can name the affected account and give an estimate. If Pacioli can’t tell how much is at stake, it says so. Sometimes only the costs of other sales or stock issues need checking. The update changes no postings.
