### Fixed

- **An order keeps the quantities it was drafted with when an item's unit conversion changes** (Refs #190). Confirming it, closing or cancelling it, or amending another of its lines worked the quantities out again with the new conversion, so 2 crates of 4 Kg at 80.00 could be confirmed as 80 Kg at 800.00. A line's quantity now changes only when that line does. An order is confirmed or amended only if what is stored is what was checked, and closing or cancelling changes nothing but its status.
