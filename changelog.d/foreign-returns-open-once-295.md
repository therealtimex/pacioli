### Fixed

- **A file with many returns in another currency opens as fast as any other** (Refs #295). After an update, or after an older version had the file open, each such return is looked at once, when you first open it. Then not again, except one that can't be told yet: if your passkeys are damaged, if the approver's key is missing, or if its ledger rows don't fit it.
