### Fixed

- **Company files from Frappe Books v0.21.0 or older open again.** A file from v0.16 or older didn't open in any version of Pacioli so far, however often you started it: Pacioli stopped with “no such table”. A file from v0.17 to v0.21.0 stopped once in the same way. Both open at the first start now, also a file that Pacioli had already tried to open. Each stopped start had made a backup in the folder `backups` beside the file. For a cancelled document, the ledger shows the day of the document for its reversal too, not the day it was cancelled. No report's figures change by that.
