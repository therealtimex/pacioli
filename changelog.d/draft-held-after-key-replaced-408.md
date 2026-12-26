### Fixed

- **After you replace your approver key, a draft that a named approver had approved can't be discarded by your agent on its own** (Refs #408). Since v0.4.65 it could. Now such an approval holds its draft again, as your own always did. It still posts nothing. Your agent asks you for approval again: approve it, and it posts; reject it, and it can be discarded. You can also revoke that approver's sign-in, which ends everything they approved that isn't posted yet.
