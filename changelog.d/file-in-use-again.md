### Fixed

- **After "another program is using the company file", the same call or sale can be sent again with the same `idempotencyKey`.** Until now it answered "still running" until Pacioli was started again. If the entry was made and only the record of the call could not be written, the same key now gives the first result and makes no second entry.
