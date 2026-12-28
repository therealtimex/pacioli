### Added

- **Viewers and cashiers sign in with their own name and password** (Refs #414). Add a person under Settings, Users: you get a passphrase, shown once, which you give them in person or by phone. It works once, for 24 hours. With it they choose a password of their own on the sign-in page, and are in at once. Home tells you when somebody signed in for the first time, until you say that you saw it; if it wasn't them, a new passphrase ends their password and signs them out everywhere. If they forget it, press "Forgot the password" in their row. Removing somebody signs them out from the next request on.
  - **Users is one page now,** in place of Sign-ins and Cashiers: you first, then everybody by role, with what they wait for, where they are signed in, and End for each browser. The old addresses lead there.
  - **A cashier signs out at the till in one press,** and the next one signs in there. The open session and its sales stay with the cashier who made them.
  - **Nobody has to change anything.** The long keys that people have go on working. You can give such a person a password, and end their old key when they have used it.
  - **What was approved in a browser that has signed out since** is listed on the same page while it still posts, and you can take it back.
  - **With passkeys on, a viewer's new passphrase waits for yours,** and your phone shows whose it is, by name and number, before you confirm. Your name can't be set to that of a viewer or cashier who signs in with a password: one name signs in one person.
  - **If your agent ever sends a cashier's or a viewer's key,** Pacioli refuses it, as before, and now tells you on Home what to end.
  - Another approver still signs in with a key of their own. Your agent can't make, read or change a user, a passphrase or a password, and never asks for one.
