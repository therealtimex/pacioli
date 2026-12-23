### Fixed

- **Vietnam, first in, first out: the same goods on two lines of a goods receipt each get their own VAT** (Refs #337). The bill put the VAT of both lines on the units that are sold last, so the first ones went out without it, also when both lines had the same price. The totals were right, but the cost of goods sold and the stock were not until all was sold. Now each unit has the VAT, or the discount, of its own line, whether you enter the bill before or after a sale.
  - **At average cost** nothing changes yet: with two prices or VAT rates, enter the bill before you sell the goods.
  - **Bills posted before** stay as they are, and even out once the goods are sold. If some are left at the year end, ask your accountant.
