### Fixed

- **Till: switching discounting off with a session open no longer changes the sales already rung up** (Refs #159). Closing the session posted them at full price (440.00 where 396.00 was paid), and posting stopped at their payments. A till sale now posts at the price it was sold and paid for, whichever way the setting moved, and the close preview shows the same figures. Sales rung up after the switch follow the new setting.
