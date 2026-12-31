### Fixed

- **Month end no longer stops when very many documents were cancelled** (Refs #467). From 32,767 cancelled shipments, stock movements or goods receipts on, the check of the last month of a financial year ended with an error of the database. Now it only looks at those cancelled since that year began, and asks for them a part at a time.
