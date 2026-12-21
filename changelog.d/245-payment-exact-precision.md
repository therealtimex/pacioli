### Fixed

- **A payment's amount or write-off finer than the company's currency is refused, not signed as one amount and posted as another** (Refs #245). Half a đồng written off on a VND receipt was shown for approval as 29,000 but would have posted 29,000.5, and an amount of 999,999.5 left the invoice owing half a đồng. The agent is now told the two exact amounts nearest the one it gave (29,000 or 29,001); a draft that already holds such an amount, from a bank line or an older file, can't be sent for approval or approved, and is refused at posting until it is corrected. Nothing is rounded.
