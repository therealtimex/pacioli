### Added

- **Approval rules: say who has to approve what, by kind of document and amount** (Refs #359). In Settings, Approval rules, for example: payments out above 50,000,000 đ only by you, or by you or Mai. Without rules everything stays as it is.
  - **Splitting with the same customer or supplier doesn't get below the amount:** a rule can add up what is asked for with the same customer or supplier within some days, 7 unless you change it. Without one, it adds up the same bank or cash account, or the same item.
  - Before you save, the page shows what the rules would do: what is approved already and couldn't post any more, what nobody could approve, and how often each rule would have applied lately.
  - An approval shows which rules apply, what was counted and who can approve. Pacioli checks the rules when somebody approves and again when it posts. Your agent reads them and can't change them.
  - **Rules changed outside Pacioli, or an older company file put back:** nothing is approved or posted until you choose which rules apply. Home says so.
  - **Before the first rule:** somebody whose sign-in is older than your approver key, or than signed sign-ins, needs a new one before a rule can name them. The page says who.
  - **From the first rule on, don't open that company with an older Pacioli,** and it posts only through Pacioli's server. Both stay so if you take the rules away again.
