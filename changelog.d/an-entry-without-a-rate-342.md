### Fixed

- **An entry that takes more out of an account in another currency than it holds, without an exchange rate, is refused** (Refs #342). It was posted, and its exchange gain or loss was missing until the account's next receipt or revaluation. The same happened when more of a loan in another currency was repaid than was owed.
  - **Also when the entry was right at first:** after you approved it, another entry could take the money, and it was posted with a wrong exchange gain or loss. It is now refused when it posts. In one batch, the approval is refused.
  - **What to do when it is refused:** check whether an earlier entry, such as a receipt, is missing or still a draft. If so, post it first. If not, your agent drafts the entry again with the exchange rate. This is new for a payment drafted before its receipt is posted: post the receipt first, or give the rate.
  - **A missing account for exchange gains or losses is now named.** Before, the refusal said only that debits and credits weren't equal.
  - Entries already posted don't change. The issue says how to find and correct them.
