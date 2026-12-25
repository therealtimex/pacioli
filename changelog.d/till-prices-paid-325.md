### Fixed

- **A till session no longer gets stuck when a price rule, coupon or loyalty program changes after its sales.** The sales post at the prices the customers paid, and the coupon's use is counted. Before, the session could be neither approved nor posted until somebody put the old rule back. Refs #325
  - The approver reads what changed, from what to what, when, and which sales it touches, before deciding. Price rules that somebody made or changed while the till was open are named too, with how much less the customers paid, before tax.
  - The till now keeps a record of the terms each such sale was priced with, saved with the sale. If one of its sales was changed since, the session waits as before, and the page says why and what to do.
  - **Before you update:** close the open till sessions, approve them and post them. Sales made with an older version have no such record, so a price change after them still stops their session. From this version on, you can change discounts while a till is open.
  - **Known limits:** a session still waits when an item's own price changed and its rule has a limit on the amount, or when its rule was made for coupons only. If a loyalty program is switched off when a session posts, its sales earn no points, not even later, and nothing says so. So switch it off only after the session has posted.
  - Only a person can approve a till session, as before. Drafts that aren't a till's sales are refused as before when their rule changes.
