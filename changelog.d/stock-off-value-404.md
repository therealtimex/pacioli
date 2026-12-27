### Added

- **Month end names stock that doesn't fit its value** (Refs #404, Refs #208). At the year's end it lists goods with no units left but a value, and goods worth less than nothing, with the warehouse, the amount and what to ask your accountant. A value like that makes the year's profit too high or too low. A journal entry alone doesn't put it right, and Month end says what does.
  - At every month's end it also names an old stock movement that moved goods to another warehouse while the accounts booked them as used (possible before v0.4.29), and by how much the stock account is off.
  - It is information only: no figure changes, and it doesn't stop you from closing.
