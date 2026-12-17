### Fixed

- **US nonprofits: a donor's letter shows what they gave, not the price before a discount** (Refs #219). When a gift was on an invoice with a discount, on the line or on the whole invoice, the Donors page and the letter counted the full price. A gift of $1,000 at 50% off, paid in full with $500, read as $1,000 received and $1,000 deductible. Now it is the money paid in the year, and never more than the gift after its discounts. Loyalty points used on the invoice aren't counted as money either. This has been so since v0.4.6. Nothing posted changes.
  - **Part-paid and unpaid gifts** on such an invoice were wrong too: each year's letter now has what was paid in that year, and what is still pledged is the discounted amount.
  - **Look at the letters you already sent.** Open Donors and choose each year. A letter whose amount no longer matches says "Made for" with its amount, beside what was received. The letter itself stays as it was sent. To correct it, make a new one there and send it to the donor, saying that it replaces the earlier one.
  - **The page now says that it counts money received.** An organization on the accrual method can't copy these totals to Form 990 or its Schedules A and B.
  - Not affected: gifts without a discount, gifts by journal entry, and gifts with a donor restriction, which can't have a discount.
