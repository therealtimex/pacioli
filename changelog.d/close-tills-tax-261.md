### Changed

- **Close your tills before you update** (Vietnam and Singapore; Refs #261). A till now refuses an item whose tax is for purchases before the customer pays; the rest of the sale can be rung up without it. The page Tax templates lists those items beforehand, and your agent can correct them.
  - **If a till was open, or its closing was waiting or approved,** and it holds such a sale, the session's page says so. Correct the item's tax, discard the sale and ring it up again with the same lines, day and payments. If the till was counted already, ring it up in the next session: the first count is then over by the cash, and the next one short by it.
  - If the closing was already approved, discarding the sale ends that approval, and the closing has to be approved again.
