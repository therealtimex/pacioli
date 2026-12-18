### Added

- **How each customer pays, and whom to chase this week** (Refs #236). For agents, two read-only tools.
  - `get_payment_behaviour`: how many days after the due date each customer usually pays, weighted by money over the last 365 days, and how many invoices that rests on. Only cash counts: a payment's write-off, credit notes, and a journal entry that moved no money (an advance allocated, an offset) are left out and shown apart.
  - `get_chase_list`: the three invoices most worth a call, in a fixed order you can check by hand. First come invoices later than that customer usually pays, then other overdue ones, then those due this week from customers who usually pay late. An invoice a draft already names, or that the customer's credit on account covers, is set apart.
  - Both give each open invoice's expected date (its due date plus the customer's usual delay), or say it is already later than usual and give no date. They warn when a customer has started paying 15 days or more later than before. They write nothing and send nothing. Also at `/api/agent-tools/finance/payment-behaviour` and `/finance/chase-list`.
