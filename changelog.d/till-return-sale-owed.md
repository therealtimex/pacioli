### Fixed

- **Till: what a discarded return paid back too much is right when the sale still owed money** (Refs #192). With partial payments on, a return takes what the customer owes off first and pays out only the rest. The session's page counted that twice and gave too low an amount, which by bank you were also told to record. It now gives the right one, also for returns discarded with v0.4.26; where that version's record can't tell, no amount is given.
