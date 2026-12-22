### Fixed

- **An invoice made from received or shipped goods now takes the tax agreed on the order** (Refs #261). An item at 10% ordered at 8% was billed at 10%, and nothing said so. The bill now has the order's 8%, and the approval names both taxes, so you can check them against the supplier's invoice. This holds in every country, for purchases and for sales.
  - **The end of Vietnam's 8%:** goods received by 31 December and billed in January keep the order's 8%, with the warning you already know. Goods received later take the item's 10%, and Pacioli says why. A bill made from the receipt and one made from the order now have the same tax.
  - Invoices already posted don't change. If one was made from received goods on an order, compare its tax with the supplier's invoice.
