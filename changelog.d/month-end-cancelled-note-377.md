### Fixed

- **Month end no longer calls right stock amounts wrong after a cancelled debit note** (Refs #377). This is about average cost: two debit notes against one bill, the first one is cancelled, and the goods of the later one go back. Since v0.4.68 the amounts are right then, but Month end still named the receipt, with amounts to correct. Now it gives amounts only while something is off.
  - Did the same goods also come in at another price or with another discount? Then a part can stay wrong between the stock and the cost. Month end names that amount, or says that it can't check these goods. Show it to your accountant before you make an entry.
  - Did the goods go back only in the next year? Then the cost is too high in one year and too low in the other by the same amount, and Month end still names both. Ask your accountant: only both years together can be corrected.
  - Was an entry made because of that notice, or were goods taken out and in again? Show it to your accountant, who decides whether it has to be taken back. Month end mostly names an entry on 3389 that has the receipt's number (Refs #366); about the goods it may say nothing.
  - Nothing that is posted changes.
