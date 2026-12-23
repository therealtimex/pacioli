### Fixed

- **The till keeps saying that a sale wasn't recorded because its total had changed** (Refs #341). When a price, a price rule or a coupon's last use changes between showing the total and pressing Sale, Pacioli refuses the sale and works out the total again. The message "Nothing was recorded" disappeared as it did so, after less than a third of a second, and the sale could be taken for done. It now stays until you change the sale or press Sale again. The total is marked "New total", with the previous total under it.
