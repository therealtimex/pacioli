### Added

- **Profit and cash, step by step** (Refs #239).
  - A new read-only tool, `get_cash_bridge`, explains why profit and cash differ over a period. It starts at the profit and adds each step until it reaches the change in cash: customers owing more, stock bought, equipment bought, loans brought in. Each step lists the accounts behind it. Every figure comes from the cash flow statement for the same dates and is never worked out again, so the two always agree. When the cash flow statement doesn't add up, the answer says so first.
  - It ends with a sentence for the owner, in English and Vietnamese, for example: "Profit was 95,000,000, but cash fell 68,000,000: equipment bought 200,000,000; loans brought in 150,000,000; customers owe 110,000,000 more; stock rose 80,000,000; other steps together +77,000,000."
  - A Vietnamese company can also see the B03 cash flow form's own lines, each with how it was built. This is a preview, not the form as filed.
