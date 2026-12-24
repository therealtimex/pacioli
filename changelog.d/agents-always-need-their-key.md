### Added

- **Agents always need their key** (Refs #363). With one company and no sign-ins, any program on the computer could call the agent's tools without a key. The owner can now require the company's agent key on every call.
  - **A new company starts with it on.** After setup, Pacioli opens Connect your agent, which says how to give the agent its key. **A company you already have doesn't change** until you turn it on.
  - Connect your agent is the one place that changes it, with a reason, and the change is recorded. Settings shows it too. Before you turn it on, the page says whether an agent has sent the key yet: an agent without it will stop until it's connected.
  - If an older copy of the company file is put back, agents still need the key until you decide, and Home says so.
  - It keeps out callers such as a browser, a till or an agent set up wrongly. It doesn't stop a program on the computer that can read Pacioli's data folder, because the key is in there.
