### Changed

- **On tills with cashier sign-ins, an approver who counts a cashier's session, or asks for its approval again, is now recorded beside the cashier** (Refs #199). Before, only the cashier was, so that approver could count the cash and then approve the count alone, even with "Require a second approver" on.
  - **With that setting on,** they can't approve it. If the cashier closed the session, the cashier can now ask again from the till after a rejection, and the approver can approve. If the approver counted it, another approver must. A company with only one approver adds one under Sign-ins, or turns the setting off. The closing page says so before anything is counted.
  - **With it off,** they can still approve, and it is recorded as approving their own work.
  - Nothing changes when cashiers close their own sessions. Requests already waiting or approved when you update stay as they were.
