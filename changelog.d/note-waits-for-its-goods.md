### Changed

- **A debit note from a supplier now waits for goods at its own price, when the same goods came in at several prices or partly for free** (Refs #379, every country, companies that keep stock). If goods that no bill was for went back, Pacioli took them for the debit note's goods, also at another price. The debit note then looked finished, and the difference between the prices stayed on goods received, not yet invoiced (3389 in Vietnam).
  - **In this one case an amount now waits where there was none before:** the price of goods that the supplier has credited and that haven't gone back yet. It stays on that account until they do. Month end names the debit note with the amount.
  - Example, in a company that deducts VAT: 10 units come in at 100,000 and 2 for free, and the bill is for the 10. The 2 free ones go back, and the supplier credits 2 of the 10. Before, the account was at 0 at once. When those 2 went back too, 200,000 stayed on it. Now 200,000 waits there until those 2 go back, and then it is at 0.
  - The books can't tell whether they are the same goods, so you are asked before you approve the debit note or the goods return, whichever comes second. While both are drafts, both ask. The approval page says what to do in each case.
  - Your agent can now draft the return of goods that no bill was for while a debit note waits for others. Before, it was refused.
  - A posted goods return's page keeps showing what it posted. It could change when a debit note came later.
  - A debit note or goods return that was drafted before this update, and that this question is about, isn't posted, also when you had approved it before the update. Your agent discards it and drafts it again, and its approval asks.
  - What you have already posted stays as it is, and no debit note from before starts to wait.
  - Once such goods and a debit note are both in, don't open that company with an older version any more: v0.4.55 to v0.4.71 refuse it where they would read it wrong, and versions before that can show wrong figures.
