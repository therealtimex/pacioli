### Fixed

- **You can cancel a sale paid partly with loyalty points, or take a payment for it, after the customer left the program** (Refs #201). In every version up to 0.4.28 both failed, with "name is mandatory".
  - **The same for cancelling after they moved to another program.** That usually failed with "Used count cannot be negative". If it did go through, it took a use off the customer's new program instead of the sale's.
  - **The points and the accounts were never wrong.** They were always reversed in the program the sale was made with. Only the count of uses could be off, which matters if the new program has a use limit.
  - **Posted sales keep their own loyalty program now.** Before, a payment or a return could save the customer's later program over it. When you open a company, Pacioli puts the right one back on the sales where that happened. It copies the company file into its `backups` folder first, and says so in its log. It doesn't change a ledger entry, or correct a program's use count from before.
  - **If someone had already asked to cancel such a sale,** the request no longer matches. Ask for the cancel again.
