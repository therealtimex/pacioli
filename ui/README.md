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
  - `periodClose.ts`: month end (#35): the pre-close check's shape, the default period, what a lock change does and its body.
  - `catalog.ts`: quotes (#12), price lists (#14) and units (#17), and `enteredUnits`, the guard for a line "as entered" on an approval. `useEntered.ts` fetches the live document for it.
  - `view.ts`: what the approval pages show, from the API payloads only.
  - `views.ts`: the read-only views' shapes and what their pages derive from them.
  - `money.ts`: exact decimals and display.
  - `i18n.ts`: translation (`translate`, plurals, dates in sentences, the fallback to English).
  - `session.ts`: the token, kept in `sessionStorage` only.
- `src/locales/`: one file per language (`en.ts`, `vi.ts`, `pl.ts`), listed in `index.ts`. English is the reference. See "How to add a language" below.
- `src/components/ui/`: the components that match RealTimeX's design (Button, Badge, Alert, Card, Dialog, Input, Tabs …).
- `src/pages/`: sign-in, home, the approvals list, the batch and single details, the read-only views (trial balance, ledger, document, bank, VAT, activity), the draft forms (journal entry, sales and purchase invoice), Settings, Month end, Quotes, and Prices & units. `src/components/`: the decide panel, a saved draft's next step (`OwnDraftActions`), a document's stored content, badges and alerts.
- Routes are hash routes (`#/a/APB-0001`), so the server serves only `/` and `/assets/*`.

The UI shares no code with Frappe Books' Electron renderer, which Pacioli removed in Spike 07. It has its own Tailwind config (`tailwind.config.cjs`, purged), and its Vite config is `vite.config.mjs`.

## Drafting in the UI and self-approval (#11)

A one-person company keeps its books here without an agent. The approval core decides every rule ([`agent-tools/APPROVALS.md`](../agent-tools/APPROVALS.md), "Drafts made in the approval UI, and self-approval"); the pages say what it will do and what it did.

1. **Approvals → New journal entry, New sales invoice, New purchase invoice.** Save draft sends `POST /api/ui/drafts/<kind>` with the signed-in name as `draftedBy`: the agent's own draft tool and checks, approver token only. The page checks what it can first; the core's field errors are shown at the fields. Once saved, the form is locked. An invoice whose party has no default receivable or payable account needs one in the form.
2. **Approve and post:** `POST /api/approvals/request`, then a confirmation showing the request's stored snapshot and content hash (never the form). It says you are approving your own draft and that the decision is recorded as self-approved. Then `decide` as the Human and `POST /api/approvals/:id/post`.
3. **Ask for approval:** the request only. Someone else approves it on its page, and the page then offers **Post it**. With **Require a second approver** on, this is the only choice.
4. **Refusals** are said in words, with their code: `SELF_APPROVAL_REFUSED` (a Delegate under the drafter's name), `SECOND_APPROVER_REQUIRED`, `FORBIDDEN` (an agent's request is posted by the agent), `APPROVAL_PENDING`, `APPROVAL_REJECTED`, `APPROVAL_STALE`, `APPROVAL_INVALID`, and `PERIOD_LOCKED` (#35) with its dates: "The books are closed until 2026-03-31, that day included; this is dated 2026-03-14 …". A batch post that stops (`stoppedAt`) says how many posted, where it stopped and why, never "Posted". Only a refused token (401, or the 403 for agent credentials) signs you out (`isTokenRefusal`).
5. **Seeing it afterwards:** the list's **Self-approved** tab (`?selfApproved=1`), a badge and "drafted in the UI" on each row, and on the approval page "Drafted and approved by <name> (Human, self-approved)" in place of "Approved by …". The words come from the record's own signed `selfApproved`, never from comparing names.
6. **Settings:** Require a second approver, on or off, with a required reason and a confirmation; every change is an approver action (`APA-…`) listed under it.

## Month end, quotes, prices and units (v0.3)

- **Month end** (`#/month-end`, in the navigation and linked from Home): the pre-close check for a period (`GET /api/view/period-close`): drafts, approvals still open, bank lines not reconciled, the trial balance and, on a fiscal year's last day, its closing entries. The period defaults to the month after the lock, or last month.
  - **Close** the books up to the period's last day, or **reopen** (move the lock back, or remove it), through `POST /api/approvals/period-lock` as the signed-in Human, with a required reason (10 characters or more to reopen, as the core requires) and an explicit confirmation. The confirmation says what stays open.
  - The lock's **audit history** is listed newest first, ten at a time.
  - Anything dated on or before the lock is refused by the core (`PERIOD_LOCKED`), and every step says so with both dates (#11).
- **Quotes** (`#/quotes`): read-only, with Open (nothing made from it) / Not invoiced / Invoiced tabs. A quote's page shows its lines (a line in another unit as entered, its stock unit under it), totals, terms, price list, the order it became (#75: "Ordered: SO-1001", linked; "Order drafted: SO-1001" while its orders are all drafts), the orders made from it with their date and state, and the invoices made from it; the list says the same per quote, and "None yet" when nothing was made from it. A quote never posts, and the approver surface has no "convert".
- **Prices & units** (`#/prices`): the price lists and their rates, the units and each item's conversions. Read-only.
- **The entered unit on an approval** (#17, #51): a line given in another unit is stored in the stock unit ("48 Unit at 7,500"). **Since #51 the unit as entered is signed:** an approval's snapshot (content shape 3) carries `transferUnit`, `transferQuantity` and `unitConversionFactor`, and the page reads them from there: "As entered: 2 Thùng at 180,000 (48 Unit at 7,500)". The rate per entered unit is the signed stock rate × the factor, and the stock unit's name is the item's (master data, a label). **An approval recorded before #51** has none in its snapshot: the page falls back to the live document's `inUnit`, only while the core says the snapshot still covers the draft (`current`, checked in the snapshot's own shape) and each line's item and stock figures match, and labels it "As entered, not signed". The document page shows its own lines "as entered", and links an invoice to its quote and price list.
- **Settings:** the approver action log is paged (20, then Show older).

## Reports and lists (r15)

All read-only, from the views on master. The navigation groups them: **Reports** (trial balance, profit and loss, balance sheet, cash flow, changes in equity, general ledger, statutory forms, VAT) and **Lists** (quotes, prices and units, tax templates, contacts and leads), each opening its pages in a second row.

- **Cash flow** (`#/cf`, #28) and **changes in equity** (`#/equity`, #29): periods, the comparison and CSV, as on the profit and loss page. Under each, the classification `basis`: the chart, the cash accounts and each balance-sheet account's section and line (cash flow), or each equity account's component and movement, and where each classification came from. Line, row and column names the UI knows are translated; a line a company setting names keeps the view's label. `lib/reports.ts` builds the rows.
- **Statutory forms** (`#/forms`, #32 and #27): choose a form (one that does not apply to the company is listed but cannot be chosen) and its date (a position form, B01a) or period (B02). The lines carry the form's own codes and labels, in Vietnamese with the English under. **Every line opens its trace**: for each column, the term in words, then the accounts (and parties) with their amounts, the formula, or the statement figure it was built from, or why it is empty. Then the coverage report (accounts no line takes, taken twice, or on one side only, and figures left out). While `form.status` is `preview`, a banner says **"Preview, needs local review"** with the form's own note. CSV in the form's layout.
- **Tax templates** (`#/tax-templates`, #8): rows, total rate, frozen (used on a posted document) and reserved, the documents that use it, and its change history.
- **Contacts and leads** (`#/contacts`, #10 and #13): the company's contacts as documents print them, a party's by name (an invoice's page links there), each with its change history; leads with their status and the customer made from each (linked to its contacts).
- **A stale approval** (the draft changed after the request; a batch with an item not current) offers Reject and the line saying why, never Approve.
- **A form that does not tie** (r16, r18): a form's own checks come from the engine (`result.checks`: two lines that must be equal, B01a's total assets 200 and total sources of funds 500). When a check fails in a column (`byColumn`), the page says so first, with both figures, the difference and the column, and a way to the figures left out of the form (or the coverage report). The UI keeps no rule of its own.
- **Print** (r16, #6): a sales or purchase invoice or a payment, posted or draft (watermarked DRAFT), prints as a PDF from its document page (`GET /api/view/print/…`). The file is saved in the browser; nothing is stored. Text the bundled font cannot show (Japanese, Chinese, Korean) is refused with `FONT_MISSING`, and the page names the characters, the font to add and the folder.

## Source files (#36)

What a draft was made from (a supplier's PDF, a photo of a receipt, an e-invoice XML), listed on its document page, on its approval, and on each opened batch item (`components/SourceFiles.vue`, `lib/sources.ts`).

- **Each file:** name, type, size, SHA-256, and who attached it (the history's note; the time when the view gives one). Files removed are listed under a summary.
- **View** fetches the bytes (`GET /api/view/source-file/:sha256`) with the approver token in the Authorization header: never in a URL, so never in a frame's address. The page checks them against the hash, then shows a **PDF or an image in place** when the stated type and the first bytes agree: an image from a blob URL, a PDF in the PDF frame (below). Anything else (XML, CSV, Excel), or bytes that are not what they say, is **saved**. A 409 `FILE_CHANGED` (the stored file no longer has its hash) is a warning, and nothing is shown.
- **A PDF is drawn by pdf.js in a sandboxed frame** (r19; `components/PdfFrame.vue`, `ui/pdf-frame/`).
  - The frame is `sandbox="allow-scripts"` only: an opaque origin, with no access to the page, its storage or the token. It loads our own `pdf-frame/pdf-frame.html` under its own CSP (`frameCsp`, `server/routes/ui.ts`): `default-src 'none'`, scripts, styles and the worker from this server only, images from `blob:`/`data:`, no `connect-src`, no frames, objects or form submission. The app's CSP has `frame-src 'self'` and keeps `blob:` for images only.
  - The page sends the frame a **copy of the checked bytes** as a transferred `ArrayBuffer` (`postMessage`, only to that frame's window and only while its origin is opaque): never a URL or the token. Save stays outside the frame, from the page's own bytes.
  - pdf.js draws each page to a **canvas** only: no annotation, form, text or XFA layer, no scripting (`pdf.sandbox` is not shipped, `enableScripting` is never set), and no font, CMap or wasm URL, so it fetches nothing. Links and form fields are drawn as pictures. A PDF it cannot read says so and offers Save.
  - **pdf.js** is `pdfjs-dist` 6.5.438 (Apache-2.0), its **legacy build**: two files, `pdf.min.mjs` (538 KB) and `pdf.worker.min.mjs` (1.33 MB), copied by `ui/build.mjs` to `dist/pdf-frame/pdfjs/` and loaded only when a PDF is opened. The legacy build carries core-js polyfills; the modern build needs `Map.getOrInsertComputed`, which Firefox ESR 140 lacks.
  - **The worker:** a classic worker started from a blob that `import()`s pdf.worker (an opaque origin cannot start one from a URL, and Chrome will not start a module worker from a blob there). Where it does not start, pdf.js runs on the frame's own thread.
  - **Browsers:** checked in Chromium 151, Firefox 141 and WebKit 26. In an opaque origin WebKit matches `'self'` to nothing, so the frame's CSP also names this server's address (the request's `Host`, when it is a plain host and port).
  - `yarn ui:dev` (Vite) does not serve the frame: open PDFs on a built UI.
- **On an approval:** files its snapshot signed (`sourceFiles`, content shape 4) are **part of what is approved**: adding, replacing or removing one makes it stale, and the page warns when the draft's files differ from the signed ones. An approval from before files were signed lists the draft's files, labelled as not part of what it approves.
- Built against tools-dev's routes (`spike/tools`, `document.sources`, `/api/view/sources/…`, `/api/view/source-file/…`) before they are on master; the browser check stubs them from their documented shapes.

## Fixed assets and prepaid and deferred schedules (r20)

Under **Month end**, with the month's closing: what each month posts.

- **Fixed assets** (`#/assets`, #37, `GET /api/view/fixed-assets?asOf`): the register as at a date. **Whether it ties to the ledger comes first**; when it does not, each asset and accumulated depreciation account shows its ledger and register balances and the difference (usually an entry posted to the account by hand). Then each asset: status, in-service date and life, cost, accumulated depreciation, net book value; one **brought in part-way** shows its opening date, the depreciation before it and the months left; a **disposed** one its date and entry (a link). Depreciation the schedule has reached but not posted is said under the asset. The totals are of the assets not disposed of.
- **Prepaid and deferred** (`#/schedules`, #38, `GET /api/view/allocations?asOf`): each schedule's kind, accounts, source document (or the opening it was brought in at), months, months ended, monthly amount, posted and remaining, and what it has reached but not posted; then the tie of each balance account's ledger balance to the schedules' remaining, the same way.
- The statuses and kinds the UI has words for are compared with the models' own lists in the suite (`lib/assets.ts`): a new one fails it until it has words.

## Loyalty, pricing rules and coupons, leads (r20)

Under **Lists**, with quotes, prices and contacts.

- **Loyalty** (`#/loyalty`, #16, `GET /api/view/loyalty-programs`): each program's dates, tiers (points per unit of the invoice total, from a minimum spent), what a point is worth, how long points last, the customers enrolled and its uses. A customer's points (`#/loyalty/customer/:party`, `GET /api/view/customer-loyalty/:party`), reached from the contact page, show, **as at a date** (`?asOf=` in the address, default today; r21), **the points redeemable then and the points recorded then** (the entries to that date) apart, what is not redeemable and why (expired, or held for a redemption dated later), the customer's balance now when later entries make it differ, and each entry (its invoice a link) as redeemable, expired, redeemed or after the date, counted as redemption counts them. A date the view refuses is said at the field.
- **Pricing rules and coupons** (`#/pricing`, #15, `GET /api/view/pricing-rules`, `/api/view/coupon-codes`): a rule's items, discount (a rate, a percentage off, an amount off per unit), priority, whether it needs a coupon, its quantity and amount limits and dates, and whether it is in effect today; a coupon's rule, dates, uses (of its limit) and what remains. Disabled ones on request.
- **A lead** (`#/leads/:name`, #13, `GET /api/view/leads/:name`), from the leads list: its status, email, mobile, address and the customer made from it (a link to the contact).
- The discount kinds and lead statuses the UI has words for are compared with the tools' own lists in the suite (`lib/lists.ts`, `lib/reports.ts`).

## Document type names (r23, #1)

No page shows a schema name. `lib/docTypes.ts` names every document type in words (en/vi/pl), from its own fields where it says more:

- **A return invoice** is a credit note (sales) or a debit note (purchase).
- **A payment** is named by its direction (`paymentType`): "Payment received" / "Payment made", in Vietnamese "Thu tiền" / "Chi tiền". Not "Phiếu thu" / "Phiếu chi": those are cash papers, and the page does not know the account (issue 266). The printed paper does.
- **A stock movement** is named by its movement type ("Material receipt", "Phiếu nhập kho").
- **A type without a name** keeps its schema name.

The names show in:
- the document and approval pages' headings and the browser tab;
- the approvals and batch lists, and a batch's count by type;
- the decide panel's confirmation;
- the ledgers and stock ledger;
- the month-end, bank, settles lists, and a batch's stop text.

A ledger row carries only its type, so a movement reads "Stock movement" there.

**The browser tab** shows a document or approval page's name. The app's own title is read once, at load. A page gives it back on leaving only while it still owns the tab (a token per page since r24, not the title text), because the next page sets up before the last one unmounts (ui-verify2 r35).

**The batch line** carries no tag the name already says (r24): a return, a payment's direction and a movement's type are in the name. Only "(cancellation)" is left.

**Other names:**
- a returned shipment or purchase receipt is a sales or purchase return;
- a payment's type field reads "Money in" / "Thu tiền".

**The test** ("ui r23") reads the document route's types (`POSTABLE_SCHEMAS`) and the general ledger filter's (`GL_REFERENCE_TYPES`) from source. It fails on a type without words, and on any `{{ … }}` in `ui/src` that shows a `schemaName` or `referenceType` outside `typeName(…)`.

## Stock (r22, #18)

A **Stock** group: the balance, its ledger, and its tie to the accounts. The dates and filters are in the address; the figures are the views' own (`lib/stock.ts` only reads and labels them).

- **Balance** (`#/stock/balance`, `GET /api/view/stock-balance?asOf&item&location`): each item at each place, quantity and value, the total, and the valuation method in words.
- **Stock ledger** (`#/stock/ledger`, `GET /api/view/stock-ledger?toDate&fromDate&item&location`): every entry in valuation order, the quantity in or out, the value it adds, the quantity and value after it, and its document (a link).
- **Tie to the ledger** (`#/stock/tie`, `GET /api/view/stock-value-tie?asOf`): whether the stock's value equals the stock in hand accounts' balance comes first. A difference is shown as the view gives it (stock value − ledger), in the alert and the figures, with each account's balance. A balance brought in without stock entries shows one: information, not an error.
- **A stock document** (receipt, shipment, movement) on an approval, in a batch and on its own page: its party or movement type, its lines with their places (from → to), quantity and unit, rate (a shipment's is a reference price only), amount and account, and **what it posts, from the signed `posting`**, not the invoice table. A posted one also lists its stock entries. A batch line shows the cost a shipment posts, not its 0.00 reference price.
- A filter or date a view refuses is said at its field. The movement types and valuation methods the UI has words for are compared with the model's own in the suite.

## Creating the company (#25)

With `PACIOLI_COMPANY_SETUP=page` and no company yet (`server/README.md`, "Creating the company from a setup page"), every page is the setup page (`#/setup-company`, `pages/SetupCompany.vue`, `lib/setup.ts`), and `/` serves the UI instead of sending a plugin's first run to `/setup`.

- **The approver token, in plugin mode** (a claim file): the page shows it once, as `/setup` does (`POST /api/setup/claim`, no credentials, same origin), says to save it and never to give it to an agent, and keeps it **in memory only**: never in a URL, a cookie or storage. It fills the token field from it; the person ticks that they saved it before creating. Shown already (on `/setup`, in another tab, before a reload): the page asks for the saved one. On a developer install (no claim file) the person types the token from `approver.token`.
- **The form:** the country proposes its currency, chart of accounts and fiscal year, each changeable; the fiscal year's first and last day are both editable, each filling the other (one year, the server's rule; a last day that ends no one-year year is refused at its field). The date format is the country's, shown with an example; the route takes no other. Errors are shown at their fields, the server's too (`invalid_setup` with `field`).
- **The confirmation** says that this creates the company's books, and what it creates. On 200 the page signs in with the token (the sign-in page's session: `sessionStorage`, this tab only) and opens Home.
- **Polling:** the page reads `GET /api/setup/company` every 5 seconds. A company created elsewhere ends setup (to sign in); a claim done elsewhere asks for the saved token.
- The server refuses the agent's token (`setup_not_for_agents`) and creates the company once (`company_exists`).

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
