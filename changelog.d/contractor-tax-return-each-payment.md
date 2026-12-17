### Added

- **Vietnam: each payment to a foreign contractor has its own tax return, with its due date** (Refs #109). The page showed the whole month only, and that limit in v0.4.27's notes no longer applies. Open Reports → Contractor tax return, then "This payment's return" under the payment. The return and the tax are due within 10 days after the payment. Pacioli moves a date off a weekend, not off a public holiday.
  - **A payment can have no figures yet.** If the contractor's price includes the taxes and the tax is in an entry of its own, the books may not say which payment it is for. Pacioli doesn't guess: it names the entries and says what to do.
  - **You can say in which months the company declares by month,** if it has registered to. Only the owner can. The return and the tax are then due by the 20th of the next month. It changes the due dates, never the tax.
  - **Reinsurance is kept out of this return once you say so.** On a contractor's terms you can now say whether it is reinsurance, which is declared by quarter on another form (01/TBH). Pacioli doesn't prepare that form.
