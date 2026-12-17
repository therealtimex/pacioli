### Fixed

- **A till session approved before this update can be finished if it holds a return that gave back too much** (Refs #192). Posting stops at that return. The session's page then says how much was paid back and how much of it was too much, and the owner can discard it there. Count and close again, and approve the new request. The cash paid out shows as a shortage. Afterwards make the return again, without handing over more money, so the books show it: the next count is then over by that amount. A cashier can't do this, and a right return in that session stays locked.
