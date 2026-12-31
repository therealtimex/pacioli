### Fixed

- **Month end no longer hides a missing debit note when the cost of the same goods is wrong too** (#379). You sent goods back after their bill, and also entered a sale late, with a date before the bill. Month end named the amount missing from the cost, but not the debit note that was still missing. Now it names both: they are separate, and the entry for the cost doesn’t stand in for the debit note. Check with the supplier what was credited before you enter one.
