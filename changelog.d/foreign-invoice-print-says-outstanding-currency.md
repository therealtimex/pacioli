### Fixed

- **A foreign-currency invoice's PDF says which currency is still owed** (task b122). The amount still owed is in the company's currency, but it was printed as "Outstanding" under a grand total in the invoice's currency. It now reads "Still owed (SGD)" (in Vietnamese "Còn phải thanh toán", in Polish "Pozostało do zapłaty"), with the company's currency, as the invoice page already does. Invoices in the company's own currency print as before.
