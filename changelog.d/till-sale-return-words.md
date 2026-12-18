### Fixed

- **The agent is told to return a till sale at the till** (Refs #201). Asked to make a credit note at the desk for a sale rung up at a till, the agent tools said returns of till sales paid with loyalty points "are not supported yet", which is no longer true, and for other till sales gave a puzzling refusal about a session counted for closing. Both now say what to do: return it at the till, in an open session (Till > Sell, Return), where loyalty points go back with the money. Nothing else changes: a till sale was, and is, returned at the till.
