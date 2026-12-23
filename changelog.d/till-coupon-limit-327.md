### Fixed

- **A till no longer sells with a coupon that has no uses left** (Refs #327). The till never looked at a coupon's limit, so it gave the lower price again, and the session couldn't be approved afterwards.
  - **At the till:** the coupon isn't applied, and the page says why before the customer pays. For example: "Coupon TWICE was not applied: it allows 3 uses; 2 have been used, and 1 is held by a sale waiting at a till. The price is without it."
  - **What counts as a use:** every posted invoice with the coupon, and every sale that waits at a till, in any session. A sale you discard gives its use back.
  - **If a session is stuck already:** its page says how many uses are missing. Ask your agent to raise the coupon's limit to the number it names, then approve the batch. If you have rejected it already, choose "Ask for approval again" on the session's page after that.
  - **Your agent's drafts:** a draft with a coupon is refused when sales waiting at a till hold its last uses.
  - **Still possible:** a draft your agent made with the coupon before the till sold with it can be posted first, and takes the use. The session's page then says what to do.
  - **A coupon without a limit** (0) is no longer refused as used up when its code is set on an invoice's row.
