### Changed

- **Close your till sessions before upgrading to this version** (Refs #162). A partial refund with discounts after tax, drafted before this version and still open, works out at a different (correct) total now, so it no longer matches what was paid out. Closing such a session is refused before anything posts, naming the refund: cancel the draft refund, record it again, then close.
