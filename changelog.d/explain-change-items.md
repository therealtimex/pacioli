### Added

- **Why a figure changed, by product** (Refs #239)
  - `explain_change` takes `dimension: "item"`: revenue and expenses from the posted invoice lines, each at the amount it posted in company currency (a Vietnamese line discount already off, a foreign row rounded as posted, returns negative), the stock account from its stock moves, and cost of sales from shipments.
  - What no invoice line or stock move explains, such as a journal entry, is its own driver, so the drivers still add up to the change.
  - On revenue, each product's change is split into volume (selling more or fewer, at the earlier price) and price (the rest), with the totals and the convention stated, and the owner's sentence says both in words.
