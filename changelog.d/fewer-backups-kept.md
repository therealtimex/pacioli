### Changed

- **Backups take much less room** (Refs #362). Pacioli copies the company file each time it opens it, and kept every copy for 30 days. Now it keeps the 10 newest, the first and last of each hour for two days, the last of each day for 30 days, and the last of each month for a year. Backups made before an update have the same rule on their own.
  - **The first start after this update removes many older copies at once.** To keep one, move it out of the `backups` folder first, or rename it so that its name starts with `manual-`. Pacioli never removes files it didn't make.
  - Before it removes anything, Pacioli checks that the new copy is whole. If it isn't, nothing is removed.
  - If the computer's clock is far ahead at one start, that start removes no extra copies.
  - Settings has a new part, Backups: how many copies there are, how much room they take, and the same for the other files in that folder. `/api/health` gives the two numbers for the copies.
