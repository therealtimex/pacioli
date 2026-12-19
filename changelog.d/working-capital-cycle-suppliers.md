### Added

- **Days of stock, the cash conversion cycle, and how we pay our suppliers** (Refs #236). For agents, read-only.
  - `get_finance_kpis` now gives days of stock (DIO), the cash conversion cycle (DSO + DIO − DPO) on invoices as before, and the textbook version on revenue and cost of sales, as a lender reads it. In Vietnam stock is read from the B01 inventory line and cost of sales from B02. Each figure has its formula and parts, and a reason when it can't be given (no stock, stock below zero, no cost of sales, no revenue). `fasterCollectionDays` adds roughly what collecting that many days faster would free, labelled an illustration.
  - `get_payment_behaviour` with `side: "payable"` says how many days before or after the due date we pay our suppliers, lists the bills due this week with their pay-by dates and, when we pay early, roughly how much cash that leaves with suppliers on an average day. It never suggests paying late and drafts nothing.
