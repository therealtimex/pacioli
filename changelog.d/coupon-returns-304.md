### Fixed

- **Your agent can return a sale made with a coupon or a pricing rule** (Refs #304), whole or in parts, at the price that was paid. Before, it refused any sale that a rule had priced.
  - The return doesn't carry the coupon: its count of uses stays as it is after the return, and after the return is cancelled. If you want to give the coupon back, raise its limit of uses by one: that is one more use for anyone who has the code, not only for this customer.
  - When a rule gave goods for free, your agent still refuses the return, names those goods, and says to ask your accountant.
