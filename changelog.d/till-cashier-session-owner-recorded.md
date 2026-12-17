### Changed

- **On tills with cashier sign-ins, an approver who counts a cashier's session, or asks for its approval again, is now recorded beside the cashier** (Refs #199). Before, only the cashier was, so that approver could count the cash and then approve the count alone, even with "Require a second approver" on.
  - **With that setting on,** they can't approve it. If the cashier closed the session, the cashier can now ask again from the till after a rejection, and the approver can approve. If the approver counted it, another approver must. A company with only one approver adds one under Sign-ins, or turns the setting off. The closing page says so before anything is counted.
  - **With it off,** they can still approve, and it is recorded as approving their own work.
  - **With two approvers:** if one counted and the other asks again, neither can approve. The page now says so before you ask, and who should ask instead.
  - **Set the owner's name under Sign-ins if you haven't.** Without it, whoever holds the owner's approver key can count under one name and approve under another, at the till as at every approval.
  - An approver with their own sign-in is now recorded under its name on every till when they close or ask again, whatever name is sent. On tills without cashier sign-ins the owner's key keeps the name typed, as before.
  - A request to close or ask again that names nobody is refused before anything is counted. The page always sends a name.
  - A cashier whose request was rejected now sees who rejected it, and is told to ask them why. The reason itself isn't shown to cashiers.
  - Nothing changes when cashiers close their own sessions. Requests already waiting or approved when you update stay as they were.
