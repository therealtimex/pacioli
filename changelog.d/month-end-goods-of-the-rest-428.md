### Fixed

- **Month end no longer doubts a right goods return** (Refs #428). If you can't deduct your VAT, the goods receipt for the rest of a bill has the VAT in its price, and the bill and its debit note don't. Month end took their goods for different ones, said that no bill was for the goods that went back, and advised to cancel the goods return. The same on the drafts of the debit note and of the goods return. Nothing that posted was wrong. Did you cancel a bill, a debit note or a goods return because of that? Show it to your accountant.
  - **For a bill in a foreign currency** this helps where its prices are whole in đồng at the bill's rate. For the others it stays as it was: docs/known-limits.md says what to check.
  - **The notice on the draft of a debit note** could stop with "Cannot convert … to a BigInt". It no longer does.
