# Changes outside Pacioli

A company's books are one file. Any program on the computer that may write in that folder can change it: an older Pacioli, Frappe Books, a repair, a script, an agent. Pacioli's rules hold only for what is done through Pacioli. From version 0.4.67 on it can notice such a change to the ledger afterwards (issue 361).

It is off until the owner turns it on: Settings, **Changes outside Pacioli**.

## Before you turn it on

1. **Stop Pacioli and copy its whole data folder.** Once the record was on, don't open the company with a version before 0.4.67 any more, also after you turn it off. v0.4.55 to v0.4.66 refuse to open it. Those before v0.4.55 open it and don't keep the record: while it is on, what they post is found later as a change made outside Pacioli. That copy is the only way back to an older version.
2. The rows count as they are at that moment. A change made before isn't noticed.

## What it does

- Pacioli keeps a record beside the ledger and stock rows: what was added, changed or taken out, and by which of its own postings. Each entry is tied to the one before it.
- It compares every row with the record soon after each start, once a day, when you press **Compare now**, and before a period is closed or the record is turned off. That runs beside your work.
- What it finds is named by document: which one, its date, the date that stands there now if that is another, whether a row was changed, added or is missing, whether debit and credit still match, and what was approved. Rows that name no document are one finding.
- A change concerns every period from the earliest of its days on: an entry that was moved from March to January is said for January too. A row without a usable date concerns every period.
- A finding stays open until the owner has accepted it, also when the row is as before again. Opening the page doesn't take it away. While it is open, it stands on Home, on Month end, on the statements (trial balance, balance sheet, profit and loss, cash flow, changes in equity, the statutory forms) and on the returns and the lists behind them: VAT, GST, income tax of companies and persons, contractor tax, revenue tax, a household's books, payroll taxes, Schedule C, Forms 1065, 1099, 1120 and 1120-S. Other pages, such as the ledger, don't say it. Somebody who may only look sees the list there too. The agent hears it with every answer.
- **Closing a period** is still the owner's decision. Pacioli refuses only when something was found that the page hadn't shown yet. What was open is kept with the closing, by name. A delegate can't close over an open finding. In books with several hundred thousand rows the comparison before closing takes a few seconds, and the page says so.

"Not known" is said as such: before the first check, after a check that didn't end, and while the record is off.

## When something was found

The page lists the steps. In short: keep a copy of the file as it is now and of the last backup without a finding. Don't cancel or correct the documents yet. Ask who had access. Compare with the approval, the backup or the paper document. For a return, ask your accountant. Pacioli can't put the old figures back.

Then **Accept and start the record again**. That changes no figure: the rows count as they are now. It is refused when anything else was changed since you looked, also a second change to the same row. Turning the record on again after it was off accepts what was open in the same way. What was changed while it was off isn't known. Turning the record on or off and accepting need the owner, a reason and, where the company has passkeys, a passkey. An agent can do none of them, nor can a delegate. Each is in the approver log.

## What it doesn't notice

- Invoices, bills and entries themselves: their dates, lines, tax and what is still owed. The VAT return uses them, so "nothing found" doesn't show that a return is right.
- Accounts, tax rates, customers, suppliers and their bank accounts, bank lines and files.
- Until when the books are closed, and the tax settings.
- An older company file put in the place of this one.
- The last postings deleted together with their part of the record.
- **Somebody who knows the record and sets out to hide a change.** The record is in the same file, and whoever can write there can rewrite it. It doesn't stop anybody. Where RealTimeX starts Pacioli, an agent works in the same account. To keep the file away from it, run Pacioli as a service that only the system administrator can change.

If Pacioli itself loses its connection to the file in the middle of a posting, a row can be reported that Pacioli did write. It is a false alarm, never a change that is missed.

## Copies

A copy of the file has the record too, and goes on from there. In a copy that is only read, rows can be compared, but the record can't be turned on or off.

## Routes

The owner's: `GET /api/books-check`; `POST /api/books-check/run`; `/on`, `/off` and `/again`, each with `{"approverId","reason"}`, and `/again` with `seen` as `GET` gave it (`/on` too, while something is open). For whoever may look at the books: `GET /api/view/books-check`. The agent's tool is `get_books_check`.
