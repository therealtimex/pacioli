### Fixed

- **Letting in a passkey of somebody whose sign-in has ended no longer signs you out** (Refs #360). If you revoked a person's sign-in while their new passkey waited for you, letting it in was refused, and the page signed you, the owner, out. It is still refused, and now the page says why and you stay signed in.
