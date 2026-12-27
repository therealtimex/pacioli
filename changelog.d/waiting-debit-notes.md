### Added

- **Month end names debit notes whose goods haven't gone back to the supplier, and goods that went back without a debit note** (Refs #379, every country, companies that keep stock). Until now such an amount stayed on goods received, not yet invoiced (3389 in Vietnam), and nothing named it.
  - Each debit note is listed with its goods and the amount it left there. Month end then asks what happened: the goods still go back, they have gone back but the return isn't entered, or the supplier only lowered the price. It also says when fewer are in stock than the note is for, and when a return after the period already has them.
  - Goods that went back after their bill are listed with the amount with VAT: what the books say you still owe, or what the supplier owes you if the bill is paid, all of it or a part.
  - It is a reminder and stops nothing. No figure changes. Debit notes and returns from before this version can be on the list, too.
