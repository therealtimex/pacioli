# Approvals and their threat model

Pacioli lets an agent keep the books, but **nothing reaches the ledger without a recorded approval that the agent cannot grant itself**. This file covers how that works, what the separation protects against on one machine, and what it does not.

## Flow

```
agent                         server                            approver (Human CLI / Delegate)
-----                         ------                            --------------------------------
create_draft_* ─────────────► draft saved, posts nothing
request_approval ───────────► AgentApproval APR-n: pending,
                              contentHash = sha256(posting content of the
                              draft as submit() would write it),
                              snapshot = that content
                                                         ◄────── GET /api/approvals/APR-n   (sees the snapshot)
                                                         ◄────── POST /api/approvals/APR-n/decide
                              approved|rejected, approverId,
                              approverKind, reason, decidedAt,
                              HMAC signature (key = approver token)
submit_document ────────────► re-applies the model formulas (as submit()
                              does), then posts only if an approval for
                              the doc is approved, its signature and
                              snapshot verify, and its contentHash ==
                              hash(doc as it will be written)
```

- **Posting content** (`approvals.ts` `postingContent`):
  - Invoices: name, party, date, receivable/payable account, currency and exchange rate, return flags, auto-payment and auto-stock flags, discounts, every line (item, account, quantity, rate, amount, tax, line discount), every tax row, and the net, grand and base grand totals.
  - Payments: name, party, direction, date, both accounts, method, amount, write-off, currency, reference and clearance date, every allocation row, and tax rows.
  - Money is hashed as exact decimal strings and dates as `YYYY-MM-DD`.
- **What is hashed is what would post.** `submit()` re-applies the model formulas before it writes, and some of them recompute from master data. For example, `Invoice.taxes` reads the current Tax template. So `request_approval`, the decide endpoint and `submit_document` all hash the document *after* re-applying formulas in memory (`projectForPosting`), and `submit_document` then submits that same instance.
- **Stale.** Any change to that content changes the hash. That includes edits through `update_draft_invoice`, the desktop UI or anything else, and a changed Tax template that would change the taxes. `submit_document` then answers `APPROVAL_STALE` and posts nothing. A new `request_approval` supersedes older pending approvals for the document.
- **Refusals.** `submit_document` refuses with `APPROVAL_REQUIRED` (none), `APPROVAL_PENDING`, `APPROVAL_REJECTED`, `APPROVAL_STALE` or `APPROVAL_INVALID` (bad signature). The message names the approval and the reason. No ledger row is written.
- **Decisions are final.**
  - Repeating the same decision returns the original and changes nothing; a different decision is `CONFLICT`.
  - A content that was rejected cannot be re-requested unchanged; the agent must change the draft.
  - The approver surface refuses to approve an approval whose document has changed since the request (`APPROVAL_STALE`).
- **Cancelling is approved separately** (Spike 03).
  - Cancelling a posted document writes reversing ledger entries, so it needs its own approval: `request_approval { …, action: "cancel" }`, then the approver decides, then `cancel_document`.
  - A cancel approval is bound to `{ action: "cancel", document: <posting content of the posted document> }`. The action is inside the hashed content, so a submit approval can never authorise a cancel, nor a cancel approval a posting. The decision signature covers the hash, so it binds the action as well. Flipping the `action` column of a row makes the approval match nothing.
  - `yarn approvals show` prints "ACTION: CANCEL" for these.
  - Approvals written before Spike 03 have no action and are submit approvals.
- **After posting.** `submit_document` records the posting on the approval (`consumedAt`, `consumedBy`, `consumedByKey`). It also checks that the hash of the document as posted equals the approved hash.
- **Audit.** `list_approvals` and `get_approval` (agent, read-only), `GET /api/approvals` (approver), and `yarn approvals list|show` show who requested what and why, who decided (`approverKind` `human` or `delegate`) and why, and whether the approval was posted.

- **Not a submit: the return-entry repair patch** (Spike 03 WP1.2, lead decision). Rewriting the ledger entries of old returns when a company file is opened is the Human-approved migration, with its own backup, audit record and verification. It does not pass the posting gate and creates no approval.

## Credentials

| Surface | Path | Credential |
|---|---|---|
| Agent tools | `/api/agent-tools/*` | Loopback `Host` (`127.0.0.1`, `localhost`), or `Authorization: Bearer $PACIOLI_AGENT_TOOL_TOKEN`. **The approver token is refused (403).** There is no decide tool. |
| Approver | `/api/approvals`, `/api/approvals/:id`, `/api/approvals/:id/decide` | `Authorization: Bearer $PACIOLI_APPROVER_TOKEN` always (no loopback exemption). **The agent token is refused (403).** No token: 401. |

- `PACIOLI_APPROVER_TOKEN` must be at least 24 characters and must differ from `PACIOLI_AGENT_TOOL_TOKEN`. Otherwise the approver surface answers `APPROVER_SURFACE_DISABLED`, and nothing can be posted, because approvals cannot be verified.
- Tokens are compared in constant time.
- Generate a token with `openssl rand -hex 32`.

## What this protects against (one machine)

1. **An agent limited to the tool API approving its own work.** This is the main case: an LLM agent, or a prompt-injected tool call, talking to `/api/agent-tools`.
   - No agent tool decides.
   - The agent surface refuses the approver token, so an agent that was wrongly handed it is caught rather than silently empowered.
   - The decide endpoint refuses the agent's credentials.
2. **Bait and switch.** The agent gets content A approved, changes the draft to B, then submits. The hash binding refuses it. The same happens when a master-data change, such as a tax rate, would change what posts. Content is checked at request time, at decision time and before posting, all on the content as it would be written. A comparison after posting remains as a backstop: if a model hook still changed posting content during `submit()`, the call fails loudly with `EXECUTION_ERROR`. The tests have never hit this case.
3. **Forged or edited approval rows.** These are changes made by something with write access to the SQLite file but without the approver token:
   - **Status flipped to `approved`.** The HMAC signature does not verify, so `submit_document` answers `APPROVAL_INVALID`.
   - **Recorded decision reason rewritten.** The signature covers the reason, so this has the same effect.
   - **Snapshot swapped.** The snapshot is what the approver is shown. It must hash to `contentHash`; if it does not, the approval shows `effectiveStatus: "invalid"` (and a warning in `yarn approvals show`), decide refuses with `APPROVAL_INVALID`, and so does `submit_document`.
   - Unit tests cover all three.
4. **Silent history rewrites.** Approvals, decisions, posting records and every agent call (`AgentToolCall`: agent id, reason, request, response) are kept in the company file and can be listed.
5. **Replay.** Retrying a write with the same idempotency key returns the original result. A decision cannot be flipped, and an approval is consumed by the posting it authorised.

## What it does not protect against

1. **An agent running as the same OS user, with a shell.** It can read the server's environment (`ps eww <pid>` on macOS, `/proc/<pid>/environ` on Linux) or any file holding the token. It can also edit `pacioli.books.db` directly, or attach a debugger to the server. Token separation is a **policy boundary for API-limited agents, not a security boundary against a local process with the same privileges.** For that:
   - Run the server and its approver token under a different OS user than the agent.
   - Keep the agent's shell out of the server user's home and data directory.
   - Use a sandbox that only allows the agent to reach the HTTP port.
2. **A compromised approver.** Whoever holds the approver token can approve anything. `approverId` is asserted by the token holder, not authenticated per person; there is one shared approver token per server.
3. **Token rotation.**
   - Approvals signed with an old token stop verifying, so approved but unposted drafts need a new approval after rotation.
   - Posted documents are unaffected.
   - `keyId` on each decision records which key signed it.
4. **The desktop UI or other code paths.** Anything that calls `doc.submit()` in-process (the Electron app, scripts using `fyo` directly) posts without this check. The gate lives in the agent tool layer, not in `models/`.
5. **Network exposure.** The server binds `127.0.0.1`. Anyone who exposes it through a proxy should require TLS. The tokens are bearer secrets.
6. **What the approver reads.** The snapshot is verified against the hash, and the hash is of the content as it would post. The approver still has to read it. `yarn approvals show` prints the lines, taxes and totals before you decide.

## Human CLI

```sh
export PACIOLI_APPROVER_TOKEN=...            # same value the server runs with
yarn approvals list                         # pending approvals
yarn approvals show APR-0007                # what exactly would be posted
yarn approvals approve APR-0007 --reason "matches PO 4411"
yarn approvals reject  APR-0008 --reason "duplicate bill"
```

The approver id defaults to `PACIOLI_APPROVER_ID`, then the OS user name, and `--kind` defaults to `human`. Use `--kind delegate --approver <delegate-id>` when a Delegate decides. Wiring approvals to RealTimeX Delegate or human-request cards is out of scope until Spike 03.
