# Changes outside Pacioli

A company's books are one file. Any program on the computer that may write in that folder can change it: an older Pacioli, Frappe Books, a repair, a script, an agent. Pacioli's rules hold only for what is done through Pacioli. From version 0.4.67 on it can notice such a change to the ledger afterwards, and from version 0.4.70 on to the documents themselves, and to the accounts, tax rates, customers, suppliers and settings that figures are read by (issue 361).

It is off until the owner turns it on: Settings, **Changes outside Pacioli**.

## Before you turn it on

1. **Stop Pacioli and copy its whole data folder.** Don't open the company with Pacioli before version 0.4.70 any more once the record was on, also after you turn it off. Version 0.4.55 and later refuse to. Those before v0.4.55 open it and don't keep the record: while it is on, what they post is found later as a change made outside Pacioli. That copy is the only way back to an older version.
2. The company file gets larger, by up to half, and then grows faster by a bit more than half: with 1,300 documents a year by about 1.5 MB a year more, with 13,000 by about 13 MB. **So does each backup:** it is a whole copy, and Pacioli keeps about 50. The page says so beforehand when the disk has little room.
3. The rows count as they are at that moment. A change made before isn't noticed. So first look through your accounts, tax rates, and the tax numbers and bank details of your suppliers.

**On already, since version 0.4.67 or later?** Then the record has the ledger and stock rows only, and goes on like that after the update. The page offers **Add documents, accounts and settings to the record**. That is a step of the owner's, because the company must not be opened with a version before 0.4.70 afterwards: stop Pacioli and copy the data folder first here too. They count from then on as they are at that moment. What is open stays open, but first compare the documents named there with their approval: what was changed in them before that step isn't reported.

## What it does

- Pacioli keeps a record beside the rows of the books: the documents (invoices, bills, payments, journal entries, goods received and sent, stock movements), with their lines and tax, the documents that an entry is linked to, and their ledger and stock rows; and what figures are read by (next section). It has what was added, changed or taken out, and by which of its own postings. Each entry is tied to the one before it.
- It compares every row with the record soon after each start, once a day, when you press **Compare now**, and before a period is closed or the record is turned off. That runs beside your work.
- Renaming a customer, a supplier or an item changes each document that names it, so each gets an entry in the record. For one that tens of thousands of documents name, that takes seconds instead of a fraction of one (65,000 documents: 2.5 s instead of 0.2 s), and other work waits meanwhile.
- What it finds is named by document: which one, its date, the date that stands there now if that is another, which part of it (the document itself, its lines, its tax, its ledger or stock rows), whether a row was changed, added or is missing, whether debit and credit still match, and what was approved. Rows that name no document are one finding. Of a document it can't say what stood there before: the approval beside it shows what was approved.
- **A draft isn't in the books yet,** so what is changed in it is no finding as long as it is a draft. When Pacioli posts it, what another program changed in it since Pacioli last saved it is named. A draft that another program posted is a finding too, and so is a posted document that was made a draft. An approval holds only for what was approved: a draft that was changed afterwards isn't posted by it.
- A change concerns every period from the earliest of its days on: an entry that was moved from March to January is said for January too. A row without a usable date concerns every period.
- A finding stays open until the owner has accepted it, also when the row is as before again. Opening the page doesn't take it away. While it is open, it stands on Home, on Month end, on the statements (trial balance, balance sheet, profit and loss, cash flow, changes in equity, the statutory forms) and on the returns and the lists behind them: VAT, GST, income tax of companies and persons, contractor tax, revenue tax, a household's books, payroll taxes, Schedule C, Forms 1065, 1099, 1120 and 1120-S. Other pages, such as the ledger, don't say it. Somebody who may only look sees the list there too. The agent hears it with every answer.
- **Closing a period** is still the owner's decision. Pacioli refuses only when something was found that the page hadn't shown yet. What was open is kept with the closing, by name. A delegate can't close over an open finding. In books with several hundred thousand rows the comparison before closing takes a few seconds, and the page says so.

"Not known" is said as such: before the first check, after a check that didn't end, and while the record is off.

## Accounts, tax rates, customers, suppliers and settings

One changed account can move every statement, and one changed tax rate the VAT return of months that are over. So the record also has:

- accounts and their place in the statements, tax rates, customers and suppliers, addresses, items and item groups, and bank statements with their lines;
- the log that says until when the books are closed;
- what the owner decided, answered or filed for a tax or a report, each country's own; fixed assets, costs that are spread over months, partners, members, funds, grants, leases and the like;
- the settings that a return or a statement reads, by name: country, currency, fiscal year, tax numbers, the usual accounts, how stock is valued, e-invoices, and a cooperative's or an association's own. Other settings, such as the language, are no matter of the record.

**These stand first on the page,** by kind, with what was there before and what is there now, what the change can have altered, and what to do. They have no date, so they stand on every return and statement of every period until the owner has accepted them. Setting something back in Pacioli doesn't take the finding away by itself.

**Pay no supplier by a changed address or phone number before you have asked the supplier.** Call a number from an old paper invoice or the contract, not one from Pacioli or from a new e-mail.

The page says what was there before and what is there now: of accounts, rates, amounts, dates and settings. **Of what can be personal it says only that it was changed, and what is there now.** Both are on the owner's page alone, as it can be a tax number or a bank account. The agent, somebody who may only look, the approver log and Pacioli's own log get which one it was and that it was changed, not what it holds.

**What the record keeps of a person:** nothing that says who they are. Of names, addresses, phone numbers, emails, tax numbers, bank accounts and free text it has only a hash, which says that something was changed, not what it was. So the page says "the tax ID was changed", and a backup from before the change shows what it was. Each hash is made with a secret part that stands in the company file; without it nobody can try out names on the hash. That part goes in two ways. **When you turn the record off,** all of them go, so what was found until then is shown without the names of customers. **When you accept that another program deleted a customer,** theirs goes; until then the customer is named. Pacioli itself has no way to delete a customer yet. The secret part is overwritten in the company file, not only marked as free. Copies and backups made before that still have the customers and the secret parts. The names of accounts, funds and items are kept as they are: don't put a person's details in them. Of a bank line the record keeps only the date, the amount, whether it is matched and with what. For documents and their ledger rows the record has the number, the date and one hash each, made without such a secret part: somebody who has the file and already knows everything else about a deleted document could confirm a name with it, but not read one out.

**Before you set anything back,** keep a copy of the company file as it is now. When one of them is gone, a backup from before the change shows what it was, but don't put it in place: that loses everything posted since. If it can't be entered again under its old name, ask your accountant.

## When something was found

The page lists the steps. In short: keep a copy of the file as it is now and of the last backup without a finding. Don't cancel or correct the documents yet. Ask who had access. Compare with the approval, the backup, the e-invoice or the paper document. The document and its ledger rows can differ now: the VAT return uses both, the statements go by the ledger, so one of them can be right and the other wrong. For a return, ask your accountant. Pacioli can't put the old figures of a document back. An account, a tax rate, a customer or a setting you set back yourself, in Pacioli.

**A return that is already filed:** look at when you filed it. Before the change: compare it with the one Pacioli shows now. If they are the same, nothing has to be corrected. If they differ, the filed one can be the right one. Since the change: it can have the same mistake as the books, so compare it with the invoices themselves. Do the same with the corporate tax return and the annual accounts. If a filed one is wrong, ask your accountant soon whether it needs a supplementary return.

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

- That a document was entered wrongly in Pacioli, or not at all. So "nothing found" doesn't show that a return is right.
- In a record from before version 0.4.70, until you add them: invoices, bills and entries themselves, with their dates, lines, tax and what is still owed; accounts, tax rates, customers, suppliers, bank lines and settings.
- Drafts, and a file that is attached to a document. Nor which source files a document names as its evidence, which coupons and pricing rules, and how often a coupon was used.
- What a customer or supplier owes in all, and their loyalty points: every posting writes them anew. Both can be worked out from the documents.
- Approvals, approval rules, sign-ins and the approver log.
- Price lists, number series, print templates, and settings that no figure is read by.
- Pacioli has no field for a supplier's bank account. Where you keep one in an address, a change is noticed; in a file or a picture it isn't.
- **The whole data folder put back from a backup:** the note in it is as old as the file. So after that, compare as in step 5.
- A company file that was changed on another computer: there is no note of it there.
- Somebody who can write in Pacioli's data folder: they can change the note as well as the file.
- **Somebody who knows how the record is made.** They can add a valid entry behind the last one, to the file alone or to both: the note has to allow a file that is ahead of it, since a stop can come between an entry and its note. The record doesn't stop anybody. Where RealTimeX starts Pacioli, an agent works in the same account. To keep the file away from it, run Pacioli as a service that only the system administrator can change.

If Pacioli itself loses its connection to the file in the middle of a posting, a row can be reported that Pacioli did write. It is a false alarm, never a change that is missed.

## Copies

A copy of the file has the record too, and goes on from there. In a copy that is only read, rows can be compared, but the record can't be turned on or off. A copy in a folder of its own has notes of its own. When the owner makes a copy the books, or says that the file here is a copy, what was found stays open: the postings that it lacks are still missing. It is accepted like any other. An entry in the record says that the file was made the books. A what-if copy writes no note. When a new company is made where another one was, the other one's notes are moved aside, and those of other company files in the folder stay.

## Routes

The owner's: `GET /api/books-check`; `POST /api/books-check/run`; `/on`, `/documents` (adds them to a record without them), `/off` and `/again`, each with `{"approverId","reason"}`, and `/again` with `seen` as `GET` gave it (`/on` too, while something is open); `/accept`, with `seen` too, for a company file that isn't the one Pacioli wrote last. `end` in the answer has these findings and since when the end is known. For whoever may look at the books: `GET /api/view/books-check`. The agent's tool is `get_books_check`.
