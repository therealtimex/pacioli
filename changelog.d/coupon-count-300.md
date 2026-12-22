### Fixed

- **A coupon no longer counts a use when the sale was refused** (Refs #300). The count of uses could go up although the sale wasn't posted, so a coupon could look used up too early. It now changes with the sale or its cancellation, or not at all. Nor is a use lost when its price rule was changed after the sale.
