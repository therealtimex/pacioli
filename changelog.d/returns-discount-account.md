### Fixed

- **The last return of a sale can be posted again after it was approved** (Refs #212). This could happen in any country, for companies that take discounts after tax and have a discount account set. When a sale went back in parts, the last return could be approved without a discount account, though the sale had no discount. Posting then added the account, so the approval no longer matched and the return was refused every time. A return with no discount now stays without that account.
