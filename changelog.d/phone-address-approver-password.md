### Added

- **An approver can sign in with their own name and password at the phone's approval address** (Refs #414). Until now it took only a passkey or a key there. The owner still signs in there with the approver key; viewers don't use that address.
  First, whoever set up the web server in front of that address adds one line, `proxy_set_header X-Forwarded-Proto https;`: it sets the value to https and never passes on what the browser sent (see the server's README). Without it passwords are refused there and the sign-in page says why; passkeys and keys work as before.
  A password never takes the place of a passkey for approving: where approving needs your passkey, it still does, and with passkeys on an approver with a password waits for the owner, at the phone's address as at the computer.
  An approver signs out there too. The trial address (`http://localhost`) takes no password, and the address's name should serve nothing else, on any port.
