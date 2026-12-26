### Changed

- **The last return of an invoice says why its amount is unusual** (Refs #384). Versions up to 0.4.57 could change the lines of a posted invoice, so an earlier return could give back a wrong amount. The last return makes up for it. Its draft and its approval now say so, also at the till: which return was wrong, by how much, and what this one gives back instead.
