### Fixed

- **A sales draft goes on after its price rule was switched off** (Refs #15). Asking for approval said to update the draft, and the update was then refused for the same reason: only a new draft helped. The update now takes the old rule off, and the prices are worked out again. It is the same when the draft no longer reaches the rule's quantity or amount. For agents, the answer of `update_draft_invoice` names the rules taken off in `pricingRulesRemoved`, so that the Human hears why the total is higher. Drafts that nobody updates, and posted invoices, stay as they are.
