### Fixed

- **An invoice shipped or received in fractional parts has nothing left once all of it has gone** (Refs #193). 9.9 kg shipped as 4.3 and 5.6 left 0.0000000000000009: the invoice showed it as left to ship, the next shipment failed, and a credit note had no goods to take back. Such a rest now counts as 0, on invoices you already have too. A real 0.000001 left is still left.
