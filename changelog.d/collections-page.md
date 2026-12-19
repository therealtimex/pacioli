### Added

- **A Collections page, and cash forecast dates from how customers pay** (Refs #236).
  - The Collections page lists who to call this week and why, in a fixed order: invoices later than usual, then overdue ones, then ones due soon from customers who usually pay late. Each item says why it is there, with the customer's phone and email. A customer's page shows how they pay and the payments behind that figure. In the owner's menu it takes Overdue's place under Sales; Overdue is one link away. Read-only. Viewers see the list and how customers pay, but no phone numbers, emails or statements.
  - `get_cash_forecast` takes `timing: "behaviour"`: each open sales invoice is placed on the date that customer usually pays, not on its due date. Without it, the forecast is unchanged.
