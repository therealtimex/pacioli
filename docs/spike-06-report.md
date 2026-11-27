# Spike 06 report: an approval UI the Human can use, and the gaps it showed

Status: written at master `93033207`, before milestone-verify. The milestone verdict is recorded in the lead's decision log.
Brief: the Spike 06 brief in `team/briefs/` (workspace, not in this repository). It ran alongside the end of Spike 05.

The real company's figures are not in this report or anywhere in the repository (shared rule 9). Results on its data are described without them.

## Goal

A web UI served by the Pacioli server and opened as the Local App's page. It started with the approval surface, where nothing about the approval gate may get weaker:
- it opens on a page made for a person, not JSON;
- the Human sees what waits for approval and exactly what each batch will post;
- the Human decides with a reason, as themselves, or a Delegate decides on the Human's stated authority and is recorded as such.

The Human then asked to dogfood it: decide the real company's backfill batches in the UI and build what that showed. So the spike grew by rounds, each one from what deciding real batches found.

## What worked

### The approval UI (ui-dev)

**Serving and sign-in**
- A Vue 3 single-page app, served by the server at `/`. The APIs stay under `/api/…`, `/api/health` is the Local App's health check, and the Local App build includes the UI.
- Sign-in uses the approver token, kept in `sessionStorage` for the browser session only and sent as the Bearer header. There is no loopback exemption, and the token is in no served file. The agent token can't decide through any route.

**Approvals**
- The list: pending first, filtered by status, paged.
- A batch whose documents changed since the request is flagged in the list and on its page.
- A batch page shows only the **stored** summary and snapshots, never live drafts:
  - the account table with totals, where an imbalance is an error;
  - the batch hash and its integrity;
  - each document's snapshot.
- Each document has a one-line summary built from its hashed content: date, party, total, and for a journal entry its remark, party or first account. When the agent gave a reason, it sits beside those facts, marked as the agent's words. It never stands in for them.
- A settling journal entry lists the invoices it settles, each linked.

**Deciding**
- The Human decides as Human. A Delegate decides with its id and on whose authority, recorded as `kind: delegate`, never as the Human.
- A reason is required.
- A confirm dialog repeats the kind, the id, the totals and the reason.
- The recorded decision shows who decided, when, the reason and whether the signature is valid.
- The decider's choice survives a page reload. An empty required field shows an error, never a silent failure.
- After approving, the page says that the agent posts next, and follows the posting.

**Read-only views**
- Home: the company, what waits, bank accounts with the ledger and the latest statement side by side, and the agent's latest actions.
- The trial balance, ledgers, documents (an invoice shows "Settled by"), the VAT lists, bank lines with their matches, and agent activity.

**Practical details**
- English and Vietnamese, through one translation table, with proper plurals.
- It works in the Local App panel (560 px) and at phone width: bank lines become cards below 480 px.
- An open tab offers to reload when a newer build is served.

### The agent tools (agent-dev)

- **A read-only view API for the Human** (`/api/view/…`, approver token only; `agent-tools/VIEW.md`). Nothing in it writes.
  - It covers the company, trial balance, ledger, documents, VAT lists, bank and agent actions.
  - The agent actions are paged and can be filtered by document.
- **Batch approvals:**
  - a pending batch whose documents changed is marked stale in the list;
  - unbalanced drafts are refused when the agent requests approval;
  - the batch summary lists what each settling entry settles.
- **`discard_draft`** removes a draft that should never post, and releases a bank line drafted to it, in one database transaction. Its errors never return SQL.
- **`create_draft_settlement`** settles a party's posted invoices from an amount already on its account (an advance, receipts, or fees booked on the account). It moves no money, and it is refused when the amount on account doesn't cover the invoices, both at drafting and again at posting.
- **`local-app/check-build.mjs`:** the Local App build now makes its own copy of `node_modules`, even when the checkout's `node_modules` is a symlink. `check-build.mjs` proves it before a real build.

### Core (core-dev)

- **A journal-entry line can settle a submitted invoice** (`referenceType`/`referenceName`). It is checked at save and at submit, and an invoice settled by a journal entry can't be cancelled under it.
- **A payment's references are re-checked against the live outstanding at submit,** so two drafts can't both settle the same invoice.
- **`releaseDraftedBankLine`**, and `withDbTransaction` (savepoints) for queued server code.
- **The release version:** `pacioliVersion` beside the internal version that Frappe's patch runner keys on (`docs/versioning.md`).

## The real company

- From Spike 06's first merge, the real company's backfill batches were decided in the UI as Delegate: the last nine batches of January–September, including the settlements.
- The settlement tool closed two open differences. The recorded decisions show "Delegate", with valid signatures.
- What deciding real batches made awkward became the next round's items:
  - **round 3:** document summary lines, the decision kind in the banner, plurals, hiding an empty non-bank account on Home, the next step after approving, full bank descriptions;
  - **round 4:** stale batches in the list, reload on a new build, settlements on the pages, keeping the decider across a reload;
  - **round 5:** the agent's reason on a summary line, whole document names in the bank table, cards at phone width;
  - **round 6:** the facts first on that line, with the agent's reason beside them, never instead of them.
- One incident: two Local App builds were made from a checkout whose `node_modules` was a symlink. That made the live app depend on a developer's worktree. It was fixed the same day (the app got its own copy, and `build.mjs` was fixed), and `check-build.mjs` now guards it.

## Evidence (reproduced by the verifier)

- ui-verify s06:
  - r3 PASS `team-d3c2bf16e830fd3a2799413f` (`aaa76287`, WP1, WP3, WP5);
  - r4 PASS `team-f506fc2965b1ed86b76532cf` (`2fb727f5`, WP7);
  - r5 PASS `team-234b3eb7f531264ba41466aa` (`882ce916`, round 4);
  - r6 PASS `team-71fcb647a126057026497790` (`3a4302e6`, round 5);
  - r7 PASS `team-7921b30c1c19e742fa1122cf` (`41dcf363`, facts first beside the agent's reason).
- agent-verify s06:
  - r9 PASS `team-6309d7dcf7fd9a11f85c5d05` (`39e1ac6b`, view API);
  - r10 PASS `team-a2a283dc29b41b54b6d96bdb` (`1e9d44f0`, stale flag);
  - r13 PASS `team-645e308713f3c7734d526ac4` (`30a0c631`, discard, settlement, build fix);
  - r14 PASS `team-1cc00d7c7d6a11bc11552b50` (`1de372d2`, bank-line release);
  - r15 PASS `team-62e4bf3d907d7918b15a20d7` (`d7c96179`, actions filter, `DISCARD_FAILED`).
- core-verify s06:
  - r1 PASS `team-0c0885f98c407ff23b27a7aa` (`f8eb7078`, JE settles invoice);
  - s06r2 r1 PASS `team-19d083912da2d7cfa48d0375` (`79ffcd78`, payment re-check);
  - s06r3 r1 PASS `team-d5d24db2bd6c5bb9d83ed14b` (`dc6e7e57`, bank-line release and transactions);
  - rel01 r1 PASS `team-7c1d41f78db09cbf03171813` (`46e7f6f2`, release version).
- Each verify ran `yarn test` on Node 22.16 and 24, under TZ UTC and Asia/Ho_Chi_Minh, and checked the approval gate where the UI or the routes changed.
- UI checks were end-to-end in a real browser on synthetic companies, at 1280, 560 and 390 px.

## Risks and open items

1. **The reason beside a summary line is the agent's** and not hashed. It is marked as such and never replaces the facts. A Human approves the snapshot one click below, not the line.
2. **Settlements** take company-currency invoices only, with no returns, and the full outstanding unless partial payments are on.
3. **One bank line reconciles to one document.** Several invoices paid by one transfer go through a journal entry on the party, then a settlement.
4. **The approval UI has no user accounts.** Whoever holds the approver token decides. A Delegate is recorded honestly as a Delegate, but the token is shared with it.
5. **Agent activity by document** lists the document's own calls. The approval request is logged under its approval, and refused calls have no reference.
6. **No editing from the UI:** drafts are made by agents and decided by people. Report exports and the legacy Electron app still report the internal version.

## Next

Pacioli's first public release (v0.1.0, preview), after the full-history scan and the Human's approval. Then the October–December parallel run, and the next UI work from it.
