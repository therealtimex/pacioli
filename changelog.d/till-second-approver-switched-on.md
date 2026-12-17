### Fixed

- **A till session approved by someone who made it no longer gets stuck when "Require a second approver" is switched on before it posts** (Refs #199). With an exact count, posting said to ask for approval again, and asking again said to post.
  - It can now be asked for again, and another approver approves the new request. The old one never posts, even if the setting is switched off again.
  - The setting applies at posting as well as at approval. If you turn it off to approve something, post it before you turn it on again, or it needs a new request.
  - **Known limit:** a session approved before v0.4.24 that holds a return of a sale partly paid in points still can't be asked for again in this case. Turn the setting off, post the session up to that return, then discard the return. The page says so.
