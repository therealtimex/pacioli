### Fixed

- **A credit or debit note line takes a discount given as an amount per unit** (Refs #133). Entering "100 off each unit" on a returned line was refused, because the returned line's amount is negative; the note now saves and posts exactly as the same note with the equivalent percentage. A discount larger than the line, or below zero on a returned line, is still refused.
