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
  - `i18n.ts`: translation (`translate`, plurals, dates in sentences, the fallback to English).
  - `session.ts`: the token, kept in `sessionStorage` only.
- `src/locales/`: one file per language (`en.ts`, `vi.ts`, `pl.ts`), listed in `index.ts`. English is the reference. See "How to add a language" below.
- `src/components/ui/`: the components that match RealTimeX's prototype kit (Button, Badge, Alert, Card, Dialog, Input, Tabs …).
- `src/pages/`: sign-in, home, the approvals list, the batch and single details, and the read-only views (trial balance, ledger, document, bank, VAT, activity). `src/components/`: the decide panel, a document's stored content, badges and alerts.
- Routes are hash routes (`#/a/APB-0001`), so the server serves only `/` and `/assets/*`.

The UI shares no code with Frappe Books' Electron renderer, which Pacioli removed in Spike 07. It has its own Tailwind config (`tailwind.config.cjs`, purged), and its Vite config is `vite.config.mjs`.

## How to add a language

Each language is one file in `src/locales/`, named by its [BCP 47](https://www.rfc-editor.org/info/bcp47) code (`pl.ts`). Nothing else in the UI names a language: the picker, plurals, numbers and dates all come from these files.

1. **Copy `src/locales/en.ts`** to `src/locales/<code>.ts` and fill in its header:
   - `code`: the file's name (`pl`).
   - `name`: the language's name in itself (`Polski`), as the picker shows it.
   - `locale`: the locale for `Intl` (`pl-PL`): plural rules, month names, compact numbers.
   - `review`: `native` once a native speaker has checked it, else `machine-assisted, needs native review`. Say the same in the file's top comment, as `pl.ts` does.
   - `numbers`: the thousands separator, the decimal mark, and `minimumGroupingDigits` (2 where the locale writes `1234` but `12 345`).
   - `dates`: `locale` to write dates the locale's way (`28.11.2026`), or `iso` to keep `YYYY-MM-DD`.
2. **Translate every message.** Keep each key and each `{placeholder}` exactly as in English. A placeholder that holds a date is written the language's way automatically.
3. **Plurals.** A key with `.one` and `.other` forms in English (`count.batch.one`, `count.batch.other`) takes exactly the forms the language's plural rules have: one, few, many and other in Polish (`2 pakiety`, `5 pakietów`), only other in Vietnamese. `new Intl.PluralRules('<locale>').resolvedOptions().pluralCategories` lists them. In a sentence with a count, `Label: {count}` avoids grammar that depends on the number.
4. **List it** in `src/locales/index.ts`, in the picker's order.
5. **Run `yarn test ui/tests/testApprovalUi.spec.ts`.** "ui #23 i18n" fails on any missing or extra key, any placeholder that differs from English, and any plural form the locale lacks or does not have. Then look at the pages in the new language at 1280, 560 and 390 px (long words must wrap, not overflow).

At runtime a key the language lacks shows the English text. Under `yarn ui:dev` it also warns once in the browser console; the build stays quiet.

**Polish is the worked example.** It was written with machine help and needs a Polish accountant's review: corrections are welcome as pull requests (see [`.github/CONTRIBUTING.md`](../.github/CONTRIBUTING.md)).
