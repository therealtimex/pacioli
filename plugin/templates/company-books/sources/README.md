# Sources: {{COMPANY_NAME}}

The documents the books of {{COMPANY_NAME}} are drafted from. They stay in this workspace.

## `inbox/`: new documents

Put new documents here:
- sales and purchase invoices (PDF, image or XML);
- bank statement exports (CSV, XLSX or the bank's file);
- receipts and expense claims.

## What the agent does with them

- Each file in `inbox/` becomes a draft in Pacioli, through the `pacioli` skill: an invoice, a payment, a bank statement import or a journal entry.
- The Human approves the drafts in Pacioli. Nothing posts before that.
- If a file can't be read, or doesn't belong to {{COMPANY_NAME}}, the agent leaves it in `inbox/` and tells the Human.

## `done/`: finished documents

When a file's draft is made, the agent moves the file here, with the draft's id at the start of its name (for example `SINV-1001 invoice.pdf`).

Nothing in this folder is uploaded, copied to another workspace or sent outside.
