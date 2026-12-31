### Fixed

- **Pacioli checks that the closing date took effect before confirming a change** (#490). If the computer's clock went back, Pacioli could say it had closed or reopened the books while the old date stayed in force. The update doesn't apply missed changes automatically. If the saved date and the date in force differ, Month end asks you to check which periods are closed. Ask your accountant to review any entries posted or cancelled while you thought a period was closed.
