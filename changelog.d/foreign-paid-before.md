### Fixed

- **An invoice in a foreign currency that was paid in Frappe Books can't be paid twice** (Refs #432). Frappe Books recorded such payments without the foreign amount, so Pacioli still showed the whole invoice as open in dollars. One that is fully paid is now refused, also when the payment was approved before the update. One that is paid in part shows about how much is left when a payment is more than that. Year-end rates leave these invoices out and name them, with the figures for your accountant, and a credit note for one is refused. Nothing that is already posted changes.
