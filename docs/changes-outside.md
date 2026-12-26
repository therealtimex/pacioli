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

## When this isn't the company file that Pacioli wrote last

Pacioli also notes where the record ends: the last entry's number, hash and time, in `ledger-record.json` beside the company file, without amounts or anybody's name. It says which company file it is of, by the company's own id and the file's name, so one folder can have several. `ledger-record-earlier.json` is a second copy, at most a minute older, for the case that a power cut empties the first. The page says since when: a record from before Pacioli did this has no note until the first start after the update. Before Pacioli opens the file, after each of its own entries, with each comparison and before a closing, it looks whether the noted entry is still there.

| What is found | What it means |
|---|---|
| The last entries are missing | An older file was put in this one's place, or its last postings were taken out together with their part of the record. |
| The file goes on in another way | An older file was put in its place and worked in, also on another computer, or the record was written anew, or it is another company's file. |
| The file has no record at all | A copy from before the record was turned on. |
| The note can't be read | Neither of the two: after a power cut, for example, or because they belong to another account on the computer. Whether something is missing isn't known. |

The page gives the time from the last entry that is still there until the last one that was noted. **That is when something was entered, not its date:** an invoice entered in January can be dated in December. So such a finding stands on every return and statement of every period, also when the record is off. It stays as it was first found until the owner accepts the file, and what else goes missing meanwhile is named too.

**Put a backup back?** Copy only the company file, and leave the two notes where they are. Then the page says from when on something is missing, and lists eight steps:

1. **Look for the newer file first.** Often it is still there, under another name or in `backups/`. With it back in its place nothing has to be entered again. The page says that it is back, and what was found with the older files in between goes with that.
2. If it is gone, don't pay, chase, file or close anything from these books yet.
3. Collect what came since, by when it was entered. **The source files** (`sources/` beside the company file) may still be there when only the company file was put back.
4. Enter it again with its own dates, and sales invoices in the order of their numbers, so that each gets the number the customer has. If a number was left out, such as that of a draft that was discarded, the agent can move the next number up before the next invoice (`set_number_series`). It can't move it back. Nothing that was sent or paid is sent or paid a second time.
5. Compare bank, customers, suppliers, stock, VAT and profit with statements, documents, a count and the last return.
6. A return that was filed stands. **In Vietnam, line [22] of the next VAT return is line [43] of the return you filed,** not the figure in the books, until these are complete.
7. A return that isn't filed waits until the books are complete.
8. **Accept last.** Until then Home and the returns say that figures may be missing.

**Keep a copy of each return you file outside Pacioli's folder.** Without it there is nothing to compare with.

**Accepting** needs the owner, a reason and, where the company has passkeys, a passkey. With the record on, **Accept and start the record again** accepts this together with everything else that is open. With the record off, or in a file that never had one, **Accept this company file** does it and leaves the record as it is.

If the notes can't be written, as in a folder that is full, postings go on, and Pacioli's log says so.

## What it doesn't notice

- Invoices, bills and entries themselves: their dates, lines, tax and what is still owed. The VAT return uses them, so "nothing found" doesn't show that a return is right.
- Accounts, tax rates, customers, suppliers, bank lines and files. Pacioli has no field for a supplier's bank account: where you keep one, in an address, a note or a file, a change isn't noticed.
- Until when the books are closed, and the tax settings.
- **The whole data folder put back from a backup:** the note in it is as old as the file. So after that, compare as in step 5.
- A company file that was changed on another computer: there is no note of it there.
- Somebody who can write in Pacioli's data folder: they can change the note as well as the file.
- **Somebody who knows how the record is made.** They can add a valid entry behind the last one, to the file alone or to both: the note has to allow a file that is ahead of it, since a stop can come between an entry and its note. The record doesn't stop anybody. Where RealTimeX starts Pacioli, an agent works in the same account. To keep the file away from it, run Pacioli as a service that only the system administrator can change.

If Pacioli itself loses its connection to the file in the middle of a posting, a row can be reported that Pacioli did write. It is a false alarm, never a change that is missed.

## Copies

A copy of the file has the record too, and goes on from there. In a copy that is only read, rows can be compared, but the record can't be turned on or off. A copy in a folder of its own has notes of its own. When the owner makes a copy the books, or says that the file here is a copy, what was found stays open: the postings that it lacks are still missing. It is accepted like any other. An entry in the record says that the file was made the books. A what-if copy writes no note. When a new company is made where another one was, the other one's notes are moved aside, and those of other company files in the folder stay.

## Routes

The owner's: `GET /api/books-check`; `POST /api/books-check/run`; `/on`, `/off` and `/again`, each with `{"approverId","reason"}`, and `/again` with `seen` as `GET` gave it (`/on` too, while something is open); `/accept`, with `seen` too, for a company file that isn't the one Pacioli wrote last. `end` in the answer has these findings and since when the end is known. For whoever may look at the books: `GET /api/view/books-check`. The agent's tool is `get_books_check`.
