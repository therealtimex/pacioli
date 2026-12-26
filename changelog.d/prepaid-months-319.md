### Fixed

- **Prepaid costs and income in advance: months that can't be right are caught before they are drafted** (Refs #319). What you see now:
  - **A closed month no longer gets a draft that can't be posted.** Such a draft held its amount back from later months without a word. The first open month now takes it, and a draft that is already there is named.
  - **Schedules on one bill can't spread more than the bill any more.** Where an older version let them, "Prepaid and deferred" and the approval of each month say so.
  - **Costs of an earlier year no longer slip into this one unseen.** A new schedule with months of a closed year, or of a year that ended before the bill, asks first and says how much it is, so that your accountant can decide where it goes. If that year is still open, a January entry that takes its months says so, and which month to draft first.
  - **A month before the bill's own gets no draft any more.** It would have taken the account below zero. The bill's month takes it.
