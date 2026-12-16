### Fixed

- **A line given at 0.00 on a sales or purchase order stays at 0.00** (Refs #190). Free goods were saved at the item's own rate: 5 at 0.00 became 50.00 for an item at 10.00. Check orders with lines meant to be free: correct a draft, and amend the rate on a confirmed order.
