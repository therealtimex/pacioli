### Fixed

- **An invoice or bill can be cancelled after its credit or debit note was cancelled** (Refs #287). A cancelled note still counted as standing, so its invoice could never be cancelled. A note that is posted, or a draft, still has to go first.
