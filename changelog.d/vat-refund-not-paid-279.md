### Fixed

- **Refunding a customer no longer shows as VAT paid** (Refs #279). This is for micro-enterprises (Circular 58/2026) that keep VAT held until payment. When a customer was refunded at the till, the held VAT moved back in the same entry as the cash, and S2a and S3b counted it as VAT paid to the tax office. They, and S1, also showed that much too much VAT for the period. An entry you typed that moved held VAT back beside the cash read the same way. The balance at the end was right, and the entries in the ledger were right: there is nothing to correct in Pacioli.
  - The books now show the right figures for every period, also for payments with a write-off from before #263.
  - If a period has an entry like this from before your file was updated, one line under the book says by how much its older copies were too high, and the day your file was updated. Keep any copy you signed. If that year's statements were already filed, ask your accountant to correct and explain it in the books of the year you found it.
  - If you paid or filed from the older figures, compare them with your return and your payment slips.
  - Known limit: if VAT was held on an account outside 33311 and 133, and no tax names that account any more, an old refund still shows as VAT paid.
