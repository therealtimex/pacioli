### Fixed

- **A cash-out sent in the wrong form is refused with the reason** (Refs #182). An integration that closes a till session and sends cash taken out without an account or a proper amount got an internal error. It's now told what to send, and nothing changes. The till's own page never sent one like that.
