### Fixed

- **A material issue with a "To" location, or a material receipt with a "From" one, is refused when it posts, naming the line** (Refs #193). The goods only moved from one location to the other, while the ledger changed the value of stock in hand, so the two no longer agreed. The agent's tools already refused to draft either. To move goods, use a material transfer.
  - **Documents already posted stay as they are.** To find any, ask your agent to compare the stock's value with the ledger (`get_stock_value_tie`): it now lists each one with its line and both locations. You can see the difference itself on Stock → Tie to the ledger.
  - **What to do with one:** cancel it, and record a material transfer if the goods did move. If some of those goods have gone out since, cancel those later documents first, then post them again. If the period is closed or its statements were filed, ask your accountant first.
