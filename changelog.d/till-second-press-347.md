### Fixed

- **At the till, pressing Sale twice no longer records a new total that nobody has read** (Refs #347). When the total changed after it was shown, Pacioli refuses the sale and shows the new total. A second press right after that recorded the sale at the new total, if the amount typed covered it. Sale now waits a second once the new total is shown, and a key held down counts as one press.
