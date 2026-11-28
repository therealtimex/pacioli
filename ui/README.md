# Pacioli approval UI

The web page the Pacioli server serves at `/`. In it, the Human signs in with the approver token, reads what the agent asked to post, and approves or rejects it. A person can also draft a journal entry or an invoice there and approve it themselves, recorded as self-approved (#11, below). What it shows and what it guarantees: [`agent-tools/APPROVALS.md`](../agent-tools/APPROVALS.md), "Approval UI". How it looks, and why: [`docs/design.md`](../docs/design.md), Pacioli's design system, consistent with RealTimeX.

| Command                               | What it does                                                                                                                                                                                                                                                          |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `yarn ui:build`                       | Builds into `ui/dist/` (Vite, Vue 3, Tailwind). The server serves it; `PACIOLI_UI_DIR` overrides the directory.                                                                                                                                                       |
| `yarn ui:dev`                         | Vite dev server on `127.0.0.1:7461` (`VITE_PORT`). It proxies `/api` to `PACIOLI_URL`, else `http://127.0.0.1:$PACIOLI_PORT` (7430).                                                                                                                                  |
| `yarn ui:typecheck`                   | `vue-tsc` over `ui/src`.                                                                                                                                                                                                                                              |
| `yarn test`                           | Includes `ui/tests/`. These tests build the UI and check the gate, the served files, the stored snapshots, the balance flags and deciding.                                                                                                                            |
| `node ui/scripts/browser-check.mjs …` | Screenshots against a running server on a **synthetic** company. Usage is in the file; `--views` adds the read-only views, `--delegate` decides as a Delegate, `--theme dark` or `light` sets the device's scheme, `--keyboard APB-…` decides with the keyboard only. |

Layout:

- `src/theme.css`: the design tokens, dark and light; the only file with colour values. `tailwind.config.cjs` maps them to semantic names.
- `src/lib/`: no Vue or DOM, except `session.ts`, `useApi.ts` and `theme.ts` (the dark or light choice).
  - `api.ts`: the only HTTP client. It calls `/api/approvals` (and #11's request, post, settings and actions routes), `/api/view/…` (GET), `/api/ui/drafts/…` and `/api/health`.
  - `draftForm.ts`: the draft forms' state, their checks and the bodies they send (#11).
  - `ownDraft.ts`: what the pages say about a person's own draft: the core's refusals in words, the note before deciding, the request's reason (#11).
  - `view.ts`: what the approval pages show, from the API payloads only.
  - `views.ts`: the read-only views' shapes and what their pages derive from them.
  - `money.ts`: exact decimals and display.
  - `i18n.ts`: the one label table, English and Vietnamese.
  - `session.ts`: the token, kept in `sessionStorage` only.
- `src/components/ui/`: the components that match RealTimeX's prototype kit (Button, Badge, Alert, Card, Dialog, Input, Tabs …).
- `src/pages/`: sign-in, home, the approvals list, the batch and single details, the read-only views (trial balance, ledger, document, bank, VAT, activity), the draft forms (journal entry, sales and purchase invoice) and Settings. `src/components/`: the decide panel, a saved draft's next step (`OwnDraftActions`), a document's stored content, badges and alerts.
- Routes are hash routes (`#/a/APB-0001`), so the server serves only `/` and `/assets/*`.

The UI shares no code with Frappe Books' Electron renderer, which Pacioli removed in Spike 07. It has its own Tailwind config (`tailwind.config.cjs`, purged), and its Vite config is `vite.config.mjs`.

## Drafting in the UI and self-approval (#11)

A one-person company keeps its books here without an agent. The approval core decides every rule ([`agent-tools/APPROVALS.md`](../agent-tools/APPROVALS.md), "Drafts made in the approval UI, and self-approval"); the pages say what it will do and what it did.

1. **Approvals → New journal entry, New sales invoice, New purchase invoice.** Save draft sends `POST /api/ui/drafts/<kind>` with the signed-in name as `draftedBy`: the agent's own draft tool and checks, approver token only. The page checks what it can first; the core's field errors are shown at the fields. Once saved, the form is locked. An invoice whose party has no default receivable or payable account needs one in the form.
2. **Approve and post:** `POST /api/approvals/request`, then a confirmation showing the request's stored snapshot and content hash (never the form). It says you are approving your own draft and that the decision is recorded as self-approved. Then `decide` as the Human and `POST /api/approvals/:id/post`.
3. **Ask for approval:** the request only. Someone else approves it on its page, and the page then offers **Post it**. With **Require a second approver** on, this is the only choice.
4. **Refusals** are said in words, with their code: `SELF_APPROVAL_REFUSED` (a Delegate under the drafter's name), `SECOND_APPROVER_REQUIRED`, `FORBIDDEN` (an agent's request is posted by the agent), `APPROVAL_PENDING`, `APPROVAL_REJECTED`, `APPROVAL_STALE`, `APPROVAL_INVALID`. Only a refused token (401, or the 403 for agent credentials) signs you out (`isTokenRefusal`).
5. **Seeing it afterwards:** the list's **Self-approved** tab (`?selfApproved=1`), a badge and "drafted in the UI" on each row, and on the approval page "Drafted and approved by <name> (Human, self-approved)" in place of "Approved by …". The words come from the record's own signed `selfApproved`, never from comparing names.
6. **Settings:** Require a second approver, on or off, with a required reason and a confirmation; every change is an approver action (`APA-…`) listed under it.
