### Fixed

- **Revaluing open foreign-currency invoices no longer includes the next day's invoices on a computer in the Americas** (Refs #183). On a computer west of UTC, a revaluation at 31 December also took in invoices dated 1 January, so an exchange gain or loss landed in the wrong year and was taken back in the next one once the invoice was paid. The period close check listed those invoices too. Both now go by the invoice's own date, wherever the computer is.
  - **If you've revalued invoices on such a computer, check your books:** open each posted revaluation entry and compare its date with the dates of the invoices its lines name. An invoice dated after the entry shouldn't be there. Pacioli doesn't change posted entries by itself.
  - **To correct a wrong entry:** if the period is still open and nothing has settled the invoice since, cancel the entry and revalue again. Otherwise ask your accountant.
  - **If you approved a revaluation before this update and haven't posted it:** one that includes such an invoice is refused and stays a draft. Draft it again and approve the new one.
