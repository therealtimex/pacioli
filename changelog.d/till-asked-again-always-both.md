### Changed

- **When someone else asks for a till session's approval again, both people are now always recorded** (Refs #182). Until now two cases recorded only one of them, so the other could approve alone: when the count was exact and no cash was taken out, and when only the cash difference was left to post. Nothing changes for a first request, when the person who closed the session asks again, or on tills with cashier sign-ins.
  - **With "Require a second approver" on,** neither of the two can approve it. A third person can. In a shop of two, the person who closed the session asks again, and then the other one can approve.
  - **With it off,** either of them can still approve, and it is recorded as approving their own work.
  - Requests already waiting or approved when you update keep the person they recorded, and can be approved and posted as before. Asking again records both.
