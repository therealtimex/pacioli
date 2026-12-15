### Fixed

- **Vietnam households: a recorded tax status can't be replaced by a second one for the same day** (Refs #136). Saving another status from a date that already has one used to replace it, which could undo the two-year lock on PIT on taxable income. Settings now refuses it in the owner's language and names the way out: correct the entry on the day it was recorded, or record the new status from a later day, where the usual rules apply. Pairs like this saved earlier still count for the lock.
