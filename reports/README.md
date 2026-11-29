# Reports

Reports are a view of stored data, the code here doesn't alter any data.

All reports should extend the `Report` class in `reports/Report.ts`, depending
on the report it may have custom `.vue` files. Check the `type.ts` file for the
shape of the report data.

## Pacioli

There is no desktop app: the reports run in the Node server, and the agent tools and the view API (`agent-tools/`) read them. `ProfitAndLoss` and `BalanceSheet` have a `getStatement()` that gives the figures the report rows and `get_profit_and_loss` / `get_balance_sheet` share; `get_general_ledger` uses `GeneralLedger`'s entry selection. The cash flow statement and the statement of changes in equity (#28, #29) are in `statements/`: they read the same live rows as `GeneralLedger` and classify accounts with `models/statements/`. The fixes to upstream logic (Spike 08) are noted in each class and pinned in `reports/tests/testFinancialStatements.spec.ts`.
