### Fixed

- **Vietnam: the fixed asset book no longer says it matches the ledger when an asset was never registered** (Refs #116). The check on S4b-DNSN, and on the fixed asset books of Circulars 133 and 99, compared only the accounts that registered assets use, so an empty register always matched. Every fixed asset and depreciation account with a balance now counts, and the ones that differ are named. Investment property isn't part of this book and isn't compared.
