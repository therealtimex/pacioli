### Fixed

- **Approving is refused when an entry doesn't balance as it would post** (Refs #131). An approval or batch that holds a journal entry whose debits and credits differ, kept from before the request checked this, can no longer be approved: the refusal names each entry with its debit and credit and says to reject it, so the agent corrects the entry and asks again. Rejecting it still works. Nothing unbalanced ever posted; now nothing unbalanced is approved either.
