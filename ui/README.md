# Pacioli approval UI

The web page the Pacioli server serves at `/`. In it, the Human signs in with the approver token, reads what the agent asked to post, and approves or rejects it. What it shows and what it guarantees: [`agent-tools/APPROVALS.md`](../agent-tools/APPROVALS.md), "Approval UI". How it looks, and why: [`docs/design.md`](../docs/design.md), Pacioli's design system, consistent with RealTimeX.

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
  - `api.ts`: the only HTTP client. It calls `/api/approvals`, `/api/view/…` (GET) and `/api/health`.
  - `view.ts`: what the approval pages show, from the API payloads only.
  - `views.ts`: the read-only views' shapes and what their pages derive from them.
  - `money.ts`: exact decimals and display.
  - `i18n.ts`: the one label table, English and Vietnamese.
  - `session.ts`: the token, kept in `sessionStorage` only.
- `src/components/ui/`: the components that match RealTimeX's prototype kit (Button, Badge, Alert, Card, Dialog, Input, Tabs …).
- `src/pages/`: sign-in, home, the approvals list, the batch and single details, and the read-only views (trial balance, ledger, document, bank, VAT, activity). `src/components/`: the decide panel, a document's stored content, badges and alerts.
- Routes are hash routes (`#/a/APB-0001`), so the server serves only `/` and `/assets/*`.

The UI uses nothing from the legacy Electron renderer (`src/`), which depends on IPC and `fyo`. It has its own Tailwind config (`tailwind.config.cjs`, purged), and its Vite config is `vite.config.mjs`.
