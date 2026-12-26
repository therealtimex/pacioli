### Changed

- **You use the till with sign-ins for cashiers? Make each cashier a new sign-in** (Refs #398) before you update to the version that refuses old ones. That is not before 15 January 2027. Home says whose. This version signs new sign-ins with the owner's key, but still lets old ones in, so it doesn't close the gap yet: somebody who can write to the company file can still add a cashier there. Such a cashier can record sales and returns at the till. Nothing they record posts without an approver.
  - **When:** after closing time, once the cashier's session is closed, approved and posted. A new sign-in can't go on with a session that the old one opened.
  - **How:** Cashiers, "Make a new one", and hand it over. The old one ends in the same step. Revoke those you don't know.
  - **A till session that waits for approval** now says when its cashier's sign-in is old, was changed in the company file or was already revoked. It is a note and locks nothing: compare with who worked that day.
  - **A revoked cashier stays revoked,** also when somebody takes the revoke out of the cashier's row in the file.
  - **If you go back to an older version,** the company file loses these signatures. Nobody is locked out by that. When you update again, make the cashiers new sign-ins once more.
