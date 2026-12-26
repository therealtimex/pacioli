### Fixed

- **An assistant can return the last piece of a line whose discount didn't divide evenly** (Refs #386). With 10% off two at 33,333, the first credit note gave back 30,000 and the second was refused, though 29,999 is right: it takes what rounding left. It is now made at that amount, and you see it before you approve.
