### Changed

- **Singapore: the till refuses goods under customer accounting** ([#120](https://github.com/therealtimex/pacioli/issues/120), L17). A till sale with a line on SRCA-S, or a till return of such a line, is refused, naming the items, and nothing is recorded: goods under customer accounting need a tax invoice with the customer's GST registration number, which a till receipt isn't. Sell them on a sales invoice, and refund them with a credit note against the original invoice. Till sales already recorded stay as they are, and other countries' tills are unchanged.
