### Fixed

- **Company files from Frappe Books: the nearest whole cent pays an invoice in full** (Refs #420). Some old invoices are open by an amount that no bank can move, such as 177.8725. A payment of 177.87 left 0.0025 open for ever, or was refused as a part payment. Now 177.87 pays the invoice in full. The rest goes to your round-off account on the same payment, and you read that before you approve.
  - **A real cent that is missing stays open:** 177.86 is a part payment, as before.
  - **Several such invoices can be paid with one amount:** their total, rounded to the cent, pays them all.
  - **Is a rest such as 0.0025 open already?** Your agent can settle it with `create_draft_settlement`, without any money. If tax was waiting for the last payment, the entry moves that too, and the approval says how much.
  - **Once such a payment has posted, the company file needs v0.4.77 or later:** an older version would count the rest as money on account, so it doesn't open the file. The approval says so before you decide. Opening a file or drafting a payment changes nothing about that.
  - Your agent can now set the round-off account (`update_accounting_settings`).
