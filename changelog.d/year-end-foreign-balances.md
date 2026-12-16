### Fixed

- **Closing a year: balances in another currency that may still be at an old rate** (Refs #186). The year-end check listed only open invoices, and only your agent saw them. It now also lists each bank account, cash, deposit, loan or other account with a balance in another currency when no revaluation on the year's last day is found, or when the balance changed after it. Both lists are on Month end. If the exchange rate hasn't changed, there's nothing to do, and you can still close.
