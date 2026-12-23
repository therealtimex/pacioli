### Fixed

- **A bill says which VAT you have to pay to the tax office yourself** (Vietnam; Refs #351). For a service from abroad, a tax template can put VAT on 1331 and on 33311 at once. In a company that can’t deduct VAT, such as a micro-enterprise in tax group 1 or 2, that VAT is part of the cost, and what you owe is on 33311. Nothing on the bill told you to declare it.
  - **Now the draft, its approval, a batch and the posted bill name the amount,** and say to ask your accountant, if it isn’t declared yet, on which return to declare it, and by when. A posted debit note takes its part off. So does the message of a recurring template that drafts such a bill.
  - **The figures were right, and don’t change.** Bills whose VAT Pacioli put into the cost (from v0.4.45 on) say it too when you open them. For older ones, open account 33311: each purchase bill listed there has VAT that you owe yourself. Check that it was declared.
