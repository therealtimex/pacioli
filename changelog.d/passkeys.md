### Added

- **Approve with a passkey on your own phone or computer** (Refs #360). An approval rule can ask for one: whoever approves then confirms with their fingerprint, face or PIN, on their own device. An agent or a program that has your approver key can't approve what such a rule covers. Without passkeys everything stays as it is.
  - **It needs a System admin:** a web server that your devices reach and the computer with Pacioli doesn't, and a list of allowed web servers that only the System admin can change. The steps are in `server/README.md`. Not on Windows for now.
  - In Settings, Passkeys, you set the address of the approval pages. On your own device you add your first passkey there and write down a recovery code. The other approvers add theirs, and you let them in.
  - **Once there is a passkey,** changes that loosen approvals, new sign-ins, other settings of yours and invoice lines that you put back (Changed invoices) wait until you confirm them on your device. You see there what each one does. What nobody confirms ends after a day.
  - Home says when a passkey was added, when a change waits, and when the approval pages are down.
  - **A backup from before your first passkey** can still be used if you have nothing newer. Pacioli asks first, and you go on with it as it is, with its own approval rules or none. Sign-ins you revoked after that backup end again where Pacioli knows of them. Look through Sign-ins for the others.
  - **What passkeys don't stop:** whoever can rewrite the company file and the copy beside it can make a file that never had passkeys. And whoever can restart Pacioli with their own settings can run their own code in it, and passkeys then protect nothing. So run it as a service that only the System admin can change, under an account that no agent uses.
  - **From the first passkey on, don't open that company with an older Pacioli.**
