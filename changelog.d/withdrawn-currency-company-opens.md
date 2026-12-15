### Fixed

- **A company kept in a currency that is no longer in use opens after an upgrade** (Refs #168). A company set up in a code such as BGN or MRO, before setup started offering each country's current currency, failed to start after Pacioli was updated ("Invalid value BGN for Currency"), and its settings couldn't be saved. It opens and saves as before, still in its own currency.
