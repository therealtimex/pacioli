### Fixed

- **Your agent's list of unpaid invoices says which amounts are wrong** (Refs #416). In a company file from Frappe Books, Pacioli can't put every wrong open amount right: some it only names. For these, the agent's lists of unpaid invoices and bills (`list_outstanding_invoices`, `list_outstanding_purchase_invoices`) gave the wrong amount without a word. Now they name each one, with what is owed. The statement and the overdue list were right already.
