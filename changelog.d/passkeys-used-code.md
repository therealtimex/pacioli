### Fixed

- **Passkeys: a recovery code that you have used no longer counts as one that works** (Refs #360). A used code ends within 24 hours. v0.4.59 didn’t say so, and let you save the first rule that asks for a passkey without a code that works. Now Home and the Passkeys pages say until when it works, and afterwards that none does, and such a rule needs a new code first. **If you have used your code, make a new one now:** on your own device, under Passkeys, “Make a new recovery code”.
