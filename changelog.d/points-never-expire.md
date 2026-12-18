### Fixed

- **Points that never expire are no longer marked "Expired"** (Refs #197). In a program without an expiry, the customer's loyalty page showed them as expired on the day they were earned, though they could be used. Their number and use were right.
  - **Points taken back** when a sale is cancelled or returned are marked "Taken back" there. They were marked "Redeemed", with a value.
  - **Points already used or taken back** are no longer marked "Redeemable" there.
