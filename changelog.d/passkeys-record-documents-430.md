### Fixed

- **Passkeys: adding the documents to an older record of changes no longer stops posting** (Refs #430). It touched companies with passkeys whose record on "Changes outside Pacioli" was turned on with v0.4.67 to v0.4.69. Since v0.4.70, once the owner asked to add the documents, Pacioli saved and posted nothing until it was restarted, and the request could never be confirmed. Now it waits for your passkey, Pacioli goes on posting, and then the documents are added. Your books weren't changed by it.
