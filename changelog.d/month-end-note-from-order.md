### Fixed

- **Month end also names a debit note whose goods came in from the order** (Refs #472). When you debit a bill for goods that are in your stock, Month end reminds you until they have gone back to the supplier in the books. It missed this when the bill and the goods receipt were both drafted from the purchase order. Now it names them too. It still says nothing when two bills are for the same line of the order, as it can't tell whose goods they are.
