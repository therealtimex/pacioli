# Pacioli: Marketplace listing (draft)

This is a draft for lead to show the Human before any submission. Nothing has been submitted.

## Name

Pacioli

## Short description

Accounting your agents can draft and only you can post. Invoices, bills, payments and journal entries wait for your approval before they reach the books.

## Long description

Pacioli is open-source accounting that runs on your computer, inside RealTimeX.

Your agents do the bookkeeping work:

- they draft sales and purchase invoices, payments and journal entries;
- they import bank statements and suggest matches;
- they prepare a month's documents as one batch.

Nothing they draft touches your books until you approve it. You see what each draft would post, account by account, with the agent's reason beside it. Then you approve or reject it. Only approved drafts post, exactly as you saw them: if a draft changes after you approved it, the approval no longer counts.

Your books stay on your computer. Pacioli keeps the company file in its own folder and backs it up before an update opens it. The trial balance, profit and loss, balance sheet and ledgers are always there to check.

**What Pacioli does:**

- keeps a company's books: customers, suppliers, items, invoices, bills, payments, journal entries and bank accounts;
- lets agents draft every one of them through its agent tools, with a reason a person can read;
- requires a person's approval before anything posts, and records who approved, when and why;
- shows the trial balance, profit and loss, balance sheet, general ledger, bank reconciliation and VAT lists.

**What it doesn't do:**

- **It never files anything to a tax authority or any government portal.** Returns and filings stay yours.
- It doesn't let an agent approve its own work. There is no approve tool, and an agent's credentials are refused where approvals are decided.
- It doesn't send your books anywhere. It runs on this computer and answers only this computer.
- It isn't a payroll or banking service. It records what happened; it doesn't move money.
- It doesn't prepare personal tax returns; it prepares your business's figures for them.

**The first run.** When you open Pacioli the first time, it shows you your approver token once. That is the password you approve with. Save it in your password manager; Pacioli doesn't show it again.

**Limits in this version:**

- It's a preview: use a sample company before your real books.
- Two RealTimeX profiles on one computer share Pacioli's company file.
- It uses port 7430.

## Licence and source

- **Licence:** AGPL-3.0. Pacioli is a fork of [Frappe Books](https://github.com/frappe/books).
- **Source:** https://github.com/therealtimex/pacioli

## Icon (proposal)

`listing/icon.svg`: an open ledger with a check mark, drawn as line glyphs in the style `docs/design.md` describes. The tile is the accent from `docs/design.md` (`#36bffa`) and the lines are its accent foreground (`#0e0f0f`). The tile is solid, so the icon reads the same on light and dark panels. The design system has no logo yet; this is a proposal to replace freely.

## Screenshots

All are from a synthetic company, "Example Consulting LLC", with made-up customers and amounts. There is no real data. Each is 1280 × 800, in `listing/`, in light and dark:

| File                                   | What it shows                                                               |
| -------------------------------------- | --------------------------------------------------------------------------- |
| `01-first-run-{light,dark}.png`        | The first run: what the approver token is, before it is shown once          |
| `02-home-{light,dark}.png`             | Home: the company, what waits for approval, income and expenses by month    |
| `03-approvals-{light,dark}.png`        | The approvals list: one batch posted, one waiting                           |
| `04-batch-to-approve-{light,dark}.png` | A batch to decide: what it posts, account by account, and the decision form |
| `05-trial-balance-{light,dark}.png`    | The trial balance after the approved batch posted                           |

## Category and keywords

- **Category:** Finance / Accounting.
- **Keywords:** accounting, bookkeeping, invoices, approvals, ledger, VAT, agents.
