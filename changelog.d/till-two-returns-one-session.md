### Fixed

- **A till session with two returns of the same sale posts** (Refs #222). When a customer brought back part of a sale and then the rest in the same session, the second return was paid back as if the first weren't there. When the session posted, the second came after the first, took what was left, and no longer matched what was approved. The session stopped half posted, with the cash for both already paid out. A return now counts the earlier returns of the same sale in its session, so what is paid, what is approved and what posts are the same.
  - **If an earlier return in an open session is discarded,** a later return of the same sale that counted it is shown on the session's page. The close refuses it until it is discarded and recorded again. The page says what the new return gives back, and how much cash to hand over or what the count will be short by.
  - **A return of the same sale made outside the till** waits until the session has posted. While the session holds its return, posting the other is refused, and the refusal names the session.
  - **If your till has a session stuck this way,** open the session's page. It names the return and shows what was paid back and what it gives back now. Then:
    1. Post the approved batch. It stops at that return.
    2. Discard the return on the session's page.
    3. Close the session again, and approve and post the new batch.
    4. Record the return again in the next session. The page says how much to hand over: only the difference, because the customer already has the rest. If it was paid in cash, the first session's count shows that amount as a shortage and the next count shows it as over.
  - **Nothing else is lost:** the discarded return and what was paid back for it stay in the session's records.
