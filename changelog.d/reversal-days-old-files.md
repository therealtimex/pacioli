### Changed

- **Company files from Frappe Books v0.21.0 or older: a cancelled document's reversal keeps its own day** (Refs #418). When Pacioli opens such a file for the first time, the ledger now shows the reversal of a cancelled document on the day it was cancelled, as in files from later versions. v0.4.75 showed it on the day of the document. No report's figures change by that, because reports leave out cancelled documents. A file that you already use in Pacioli stays as it is, and so does a file from v0.4, which never said when a document was cancelled.
