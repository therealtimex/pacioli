### Fixed

- **A cashier signing in lands on their own till, not on another cashier's session** (Refs #414). With two tills, a cashier whose closed session waited for the owner on one till was shown the other, where another cashier's session was open: "This session was opened by another cashier … Try again". Now the till page shows a cashier their own open session first, otherwise a till that isn't someone else's, such as the one where their closed session waits: "Session TILL-0001 is closed and waits for the owner's approval". The owner's till page is as before.
