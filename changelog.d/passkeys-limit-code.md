### Changed

- **Passkeys: what a stolen recovery code opens, said correctly** (Refs #360). `agent-tools/APPROVALS.md` said that whoever collects a recovery code while Pacioli is stopped can't use it. With the owner's key too, they can: they register a passkey from any device that reaches the approval address. The page where the code is typed says so now. What a code can do hasn't changed.
