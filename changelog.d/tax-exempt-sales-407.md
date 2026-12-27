### Fixed

- **United States: an approval shows and covers that a sale counts as tax-exempt** (Refs #407). The sales tax report lists an untaxed sale as exempt when its customer was marked as exempt from sales tax, with the certificate. Until now the approval page didn't show it. Now it has the row "Tax-exempt customer" with what the certificate says, or "no certificate recorded", and the approval covers it: if that changes after you approved, the sale doesn't post, the page says what it was and what it is, and your agent asks you again. No sale that isn't exempt needs a new approval.
