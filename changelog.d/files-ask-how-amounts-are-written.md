### Changed

- **An imported file with amounts such as 500.000 is no longer read as 500 without a question.** When the file doesn't show whether the dot sets thousands apart or marks the decimals, Pacioli imports nothing and your agent has to say how the file writes its numbers. That holds for item prices, invoices, VAT lists, journals, opening balances, and bank statements with columns of your own. Before the import, your agent can now show you what was read: how many amounts, their sum, the smallest and the largest. What was imported earlier isn't changed. (#471)
