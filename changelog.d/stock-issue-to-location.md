### Fixed

- **A material issue with a "To" location, or a material receipt with a "From" one, is refused when it posts, naming the line** (Refs #193). The goods only moved from one location to the other, while the ledger changed the value of stock in hand, so the two no longer agreed. The agent's tools already refused both. To move goods, use a material transfer. Documents already posted stay as they are.
