### Fixed

- **Vietnam: goods a customer brings back no longer take VAT that belongs to goods you used** (Refs #346). When you sold some goods of a delivery, then used others, and the supplier's bill after that was for only a part of the delivery, the goods that came back were worth too much and the cost of goods sold was too low by the same amount. Now they come back with the VAT that was put on their own sale. Returns posted before stay as they are; the difference evens out once the goods are sold.
