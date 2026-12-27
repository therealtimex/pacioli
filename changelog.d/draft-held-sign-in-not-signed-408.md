### Fixed

- **A draft stays held when your approver key hasn't signed the sign-in of the person who approved it** (Refs #408). That is a sign-in made before v0.4.55, or one whose entry was changed outside Pacioli. Such an approval posts nothing. Your agent asks you for approval again: approve it, and it posts; reject it, and the draft can be discarded. A till session that waits for this says on its page what to do.
