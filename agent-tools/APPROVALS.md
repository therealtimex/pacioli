# Approvals and their threat model

Pacioli lets an agent keep the books, but **nothing reaches the ledger without a recorded approval that the agent cannot grant itself**. This file covers how that works, what the separation protects against on one machine, and what it does not.

## Flow

```
agent                         server                            approver (Human UI or CLI / Delegate)
-----                         ------                            -------------------------------------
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
submit_document ────────────► doc.submit(): the core validates, applies
                              the formulas, then asks the posting gate
                              with the content it is about to write. The
                              gate allows only if an approval for the doc
                              and action is approved, its signature and
                              snapshot verify, and its contentHash ==
                              hash(that content). Refused: nothing written.
```

## The posting gate (Spike 03)

The check is in the core, not in the tools. `models/posting/gate.ts` (core-dev, WP1.4) asks the gate registered on the company's `Fyo` before it writes any SalesInvoice, PurchaseInvoice, Payment, JournalEntry, Shipment or PurchaseReceipt as submitted or cancelled. It asks inside the write, after the formulas and validations and just before the row is stored, and `LedgerPosting` refuses to write ledger rows for content the gate did not allow.

- **One gate.** The server registers `agent-tools/postingGate.ts` (`approvalsPostingGate`, id `agent-approvals`) in `createServerFyo()`, before it serves anything. `submit_document` and `cancel_document` call `doc.submit()` / `doc.cancel()` and let the core ask it; they no longer check approvals themselves. A direct in-process `doc.submit()` or `doc.cancel()` on the server meets exactly the same check.
- **What it allows.** An approval for this document and this action that is `approved`, whose decision signature verifies against the approver token, whose snapshot hashes to its `contentHash`, and whose `contentHash` equals the hash of the content being written. For a cancel, that content is `{ action: "cancel", document: <posting content> }`. The decision's reference is the approval id; `submit_document` / `cancel_document` mark that approval consumed after the core has posted. If the posting throws, it stays unconsumed.
- **The posting content** is the core's (`models/posting/postingContent.ts`), the same content the gate is asked about. For payments it is byte-identical to Spike 02's, so earlier approvals keep their hash. Invoice lines gained their `description` in Spike 08 r2 (see "Content recorded in an earlier shape" below).
- **What it refuses, whatever approvals exist** (`POSTING_REFUSED`, HTTP 409):
  - **Derived postings.** The core posts some documents as part of another one: an invoice's automatic payment (`makeAutoPayment`) or stock transfer (`makeAutoStockTransfer`), and the payments it cancels when an invoice is cancelled. The core marks these with `derivedFrom`. They are not accepted: every posting and every reversal has its own approval, and the approver of an invoice never saw the payment's accounts or amount. Nothing is exempt silently.
  - **Their parents, up front.** A refused derived posting would come after the parent was written. So the gate also refuses a submit whose content has `makeAutoPayment` or `makeAutoStockTransfer` on, and the cancel of an invoice that still has posted payments (`CONFLICT`, naming the payments: cancel each first on its own approval). `request_approval` refuses such a cancel too.
  - **Shipment and PurchaseReceipt.** The approval store covers SalesInvoice, PurchaseInvoice, Payment and JournalEntry. No agent tool creates stock documents, so nothing can approve them.
- **No gate, no posting.** Code that opens a company file without registering a gate cannot post. Frappe Books v0.37.0's desktop app, if someone opens a Pacioli file with it, is one such case. With `AccountingSettings.requirePostingApproval` on (the default; the model refuses to turn it off), the core refuses every posting there with `POSTING_GATE_MISSING`.
- **Order of checks.** The core runs the document's own validations before it asks the gate. A rejected duplicate payment whose invoice has since been paid is therefore refused as "amount cannot exceed" (`BUSINESS_RULE_VIOLATION`) rather than `APPROVAL_REJECTED`. Either way nothing posts.

- **Posting content** (`models/posting/postingContent.ts`, re-exported by `approvals.ts`):
  - Invoices: name, party, date, receivable/payable account, currency and exchange rate, return flags, auto-payment and auto-stock flags, discounts, every line (item, description, account, quantity, rate, amount, tax, line discount), every tax row, and the net, grand and base grand totals; the due date only when set (#45: an invoice without one hashes exactly as before, and changing payment terms changes no existing draft, so no pending approval goes stale). The description is there so the approver can tell an e-invoice's lines apart: an import puts one generic item ("Hàng hóa, dịch vụ bán ra") on every line, and only the description says what each one is.
  - Payments: name, party, direction, date, both accounts, method, amount, write-off, currency, reference and clearance date, every allocation row, and tax rows.
  - Journal entries: name, entry type, date, reference number and date, remark, and every row (account, debit, credit).
  - Money is hashed as exact decimal strings and dates as `YYYY-MM-DD`.
- **What is hashed is what would post.** `submit()` re-applies the model formulas before it writes, and some of them recompute from master data. For example, `Invoice.taxes` reads the current Tax template. So `request_approval`, the decide endpoint and `get_approval` show and hash the draft *after* re-applying formulas in memory (`projectForPosting`): the approver sees what would post, and an agent is not sent round in circles re-requesting the stored draft's hash. That projection is a preview only. The check is the gate, on the content the core actually writes.
- **Content recorded in an earlier shape** (Spike 08 r2). Adding a field to the content changes every hash, so an approval requested before would no longer match. Invoice lines have carried `description` since Spike 08 r2, always present (`null` when a line has none). An approval or batch item whose snapshot has invoice lines without that key was recorded in the earlier shape; it is compared with the document's content in that shape (`legacyPostingContent`, `contentMatches`), wherever an approval is checked: the gate, deciding, `get_approval` / `get_batch_approval`, and `submit_batch`. So an approval or batch requested before the change still verifies, can be decided and posts. It still goes stale when anything it covered changes; it simply never covered the description, so a description edited after it was recorded does not make it stale. Everything requested since is held to the full content, description included. Pinned on a file made at master ddaa40e0 (`tests/fixtures/approval-content-v1`, `agent-tools/tests/testApprovalContentDescription.spec.ts`).
- **Stale.** Any change to that content changes the hash. That includes edits through `update_draft_invoice` or anything else, and a changed Tax template that would change the taxes. The gate then answers `APPROVAL_STALE` and nothing is posted. A new `request_approval` supersedes older pending approvals for the document.
- **What it posts, too** (lead r13 item 1). The content hash covers the draft, not master data it reads at posting: a payment's write-off account, the round-off account, a loyalty program's expense split. So a submit approval also stores what the draft posts (`posting`: `postingOf`, its `getPosting()` lines per account and party, debit and credit apart, at the minor unit; `agent-tools/postingPreview.ts`, shared with batches). The decision signs its hash (`v: 4` for an agent's request, `v: 5` for a UI draft; v2 and v3 are unchanged), so a posting edited, added or removed in the file doesn't verify (`APPROVAL_INVALID`). The approver surface refuses to approve a draft that no longer posts what was requested, and the gate refuses to post one (`APPROVAL_STALE`, naming the first differing account, approved vs now, in the batches' words). A re-request whose posting differs is a new approval (an open one with the same content is returned only if it still posts the same). Approvals stored before r13 have no posting and post as before; cancel approvals store none (a cancel reverses what was posted). Since an approved approval and a newer one can coexist for one content (different postings), the one not used reads `effectiveStatus: unused` once its document has posted under the other (or was cancelled or discarded): read-side, nothing is written in the posting path (lead r14, verifier-2 r41 note 1). A request whose posting needs the write-off or round-off account while it isn't set is `VALIDATION_ERROR` naming the field and the setting (note 2).
- **Split by cost centre and project** (#42 P4, lead r113/r114). `posting` keeps a row apart per account, party, `costCenter` and `project`. The dimensions are keys present only when set, and P2 puts them on income and expense rows only.
  - **What the Human sees:** the split itself (Dr 6422 1,000 on centre A and 500 on B are two rows), and the decision signs it.
  - **A document without dimensions** posts the same rows, with the same hash, as before.
  - **An approval stored before** (no dimension key on any row) is compared with the current rows summed back without them, so it still holds. Its content hash (shape 5) covers each line's dimensions, so a swap after approval is still `APPROVAL_STALE`.
  - **The stale message** names the dimension ("6422 (cost centre A) Dr 1,000 approved, Dr 500 now").
  - **The posting check alone never decides a dimension change; the content hash does** (core-dev-2's note, r76). Each line's `costCenter` and `project` are in the signed content (shape 5), so setting, changing or clearing one after approval is `APPROVAL_STALE` by the content, whatever the posting rows say. That covers an old-shape approval, whose posting is compared summed back and so can't see a swap. The split posting is what the Human is shown and also signs; it doesn't replace the content hash.
  - **A batch summary** keeps `accounts` per account and adds `byDimension` (`account`, `costCenter`, `project`, `donorRestriction` (#90), debit, credit) when any row has a dimension or a donor restriction.
  - **The document reads and the CLI's `show`** give each line's dimensions, and posted ledger rows theirs.
- **Refusals.** The gate refuses with `APPROVAL_REQUIRED` (none), `APPROVAL_PENDING`, `APPROVAL_REJECTED`, `APPROVAL_STALE` or `APPROVAL_INVALID` (bad signature). The message names the approval and the reason. No ledger row is written. It is `APPROVAL_REJECTED` also when it was approved but a rejection counts instead (`details.approved`, `details.overruledBy`; see [The last decision counts](#the-last-decision-counts-issue-383)).
- **Decisions are final.**
  - Repeating the same decision returns the original and changes nothing; a different decision is `CONFLICT`.
  - **That refusal carries data** (#70, agent r197), for a page whose other tab or screen still showed it waiting. It is still 409 `CONFLICT`, refused as before, and nothing changes. `details`:
    - `reason: ALREADY_DECIDED`, `approval` (its id) and `decision` (`approved` or `rejected`; `status` too, as before);
    - `decidedBy: { name, approverKind, approverId }`, as the approvals list shows the decider: `name` is the `approverId` the list labels (a named approver's is its sign-in's full name; a Delegate's as the list labels it). The owner key's Human decision is named by the owner's recorded name when it was decided under it; otherwise, as before the name was recorded, `the owner`, never what the client sent (agent r198). Never a key, a token or the sign-in's id;
    - `decidedAt` (the ISO instant), and `decidedOn`: its wall clock in the company's zone (`YYYY-MM-DDTHH:mm:ss`), with `timeZone` beside it (#84);
    - `sameSignIn`: the sign-in that decided it is the caller's own (the owner key, or the same named approver).
  - The message stays in its old words for older clients. "Ask the agent to request a new approval…" is left out when `sameSignIn` is true.
  - A content that was rejected on its own cannot be re-requested on its own unchanged; the agent must change the draft.
  - The approver surface refuses to approve an approval whose document has changed since the request (`APPROVAL_STALE`).
  - **Pricing that changed since the request** (#86, lead r165). A sales invoice's content can stay the same while posting would still refuse it: a pricing rule, coupon or loyalty program it uses was changed, switched off or used up (the same check as posting's, `pricingDrift`). `get_approval` and the UI's approval detail then give `pricingDrift` (why, in posting's words, e.g. `loyalty program Club is disabled` or `… is used up (5 of 5 uses)`) and `effectiveStatus: stale`, for a pending or an approved one; approving it is refused, `APPROVAL_STALE` naming why (`details.pricingDrift`). A batch says it per item (`get_batch_approval { checkCurrent: true }`, and its quick check for sales invoices that redeem points, use a coupon or a pricing rule): `notCurrent` with status `pricing changed` and `pricingDrift`, `staleBecause: pricing changed`; approving the batch is refused the same way. The lists don't check. Posting's own refusal is unchanged. Once the program is on again (or the draft updated with `update_draft_invoice`, which re-applies the rules, and approval requested again) it reads fresh. The discard rule is unchanged: it reads the content, not this.
  - **A till session posts at the prices its customers paid** (issue 325, `till/salePriced.ts`). A draft is updated when its rule changes; a till sale can't be, as its customer has paid and left. So the till writes an audit record with each sale that used a rule, a coupon or points (`TillSalePriced`: the terms it was priced with, and the sale's content hash), in the same transaction: both are saved, or neither (`SALE_NOT_RECORDED`). When a rule, coupon or program was changed, switched off or stopped covering the sale since, the session's batch no longer goes stale for it if that record proves the price: there is exactly one, it is of this session, the sale's content is still the one in it, its terms give the sale's price, and what is asked about differs now from what it says. `get_batch_approval { checkCurrent: true }`, the page and the answer of posting then give `pricesPaid`: what changed, from what to what, when, by which agent (as its call named itself, which proves nothing), and the sales. It holds when it is approved and when it is posted, and the coupon's use is counted.
    - **What still stops it, as before:** a coupon or program used up, too few points, something deleted, any change of the sale itself, and a single approval or any other batch. Without a record, or where the sale isn't what its record says, the item carries `noProof` (`noRecord`: sold before 0.4.59, or a record this version can't read; `saleChanged`). A record names the version that wrote it and the fields its hash covers, so a sale waiting over an update is compared in the shape it had. **Known limit:** the item's own price changed under a rule with amount limits, or a rule made coupon-only since, still stops the session. A rule made after the sale, and price rules switched off as a whole, change nothing that the sale used: it posts at the price paid, with its coupon, and `pricesPaid` doesn't name them. A program that is off when the session posts gives its sales no points, not even later, without a word (one that points were redeemed with is named in `pricesPaid`).
    - **Only a person approves a till session,** never a delegate, and the record isn't signed: it lets a person decide, it approves nothing. What was signed is compared as always. Only the till can write such a record, and nobody can change or delete one through Pacioli. Somebody who writes the sale, its payments and a matching record straight into the file before the batch is asked for isn't caught by this, nor by anything else before the request.
    - **`changedWhileOpen`** names each rule that was made or changed after the till opened and before a sale that used it, with what it was before, which agent called for it, and how much less the customers paid, before tax (`lessPaid`, below zero: more). Nothing is refused for it; the person is told, above the decision.
  - **A till session whose coupon has too few uses left** (issue 327). Nothing is new in what makes it stale; the words are. Asking again doesn't help there, the coupon's limit does. While the batch waits, `get_batch_approval { checkCurrent: true }` and its page give `couponsShort`: each such coupon's `limit`, `used`, `sales` (this batch's, not posted), `elsewhere` (sales waiting in other till sessions), `raiseTo` (the limit with which all of them post) and a `message` for the agent, who raises the limit only when the owner asks for it. The page doesn't offer Approve meanwhile; approving is refused (`APPROVAL_STALE`, `details.couponsShort`), and so is posting an approved one when the use went elsewhere since. With the limit raised the same batch is approved, or posted again by a person from its page (`submit_batch` refuses a till session's batch); if it was rejected, it is asked for again on the session's page.
  - **A draft on the other side's tax template** (core2 r183, r179's follow-up; Product/UX words-core2-r183; issue 261: Singapore too, a company's own templates by the account they post to, and a purchase order's sign-off). Saving refuses it since r179, but a draft saved before could still be asked for and approved, and only its submit was refused. Now `request_approval` and `request_batch_approval` refuse it (`BUSINESS_RULE_VIOLATION`, `details.coreCode` `VAT_TEMPLATE_WRONG_SIDE`, `line`): r179's sentence, then "Update the draft's line 2 to VAT-10-OUT, then ask again." Approving a request made before is refused too (`details.reason` `VAT_TEMPLATE_WRONG_SIDE`), in the owner's words: r179's sentence, then "Reject it, and your agent drafts it again with VAT-10-OUT." While a pending or approved one is so, the approval carries `vatWrongSide` `{ line, tax, takes, sentence, ownerSentence }`, so the page can withhold Approve and say `ownerSentence`. Issue 261 adds `kind` (`pack`, `code`, `ownVat`, `ownGst`, `order`), `side`, `item`, `account`, `fits` (when `takes` is null: the templates to choose from), `customerReturn` and, for a till's sale, `till`. A till's sale can't be updated: it is discarded on the session's page and rung up again. **When its session's batch is approved already**, that discard is allowed only after a posting under this approval was refused at this sale for its tax, to the owner or their agent and never to a cashier; the approval lapses for the whole batch, recorded in its history (its status, approver and signature stay as they were), and what is left is asked for and approved again. It is the rule for a held return (#179), with the same checks.
  - **An opening entry beside another one** (#116, task vn12). While an unposted Opening Entry is under review and another one is live, or its stock was also received item by item, the approval carries `openingBeside` and a batch `openingsBeside`: the other entries, each account and party in both with both amounts (debit positive), and stock that may be counted twice. Read when it is shown, whichever entry came first. Display only: it isn't hashed, signed or refused, and Approve stays.
  - **A Vietnamese profit remittance** (#111 P5, core2 r185; Product/UX PU3 and words-core2-r185; the lead's policy 12-12). A journal entry with `profitRemittanceYear` set remits that year's profit (Dr 4211/4212); its date is the remittance's. **Not paid yet** (dated after the company's today): `request_approval`, `request_batch_approval` and the core's submit refuse it unless the year is closed, its CIT finalization and audited financial statements are recorded as filed on or before the date (the owner's `annualFiling` setting, below), retained earnings (421x) stay at 0 or above, and `remittanceNoticeDate` is at least 7 working days (Monday to Friday; public holidays not skipped) before it. One sentence per failed condition, each with its way out ("Pay on … or later"); `details.coreCode` the first `REMITTANCE_*`, `details.reasons` all. **Paid already** (on or before today): it posts, because the books record what was paid; the approval carries `remittancePaidEarly` `{ paidOn, reasons, conditions, sentence }`, a compliance warning for the accountant (H-111-7), and Approve stays. Always refused: a year that hadn't ended by the date, or an entry taking nothing from 4211/4212 (`REMITTANCE_YEAR_INVALID`, `REMITTANCE_NOT_FROM_RETAINED`). A second remittance for the same year: `remittanceNote`, a warning (Circular 186's once a year). The filings: `POST /api/approvals/settings` `annualFiling { year, filing: citFinalization | auditedStatements, filedOn }`, the owner's only, recorded as an approver action; a later one corrects; settings (GET and POST, r185b) show `annualFilings` by year, and `get_cit_return` the year's `filings`.
- **Cancelling is approved separately** (Spike 03).
  - Cancelling a posted document writes reversing ledger entries, so it needs its own approval: `request_approval { …, action: "cancel" }`, then the approver decides, then `cancel_document`.
  - A cancel approval is bound to `{ action: "cancel", document: <posting content of the posted document> }`. The action is inside the hashed content, so a submit approval can never authorise a cancel, nor a cancel approval a posting. The decision signature covers the hash, so it binds the action as well. Flipping the `action` column of a row makes the approval match nothing.
  - `yarn approvals show` prints "ACTION: CANCEL" for these.
  - Approvals written before Spike 03 have no action and are submit approvals.
- **After posting.** `submit_document` / `cancel_document` record the posting on the approval (`consumedAt`, `consumedBy`, `consumedByKey`). The core's `LedgerPosting` checks that the content it posts still has the hash the gate allowed (`POSTING_CONTENT_CHANGED` otherwise).
- **Retries.** A call refused by the gate is already attached to its document (the gate runs inside `submit()`). Retrying that key later only resumes a posting whose approval is unconsumed or was consumed by the same key, so a retried refusal never reports a posting that another call made.
- **Audit.** `list_approvals` and `get_approval` (agent, read-only), `GET /api/approvals` (approver), and `yarn approvals list|show` show who requested what and why, who decided (`approverKind` `human` or `delegate`) and why, and whether the approval was posted.

- **Not a submit: the return-entry repair patch** (Spike 03 WP1.2, lead decision 5). `backend/patches/repairReturnPostings.ts` rewrites the ledger entries of returns posted with the old sign convention when a company file is opened. It is the Human-approved migration, with its own backup (it refuses to run without one), audit record (`AuditRecord`, source `repairReturnPostings`, one record per changed row) and balance checks that roll it back on failure. It does not pass the posting gate and creates no approval.
- **Not a posting: bank import and reconciliation** (Spike 03 WP2.4). `import_bank_statement` and `reconcile_bank_line` write bank statement records and no ledger rows, so they need no approval. They are agent writes with `agentId` and `reason` (reconcile stores them on the line). `create_draft_from_bank_line` makes a draft, which posts only through the gate like any other. **Reconciliation does not touch approved content** (lead decision 1): reconciling and unreconciling write only the bank line (and, for an undo, an `AuditRecord`), never the Payment or JournalEntry, so a reconciled payment still equals its approval snapshot, `clearanceDate` included. The core refuses to cancel a document a reconciled line clears (`BANK_DOCUMENT_RECONCILED`); unreconcile the line first.
- **Not a posting: addresses and contacts** (#10). `set_party_contact` and `set_company_contact` write a Party, Print Settings and Address records: no ledger row, and nothing in the posting content an approval signs. They are agent writes with `agentId` and `reason`, each with an `AuditRecord` (`ContactChanged`) before and after. Invoices show the current contact, not a copy. See [README.md](README.md#addresses-and-contacts-10).
- **Not a posting: tax templates** (#8). `create_tax_template` and `update_tax_template` write a `Tax` record and its rows: no ledger row. The invoices that use a template post only through approval, as always. A template a document line names is frozen, so an approved draft and a posted invoice keep the tax they were approved and posted with. Each change has `agentId`, `reason` and an `AuditRecord` (`TaxTemplateAdded`, `TaxTemplateChanged`). See [README.md](README.md#tax-templates-8).
- **Linked records** (issue 231). A journal entry's `links` (the records it adjusts, accrues, reverses or reclassifies) change no ledger row, but they are evidence the approver reads, so they are signed with it, only when set: a link changed after the request makes the approval stale, and a posted entry's links don't change (`JOURNAL_LINKS_POSTED`), as with source files. See [README.md](README.md#linked-records-231).
- **Source files** (#36). `attach_source` and `detach_source` change no ledger row; they work on drafts only. The files are rows of the document's `sourceFiles` table, which core-dev-2 adds and signs in content shape 4 (agent-dev reviewing); `sourceFilesFor` lists them with their SHA-256, so a source changed after the request makes the approval stale. See [README.md](README.md#source-files-36).
- **Not a posting: the chart of accounts and number series** (#7, #9). `create_account`, `rename_account`, `set_account_disabled`, `change_account_type`, `delete_account` and `set_number_series` write no ledger row and change no posted or approved document, so they need no approval. They are agent writes with `agentId` and `reason`, and each leaves an `AuditRecord` with before and after. What would change the books is refused instead of approved: an account with ledger entries cannot be deleted or change type; an account anything names cannot be renamed (its name is the key the ledger and approved content use); a series cannot hand out a number again, and document names never change. See [README.md](README.md#chart-of-accounts-7).

- **Not a posting: issuing e-invoices** (#114, round 1; not switched on for any company yet). A Vietnamese company with `einvoiceFrom` set has its posted sales invoices issued through its e-invoice provider. That follows the posting: a server sweep finds posted invoices, so only what an approval let post is ever sent. No posting path calls it, and the gate is unchanged. A refused or unknown issue leaves the invoice posted and not issued; only the owner retries it. See [README.md](README.md#e-invoices-114-round-1).

- **Content shape 6: the e-invoice block** (#114 round 2; core-dev r96 built it in the content, agent-dev r183 built what approvers and agents see; contract `team/core-dev/contract-r96-114-einvoice-block.md`).
  - **Which invoices carry it.** A sales invoice that Pacioli would issue an e-invoice for carries `einvoice` in its content: `kind`, `template`, `series`, `seller` (`name`, `taxId`, `email`), `buyer` (`taxId`, `email`), and `units` (one per line, in `items` order, `null` for a line with no stock unit). That means a Vietnamese company with a provider and `einvoiceFrom`, the invoice dated from then, not a credit note, not a till sale, and with no series or number of its own. Its approval signs what the e-invoice will print.
  - **Every other approval is byte-identical.** Any other invoice and any other company has no `einvoice` key, so its content, hash, view, overview and posting are as before. This is pinned against master 41916a46 for a US company (`testEInvoiceGolden.spec.ts`) and a Vietnamese one with e-invoicing off (`testEInvoiceApprovals.spec.ts`).
  - **The symbol and its year** (core r113, the lead's decision on #114). Settings keep the series without its year (CTAA). The block also signs `symbol`, the template then the series with the year of the invoice's own date (1C27TAA for an invoice dated 2027-01-05; `einvoiceSymbolFor` in models/einvoice/symbol.ts), and its `series` is that dated series (C27TAA). A credit note's block uses its own date. A block signed before r113 has no `symbol`. Such an approval of a draft not yet posted reads stale once, and its path is `einvoice.symbolUnsigned`, whose words say why: "approved before e-invoice symbols were signed: Pacioli now signs each invoice's symbol, the template, then the series with the invoice's year, so approve it again". An old block is never treated as equal. A posted invoice's stored block keeps its shape and hash. `symbol` moves with `series` or `template`, so both are named.
  - **When the block moves, the approval is stale.** The approval reads its document projected for posting, which reads the block's master data again. So if the buyer's tax id or email, the company's name, tax id or email, the template, the series, a unit, or e-invoicing itself changes after the request, the content differs, even without a save of the draft. The approval is `APPROVAL_STALE` at the decision and at posting. The words name what moved, e.g. "What its e-invoice prints moved: einvoice.buyer.taxId (the buyer's tax id)", and `details.einvoiceMoved` lists the paths. A new request signs the new values. An approval made while e-invoicing was off, of an invoice that now qualifies, goes stale once in the same way.
  - **The view.** `get_approval`, the approval page and the lists answer `einvoice: { signed, moved, status }`, for an e-invoicing invoice only:
    - `signed` is the block as signed;
    - `moved` is the paths that differ now (the approval then reads `stale`);
    - `status` is the e-invoice's latest record (`record`, `status`, `series`, `number`), or null. It is unsigned and never hashed.

    The overview counts them: `einvoice: { documents }`, only when one does.
  - **The cancel.** A sales invoice whose e-invoice is issued (`issued`, `awaiting-code`) or may be (`queued`, `sending`, `unknown`) is refused at `request_approval { action: "cancel" }`, before anyone approves a cancel that can't happen. The refusal is `BUSINESS_RULE_VIOLATION` with `details.reason` `EINVOICE_ISSUED` or `EINVOICE_PENDING` and `details.einvoice`. The core's cancel refuses it on every path too. An e-invoice the provider refused issued nothing, so its invoice is cancelled as before.
  - **A credit note's adjusting e-invoice** (#114 round 6a; core r99 built the block and the posting refusal, agent-dev r188 what approvers and agents see; contract `team/tools-dev/contract-114-6a.md`).
    - **The block.** A sales credit note against an invoice whose e-invoice Pacioli issued carries `einvoice` with `kind: "adjusting"` and one more key, last: `original`, the e-invoice it adjusts (`invoice`, `template`, `series`, `number`, `date`, `authorityCode`). Its `template`, `series`, `seller`, `buyer` and `units` are the credit note's own, as for an original. Every other credit note has no block.
    - **The line.** `get_approval`, the approval page and the lists add `einvoice.adjusts`, one line from `original` and the credit note's signed total: "Adjusts e-invoice 1C26TAA 0000123 of 2026-05-04 (SINV-1001); decrease 3,300,000 VND". The amount is printed without its sign, since "decrease" says which way. A null `authorityCode` adds "(the tax authority's code isn't back yet)". The overview lists the batch's lines: `einvoice: { documents, adjusts }`.
    - **When `original` moves, the approval is stale,** as for the rest of the block. The words name each path: `einvoice.original.series`, `.number`, `.authorityCode`, `.template`, `.date` and `.invoice`, and `einvoice.kind` when an original's block turned into an adjusting one.
    - **Refused at the request.** A credit note whose original's e-invoice isn't issued yet (no record yet, `queued`, `sending`, `unknown`, `awaiting-code`) or was refused can't post: the core refuses it on every path. So `request_approval` refuses it before anyone signs: `BUSINESS_RULE_VIOLATION`, `details.field` `returnAgainst`, `details.reason` `EINVOICE_PENDING` or `EINVOICE_ORIGINAL_NOT_ISSUED`, `details.invoice` the original, and `details.einvoice` its record, null while it has none. `request_batch_approval` refuses each such credit note in `details.issues` on `documents[i].name`, with the same `coreCode`, `invoice` and `einvoice`.
    - **A draft saved while the original was pending** stores no block. The request reads the draft projected for posting, which runs the block's formula again, so once the original is issued the request signs the adjusting block without a save, and the posting signs the same content.

## Batch approval (Spike 04)

Importing a year of journal entries one approval at a time would mean thousands of decisions. A batch lets one decision cover many drafts without weakening what each posting needs.

```
request_batch_approval { documents: [{schemaName, name}, …] }
        ──► AgentApprovalBatch APB-n: pending, itemCount, batchHash
            AgentApprovalBatchItem APB-n-00001…: per draft, its contentHash
            (as submit() would write it) and snapshot, in the requested order
                                     ◄── GET /api/approvals/APB-n          summary + batch hash
                                         (yarn approvals show APB-n [--items])
                                     ◄── POST /api/approvals/APB-n/decide  approve | reject the whole batch
            approved|rejected, HMAC signature over id, batchHash, itemCount
            and the decision fields
submit_batch { batchId } ──► for each unposted item, in order: doc.submit();
            the gate allows it through that item, then marks the item consumed
```

- **What the approver sees.**
  - Document counts by type, the date range, and debit and credit per account with totals.
  - It is computed from the item snapshots alone (`summarizeBatch`), so anyone holding the snapshots gets the same figures.
  - **Every item stores what it posts** (#21, lead r11 item 7). At the request, each document's posting preview is taken: its `getPosting()` lines per account and party, debit and credit apart, at the company currency's minor unit (`postingOf`). The batch hash signs them (`v: 2`), and the summary reads them, so it is exact for every document type (discounts, loyalty, write-offs, payment taxes, foreign lines, stock) and `partial` is empty.
    - **In posting order.** Earlier drafts of the batch count as posted when a later one is previewed: a foreign account's book rate (Spike 08 r2), and stock (a second shipment of an item takes what the first left; a till's tenth sale of an item). Each draft is projected over every earlier one, so a request of n documents costs O(n²): fine for tills and agent batches; a very large stock import is better split into several batches.
    - **At posting**, a document posts through its batch item only if it posts exactly that preview now. Otherwise it is refused, `APPROVAL_STALE`, naming the first account that differs, approved and now. That happens when something it depends on changed after the request: a stock entry posted before it (a back-dated receipt), or master data outside the content (the write-off account, a loyalty program's conversion). Request the batch again: a new request takes fresh previews.
    - **Batches requested before** (`v: 1`, no previews) verify, are decided and post as before, without the preview check, and their summary is the earlier one: journal entries exact; invoices and payments exact unless they carry discounts, write-offs, payment taxes or a foreign currency, which are listed under `partial`.
  - Before a decision, the approver surface also checks that every draft still has the requested content (`notCurrent`).
    - **The detail** (`GET /api/approvals/APB-…`) re-applies each pending draft's formulas and compares content hashes.
    - **The list** (`GET /api/approvals?kind=batch`) gives each pending batch the same `notCurrent` and `effectiveStatus: "stale"`, more cheaply. Each item stores a hash of its draft's saved rows at request (`sourceHash`). A draft whose rows still hash the same is taken as current; only the others are re-applied, as in the detail. So a flag in the list is the detail's flag.
    - A draft with lines on a foreign-currency account is always re-applied in the list, never taken as current from its rows (Spike 08 r3): its content depends on the ledger (the account's book rate), so it can go stale while its rows stay the same.
    - The list can miss one case: a draft left untouched while master data it uses changed (a Tax template edited). The detail, the decision and posting still refuse it.
    - Batches requested before `sourceHash` existed are checked in full.
    - An edit to an invoice draft writes new child rows, so once it is edited its rows never hash as at the request again, even after the edit is undone. The list then re-checks that draft in full each time: still correct, just not cheap.
  - `--items` lists every document and its hash, so the approver can open any one of them.
  - A batch holding settlements (journal lines `against` an invoice, JOURNAL_RECIPES.md §9) also gives `settles`: each entry, the invoice it settles, the party and the amount. `yarn approvals show` prints them.
- **The batch hash** is sha256 over the ordered list of `{ schemaName, name, contentHash }`. Each item's snapshot must hash to its `contentHash`.
- **Each draft's content is what it will post in the batch's order** (Spike 08 r2). Some content depends on what posted before it. A journal entry that takes foreign currency out of an account posts that part at the account's book rate: the moving average of the account's live rows up to the entry's date (`models/baseModels/JournalEntry/foreignCurrency.ts`), with the difference from the given rate on a generated 515 / 635 line. So an outflow's content changes when an earlier entry on the same account posts. `request_batch_approval` therefore computes the items in the requested order, counting the foreign-account rows of the drafts before each one in the same batch as posted (`withPendingForeignRows`). The approval check before a decision and `get_batch_approval`'s `checkCurrent` do the same, from the earlier items' approved snapshots. `submit_batch` posts in that order, so when it reaches each item, the entries before it have posted and its content is exactly what was approved: a month's statement, outflows and inflows on the same day, is approved once and posts once.
  - **What an invoice still owes is counted the same way** (`agent-tools/settledSince.ts`). A payment, or a journal line `against` an invoice, that takes more than the invoice owes once the batch's earlier documents have posted is refused at the request (`details.issues`) and at the decision (`BUSINESS_RULE_VIOLATION`, `details.reason: SETTLED_SINCE`, `details.invoice`, `details.owes`); so is one against a cancelled invoice. The same holds for one approval. It asks posting's own checks. A refused decision leaves the approval pending: reject it, then discard the draft or draft it again for what is owed. Left to posting: a payment of an invoice that is still a draft outside the batch, a part payment while partial payments are off, and a till session's documents.
  - **A credit or debit note is counted the same way** (issue 317): a refund of more than is left to refund, or a tie of a refund that is tied already or cancelled, is refused at the request and at the decision with the same `SETTLED_SINCE` (`details.isReturn`, `details.refund`).
  - **Another refund that could be this one is told, not refused** (`refundChecks`, `agent-tools/refunds.ts`): the page says it above the decision. It is read when the page opens. A refund to the same party that posts between opening the page and pressing Approve isn't seen, unless it names the same note: then the decision is refused as above.
  - **A change outside the batch still makes it stale.** Another entry posted on the account, or an edit to a draft, changes the content the batch's later entries would post, and the gate refuses them (`APPROVAL_STALE`). An outflow posted outside at the book rate leaves the average as it was; it changes nothing the batch covers, so the batch stays current.
  - Single approvals are each computed against the ledger as it is. Two foreign entries on the same account approved one at a time still need the second requested after the first posts, or both put in one batch.
- **Deciding.**
  - Only the approver surface decides, with the approver token, exactly as for single approvals. The agent token is refused (403), and the agent tools have no decide tool.
  - Approving is refused when the stored items do not make up the batch (missing items, a changed hash, a bad snapshot: `APPROVAL_INVALID`).
  - It is also refused when any draft changed since the request (`APPROVAL_STALE`, listing them).
  - Decisions are final, as for single approvals: a different decision is 409 `CONFLICT` with the same `details` (`reason: ALREADY_DECIDED`, … `approval` is the batch's id; #70).
- **What the gate allows.** For a submit with no approved, current single approval, the gate looks up the document's batch items. It allows the posting only through an item that:
  - has the content hash being written;
  - has not been consumed;
  - belongs to an `approved` batch whose signature verifies;
  - belongs to a batch whose items still hash to its batch hash, with item snapshots that verify.

  The decision's reference is the item id (`APB-0001-00001`). `submit_batch` and `submit_document` mark that item consumed after the core has posted.
- **Refusals name the batch:**
  - `APPROVAL_PENDING`: the batch is not decided yet.
  - `APPROVAL_STALE`: the draft changed after it was put in the batch.
  - `APPROVAL_INVALID`: an "approved" batch without a valid signature, or with an item added or changed after the decision.
- **`submit_batch`:**
  - Posts in the requested order.
  - Skips documents already posted from the batch, so calling it again continues.
  - Stops at the first refusal (`stoppedAt`); everything before it stays posted.
  - `limit` posts a large batch in parts.
  - A draft edited after approval is refused on its own; the rest of the batch is unaffected.
- **The summary balances, or says so.** It sums every line each document posts, the core's generated exchange-difference lines (515 / 635) included, and gives `balanced` (total debit = total credit; `null` when the batch holds a stock document, see below) and `unbalanced`: each journal entry whose content does not balance, with its debit, credit and the cause when known. `yarn approvals show` prints a warning for both. A journal entry that would not post balanced is refused at request (`request_batch_approval`, `request_approval`), so a new batch never holds one. A batch or approval stored before that check is shown with the warning (`imbalance` on a single approval); it cannot be posted, so reject it and request again.
- **A payment's rows a unit apart by rounding** (#263). A payment with a write-off on an invoice that owes a fraction of the currency's smallest unit posts exact rows that balance, but its signed rows are rounded one by one and can be a unit apart. `roundedApart` { difference } (an approval's, or a batch's beside `summary`) is there only when the server has proved it: the payment's exact rows balance, and rounded they are the signed rows. In a batch, each document apart is judged by itself, and they must be the whole difference. `summary.balanced` stays `false`; nothing signed or checked reads it. Without it, a batch that doesn't balance is one to explain first.
- **Stock documents are not itemised** (#18). A Shipment's, PurchaseReceipt's or StockMovement's snapshot names items, quantities and locations, not accounts: what it posts (stock in hand, stock received but not billed, cost of goods sold) is worked out by the core at posting. The summary gives it no account lines. It lists the document in `partial`, with that reason, and sets `balanced` to `null`: with part of the batch not itemised, the summary neither claims nor denies that the batch balances. Each document's own approval still signs its full content.
- **Scope.** Batches approve posting (`submit`) only. Cancelling stays one approval per document.
- **Audit.** `get_batch_approval` / `list_batch_approvals` (agent) and `GET /api/approvals?kind=batch` / `yarn approvals list` / the approval UI (approver) show the request, the summary, the decision and how many documents are posted. Each item records who posted it, when, and with which idempotency key.

## The inbox: what each request is about (#70)

**`overview`.** Every approval and batch carries it, in the lists and the details. It is read from the signed snapshots, so it shows what the approver approves, not the live drafts. It is a read shape only: not in any content hash, `batchHash` or signature.

| Field | What |
|---|---|
| `kind` | `invoice` (sales), `bill` (purchase), `payment`, `journal`, `stock`, `cancel`, `orderConfirm` (#53 sign-off), `document`; a batch is `batch`, or `tillSession` for a till session's |
| `documents`, `postedCount` | how many documents it covers, how many have posted |
| `byType` | per type, payment direction (`paymentType`) and currency: `count`, `total`, `currency`; credit notes apart (`isReturn`) |
| `total` | `{ amount, currency }`, or null. See below. |
| `payment` | only for payments with a write-off, here and on their `byType` row and each document: `{ paymentType, moved, writtenOff, settled }`. `total` is the debt settled. Say `moved`, never `total`, as what was received or paid. |
| `parties` | `{ first, more }`, in posting order ("X and 4 more"); a journal entry's from its rows |
| `dateRange` | `{ from, to }` of the documents' dates |

**`total`:**
- **The documents' total when they share one type, one payment direction and one currency.** Credit notes net in, as negative totals.
- **Each document's total is:**
  - an invoice's or a stock transfer's grand total;
  - a payment's amount;
  - a journal entry's total debit;
  - a stock movement's amount;
  - an order's grand total.
- **A till session's total is its net takings** (sales less returns), never its invoices plus their payments.
- **Null otherwise.** The page shows `byType` instead.

**`GET /api/approvals?kind=all`:** singles and batches in one list, by `requestedAt`. Each row is as the old lists give it, plus `kind: "single" | "batch"`.

| Query | |
|---|---|
| `waiting=1` | pending, and for a batch not superseded |
| `waiting=0` | everything that doesn't wait: approved, rejected and superseded (task 70, the Decided tab) |
| `decided=1` | approved or rejected (not with `waiting`) |
| `status` | the word the row's badge shows: `approved` (still to post), `posted`, `partly-posted`, `unused`, `stale`, `unverifiable`, `asked-again` (a newer request for the same document took over), `lapsed`, `superseded`, `rejected` or `invalid`. It is the effective status when that differs from the stored one, else the stored one (task 70 v2) |
| `action` | `submit`, `cancel` or `confirm`, filtered before paging (task 70) |
| `order` | `asc` or `desc` (default) |
| `limit`, `offset` | the page (default 50, at most 500; `limit=0` gives the counts only) |
| `selfApproved` | as on the other lists |
| `search` | task ls1 (#148): up to 200 characters; every word in the request's id (`APR-…`, `APB-…`) or in a document's number or party, as signed (the snapshots, never the live document; a journal entry’s rows’ parties; a cancel’s or confirm’s wrapped document; each item of a batch). Capitals and accents are ignored, Vietnamese included (`nguyen` finds `Nguyễn`, `dong` finds `Đông`). Applied with the filters above and before `status` and paging; a blank search is no search |

**A search only drops rows.** The owner, a named approver and a viewer list the same requests, and a search keeps those its words match: nobody finds what they couldn't already list. `waitingCount` ignores it, and `limit=0` with a search is not the counts-only answer below.

**The shapes are declared in `agent-tools/viewTypes.ts`** (#77): `ApprovalView`, `BatchView`, `Overview`, `InboxAnswer` and the other answers. It is a types-only module with no runtime import, so the UI can import it. The describers and routes are typed by it, so a change of shape fails the typecheck.

The answer is `{ count, total, waitingCount, offset, limit, requests }`. `total` counts before paging. `waitingCount` counts what waits, whatever the filter (`selfApproved` too). Only the page's rows are described, and with `status` every row the other filters keep, because the badge's word needs it.

**The navigation's count** (task 70): `?kind=all&waiting=1&limit=0` reads only the names of the pending approvals and batches (two reads); no request is loaded or described. The UI client's `api.waitingCount()` asks it.

**The review, per document (#70 B, S2-2 and S2-5):**
- **A batch's items** (`?items=1`) give each document's `isReturn`, `date`, `party`, `total` and `currency`, from its signed snapshot. The lines stay behind `?snapshots=1`.
- **A payment** (a single approval's detail, and each payment item of a batch) gives `settles`: per invoice it pays, `schemaName`, `name`, `party`, `date`, `grandTotal`, `currency`, `status`, `paymentPosted`, `outstandingNow`, `thisPayment`, `outstandingAfter` and `overpayment`.
  - These are read live, so they are figures at the time of reading.
  - `outstandingNow` is null while the invoice is a draft.
  - `paymentPosted` says whether this payment has posted (and isn't cancelled), read from the payment itself.
  - **Not posted:** `outstandingAfter` = `outstandingNow` − `thisPayment`, never below 0. What it pays beyond what's owed now is `overpayment` (else null).
  - **Posted:** the invoice's outstanding already counts it, so `outstandingAfter` = `outstandingNow`; it isn't taken off twice. `overpayment` is null.
  - A payment never settles a foreign invoice (#5 settles those by journal entry), so all of it is in the company currency.
  - **A credit or debit note's row** (issue 317) has `isReturn: true`, and its figures are magnitudes: what is still to pay or get back. `refundedBefore` lists what refunded it already, each `{ schemaName, name, date, amount, tiedBy }`. A journal entry against a note gives these rows too, with `ties: true` when it only ties a refund.
- **A refund, or a tie of one, that hasn't posted** (issue 317) gives `refundChecks`: the other refunds to the same party that could be this one (`others`, each with its `state` and, tied in part, what is `left`), what the account owes back (`owed`) beside what the party's notes say (`notesOwe`; `strong` when it is less), the notes a payment on account may refund (`notes`), and for a tie the refund it names (`tie`). `toCheck`: the page says it above the decision too. Read live, never signed, never a refusal.
- **A cancel** gives `cancels` (the document as signed: its date, party, total, currency) and `replacement`.
  - **`replacement`** is the document the agent names as standing instead (`request_approval`'s `replacement`), read live with its `status`; null when none was named.
  - **Checked when asked:** it must exist, be of the same type, be for the same party, not be the cancelled document, and not be cancelled. Otherwise `VALIDATION_ERROR` on `replacement`, and nothing is requested.
  - **Stored unsigned** in `AgentApproval.replacement`, as `requestReason` is. It is the agent's pointer: the approver approves the cancel of the named document only, and the page shows the replacement apart from it.
  - **Asking again** while the cancel is pending, with another replacement, changes it. Once decided, it stays as the approver saw it.
  - **Recorded at the decision** (lead r132): deciding a cancel writes an approver action, `decide_cancel` (`GET /api/approvals/actions`), in the same transaction. Its `detail` holds the approval, the document, the decision and the replacement as it stood then. The log keeps what the approver saw even if the row changes.

## A till session's batch (#21, rule B)

A till session (`models/inventory/Point of Sale/tillSessionCore.ts`) posts nothing during the day: its sales, payments, shipments, returns and refunds are drafts carrying the session id. At closing, after the count and the closing entry, **one batch** is requested from the approver surface (`requestTillSessionBatch`, `draftedBy` the cashier):

- **What it holds:** every draft of the session, in posting order (sales invoices, their shipments, payments received, returns, return shipments, refunds, the closing entry), and nothing else. A session document missing from it, another document in it, or a session document requested in any other batch is refused (`VALIDATION_ERROR`, `reason: TILL_SESSION_DOCUMENTS`).
- **Only through it** (lead r11 C1): a session document gets no single approval (`request_approval` refuses it, same reason), and the gate posts it only under its session's **current** batch: a single approval granted before (the draft joined the session after), or an older batch of the session, doesn't post it.
- **Split tender** (lead r12): a session sale's payments are judged together. With partial payments off, cash + card that together settle the invoice (at the minor unit, after the session's earlier payments in posting order) are each accepted: at request their sum is checked, and at posting a payment below the outstanding passes when its session's current batch holds the payments that complete the invoice. Paid short is refused at request, naming the sale, the shortfall and the setting; overpaid is refused too (change is given in cash, so the cash payment is net of change). Outside till batches nothing changes.
- **Payments checked at request** (verifier-2 r36): each session payment is checked against its invoice's outstanding as it will be when the payment posts (posting order), as the gate checks it then: rows above it, or below it with partial payments off and no write-off, are refused at request (`reason: TILL_PAYMENT_REFUSED`, naming the payment and the invoice), so a batch that would stop at posting is never approved. A draft return in the batch is applied first to the invoice it returns, as `Invoice._applyReturnToOriginal` will at posting (min of the return and the invoice's outstanding then, after the batch's earlier payments and returns), and only the rest is the return's outstanding, which its refund must settle (lead r12: its stored draft value, min of the return and what was paid, isn't what posting keeps). The save-time partial-payment rule (`Payment.beforeSync`) doesn't apply to a session payment, so a refund can be corrected after the count. Ordinary batches don't check payments at request (their previews are ledger lines, which don't depend on outstanding); the gate judges them at posting, after a return in the batch has been applied.
- **A stuck session can be finished:** while the session's batch hasn't fully posted (counted, rejected, or approved and stuck), the closing entry can be drafted again from the session's payments as they now are (the earlier draft replaced; one that has posted stays), and the batch requested again.
- **Requested again** (C2, C3): a new request of the session supersedes its earlier batch, if that one is still pending or approved but no longer postable (stale, partly posted). The earlier batch is marked `supersededBy` (an event on it; no decision is rewritten): deciding it is refused, the list shows it `superseded`, its unposted items don't post, and the session follows its current batch only. Drafts posted under an earlier batch stay posted; the new batch holds the rest, and its header names the earlier batches (`postedUnder`), so its till section, its cross-check and the tie cover the session as a whole.
- **What it signs:** the till header (session, till, cashier, the cash and over/short accounts, the closing entry, the times, and the opening and closing counts by denomination) with the decision, as `batch-3` (batch-2's fields plus the header). batch-1 and batch-2 signatures are unchanged.
- **Asked for again by someone else** (Refs #182): the new batch records both the person who closed the session (`draftedBy`) and the one asking (`alsoMadeBy`, in the signed till header), whatever is left to post. With `requireSecondApprover` on, neither can approve it: a third person can, or the one who closed asks again and the other approves. With it off, either can, recorded as `selfApproved`. A waiting batch that names other people isn't reused. `get_till_session` says it beforehand (`asksAgain`: who closed it). Batches made before this keep the people they recorded.
- **A cashier's session an approver counted or asked for** (issue 199): `draftedBy` stays `cashier:<id>`; `alsoMadeBy` is the approver who asked (or counted, when the cashier asks again), and `countedBy` the approver who counted, read from the session's empty `closedByLogin`. Both are in the signed till header, and neither person can be the second approver. A cashier's own closing has neither field.
- **Approved by one of its makers, then `requireSecondApprover` switched on** (issue 199): posting refuses the session's batch (`SECOND_APPROVER_REQUIRED`; the setting applies at posting too). Its view says `needsSecondApprover: true`, from posting's own check, and for that reason alone the session can be asked for again. The new batch has its makers by the rules above and needs a new decision.
- **A till session's replaced batch never posts** (issue 199): the posting gate reads only the session's current batch, and `postApprovedBatch` refuses one with `supersededBy` by name (`CONFLICT`, `reason: SUPERSEDED`), also when what stopped it is gone.
- **Who rejected it:** a till session's view has `rejectedBy`, also for its cashier. The decision's reason isn't in any answer a cashier gets.
- **The till section** of its summary is computed from the header and the items' snapshots and stored postings alone (`tillSectionOf`): sales and returns, discounts, taxes, loyalty redeemed, per method taken and refunded, the counts, expected cash (opening + cash taken − cash refunded), the difference, the over/short and the cash out. The section also gives the session's opening as measured (`expectedFrom`, `expectedAtOpen`, `openingDifference`; #73, lead r155), read from the session at each read rather than signed: it is recorded once, at opening, and only shown. At request, the closing entry's over/short must equal closing − expected cash, or the request is refused (`reason: TILL_OVER_SHORT_MISMATCH`).
- **Who decides:** a Human only (a Delegate is refused, `FORBIDDEN`, `reason: TILL_HUMAN_ONLY`); self-approval and **Require a second approver** as for any UI batch (#11). It is posted from the approver surface; an agent's `submit_batch` can't post it (the approver origin).
- **After posting**, `tillSessionTie` compares the ledger with the approved section: sales, returns, each method's account, the till cash account's movement, the over/short, the cash out and each tax account, equal at the minor unit or each difference shown. The session's status follows its batch (closing requested, approved, rejected, posted).
- **An empty session** (lead r12): with no documents, the count equal to the expected float and no cash taken out, there is nothing to approve. `requestTillSessionBatch` closes it instead: status `closed`, no batch (the result is `{ batch: null, closed }`), nothing posted, an `AuditRecord` (`TillSessionClosed`) of who and when, and the tie equal; the till can open its next session. With a difference or a cash-out, the batch holds the closing entry alone, decided by a Human as usual.
- **The closing entry is held by name** (`TillSession.closingEntry`, a Data field; lead r12): the journal entry links the session (`tillSession`), and a Link both ways made fyo load each from the other until the heap ran out (it loads a document's links before caching it). A value that isn't the session's own journal entry is refused.

## Closing a period (Spike 08 r3, issue #35)

### The period lock

The books are closed up to and including a date, `lockDate` (`models/closing/periodLock.ts`).

- **What it refuses.** Nothing dated on or before it posts or is cancelled, whatever approvals exist: the core's posting gate refuses it with `PERIOD_LOCKED` before it asks the registered gate (`models/posting/gate.ts`). That covers `submit_document`, `cancel_document`, `submit_batch` (it stops at the first such item: `stoppedAt.code` `PERIOD_LOCKED`) and an in-process `doc.submit()`. `request_approval`, `request_batch_approval` and approving a single approval or a batch refuse it too (`PERIOD_LOCKED`, HTTP 409, with `details.lockDate` and the document's `date`), so nothing is approved that could never post. A batch approved before its period was locked is refused when it is posted.

**A disabled account** (core-task r9) is refused the same way, for posting only: a draft whose posting would write to an account that is disabled gets `ACCOUNT_DISABLED` (HTTP 409, `details.accounts`) from `request_approval`, `request_batch_approval`, approving, and the core's gate at posting (`submit_document`, `submit_batch`'s `stoppedAt.code`, an in-process submit), before it asks for an approval. Cancelling a posted document is not refused: the reversal undoes entries already on the account. **An account disabled after the approval** doesn't make the approval stale (its content and posting are as approved). `get_batch_approval { checkCurrent: true }` and the UI's batch detail (`GET /api/approvals/APB-n`, for a pending or approved batch) name it before Post (`postsToDisabled: [{ schemaName, name, accounts }]`); so do `get_approval` and the UI's approval detail (`GET /api/approvals/APR-n`) for a single pending or approved submit whose draft is current, in the same shape (lead r58; the lists don't check), the refusal at posting is recorded as a `submitRefused` event, and a discard then lapses the approval or batch. Enabling the account again lets it post under the same approval.

**Goods that went elsewhere since the request** (issue 215). Posting a stock draft can be refused because of what posted after it was asked for: goods to return to a supplier were sold, or a later outflow took the lots an earlier-dated one needs. The reads that show the request don't fail for that. `get_approval`, `get_batch_approval { checkCurrent: true }`, the approval and batch pages and the document's page give `cantPost: [{ schemaName, name, message }]`, with the core's words, for a pending or approved request. It is read each time, never stored, hashed or signed, so it goes once the draft can post again. It doesn't change the status: a draft whose cost can't be read, or that posts as signed but for this, stays `pending` or `approved`; one whose cost moved with the goods is `stale` (`changed`) as before and says this too, unless it was edited. Both of the core's checks are asked: valuation (`outflowRefusal`) and quantity (`quantityRefusal`, the document's own check at submit; in a batch, lines with serial numbers are left to the submit). In a batch only drafts are asked whose goods moved since the request by documents outside it (`movedSinceRequest`). The other documents of the batch read as before. The decision asks the core itself and is refused as before; it now asks posting's one valuation check, as the request has since #63 (`outflowRefusal`, `assertOutflowsPostable`: posting's own costing), so it refuses all of it: (a) under FIFO, goods a later-dated outflow took; (b) goods left worth less than nothing (issue 208), under both methods; (c) a linked purchase return's lot checks. (c) and some of (b) were refused at deciding before, as the cost couldn't be read; (a) and the rest of (b) only at posting. Nothing that could post is refused. Deciding answers `BUSINESS_RULE_VIOLATION` (HTTP 422, `details.reason` `CANT_POST`) in the page's words, and nothing is recorded; in a batch the whole batch isn't approved (`cantPostAtDecision`). The pages read it with `describeApproval`, and with `itemState` with `refused` for a batch (`orRefusal` in `postingPreview.ts`). The pages don't offer Approve while it is there. The discard rule is the same too: an approved draft is discarded only once a submit under it was refused.

**An invoice posting would refuse** (issue 254, `invoicePostable.ts`). Three of posting's own checks are asked before anyone decides: a discount in a company with no discount account (`DISCOUNT_ACCOUNT_MISSING`), a return of more than is still unreturned (`RETURN_PAST_INVOICE`), and an invoice whose receipt or shipment is cancelled or not posted (`INVOICE_SOURCE_GONE`). `request_approval`, `request_batch_approval` (each document named, none requested) and approving either answer `BUSINESS_RULE_VIOLATION` (HTTP 422, `details.coreCode`), in posting's words; rejecting always works. A request already waiting, or approved, says it in `cantPost`, with `code` and, for the first, `discount`, whether or not the draft also changed; the rows shown are the ones that were signed. With no discount account a draft has no posting to preview: `buildPosting` refuses it, so no preview puts the discount on the round-off account. In a batch, an invoice whose receipt or shipment is an earlier draft of it is let through, two returns that fit alone but not together are judged at posting only, and a till session's documents are asked for the discount account only (its sales post before its returns). An invoice already posted is never asked: it is paid and cancelled without the account (issue 249).

**An entry in another currency posting would refuse** (issue 354, `entryPostable.ts`). A line without `exchangeRate` that takes more than its account holds now, or a line dated before the account's latest entry, is in `cantPost` too, in posting's words and with its `code` (`EXCHANGE_RATE_REQUIRED`, `FOREIGN_LINE_BACKDATED`, …), for a pending or approved request whose draft is unchanged; in a batch each entry is read after its earlier drafts. Display only: asking, deciding, posting and the discard rule don't read it, they try the posting as before.

**Why a request no longer covers its draft** (issue 354, `staleCause.ts`). Where the signed content and the draft's content now prove it, `get_approval` and the approval's page give `staleCause`, a batch `staleCauses` `[{ schemaName, name, cause }]` (also an approved one, and a waiting one in the list), and `APPROVAL_STALE` says it in words and in `details.staleCause`, when posting and when approving (a batch's: in `details.notCurrent[].staleCause`):
- `ASKED_BEFORE_NUMBERS`: only the VAT invoice's series and number are new in the content, and the draft was last saved before the request: it was asked for before v0.4.49.
- `NUMBERS_NOT_COVERED`: the same, but the draft was saved since, so they may have been entered after the request.
- `ACCOUNT_RATE_MOVED`: a journal entry nobody saved since differs only in what its lines without `exchangeRate` come to: other entries, posted or cancelled since, moved the account's rate.

Without one of these the words stay as they were. It is read each time, never stored, hashed or signed. Whether an approval covers a draft is `contentMatches` alone. For the first and the third the badge reads "Out of date", not "Changed since request"; a batch's when that is so for each of its documents that no longer match. After an entry that can't be posted (`cantPost`), a later one that nobody touched still has `status` `changed` in `notCurrent`, because the check counts the refused one; `afterRefused: true` says so, and the pages don't call it changed: a batch with no other such document has the badge "Can't post". Approving is refused as before.

**An approval is kept only when it posts** (issue 259, `postingTrial.ts`). The checks named above say what to do; posting has more rules than they cover.
- **Approving tries the posting.** In one transaction the approval is recorded, the documents are posted in order by the code that posts them later, through the unchanged posting gate, and the postings are undone. If one is refused, the approval is undone too: `BUSINESS_RULE_VIOLATION` (HTTP 422) with posting's words, `details.reason` and, where posting has one, `details.coreCode`, `schemaName`, `name`, and `postingRefused` `{ message, place }` (`place` `{ at, of }` in a batch, from 1). `details.waitsFor` names the drafts it may be waiting for, as at asking; the words and the page say to post those first or to have both asked for in one batch. The request stays pending and can be rejected. The page fills posting's words into the reason for a rejection, and doesn't take that reason for an approval, so `get_approval` and `get_batch_approval` carry them. An error that is no refusal answers `EXECUTION_ERROR`, and nothing is approved either.
- **It takes as long as posting does,** and that grows faster than the batch, because the gate reads the whole batch again for each document: under a second for 60 documents, about 17 seconds for 1,200, about 2 minutes for 5,000 (measured on 8 cores). It hashes the rows again only when one of their values isn't the one last found whole (issue 303, `storedBatchProblem`). A client of these routes has to wait that long. If it gives up, the decision goes on: read the request again before doing anything else. That reading waits its turn behind the decision, so its `status` is final; the same decision sent again answers `replayed: true` and tries nothing. The page does so by itself. Above 1,000 documents `postingNotesSkipped.message` tells the agent that it takes minutes. The server answers nothing meanwhile, `/api/health` included, as while a batch posts. If the server stops in the middle, neither the approval nor a posting is left.
- **Asking for one document** submits a copy up to where the gate would be asked, and refuses with posting's reason (`BUSINESS_RULE_VIOLATION`; `details.reason` is posting's own code, else `POSTING_WOULD_REFUSE`). A draft that needs another one first is refused when asked for alone. The answer says the way out: post the other one first, or ask for both in one batch, in posting order. `details.waitsFor` `[{ schemaName, name }]` names the drafts it may be waiting for, as far as its own references say (a year-end's earlier entry isn't one).
- **Asking for a batch** does the same for each document, as a warning only: `postingMayRefuse`, read live and not signed; `get_batch_approval` gives it with `checkCurrent`. Above 500 documents they aren't tried one by one (`postingNotesSkipped`); approving tries them all. Trying 500 sales invoices takes about 6 seconds. A document whose trial fails with an error that is no refusal has a note with `code` `POSTING_NOT_TRIED`; the batch is there all the same.
- **A cancel is tried too** (issue 328), by the code `cancel_document` uses (`cancelChecked`).
  - **Asking** takes a copy as far as the gate. What the core refuses only after it is found at approving, so an accepted request doesn't promise that the cancel goes through.
  - **Approving** cancels the document through the unchanged gate with this very approval, and undoes it. If it is refused, so is the approval: `details.action` `cancel`, `details.reason` (the core's code, else `CANCEL_WOULD_REFUSE`), `postingRefused.message`, and `details.inTheWay` `[{ schemaName, name, status }]`, the documents to clear first: a `draft` is discarded, a `posted` one cancelled.
  - **The request then stays pending, and should.** Once the cause is put right, the same request can be approved. No refusal of a cancel tells anybody to reject it: waiting is shorter than asking again.
- **A rejected cancel may be asked for again** unchanged (issue 328, `rejectedCancels.ts`). Rejected drafts, sign-offs, batches and budgets may not, as before.
  - **How:** `request_approval { action: "cancel", rejected: "APR-…", reason }`. `rejected` names the newest rejection of this document's cancel, by its decision time and whoever asked. `reason` says what is different now, and can't be the text of an earlier rejected request. It makes a new request; the old one stays rejected.
  - **It waits:** after one rejection, not at all; after the second, 24 hours; after the third and every later one, 3 days. Counted per document, over all agents and whatever its content was, in the transaction that inserts the request.
  - **Refused** with `APPROVAL_REJECTED` and `details` `{ rejected, count, askAgainFrom, next }`: `next` is `name_rejection` when `rejected` isn't the newest one, `wait` before `askAgainFrom`. That time means "not before", never "ask then". The checks of the document come between the two, so one that can't be cancelled any more says that and not a time. `rejected` where nothing was rejected, or on another action, is `VALIDATION_ERROR` on `rejected`.
  - **The last decision counts.** An approved cancel that isn't later (its signed `decidedAt`) than a rejection of the same document's cancel cancels nothing, at the gate too. When the two times are equal, or one is missing or ahead of the clock, the rejection counts as the later decision, so nothing posts by mistake. A rejection written while the computer's clock was far ahead therefore holds up that document's cancel until that day, and nobody can shorten it.
  - **A Delegate can't overturn a person.** When a person rejected the cancel, or the record can't prove that it was a Delegate, only a person approves it: checked when it is decided and at the gate. The request then has `needsPerson: true`.
  - **What the approver sees:** `rejectedBefore` `{ count, askAgainFrom, last }` on the request, read live and not signed. `last` has the newest five: `{ id, at, by, byKind, reason, asked }`. The page says it above the decision, and the inbox marks the row. An approved cancel that cancels nothing has `overruled` `{ by, why }`, `why` being `REJECTED_LATER` or `NEEDS_PERSON`.
- **Not covered:** a purchase order's sign-off and a budget post nothing of their own here. What changes between approving and posting, or cancelling, can still be refused then.

### The last decision counts (issue 383)

A later no takes back every earlier yes for the same document and the same action, alone or in a batch, whatever its content was, and whichever way either was asked for. One rule, `overruledBy` in `agent-tools/lastDecision.ts`, read live: nothing is stored, and the records stay as signed.

- **What counts as a no:** a rejected request for the document, and a rejected batch that holds it, signed or not, by a person or a Delegate. Not one that was replaced or lapsed.
- **Where it is asked:** at the gate, at approving, when `submit_batch` starts, when an order's sign-off is read, and when an earlier approval is looked for ("already requested"). Never for what is posted: which approval posted a document doesn't change.
- **Asking again** makes a new request, with `overruled` `{ approval, by, words }`.
- **A Delegate after a person's no.** Either of these leaves a draft to a person, by itself and in a batch:
  - **It is the same:** its date, party, lines (item, account, quantity, rate, tax) and posting are what the person rejected. Without a limit in days. Where that can't be compared (a rejection not signed by today's key, or content in another shape), a person decides.
  - **The same type, party and total** as what a person rejected in the last seven days, whatever else changed. The total is the document's own, else the sum of what it debits; without one this doesn't apply. A journal entry has no party of its own, so its total decides.

  The request then has `needsPerson`; approving is refused with `details.reason` `DRAFT_NEEDS_PERSON`. For a cancel the rule is stricter: a person only, always. A draft can be corrected, and nothing about a cancel can be.
- **Another draft like the rejected one.** Its own rejections say nothing of a draft with another name, so the rejections of others are read too: for the seven days, whether the rejected one is still there or not; and one that is the same without a limit, once the rejected one is gone (discarded; a purchase order: cancelled).
  - It only keeps a Delegate from deciding: it takes back nothing that a person approved, whenever either was decided, and a person can approve the draft as any other. A Delegate's approval counts for nothing (`NEEDS_PERSON`), also when the no came after it.
  - `as` names the rejected draft, in `rejectedBefore`, `overruled`, `notPosted` and the refusal's `overruledBy`.
  - Two really equal sales, one of them rejected, also cost a person a look. After the seven days, while the rejected one is still there, a Delegate may approve the other: they are two documents then.
  - Not covered: another total or party; and a rejection whose stored content can't be read.
- **A draft that undoes a document whose cancel a person rejected** (issue 389, `agent-tools/undoesRejected.ts`). Only a person approves it, whenever a Delegate did, by itself and in a batch. What it undoes is read from what it names, never from its words:
  - `returnAgainst`: a credit or debit note, a return of goods (for a rejected cancel of that receipt or shipment).
  - A journal entry's `links`.
  - A journal entry that settles the document by a line, unless every line on the other side is on a bank or cash account. A bank fee or a rounding beside it: a person looks.
  - A payment of it with a `writeoff`, or one where not exactly one of its two accounts is a bank or cash account.
  - **A bank or cash account counts only if it was made before the rejection and not changed since:** an account can be given that type without an approval. The same for the account of a payment. An account with no time of making (an old company file) never counts, so a person looks at what is paid from it.
  - `undoes` names the document in `rejectedBefore.last[]` (without `changed`), `overruled`, `notPosted` and the refusal, and in the answer of the tool that drafts it.
  - **What ends it** is a person's later approval of that cancel; a Delegate can't give one. A request that waits ends nothing, and neither does an approval that could no longer cancel the document itself: its sign-in or passkey was revoked since, it lapsed, or the approval rules in force aren't met or can't be read.
  - **Not covered:** an entry that names nothing, whatever its remark says; paying the same money back after a rejected cancel of a payment; a return of the goods of an invoice whose cancel was rejected, as the invoice stays whole; two entries that each look ordinary (a receipt that names the invoice with no money behind it, then a cost against the bank); and an entry or a payment on a bank account that was made before the rejection and has no real money in it. The bank reconciliation shows these last two.
- **What the approver sees:** `rejectedBefore` as for a cancel, with `changed` for each rejection: `date`, `party`, `items` and `posting`, each `was` and `now`, compared from what was stored at the rejection and not from what the agent says. `{}`: none of these changed. `null`: it can't be told. A batch lists its documents that were rejected before, those that are unchanged first.
- **A batch of which something was taken back.** `submit_batch` looks before the first posting:
  - An invoice, a payment or a goods document is left out, with those that name it, and the others post. The answer has `notPosted` `[{ schemaName, name, why, by, as, on }]` (`why`: `overruled` or `waitsFor`) and `notPostedWords`; before that, `get_batch_approval` has `leftOut`, and with `includeItems` each such item has `wontPost`. Goods that depend on it without naming it are refused by posting's own check, and the batch stops there (`stoppedAt`).
  - With a journal entry left out, nothing of the batch posts: `APPROVAL_REJECTED`, `details.reason` `JOURNAL_ENTRY_TAKEN_BACK`. Entries can belong together with nothing that says so, such as a year-end close, or wages and the entry that pays them. Whether the others stand without it is for the Human to say; only then are they asked for in a new batch. `submit_document` refuses each of them too, and each can be discarded.
  - A no that comes while the batch posts: the gate refuses that document, and the batch stops there.
  - `get_batch_approval` says it beforehand: `overruled`, and `leftOut` `{ count, documents, nothingPosts }`.
- **The approval rules' sums** (`together`) still count a draft that was taken back, so nothing needs fewer approvers for it.
- **The clock.** Decisions are ordered by `decidedAt`, this computer's time. At equal times, or without one, the no counts. A no written while the clock stood before the time of the yes doesn't take it back.

- **Who changes it.** The approver surface only: `POST /api/approvals/period-lock` with the approver token, `{ lockDate, approverId, approverKind, reason }`. The agent tools cannot: there is no tool for it, and `update_accounting_settings` has no such field.
  - **Closing** (moving it forward, or the first lock) needs a reason.
  - **Reopening** (moving it back, or `lockDate: null`) is its own action. It must say so (`reopen: true`) and give a reason of at least 10 characters; otherwise `VALIDATION_ERROR` with `details.periodCode` `PERIOD_REOPEN_NOT_CONFIRMED` or `PERIOD_REOPEN_REASON_REQUIRED`. `reopen` on a forward move is refused.
  - Setting the date it already has changes nothing.
- **Recorded.** The date is the company setting `AccountingSettings.lockDate` ("Books Closed Until", read-only), and every change also writes an insert-only `AuditRecord` (source `periodLock`, kind `SettingChanged`: the dates before and after, `lock` or `reopen`, who and why), in one transaction. `GET /api/approvals/period-lock` gives the lock in force and that history. `get_company_context` shows `lockDate`.
- **Guarded.** `AccountingSettings` refuses a change of `lockDate` made other than through the lock (the approver surface). The audit log decides: the lock in force is the last audited change, and the setting mirrors it. A date written straight into the stored setting, past the audit log, earlier or later, does not take effect. A reopening to no lock (`lockDate: null`) clears the setting as well.
- **Not covered:** the audited repairs a company file runs when it is opened (the return-entry repair, the write-off repair) rewrite ledger rows under their own backup and audit records, not through the posting gate.

### The year end, in order

1. **Post everything** for the year: invoices, payments, the bank statements (one batch each, in date order; see the batch-order rule above), accruals and depreciation.
2. **Revalue** the foreign-currency accounts at the closing rates (`create_draft_revaluation`, JOURNAL_RECIPES.md §8), **after** every foreign entry it depends on has posted. The core rebuilds a revaluation at submit against the books as they stand; if an entry on the account posted after it was drafted, it is refused as stale (`REVALUATION_STALE`) and must be drafted again. So it cannot share a batch with foreign entries on the same accounts: approve and post it on its own, after them.
3. **Check** the year: `get_period_close_check { fromDate, toDate }` (or `GET /api/view/period-close`) lists drafts and open approvals dated in it, unreconciled bank lines, and whether the trial balance balances; `ready` says when nothing is open.
4. **Close**: `create_draft_closing_entries { toDate }` drafts the closing entries (below); approve them as one batch and post it.
5. **Lock**: the approver sets `lockDate` to the year's last day.

### Year-end closing entries

`create_draft_closing_entries` (`models/closing/yearEnd.ts`) drafts journal entries of type **Closing Entry**, dated on the fiscal year's last day, from the regional pack:
- **Vietnam, TT133** (a chart with 911 and 4212): 511, 515 and 711 (and every account under them) to 911; 632, 635, 642, 811 and 821 to 911; then the balance of 911, the year's profit, to 4212 (a loss the other way): three drafts. An income or expense account outside those with a movement in the year (611 or 631, the periodic inventory method) is refused (`closingCode` `CLOSING_ACCOUNT_NOT_MAPPED`): TT133 transfers those to inventory or 632, not to 911. *The company's accountant is to confirm this treatment; it is built from the circular.*
- **Vietnam: the year start** (TT133 and Circular 99, core r100). A fourth draft, last: last year's profit from 4212 to 4211 (Nợ 4212 / Có 4211; a loss Nợ 4211 / Có 4212), dated the **next fiscal year's first day**, of 4212's balance after the close, less what that day's entries moved already (`purpose: "yearStart"`; the result's `yearStart`: date, amount, direction, from, to). None when 4212 ends the year at zero. Circular 133 Điều 55; Circular 99 Appendix II TK 421 3(e); Circular 200 Điều 74.3(e). It is a Closing Entry too: the core accepts one dated a first day only on 4211 and 4212. Held:
  - **A year closed again** (issue 329): the posted entries of that first day on 4211 and 4212 alone, together, move last year's result, made by hand too, never an Opening Entry. The close and `yearStartOnly` draft what is still to move, back when too much was moved, and nothing when nothing is; `yearStart.before` gives what was moved, by which entries, and the two `together`, and the remark says it for the approver. An entry dated later in the new year counts only when all of them together move exactly the right amount. Otherwise no year start is drafted (`CLOSING_YEAR_START_UNSURE`, naming it): ask the accountant, and if it is something else, `yearStartOnly` with `notYearStart` naming it (never one of the first day on those two accounts alone: that always counts). Years are worked out oldest first; a wrong one that a later year start has set right is left alone (`CLOSING_YEAR_START_EVENED`). The ledger's order says which: the last posting after which 4211 was right settles every difference before it, and `before.evened` gives the part left as it is. `get_period_close_check`: `yearStart.wrong` (`ready` is false while 4211 is wrong on `toDate`), and the reminders `askAccountant`, `alsoMoved` and `evened`.
  - **At posting**, it moves what is still to move of 4212's balance as it stands before its day, and an earlier year's is posted: otherwise `closingCode` `CLOSING_YEAR_START_STALE` (discard it and draft it again).
  - **At a cancel**, a closing entry or a year start is refused while a later year start is posted (`CLOSING_YEAR_START_POSTED`): cancel the later one first.
  - **Catch-up:** a year closed without it (closed before r100, or its draft discarded) is named in `get_period_close_check`'s `yearStart.missing` (oldest first, each amount once the earlier is posted). `create_draft_closing_entries { toDate, yearStartOnly: true }` drafts it alone, oldest first (`CLOSING_YEAR_START_EARLIER_MISSING` names the earlier one); a year not closed is refused (`CLOSING_YEAR_START_NOT_CLOSED`). When the day is locked it is refused in words (`CLOSING_YEAR_START_LOCKED`), and in the close it is left out with the reason (`yearStart.skipped`).
  - `yearStartTransfer(fyo, year)` (models/closing/yearEnd.ts) gives a fiscal year's start transfer, for an opening: the year holding 31 December of `year`; null when none starts in `year` (core2 r164). Given a date instead (`'YYYY-MM-DD'`), the fiscal year starting on it; null when no fiscal year starts on that day, so the first of two fiscal years starting in one calendar year (a short first year) can be reached (core2 r165).
  - Every other chart drafts exactly what it did before (tested byte for byte).
- **Other charts:** every income and expense account to retained earnings ("Retained Earnings" where the chart has it, otherwise `retainedEarningsAccount`), one draft.

Each account's movement for the year is closed (closing entries already posted for the year counted), so after posting, income and expense accounts are at zero for the year and retained earnings has moved by the year's profit, which equals `get_profit_and_loss`. Balances from before the year (a year never closed in Pacioli) are listed as `unclosedBefore`, not touched.

- **What the approver sees.** The entries go through an approval like any draft; the content shows the entry type, so a closing entry is never mistaken for an ordinary one.
- **The rule a closing entry is held to.** The core refuses (`CLOSING_ENTRY_INVALID`) a Closing Entry not dated on a fiscal year's last day, or with a line on anything but an income or expense account and an equity or liability account (no bank, cash, receivable, payable or tax account, no party, no foreign amount). The journal entry tool does not make them. So an ordinary entry cannot be marked "closing" to drop it out of a P&L.
- **Statements.** `get_profit_and_loss` leaves posted closing entries out (`closingEntries: "excluded"`), so a closed year still shows its income and expenses; `includeClosingEntries: true` counts them. The trial balance, the general ledger and the balance sheet count them: after the close, the balance sheet shows the year's result in retained earnings, and no profit left unclosed.

## Discarding a draft (Spike 06 WP8.2)

`discard_draft` deletes a draft that must never post: a duplicate, or one drafted wrong that a rejected batch still names.

- **Only a free draft.**
  - It must never have been submitted: posted or cancelled documents are refused with `DRAFT_SUBMITTED` / `DRAFT_CANCELLED`.
  - **Nothing that could still post it** (lead's discard rule, `agent-tools/lapse.ts`). Decisions stay final; what changes is what "would post it" means.
    - **A pending** single approval or batch covers it: refused with `DRAFT_IN_APPROVAL`, naming it.
    - **An approved one, not yet used, holding the draft's current content**, covers it: refused the same way, unless a submit under it was refused. An approved batch was a decision to post the draft.
    - **Approved, current, and a submit under it was refused** by a core or tool rule (`BUSINESS_RULE_VIOLATION`, `VALIDATION_ERROR`, `PERIOD_LOCKED`, `POSTING_REFUSED`, `ACCOUNT_DISABLED`, or #15's pricing `APPROVAL_STALE` with the content unchanged): the discard is allowed.
      - `submit_document` and `submit_batch` record such a refusal as a **`submitRefused` event** on the approval or batch, with its code and message. They record it only while it covers the draft's current content, so the approval's own refusals (pending, stale, invalid, a self-approval refused) never count.
      - The discard appends a **`lapsed` event**, in the delete's transaction, and the result lists it (`lapsed`: id, kind, code).
      - **A lapsed batch lapses whole:** `submit_batch` refuses it (`APPROVAL_REQUIRED`, `details.lapsed`), and the gate won't post its other drafts under it. They need a new batch or a single approval.
      - **Entries that post together** (issue 301, `draft_late_bill_entries`): when `submit_batch` refuses one, neither posts, and the refusal is recorded on each of them that hasn't posted. So both can be discarded, the later one first. No other draft of the batch gets it.
      - **A batch item that wasn't edited but posts differently now** (agent-dev's review of the batch previews, N1–N3): either its preview no longer matches (master data moved, `posts differently`), or its content moved while its stored rows didn't (`sourceHash`; a stock cost after an earlier document of the batch, or another posting of the item).
        - **The refusal:** `APPROVAL_STALE` says the draft wasn't edited, names the first differing line, approved vs now, and ends "Post the batch in order, or request it again" (`details.unedited`).
        - **Recorded and lapsed:** the refusal is recorded under the batch, and a discard then lapses it.
        - **A payment asked for before issue 263:** it was to put its whole amount through the cash account and take the write-off back out; now it posts only the money that moved. When that is all that changed, the refusal says so (a single approval's `postsDifferently.moved` { account, way, whole, back, now }; a batch item's status `posts only the money that moved`). It is refused as any other difference: request it again (for a batch, a new one of the documents not posted yet).
        - **`get_batch_approval`** says why a batch is stale (`staleBecause`: `posts differently`, `changed`, `missing`, #86's `pricing changed`, …).
    - **Approved for other content (stale):** it can never post the draft, so it doesn't stop it, and nothing lapses.
    - A rejected, superseded or lapsed approval or batch does not stop it.
  - **The decision is never rewritten.** Events live in `AgentApprovalEvent` (`APE-0001`…), append-only. `get_approval` / `get_batch_approval` show `submitRefusals` and `lapsed`, with `effectiveStatus: "lapsed"`. `status`, the approver, the reason, the signature and #11's `selfApproved` stay as they were. A lapse is not an approval: it writes no approver action.
  - **A draft made from a bank line** (`create_draft_from_bank_line`), whose line is `Drafted` and points to it alone: the line is released (back to `Unreconciled`, no link, by the core's `releaseDraftedBankLine`) and the draft deleted in one database transaction. Both happen, or neither does. The result and the action log name the line, its previous status and link (`releasedBankLine`); the core writes no other record of it. The line can then be matched or drafted again.
  - **Any other link refuses with `DRAFT_LINKED`**, naming the lines: a line that is not `Drafted` (a reconciled one), or more than one line. So does a delete the database refuses because another record points to the draft (a foreign key); `details.causeCode` is then `SQLITE_CONSTRAINT_FOREIGNKEY`.
  - **A delete that fails for any other reason** (a database trigger, a locked file) is `EXECUTION_ERROR` with `draftCode: DISCARD_FAILED`. `details.cause` gives the database's own message, without the SQL statement, and `details.causeCode` its code (e.g. `SQLITE_CONSTRAINT_TRIGGER`). The full error is in the server log.
  - In both cases nothing is deleted or released, and the call keeps no checkpoint, so a retry with the same key works once the cause is gone.
- **What is kept.** The call's result, which the agent action log keeps, holds the draft's `contentHash` (as an approval would hash it), `sourceHash` (its saved rows) and `snapshot` (its content).
  - They are saved on the call before the delete, so an interrupted call that is retried with the same key answers with them.
  - A rejected batch that named the draft still verifies and shows its stored summary and snapshots. Only the draft itself is gone: its document view answers 404.
- The document's number is not reused, so its number series has a gap.

## Drafts made in the approval UI, and self-approval (#11, v0.2)

A one-person company must be able to keep its books without an agent. So a person can draft in the approval UI and approve their own draft. The approval is recorded as a self-approval, and it is never a back door for agents (`agent-tools/selfApproval.ts`, `approverPost.ts`).

**Fields.** `AgentApproval` and `AgentApprovalBatch` gain two fields:

- **`draftedBy`:** the signed-in person who asked for approval from the UI. An agent's request has `null`.
  - The field is not called `createdBy`, because every record already has a `createdBy` meta field.
- **`selfApproved`:** `true` when the person who drafted it approved it as a Human.
  - Rows written before #11 read as `draftedBy: null`, `selfApproved: false`. Opening an old file adds the column with its default, 0.
  - Only a request with `draftedBy` can read as self-approved; the flag on an agent's row is ignored.
- Both fields are in `get_approval`, `get_batch_approval`, the approver surface and the decision record (`decision.selfApproved`).

**Signature.**

- **v2 is unchanged** for every agent request, old and new, byte for byte. A test (`testSelfApproval`) pins it with approval and batch rows decided on master `4aabfdfe`. Opening a file made on master gives the same signatures, and the agent posts its approvals as before.
- **A request with `draftedBy` signs v3:** the v2 fields plus `draftedBy` and `selfApproved`. Batches use `batch-2`, the `batch-1` fields plus the same two.
- Editing either field in the file, or adding `draftedBy` to an agent's row, breaks the signature (`APPROVAL_INVALID`).

**Decide rules,** in `decideApproval` and `decideBatch`. A request without `draftedBy` (an agent's) is decided exactly as before. For a UI request, approving it with `approverId` naming the drafter works like this:

- **A Human:** approved, with `selfApproved: true`.
- **A Delegate:** `SELF_APPROVAL_REFUSED` (403), and nothing is decided.
- **Anyone, while Require a second approver is on:** `SECOND_APPROVER_REQUIRED` (403). Someone else must approve.
- **Another person or Delegate:** approved, with `selfApproved: false`.

- Names are compared after NFKC, dropping format characters (Unicode `Cf`, such as a zero-width space), trimming, collapsing spaces, and letter case. So `LAN NGUYEN` is `lan nguyen`, extra spaces do not count, a full-width `Ｌａｎ Ｎｇｕｙｅｎ` is `Lan Nguyen`, and a zero-width space inside a name is ignored. A different letter (`Nguyễn`) is still a different name.
- The drafter may reject their own draft.
- Names are asserted by whoever holds the approver token. These rules record and enforce a policy between people who share the token; they are no defence against the token holder (below, "What it does not protect against", 2).

**The setting.** `AccountingSettings.requireSecondApprover` is off by default.

- It changes only through the approver surface (`POST /api/approvals/settings`), and each change is recorded as an approver action: `ApproverAction`, `APA-0001`…, with who, kind, reason, from and to.
- `update_accounting_settings` refuses it, as it refuses every field it does not list.
- While it is on, the posting gate also refuses a self-approval given before it was turned on (`SECOND_APPROVER_REQUIRED`).

**Two paths, kept apart.** Each posting runs under an origin, and the posting gate lets only approvals and batches of the same origin post:

- **The agent's** (the default): `submit_document` and `submit_batch`. They cannot post a UI request.
  - `submit_document` answers `APPROVAL_REQUIRED`, saying the approval belongs to the approval UI.
  - `submit_batch` answers `FORBIDDEN`.
- **The approver surface's:** `POST /api/approvals/:id/post`. It posts only an approved UI request, and refuses an agent's (`FORBIDDEN`).
- Requests from the two paths never reuse or supersede each other. An agent asking for approval of a UI draft gets a request of its own.

Everything else is as for any approval: the content hash, stale refusals, `APPROVAL_PENDING` and `APPROVAL_REJECTED`, the batch hash and the integrity checks.

**Routes** (approver token only; the agent token gets 403 and no token gets 401):

- **`POST /api/approvals/request` `{ draftedBy, reason, schemaName, name }`:** ask for approval of one UI draft, giving an APR with `draftedBy`. The same person asking again for the same content gets the same request. #87: `draftedBy` is the draft's first recorded drafter (its earliest UI request, single or batch) whoever asks again; the claim counts only for a draft never asked for in the UI, so the second-approver rule reads who drafted it.
- **`POST /api/approvals/request` `{ draftedBy, reason, documents: [{ schemaName, name }] }`:** a batch of UI drafts, giving an APB with `draftedBy`. #87 (lead r167): the same rule per draft. Drafts whose drafters differ are refused (`VALIDATION_ERROR` on `documents`, naming who drafted which): a batch has one drafter.
- **`POST /api/approvals/:id/post` `{ postedBy }`** (and `limit` for a batch): post an approved UI request through the posting gate. `posted.by` is the person, and posting again is a replay.
- **`GET /api/approvals?selfApproved=1`** (or `0`), also with `kind=batch`: self-approvals only, or none.
- **`GET /api/approvals/settings`** and **`POST /api/approvals/settings` `{ requireSecondApprover?, purchaseOrderApprovalAbove?, timeZone?, ownerApproverName?, agentDraftsFor?, organizationType?, approverId, approverKind, reason }`:** read or change the settings (at least one; every member is in [the table below](#the-settings-routes-members)). Each change is recorded as an approver action. `purchaseOrderApprovalAbove` is #53's threshold; `null` clears it. `timeZone` (#84) is the company's IANA time zone, kept as the IANA name given, in IANA's spelling (`asia/bangkok` → `Asia/Bangkok`), never resolved to an alias (`Asia/Ho_Chi_Minh` stays). `VALIDATION_ERROR`, saying why: an offset (`+07:00`, and `Etc/GMT+7`, whose IANA sign is inverted: use a place name such as `Asia/Ho_Chi_Minh`), an alias that stands for another name (`US/Pacific`: the answer names `America/Los_Angeles`), or an unknown name. `UTC` and `Etc/UTC` are taken. `null` goes back to the country's. The answer's `settings` carry `timeZone` and `timeZoneSource` (`set`, `country`, or `fallback`: UTC, because the country has several zones and none was chosen, or the country has none). No agent tool changes it.
- **`GET /api/approvals/actions`:** the approver actions, newest first.

The UI's draft routes (`/api/ui/…`, ui-dev) call the same draft functions as the agent tools, then `POST /api/approvals/request`. No agent tool accepts `draftedBy`, `createdBy` or `selfApproved`: the inputs refuse unknown fields.

**In the approval UI** (`ui/README.md`, "Drafting in the UI and self-approval"):

- `POST /api/ui/drafts/journal-entry`, `…/sales-invoice`, `…/purchase-invoice`, `…/restriction-release` (#90) and `…/fund-transfer` (`draft_fund_transfer`, #104 P6, core2 r182) take the draft tool's own input plus `draftedBy` and `idempotencyKey`, approver token only (the agent token gets 403). #42: so each line takes `costCenter` and `project` as the tools' do, refused on the line's own field (`lines[0].costCenter`, `items[1].project`) with the core's code in `details.reason`. They draft only: nothing is requested, approved or posted. The action log records `agentId: "human:<draftedBy>"`, a label; self-approval is judged on the `draftedBy` the core stores.
- **Approve and post** is request → decide (as the Human) → post. Its confirmation shows the request's stored snapshot and content hash, never the form. **Ask for approval** stops after the request; once someone else approves it, its approval page offers **Post it**.
- The list's **Self-approved** tab, its badge, and the decision record's "Drafted and approved by <name> (Human, self-approved)" all read the record's signed `selfApproved`.
- **Settings** turns Require a second approver on or off with a reason, as the signed-in Human, and lists the approver actions.

### The settings route's members

`POST /api/approvals/settings` takes any of these, with `approverId`, `approverKind` and `reason`. **The owner's key only:** a named approver gets `OWNER_ONLY`, a viewer `VIEWER_NOT_ALLOWED` and the agent key `FORBIDDEN`, with nothing written. Each change is recorded as an approver action; a save that changes nothing records none.

The answer gives `changed`, `actionId` (the first action recorded, or `null`) and `actionIds` (one per member changed) for the whole request. Most members also answer `<member>Request`: what that one did.

| Member | What it sets | Recorded as |
|---|---|---|
| `requireSecondApprover` | nobody approves a draft they made in the UI | `set_require_second_approver` |
| `purchaseOrderApprovalAbove` | purchase order sign-off above this total (#53) | `set_purchase_order_approval_above` |
| `timeZone` | the company's time zone (#84) | `set_company_time_zone` |
| `approvalAddress` | where people approve on their own device: `origin`, `certificate`, `endOldCertificate` (#360) | `set_approval_address` |
| `ownerApproverName` | the name the owner's key decides as (#95) | `set_owner_approver_name` |
| `agentDraftsFor` | whom the agent drafts for (#95) | `set_agent_drafts_for` |
| `organizationType` | the organization's type (#107); with `organizationTypeFrom` for an S corporation or a private foundation | `set_organization_type` |
| `companyTaxCode` | the company's tax code (#129) | `set_company_tax_code` |
| `companyContact` | the company's contact details (#129) | `set_company_contact` |
| `einvoice` | Vietnam: the e-invoice template and series (#114) | `set_einvoice_settings` |
| `microTaxGroup` | Vietnam, a micro-enterprise: its tax group from a day (#116) | `set_micro_tax_group` |
| `vatMethod` | Vietnam, any other company (not a micro-enterprise, a household business or a landlord): its VAT method from a day, `deduction` or `direct` (#287) | `set_vat_method` |
| `microBusinessKinds` | Vietnam, a micro-enterprise: the kind of business of each business line, for a year (#116) | `set_micro_business_kinds` |
| `cooperativeRevenueChoice` | Vietnam, a cooperative: year-specific attestation of revenue-method eligibility, business-line kind and exemption reason/basis, and identified 515 interest vouchers (#216) | `set_cooperative_revenue_choice` |
| `householdTaxStatus` | Vietnam, a household business: its tax status from a day (#112) | `set_household_tax_status` |
| `householdTaxSetup` | Vietnam, a household business: the year's sector groups and allowances (#134) | `set_household_tax_setup` |
| `householdVatCut` | Vietnam, a household business: revenue invoiced with the temporary VAT cut, for one return period (#188) | `set_household_vat_cut` |
| `landlordYear` | Vietnam, a landlord: the year's filing and allowances (#139) | `set_landlord_year` |
| `annualFiling` | Vietnam: the year's CIT finalization and audited statements, as filed (#111) | `set_annual_filing` |
| `citReturnChoices` | Vietnam: the CIT return's choices (#130), and the year's 31 December true-up (#235 round 4) | `set_cit_return_choices` |
| `fctChoices` | Vietnam: the foreign contractor choices (#128) | `set_fct_choices` |
| `fctDeclareByMonth` | Vietnam: foreign contractor tax declared by month, and in which months (#109) | `set_fct_declare_by_month` |
| `taxFilingFrequency` | Vietnam and Singapore: how often VAT or GST is filed, each stretch and the month it starts (#235 round 4) | `set_tax_filing_frequency` |
| `vatCutExtensions` | Vietnam: the 8% VAT rate extended by the State, every extension with its last day, legal text and, after a gap, its first day (#258); the owner only, a Delegate is refused | `set_vat_cut_extensions` |
| `fctTaxForPayment` | Vietnam: which payment a posted foreign contractor tax entry is for; posts nothing (#109) | `set_fct_tax_for_payment` |
| `foreignContractorTerms` | Vietnam: a foreign contractor's tax terms: withheld or not, VAT group, CIT line (and, for the line that covers both, securities transfer or reinsurance), price, treaty relief and the account for tax the company bears (#111). The agent's `set_party_foreign_contractor` sets the same | `set_party_foreign_contractor` |
| `relatedParty` | Vietnam: a related party, with its relationship and dates (#111); `addParty` adds one that was never a customer or supplier. No agent tool writes it | `set_related_party` |
| `vndRates` | Vietnam, books in another currency: documents' VND rates with their sources (#111), and whether one rate serves both directions (`method` one or two). Refused when a document got a rate the page hadn't seen. The agent's `set_vnd_rates` records the same rows | `record_vnd_rates` |
| `vndStatementRates` | Vietnam, Circular 99, books in another currency (#111 C): a fiscal year's rates for its statements in VND: `fiscalYear` (any day of it), `closingRate`, `openingRate`, `averageRate`, `comparativeAverageRate`, `comparativeOpeningRate` (đồng per unit of the books' currency), `spotRates` [{date, rate}] (a day equity moved, in the year), `equityAtStart` [{account (number), amount (whole đồng, a credit as positive)}]. Only those given change; null clears one; part of them may be saved. One approver action per save; each change a new VndStatementRate row, the old kept; equity at the start keeps the books' amount it was saved against. Nothing is posted. The answer's `vndStatementRatesRequest` {fiscalYear, changed, actionId, words}. An agent never saves them (get_vnd_statement_rates reads them). | `set_vnd_statement_rates` |
| `cooperativeCharter` | Vietnam, a cooperative: its charter's rules from a day (#113) | `set_cooperative_charter` |
| `withdrawCooperativeCharter` | takes back the charter's latest change | `withdraw_cooperative_charter` |
| `cooperativeMember` | Vietnam, a cooperative: one member admitted, changed or leaving (#113) | `record_cooperative_member` |
| `withdrawCooperativeMember` | takes back a member's latest change | `withdraw_cooperative_member` |
| `distributionEntry` | Vietnam, a cooperative: the posted journal entry that was a fiscal year's income distribution, when the accountant's amounts were posted as an ordinary entry (#265): `fiscalYear`, `entry`. It then counts as the year's posted distribution until it is cancelled; the owner only, a Delegate is refused | `name_distribution_entry` |
| `withdrawDistributionEntry` | takes that back (`change`: its action id); the entry stays posted | `withdraw_distribution_entry` |
| `cooperativePurposes` | Vietnam, a cooperative: what posted lines were for (#265): `documentType` (SalesInvoice, PurchaseInvoice, JournalEntry; StockMovement, Shipment or PurchaseReceipt for goods written off or shipped on no invoice), `document`, `line` (its row name; on a stock document, the income or expense account its goods were posted to), `purpose` (member-goods, member-services, member-produce, member-brokering, member-loan, others, fund) and `household`: the official member whose household a sale was for. It is required for `member-goods` and `member-services` when the customer isn't an official member that day, and refused on any other mark but the next one; that member's written agreement then decides, and the sale counts in their use. `member-loan` is refused for a customer who isn't an official member. A journal entry's income for members follows the same rule: it goes by the customer or supplier on the entry's debit side (a party on a receivable or payable account; the credit side for a line that lowers income). `member` names the official member it is from when there is none, as with money received at the bank (`PURPOSE_NAMES_NOBODY` without it). With one who isn't an official member, only `household` fits, for goods and services (`PURPOSE_NOT_MEMBER`); with one who is, nobody else can be named (`PURPOSE_NAMES_ANOTHER`). With several, nobody can be named, and it is refused unless all are official members and none is known to be without an agreement that day (`PURPOSE_SEVERAL_PARTIES`): enter it again, one entry for each. It counts in nobody's use, which comes from invoices. All or none are saved. A return isn't marked: its original is. Refused where it would change nothing: a line on no income or expense account (`PURPOSE_NOT_SPLIT`), and a shipment whose goods are all invoiced (`PURPOSE_FOLLOWS_SALE`: mark the sale). The owner only, a Delegate is refused, as for the six below | `mark_cooperative_purposes` |
| `withdrawCooperativePurpose` | takes a line's mark back (`documentType`, `document`, `line`): it counts as it did with no mark | `withdraw_cooperative_purpose` |
| `memberAgreement` | Vietnam, a cooperative: a member's written agreement: `party`, `began` and `ended` (its last day, counted; left out while it stands). Sales marked With members count as with members on those days only; two may not overlap | `record_member_agreement` |
| `noMemberAgreement` | Vietnam, a cooperative: the owner has nothing in writing with a member (`party`) in one fiscal year (`fiscalYear`): their business counts with others that year, and the next year asks again. It may not share a day with an agreement (`AGREEMENT_OVERLAPS`) | `record_no_member_agreement` |
| `withdrawMemberAgreement` | takes either back (`change`: its action id) | `withdraw_member_agreement` |
| `cooperativeYear` | Vietnam, a cooperative: what the owner states, with their accountant, so `fiscalYear`'s income can be split. `kind` with its own field: `tax` (`tax`: the parts of income tax for members, others and the fund, which must add up to account 821), `management-basis` (`basis`: the members' part of management costs as numerator over denominator, and `words`), `cost-list` (`items`: `account`, `entry` for one journal entry only, `side`: a purpose, or `shared` for costs such as wages; an account it doesn't decide, such as 515, 632 or 642, is refused, `LIST_NOT_READ`, with what does), `not-separable`, `fund-interest` (`answer`: yes or no; after yes the year isn't known until a line of that interest is marked as the fund's). A new one replaces the old. If the books move, the parts of tax and the basis are out of date and aren't applied. Refused, as is taking one back, once the year's distribution is posted (`DISTRIBUTION_POSTED`) or the owner named the entry it was (`DISTRIBUTION_NAMED`). A mark or an agreement is still recorded then: `reaches` in the answer names each year with a distribution that it counts in, and the posted entry stays as it is. The owner answers all of these on the Income distribution page | `state_cooperative_year` |
| `withdrawCooperativeYear` | takes a year's statement back (`fiscalYear`, `kind`) | `withdraw_cooperative_year` |
| `scheduleCChoices` | US, a sole proprietor: Schedule C's line F, 471(c) treatment and line J (#172) | `set_schedule_c_choices` |
| `payee1099` | US: a supplier needs a 1099, or not, with its form, box and TIN (#172). The TIN is write-only: the answer and the action carry its last four at most | `set_party_1099` |
| `received1099` | US, a sole proprietor: the 1099-NEC and 1099-K forms received, added, changed or removed (#174) | `set_received_1099` |
| `taxDepreciation` | US, a corporation: the year's tax depreciation (#143) | `set_tax_depreciation` |
| `shareholding` | US, an S corporation: its shareholders from a day (#101) | `set_shareholding` |
| `withdrawShareholding` | takes back the latest shareholders' change | `withdraw_shareholding` |
| `sCorpOpeningAAA` | US, an S corporation: the opening accumulated adjustments account (#101) | `set_s_corp_opening_aaa` |
| `shareholderPayrollCode` | US, an S corporation: the payroll code of a shareholder's wages (#101) | `set_shareholder_payroll_code` |
| `partnerShares` | US, a partnership: its partners from a day (#100) | `set_partner_shares` |
| `withdrawPartnerShares` | takes back the latest partners' change | `withdraw_partner_shares` |
| `partnershipAllocation` | US, a partnership: how a year with a change of shares is split (#123) | `set_partnership_allocation` |
| `associationKind` | US, an association: its kind (#104) | `set_association_kind` |
| `lateFeeRule` | US, an association: its late-fee rule; `null` clears it (#104) | `set_late_fee_rule` |
| `form1120hCount` | US, an association: how an account counts on Form 1120-H (#104) | `set_form_1120h_count` |
| `investmentValuation` | US, a private foundation: an investment's value at a month end (#105) | `set_investment_valuation` |
| `form990pfFigure` | US, a private foundation: a figure from its preparer (#105) | `set_form_990pf_figure` |
| `sgIdentifiers` | Singapore: the company's UEN and GST registration number (#120) | `set_sg_identifiers` |
| `sgCitChoices` | Singapore: Form C-S's account lists (#120) | `set_sg_cit_choices` |
| `covenants` | One lender's covenant set, whole; the owner as a Human only, a Delegate gets `OWNER_ONLY` (#241) | `set_covenants` |
| `addEquityGroup` | `true` adds an Equity group to an Indian or Guatemalan chart set up without one (adds only, moves nothing); the owner as a Human only, a Delegate gets `OWNER_ONLY`; refused with `NOTHING_TO_ADD` or `UNKNOWN_CHART` (issue 243) | `add_equity_group` |
| `partyGstRegistrationCorrection` | Singapore: a party's GST number corrected after posting (#120) | `correct_party_gst_registration_number` |
| `invoiceNowLegacyIdentity` | Singapore: the company's identity on older sales, confirmed (#120) | `confirm_invoicenow_legacy_identity` |

## The organization's type (#107, #98)

Core r95, part 1: the field and its rules; each type's pack is its own issue.

- **What it is:** `organizationType`, stored on the company (`AccountingSettings.organizationType`). It decides the chart.
  - **Vietnam** (the accounting regime): `tt133`, `tt99`, `micro`, `household`, `cooperative`.
  - **The United States** (the entity type): `sole-proprietor`, `partnership`, `s-corp`, `c-corp`, `nonprofit`.
  - **Other countries:** none (`null`).
- **Which have a pack today:** `tt133` (the TT133 chart, as before), `tt99` (the Circular 99/2025 chart, #110; see `docs/vietnam-pack.md`), `household` (#112: TT133's chart underneath, hidden: `hiddenChart: true`), `c-corp` (the Standard chart), `sole-proprietor` (the Standard chart too, with the Schedule C summary, #99; a change between it and `c-corp` keeps the chart, so posted entries don't stop it, and a company without a type on the Standard chart still reads as `c-corp`) and `nonprofit` (the US nonprofit chart, #89). The others are refused, at setup and as a change, naming the issue that brings their pack: `micro` #116, `cooperative` #113, `partnership` #100, `s-corp` #101. So no company is set up halfway.
- **Read it:** `get_company_context` and `get_setup_status` (`organizationType`), and `GET /api/approvals/settings` (`organizationType`, plus `organizationTypes`, the country's list with `available`, `chartOfAccounts`, `issue` and `hiddenChart`; #116: `organizationTypeChange` {value, effectiveFrom} while a change waits for its day, and `microChangeFrom`, the one day a change into or out of micro asked now would take effect: this fiscal year's start with nothing posted in it, else the next one's, tools r146).
- **Companies made before r95** read as their chart says, stored once when they are opened:
  - Vietnam on the TT133 chart (911 and 4212): `tt133`; with 332 as well (the Circular 99 chart, #110): `tt99`;
  - the US nonprofit chart: `nonprofit`;
  - any other US company (the Standard chart): `c-corp`;
  - Vietnam on the Standard chart, and every other country: `null`.

  That one setting is the only thing the open writes.
- **Changing it is the owner's approver action:** `POST /api/approvals/settings` `{ organizationType, approverId, approverKind, reason }`, recorded as `set_organization_type` with `from`, `to` and, when the chart was replaced, `chart: { from, to }`, `accountsRemoved` and `accountsAdded`. No agent tool changes it.
  - **The same type again:** `changed: false`, nothing recorded.
  - **Refused (`VALIDATION_ERROR`, `details.reason`):** `UNKNOWN_TYPE` for a type of another country, or for a country with none; `PACK_NOT_YET` for a type without a pack (`details.issue`).
  - **When the type's chart isn't the company's (`BUSINESS_RULE_VIOLATION`):**
    - **`POSTED_ENTRIES`**, once anything is posted: "…the chart would change (Standard Chart of Accounts → United States - Nonprofit (net assets)), and this company has posted entries, which stay on the accounts they were posted to. Nothing was changed."
    - **`ACCOUNTS_IN_USE`**, while anything names an account, a draft, an item, a party or a payment method among them. The words and `details.inUse` say what: "…its accounts are in use (1 Item, 1 Journal Entry). Pacioli replaces a chart only while nothing uses it. Nothing was changed." Vietnam's VAT templates as setup made them don't count (#110): each `VAT-<category>-OUT`/`-IN` with its one line on the chart's 33311 or 1331, at its rate, named by no record or setting. They are replaced with the chart. A template edited since, or one an item or invoice names, counts as a Tax.
  - **With nothing recorded yet,** the chart is replaced by the type's, as setup makes it, in the same transaction as the setting and its record (`setup/replaceChart.ts`): every account, the default accounts in the settings, the reporting pack, and the country's regional records (Vietnam's VAT templates and its round-off, write-off and exchange accounts).
- **A household business's tax status (#112):** `POST /api/approvals/settings` `{ householdTaxStatus: { status, effectiveFrom }, approverId, approverKind, reason }`, the owner's, recorded as `set_household_tax_status` (with `status`, `effectiveFrom` and the one in force before). `status` is `notSubject`, `revenuePercent` or `taxableIncome` (Circular 152/2025 Art. 4–6); another is `VALIDATION_ERROR`. Each change adds a dated row (`HouseholdTaxStatus`) and none is overwritten. On a day, the status is the latest row with `effectiveFrom` on or before it, so a change mid-year counts from its own date. A company that is not a household gets `BUSINESS_RULE_VIOLATION` (`NOT_HOUSEHOLD`). `GET` gives `householdTaxStatus` (today's, the statuses and the history; absent for another company, whose settings are as before). Agents read it with `get_household_tax_status`; asking for `set_household_tax_status` is `FORBIDDEN` (`OWNER_ONLY`).
- **A cooperative's CIT on revenue (#216):** `POST /api/approvals/settings` `{ cooperativeRevenueChoice: { year, eligible, lines: [{ businessLine, kind, exempt, exemptReason?, exemptBasis? }], interest: [{ date, referenceType, referenceName }] }, approverId, approverKind, reason }`. The owner alone attests that the cooperative records revenue but cannot determine costs and income, chooses one of `services`, `educationHealthArts`, `goods`, `other` for each business line, and claims whole-line exempt revenue with a reason and legal basis. Identified account 515 vouchers are interest at 5%; other 515 remains unsorted. Each change is an append-only `CooperativeRevenueChoice` row and an approver action; repeating the same choice changes nothing. A viewer can read the preview but cannot save it. This never files, posts, or changes an approval gate.
- **A micro-enterprise's kinds of business (#116):** `POST /api/approvals/settings` `{ microBusinessKinds: { year, lines: [{ businessLine, kind }] }, approverId, approverKind, reason }`: the kind (goods, services, leasing, agents, production, digital, other) of each items' business line for a calendar year from 2026, recorded as `set_micro_business_kinds`. The same lines again add nothing (`microBusinessKindsRequest.changed` false). Refused for a company that isn't a micro-enterprise on the year's last day.
- **A household business's sector groups and allowance spread (#134):** `POST /api/approvals/settings` `{ householdTaxSetup: { year, lines: [{ businessLine, sectorGroup }], allowanceMode?, allowances?: [{ sectorGroup, amount }] }, approverId, approverKind, reason }`, the owner's, recorded as `set_household_tax_setup` (with the setup and the one in force before). `sectorGroup` is one of `goods`, `services`, `leasing`, `agents`, `production`, `digital`, `other` (regional/vnHouseholdTax.ts). `allowanceMode` `lowestTax` (the highest PIT rate first, following the revenue all year; no amounts) or `own` (the amounts, at most 1 billion đồng in total, Decree 68/2026 Art. 4(3)); without it, `own` when amounts are given, else `lowestTax`. Refused (`VALIDATION_ERROR`, nothing changed): a year outside the rate table (`YEAR_NOT_IN_TABLE`, only 2026 and 2027), a group not in the table, a line named twice or with no name, an amount for a group no line is in, amounts over 1 billion (`ALLOWANCE_OVER_LIMIT`), amounts with `lowestTax`, `own` with none. Each save adds a row (`HouseholdTaxSetup`); the year's latest is in force; the same setup again adds none (`changed: false`). `GET` gives `householdTaxSetup` (the year's lines with their revenue so far, `noLineRevenue`, the groups, the spread, `lowestTaxSplit`, `history`). Agents read the result with `get_household_tax`; asking for `set_household_tax_setup` is `FORBIDDEN` (`OWNER_ONLY`).
- **A household business's revenue invoiced with the temporary VAT cut (#188):** `POST /api/approvals/settings` `{ householdVatCut: { period, seen, lines: [{ sectorGroup, revenue }] }, approverId, approverKind, reason }`, the owner's only. `period` is the return's: a quarter (`2026-Q4`), or a month (`2026-12`) for a household whose last year's revenue was over 50 billion. `seen` is the row the page showed (`taxCard.vatCut.periods[].seen`, null for none): if another amount was entered since, `CONFLICT` `VAT_CUT_ENTERED_MEANWHILE` with `entered`, and nothing changes. `revenue` is whole đồng before the cut, at most the group's revenue in the books in the period. No lines takes the period's amounts back. Each change is a new `HouseholdVatCut` row and a `set_household_vat_cut` action; the same amounts again record nothing (`householdVatCutRequest.changed: false`). 2026's periods stay open in 2027, for a late or adjusted return. Refusals carry `details.words` (en, vi, pl). Pacioli doesn't check that a sale can have the cut (Decree 174/2025).
- **Setup** takes `organizationType` too (the setup page, a further company, `PACIOLI_ORGANIZATION_TYPE`). See `server/README.md`.

## Purchase order sign-off (#53)

An optional Human sign-off before a purchase order is confirmed. Orders post nothing, so this is the one approval that isn't for a posting.

**The threshold.** `AccountingSettings.purchaseOrderApprovalAbove` is an amount in the company currency.
- **Nothing stored:** never.
- **A stored amount, 0 included:** a purchase order whose total in the company currency is **above** it needs an approval to be confirmed. 0 therefore means every purchase order with a positive total. Equal to the threshold needs none.
- **Where it's set:** only on the approver surface (`POST /api/approvals/settings`, recorded as `set_purchase_order_approval_above` with from and to). `null` clears it, by deleting the stored value.
- **Never by an agent tool:** `update_accounting_settings` refuses `purchaseOrderApprovalAbove` (`BUSINESS_RULE_VIOLATION`, naming this surface), so a sign-off can't be switched off by the agent it binds.
- **A script or test** that writes `AccountingSettings` directly still can: the setting is a Single, as `requireSecondApprover` is. The gate is the guard.
- **A foreign purchase order at a true rate of 1** reads as having no rate while a threshold is set (`RATE_REQUIRED`): the order's rate defaults to 1, which can't be told from a rate never set.

**What is signed.** A new approval action, `confirm`, for a `PurchaseOrder` only. Its content is `{ action: 'confirm', document: <the order> }` (`orderContent`, `models/posting/postingContent.ts`), signed as every approval is. The action is in the hashed content, so a confirm approval never stands in for a submit or a cancel, nor they for it.
- **The order:** party, date, expected date, currency and the order's own rate.
- **Each line as stored:** the unit and quantity as entered and in the stock unit, rate, tax, amount, and the cost centre and project when set.
- **Totals:** taxes, net and grand total, and `companyTotal`, the grand total in the company currency at the order's own rate.
- **Not signed:** the status. A confirm approval stores no posting.

**Confirming.** The core's `confirmOrder` asks the gate (action `confirm`), so every path that confirms meets it.
- **Above the threshold:** it needs a current, approved, verifying approval of the same origin (#11). Without one it's refused: `APPROVAL_REQUIRED`, `APPROVAL_PENDING`, `APPROVAL_STALE` when the draft changed, and so on.
- **No gate registered:** refused (`POSTING_GATE_MISSING`, fail closed).
- **Below it, or none set:** confirmed as before, unless an approval rule asks for it (below). A current approval that exists anyway is still used.
- **Either way,** the approval used is marked used, in the same transaction, and named in the `OrderConfirmed` audit record (`note.approval`).
- **A threshold changed while approvals are open:** the setting at the confirm decides.

**Requests.** `request_approval { action: 'confirm' }` takes a draft purchase order with lines. A sales order is `CONFLICT`: sales orders never need a sign-off. **So is a purchase order that needs none** (below the threshold, or none set: `CONFLICT`, `reason: SIGN_OFF_NOT_NEEDED`, naming the total and the threshold): an approval asked for "just in case" would be used at the confirm and then hold the order to reductions. A request made while one was needed stays valid if the threshold moves; the confirm judges it with the setting then. A foreign purchase order needs its own rate while a threshold is set: `RATE_REQUIRED` at the request and at the confirm. The schema's default rate of 1 counts as no rate. A confirm isn't a posting, so the period lock and the posting checks don't apply.

**Amending afterwards.**
- **An order confirmed with an approval** may only be reduced:
  - quantities lowered, rates lowered;
  - no new line, no rate raised, no tax changed;
  - the rate it was signed at;
  - a `companyTotal` not above the approved one, read from the approval's stored content.
  Anything else is refused with `AMEND_NEEDS_SIGNOFF`, naming what changed and both totals.
- **An order confirmed without one** may be amended up to the threshold, or to where an approval rule applies.
- **The way out** is a second purchase order for the extra.

**Lapsed.**
- **Cancelling or deleting the order** lapses its open confirm approvals: an approval event `lapsed`, code `ORDER_CANCELLED` / `ORDER_DELETED`.
- **An approval requested before its order was made** (an earlier order of the same name) confirms nothing either.

**Not in batches:** one approval per order (`request_batch_approval` takes postable drafts only).

## Approval rules (issue 359)

The owner can say who has to approve what. Without rules, everything is as before: nothing more is read, signed or answered.

**A rule** has `kinds` (document type and action, for example a payment going out, any cancel, or a purchase order's confirm), `above` (an amount in the company currency; null for any amount), `approvers` (`owner` and named approvers) and `together` (days, 7 by default; 0: each document by itself). It can also ask for a passkey (`passkey`, `deviceBound`: Passkeys, below).
- **Every rule that applies has to be met by one person,** who is in the list of each. The owner meets only rules that name the owner. A Delegate meets none.
- **Exactly at the amount,** a rule doesn't apply.
- **Everybody who may decide may still reject.**

**What is counted,** always as a positive number in the company currency:

| Document | Amount |
|---|---|
| Invoice, credit or debit note | Its base grand total |
| Payment | The amount, with any write-off |
| Purchase order (confirm) | Its `companyTotal` |
| Journal entry, shipment, receipt, stock movement | The debits it posts, which netting can't make smaller |
| Any cancel | The same of the posted document (debits read from the ledger) |

An amount that can't be read counts as above every limit.

**Rules on payments go by the money** (issue 375, `agent-tools/ruleMoney.ts`). "Payment made" holds every journal entry or payment that takes money from an account typed Bank or Cash, and "Payment received" every one that brings money in, counted gross by the rows that post (`moneyOut`, `moneyIn`). A transfer between two such accounts is both. A payment of the rule's own type counts the larger of its amount and its money; one of the other type counts only when its money goes the rule's way, and then by that money. Money on an account of another type, such as a card or a wallet, isn't counted here: only "Journal entry" holds such an entry. Taking more from an account in another currency than it holds counts as above every limit (`MORE_THAN_HELD`). A till close's own shortage or surplus isn't a payment; cash taken out at the close is. A kind with `isReturn: true` is the credit or debit notes of an invoice kind.

**`together`: splitting an amount with one party doesn't get below it** (`agent-tools/ruleTogether.ts`). A document that stays within a rule's amount is added up with others of the rule's kinds that were asked for before it: the same party's, dated **or** asked for within the rule's days. If the sum is above the amount, the rule applies, and `rulesApply` says so in `together` (`sum`, `count`, and the last ten `documents`).
- **In order of request.** A document is never judged with a later one, so nothing approved lapses because of what comes after. A document asked for again after a change is the later one. A batch's documents count in their order.
- **What counts:** posted, approved and waiting. Not what was rejected, replaced, discarded, lapsed, cancelled or deleted. A document counts once, with the most it was asked for.
- **Without a party:** a journal entry goes by each bank or cash account in it, a stock movement by each item, always with its whole amount. **An entry that touches no bank or cash account and names nobody on its lines isn't added up.**
- **Entries add up by the bank or cash account, payments by the party** (issue 375). An entry adds up by the parties on its lines too, so an entry that names a supplier on a line is added to that supplier's payments; one that names nobody isn't (60 by entry and 60 by payment to one supplier stay below 100).
- **The till's walk-in customer** is many people. What a till sold to its own walk-in customer (the sale, its return, shipment and receipt) isn't added up. Everything else on that party is: invoices, credit notes, shipments and receipts that no till made, and all money paid to it. Which of the two it is, is kept with the request, so another default customer later changes nothing.
- **Without a request:** a purchase order confirmed below the sign-off threshold counts from its confirm. What was posted before the company asked for approvals counts by its date.
- **More than 10,000** (`TOGETHER_TOO_MANY`) count as above the amount: the rule's own approvers decide.
- **What stays possible:** splitting over several parties or accounts, or over more days by both date and request.
- What a request counts is kept beside it (`countedFor`, `countedAmount`, `countedDate`, `countedAs`), not signed. Somebody who writes into the file can make `together` count less, but not change what a document counts by itself.

**Held against a document three times** (`agent-tools/ruleJudgement.ts`):
- **Asking.** The answer has `rulesApply`, `counted` and `whoCanApprove`. When nobody could approve it, asking is refused (`NOBODY_CAN_APPROVE`). For a batch one person has to be able to approve all of it (`NOBODY_CAN_APPROVE_ALL` says who can approve which). A till session's documents can't be split, so there the owner has to change the rules.
- **Reading** (`get_approval`, a batch's view, the approval page): `whoCanApprove` as asked, but without whoever made it while the company requires a second approver (`madeIt`, finding AO): their decision would be refused (`SECOND_APPROVER_REQUIRED`), so the page doesn't offer it. Only what is shown changes.
- **Deciding.** Approving is refused for anybody else (`RULE_NOT_MET`, 403), and the request goes on waiting. The approval signs the version of the rules it was judged under (`rulesVersion`, `rulesHash`).
- **Posting,** in the gate, whatever asks for it. The document is judged again under the rules as they are now (`together` only if they changed since the decision: otherwise the decision's signature says that it was). Otherwise `APPROVAL_RULES_NOT_MET` (409), with a `reason`:
  - `NOT_MET`: approved by somebody the rules don't ask for (they changed since);
  - `BEFORE_RULES`: approved without the rules (before there were any, or with an older Pacioli), and one applies now;
  - `PUT_ASIDE`: approved under a version that the owner put aside when confirming the rules;
  - `SIGN_IN_REVOKED`: decided with a sign-in after it was revoked.
  Asking again then makes a new request.

**A purchase order** a rule applies to needs a sign-off below the threshold too, or with none set. An order confirmed without one can't be amended to where a rule applies.

**A sign-in the rules know.** Whoever a rule has ever named is held to the sign-in it was named with, for every document. If the row was changed outside Pacioli, or today's approver key didn't sign it, that person decides nothing (`FORBIDDEN`, `SIGN_IN_CHANGED`) until the owner revokes it and makes a new one. Everybody else goes on.

**While the rules can't be trusted** (`APPROVAL_RULES_UNVERIFIED`: the file's rules were changed, removed or put back outside Pacioli, or the approver key was replaced), nothing is approved, posted or confirmed until the owner confirms which rules apply. Drafting, asking, reading and rejecting go on. If today's key verifies no version at all, the confirmation also revokes every named sign-in that this key didn't sign, as nothing says whose it is, in the same transaction: it is refused from then on, what it approved and hasn't posted lapses (`APPROVER_REVOKED`), and each is recorded as a `credential_revoke`. The page says whose, and how many approvals (`endsSignIns`, `lapses`). Those people need new sign-ins.

**An older company file put back** has older rules, or none. So Pacioli keeps the version it last ran a company with beside the company file (`approval-rules.json`, readable by the owner's account only, no key in it; `agent-tools/keptRules.ts`, `server/rulesMemory.ts`). When the file doesn't have that version, or the copy can't be read, the rules are unverified as above.
- **The owner chooses** the file's version, the copy's, or types them in. The choice becomes a new version of the file, and then the new copy. If the copy can't be written (`RULES_COPY_NOT_WRITTEN`), nothing is approved yet, and the owner is asked again.
- **The copy is checked with the approver key** like a version in the file. One that the key didn't sign gives its rules only if the owner chooses them, never a sign-in.
- **People stay known.** Whoever the later rules named keeps the sign-in they were named with, and stays revoked, also when the owner chooses the older rules. The confirmation revokes it in the file again too, as an older file's own row would let it in; what it had approved there and nobody posted lapses.
- **On another computer** there is no copy. The file's rules apply when the key verifies them, and the state says that they haven't been confirmed on this computer (`confirmedHere`) until the owner does so or saves rules.
- **A company made where another one was** isn't held to the other's rules: its copy is moved aside (`approval-rules.before-<time>.json`).

**An older Pacioli** doesn't know the rules and would let anybody approve. From its first rules on, the company file names the oldest version that may open it (`minAppVersion`, only ever raised). A Pacioli that finds a later version there than its own doesn't open the file and writes nothing into it (`FILE_NEEDS_NEWER_PACIOLI`, `newer_file`): no patch runs. The other companies open. (The launcher may copy the file to `backups/` first, as whenever another build starts.) The versions before 0.4.55 don't ask. What one of them approved is listed for the owner (`approvedWithoutRules`), as its decisions name no version of the rules. Opening the file, it also drops the columns it doesn't know. The rules themselves stay. But what was approved under them and isn't posted yet has to be asked for again, and nobody they name can approve any more: the owner makes each of them a new sign-in and names it in the rules. Until then a document that needs one of them can't be approved. What the older one approved and posted stays in the books: to undo it, cancel the document, which needs an approval by the rules.

**When you put a backup back,** put back `approval-rules.json` from the same folder with it, or expect to be asked which rules apply. A whole folder put back, the copy included, looks to Pacioli as it did then: nobody is asked, its older rules apply, and somebody whose sign-in was revoked since can sign in again. So look at the approval rules and at who has a sign-in after that. A backup that an older Pacioli has opened has also lost the sign-ins' signatures (above).

**Who is told.** The agent sees in `get_company_context` that the rules aren't confirmed on this computer, how many approvals were made without them, and whose sign-in isn't the one they know. The owner's pages say it by themselves too: it could concern the agent.

**What stays possible:** somebody who can write into the company's folder can remove the copy together with putting back an older file. The file then counts as one that came to another computer, and the owner is told that its rules haven't been confirmed there.

**An app without the gate** refuses every posting of a company that has rules, or a decision naming some (`POSTING_GATE_MISSING`), whatever `requirePostingApproval` says. That stays so when the owner takes all the rules away again.

**In a what-if copy** nothing is approved, and the rules aren't judged.

**The agent** reads the rules (`get_company_context`, `approvalRules`). No tool writes them.

**The owner's page** (Settings, Approval rules) has its own routes, on the owner's approver token only (`server/routes/approvalRules.ts`). An agent's key, a named approver or a viewer is refused there.

| Route | What it does |
| --- | --- |
| `GET /api/approvals/rules` | The rules in force or the versions to choose from, who may be named, the versions so far, and what was approved without the rules |
| `POST /api/approvals/rules/preview` | What saving would do; keeps nothing. Approved requests that couldn't post any more, waiting ones that nobody could approve, rules that share nobody, and how many of the documents asked for in the last 30 days each rule would have applied to (of the latest 2,000; `cut` says there were more) |
| `POST /api/approvals/rules` | Saves, with a reason |
| `POST /api/approvals/rules/confirm` | Chooses which rules apply when they can't be trusted, with a reason |
| `POST /api/approvals/rules/confirm-here` | Says once that the rules in force are the right ones on this computer, with a reason |

Each names the version it is about (`version` and `hash`). If the file has another by then, it is refused (`CONFLICT`, `RULES_CHANGED`) and nothing is kept. `GET /api/approvals/credentials` says for a named approver which rules name them (`rules`) and which would be left with nobody (`rulesLeftEmpty`).

## Passkeys (issue 360)

A named approver, or the owner, can have a **passkey** on their own phone or computer. An approval rule can ask for one (`passkey: true`; `deviceBound: true`: one that can't be copied to other devices). Such a rule is met only by an approval that the passkey signed.

**What it is for:** a program on Pacioli's machine that has read the approver key. The key alone then no longer approves what such a rule covers, nor loosens the approval settings. Read the limits below before the first passkey is registered.

**Where.** A passkey is registered, used and revoked only on the approval listener, at the address that the owner has set. The System admin turns the listener on and lists the web server that may reach it ([server/README](../server/README.md), "The approval listener"). The main port has no route that signs anything.

**What is signed.** The device signs one statement for each decision, for two minutes and once: the company, the request, the decision and its reason, the hash of the content, the hash of what it posts, the rules' version, who decides and with which passkey. The approver key signs the decision too, as before. At posting the gate checks both again.
- What a passkey approved and isn't posted yet has to be approved again once that passkey is revoked. What is posted stays. So do the changes that it confirmed: the pages list them under the passkey, for the owner to look through after a device is lost.
- **Rejecting** needs no passkey.
- A Delegate has no passkey and meets no such rule.

**The first passkey** is the owner's. Pacioli shows a **recovery code** once, before it. It is the way back when the owner has lost every device, and it registers the first passkey at a new address. A second passkey is let in with one that counts already, after both devices show the same number.

**Once a company has a passkey,** what the owner's key loosens waits for the owner's passkey, and what a named approver changes waits for theirs. The answer is **202** with `waitsFor: "passkey"`, a `message`, `change` (`CHG-…`), `confirmOn` (the address; null while none is set), `expiresAt` (a day) and `does` (what would be recorded; null if it wasn't tried). **Nothing has changed yet.** The person confirms it on their own device, where they see what it does. If it would be refused, or would do something else by then, nothing is changed.
- It is so for every write that the owner's key opens, unless `OWNER_KEY_ALONE` in `server/passkeyGuard.ts` lists it with the reason why it loosens nothing. A route added later waits until it is listed. No agent tool is affected.
- `POST /api/approvals/changes/discard` discards one's own, and the owner anybody's (`changes`: their names, or `all`). At most 50 wait at a time.
- A new sign-in's token is shown once, on the device that confirmed it, and never to whoever asked for it.

**To stop asking for passkeys,** the owner saves rules of which none asks for one, with `stopAsking: true`, and confirms them with the passkey. The next rules saved with the approver key alone turn it on again.

**The record of the passkeys** (`ApproverPasskey` and the approver actions) is a chain: each step is signed and names the one before it. `approval-passkeys.json` beside the company file is a copy of it. It holds nothing secret.
- **A step is missing or changed:** no passkey counts, and rules that ask for one approve and post nothing (`PASSKEYS_DAMAGED`). The device's page says so, and puts back from the copy what its signatures prove.
- **An older file from before the first passkey** (`before_passkeys`: the copy of the passkeys beside the file shows some, the file has none and no trace of one): nothing is approved or posted until the owner puts the right file back, or goes on with this one as it is (Settings, Approval rules; owner key, a reason, recorded as `older_file_accepted`). Then the file's own rules hold, or none. Newer rules beside it are shown and can't be chosen. **Sign-ins that the owner had revoked since** end again in the same act, where the rules' copy shows them and today's key signed it; what they had approved and nobody posted lapses. The page names them, and each of the file's rules that nobody can meet afterwards: what such a rule covers can't be approved or posted in this file any more. Pacioli can't know the others: the owner looks through Sign-ins. It opens nothing else: with the approver key alone no rule is made and no first passkey registered. Another older file asks again. Home says when somebody went on with the owner's key, as long as the company runs on that file. Agents can't do it, nor a named approver or a Delegate. A file whose passkeys were damaged, or that has a trace of one, isn't such a file.
- **Two ways on from one step** (`FORK`), for example after an older file was used: a passkey from before it says which one stays.
- **A copied company** has the original's passkeys. Give the copy its own on the device's page.

`GET /api/approvals/passkeys` shows the owner all of it on the main port: the passkeys, what is wrong, what waits, and whether the listener is up (`listener.why` if not).

**What passkeys don't stop:**
1. **Whoever can rewrite the company file and the copy beside it** can make a file that never had passkeys, and Pacioli can't tell it from one.
2. **Whoever can restart Pacioli with their own settings can run their own code in it.** Passkeys then protect nothing. Start it as a service that only the System admin can change, under an account that no agent uses.
3. **Whoever reaches the web server's front from Pacioli's own machine** comes in as a device does, and with the owner's key could register the first passkey. The System admin closes that way.
4. **Older rules of the owner's own.** With the owner's key and write access to the file, somebody who removes everything that names the later ones can bring back rules that the owner once had. They can't make new ones. After asking for passkeys was ended once, one new version as well.
5. **The listener's own key** (`approval-listener.pem`, in the data folder). Whoever reads it can pose as the listener while Pacioli is stopped, and collect what is typed there. They can't use a recovery code (that takes the web server's key too), nor decide anything. So type the code only while Home shows no trouble with the approval pages.
6. **Some company facts.** The agent can still change those that its own tools write, such as the tax code or the VND rates. It can't approve or post with them.

## Budget approvals (issue 233)

A person makes a draft budget official. The second approval that isn't for a posting, after the purchase order's sign-off (lead LEAD-OK-233, L-1 to L-4; design: team/task/tz1/233/DESIGN-233b.md).

**What is signed.** The action `confirm`, reference type `Budget`. Its content is `{ action: 'confirm', document: <the budget> }` (`budgetContent`, `agent-tools/budgets/budgetApproval.ts`): the name, `fromDate`, `toDate`, description, `revises` and each line (account, cost centre, project, month, amount at the company currency's minor unit), in a fixed order. Never the status. A draft changed after the request reads stale (`APPROVAL_STALE` at the approve), as a document does.

**Requests.** `request_approval { schemaName: 'Budget', name }` (action `confirm`, the default for a budget; `submit` or `cancel` is `CONFLICT`). Only a draft with lines (an official, superseded or set-before budget is `CONFLICT`). Not when its base was superseded since (`CONFLICT`, `BUDGET_BASE_SUPERSEDED`). The approval's view carries `budget`: per account (cost centre, project) the year's amount in the budget it revises and in the draft, the difference, `moved` (the same year in other months) and the months that change; how many accounts change (`accountsChanging`) and are unchanged, counted in accounts (one over several cost centres or projects is one); `revises`: the base as it stands now, with `officialSince` and `approvedBy` kept once superseded, and `supersededBy`, `supersededAt`; the income and expense totals and the net; `officialBeside` (the year's budgets in force, for a draft that revises nothing); `baseSuperseded`. Not in batches.

**The decision.**
- **A person only:** a Delegate's approve is refused (`BUSINESS_RULE_VIOLATION`, `BUDGET_NEEDS_PERSON`); its reject is allowed. A named approver's sign-in decides as a person, as always.
- **Approving makes the budget official, in the same transaction:** `status: official`, `officialSince` (the decision's time), `approvedBy`, `approval`; the budget it revises becomes `superseded` (`supersededBy`, `supersededAt`). The approval is used then (`consumedAt`, `consumedBy` = the decider), so it reads `posted`; the approver action log has `make_budget_official`. Nothing is left for an agent to call.
- **Refused:** a draft changed since the request (`APPROVAL_STALE`); a base superseded by another revision since (`CONFLICT`, `BUDGET_BASE_SUPERSEDED`, naming it); a budget no longer a draft (`CONFLICT`); a revision whose dates are not its base's year (`VALIDATION_ERROR`, `BUDGET_REVISION_YEAR`, also at the request).

**Lapsed.** `discard_budget_draft` deletes a draft and lapses its pending or approved-not-used approvals (approval event `lapsed`, code `BUDGET_DISCARDED`).

**Budgets set before this round** have no status (`setBefore`): in force, never changed, never superseded except by an approved revision of them.

## What-if copy posting (issue 234)

A marked what-if copy opens as its own Fyo with the `whatif` posting gate. Only a journal entry made in that copy by a copy-scoped call can post or cancel there. The gate reads the marker on the connection being written, checks the file's real path, and writes a `WhatIfPosted` trace in the same transaction. The copy needs no human approval because it is a simulation; the company's Fyo retains the approval gate and cannot register a second gate. Refresh rebuilds from the books and replays the traced assumptions in the new copy before swapping it in. The copy post, cancel and read tools are not in the agent registry or HTTP route while VN-Q15 is pending.

**The only route from a copy to the books (issue 234 round 3).** `promote_whatif` makes a **draft** budget from a copy's figures, through `set_budget`'s own rules; it posts nothing and writes no approval. The draft records where it came from (`fromWhatIf`: the copy, the books' and the copy's sha256, when), signed in its confirm content only when set, so other budgets sign as before. It becomes official only by a person's `confirm` (`request_approval { schemaName: "Budget", action: "confirm" }`); a Delegate's approve is refused, as for every budget. The copy is kept unchanged as the draft's evidence until the draft is approved or discarded. `compare_whatif` only reads. Neither is in the agent registry or HTTP route while VN-Q15 is pending.

## Credentials

| Surface | Path | Credential |
|---|---|---|
| Agent tools | `/api/agent-tools/*` | Loopback `Host` (`127.0.0.1`, `localhost`), or `Authorization: Bearer $PACIOLI_AGENT_TOOL_TOKEN`. **The approver token is refused (403).** There is no decide tool. |
| Approver | `/api/approvals`, `/api/approvals/:id`, `/api/approvals/:id/decide` | `Authorization: Bearer $PACIOLI_APPROVER_TOKEN` always (no loopback exemption). **The agent token is refused (403).** No token: 401. |
| View (read-only) | `/api/view/*`, GET only ([VIEW.md](VIEW.md)) | The same as the approver surface: `Authorization: Bearer $PACIOLI_APPROVER_TOKEN` always, **the agent token refused (403)**, no token or another token 401. Nothing there decides or writes. |

### Named approvers and viewers (#95)

The approver token above is the **owner's** key. The owner can also give people sign-ins of their own, per company:

| Kind | Token | What it may do |
|---|---|---|
| Named approver | `pacioli-approver-` + 64 hex | Everything the approver surface serves (decide, post approved UI requests, draft in the UI and ask for approval, every view), **as the person on the sign-in**: `approverId`, `draftedBy`, `askedBy` and `postedBy` are that name (another name: `VALIDATION_ERROR`), and the decision kind is `human`. Not the owner's routes. |
| Viewer | `pacioli-viewer-` + 64 hex | Reads only, on an allow-list (`VIEWER_VIEWS` in `approverHttp.ts`; [VIEW.md](VIEW.md), "Who reads"): the statements and supporting views (Donors too), `GET /api/approvals` and `/api/approvals/:id`, `/api/approvals/whoami` and `/api/session`. Every other route is 403 `VIEWER_NOT_ALLOWED`, including any added later. |

- **The owner's routes** (owner key only; a named approver gets 403 `OWNER_ONLY`): the sign-ins (`GET`/`POST /api/approvals/credentials`, `POST …/:id/revoke`, `GET …/:id/reads`), `POST /api/approvals/settings`, `POST /api/approvals/period-lock`, `/api/companies*`, `/api/agent-access*`, `/api/agent-token`, `/api/till/cashiers*`.
- **Tokens:** answered once when made, never stored: the file keeps the SHA-256 (`ApproverCredential.tokenDigest`). A lost one is revoked and made again. Making and revoking are approver actions (`credential_create`, `credential_revoke`), written in the same transaction as the row.
- **Who decided** is signed: a decision records `approverCredential` (`owner` or the `APC-…` id) inside the HMAC payload. Decisions are still signed with the company's approver key, so #87's key replacement and `earlierKey` apply to every approver's decisions alike. A named approver's decision stores and signs it; editing it in the file fails the signature. The owner key's decisions (and every row decided before #95) store none and sign byte for byte as before (v2–v5, batch-1/2/3); views read them as `owner`.
- **The owner's name** (`ownerApproverName`, `POST /api/approvals/settings`): once set, a Human decision with the owner key records that name, and any other is refused (`APPROVER_NAME_MISMATCH`), a named approver's included. A Delegate decides with the owner key as before.
- **Reads are recorded:** each read by a viewer or a named approver writes a `CredentialRead` row (credential, time, route, path, query) **before** it is answered; if the write fails the read is refused, 503 `READ_NOT_RECORDED`. The owner key's reads aren't recorded. The owner lists a sign-in's reads at `GET /api/approvals/credentials/:id/reads` (`limit`, `offset`, one page read from the database). Each row has `kind`: `view` (the route), `params` (an id from the path, and the query less paging and order) and `background`. `background` is set when the read is recorded, and covers the navigation's count polls (`limit=0`), session, whoami and the company view (read at every sign-in). Only the server's own markers count, never a client header. `background=hide` leaves those rows out (`total` counts what's kept, `hidden` what was left out); `show` (the default) is the whole record (r94).
- **Before a revoke**, `GET /api/approvals/credentials` gives each live approver's `openApprovals`: the ids a revoke now would lapse, in the order the revoke lists them (`[]` for a viewer or a revoked sign-in; r94).
- **Revocation** is from the next request (401 `approver_token_invalid` / `viewer_token_invalid`) and is never undone. Past decisions stay, still verify, and name the credential and the revocation date (`decision.credentialRevokedAt`). **An approval or batch a revoked approver approved that hasn't posted lapses** (lead r93): an approval event `lapsed`, code `APPROVER_REVOKED`, listed in the revoke's answer (`lapsed`). It posts nothing (`APPROVAL_REQUIRED`, in those words), and asking again makes a new request for another approver. **A decide or post waiting in the company's queue when the revoke runs is refused there** (401 `APPROVER_TOKEN_INVALID`, agent-dev's reading S3-1): the router already queues a company's HTTP requests whole, and the check inside `decideApproval`, `decideBatch` and the UI's post covers any caller that skips the router. **And at post time** the gate and `submit_batch` treat an approval or batch whose `approverCredential` is revoked as a revoke lapse, whether or not a `lapsed` event was recorded.
- **The agent tools** refuse both kinds of sign-in, on loopback too. A company with a live named approver or viewer needs the agent's token on loopback, as with a cashier (#65).
- **Two people, one agent** (P2): the owner may say whom the company's agent drafts for (`agentDraftsFor`: `owner` or a named approver's `APC-…`, on `POST /api/approvals/settings`). An agent's request then records it (`draftedFor`, signed with the decision; views add `draftedForName`, and `decision.approverCredentialName` for whoever decided, r94), and that person's own Human approval of it is a self-approval: refused under `requireSecondApprover` (`SECOND_APPROVER_REQUIRED`: "This company requires a second approver: you can't approve what you drafted, or what the agent drafted for you. Nothing was approved or posted.", whose draft it was in `details`), recorded `selfApproved` otherwise. If the owner changes `agentDraftsFor` while a request waits and the agent asks again, the newer request stands and the older is superseded: a single approval's `status: superseded`, a batch's `supersededBy` (r94). Empty (the default): as before #95. A Delegate's decision is unchanged.

- `PACIOLI_APPROVER_TOKEN` must be at least 24 characters and must differ from `PACIOLI_AGENT_TOOL_TOKEN`. Otherwise the approver surface answers `APPROVER_SURFACE_DISABLED`, and nothing can be posted, because approvals cannot be verified.
- Tokens are compared in constant time.
- Generate a token with `openssl rand -hex 32`.

### First run of a plugin install (Spike 07)

A developer install's person reads `<data dir>/approver.token`. A plugin install (`plugin/README.md`) is for someone who never opens that folder, so the app shows the token to the Human **once**:

- **Paths:** `GET /setup` (the page), `GET /api/setup` (the state) and `POST /api/setup/claim`. They exist only in plugin mode; a developer install answers 404.
- **Credential:** none. The claim must be a same-origin request from the page in a browser: `Sec-Fetch-Site: same-origin`, and an `Origin` that is this server on the loopback address. **Any `Authorization` header is refused (403).**

1. Until the token has been shown, `/` redirects to `/setup`. The page holds no token.
2. The claim marks the token shown (`approver.claimed`, created O_EXCL, mode 0600) **before** it answers with the token.
3. Every later claim answers 410 `already_shown` with the time. `/api/health` reports `setup: { firstRun: "pending" | "shown", shownAt }`.
4. Reset needs the data folder:
   - move `approver.claimed` away to show the same token again;
   - or move both `approver.claimed` and `approver.token` away for a new token. Approvals given with the old token for drafts not yet posted then need giving again (below, "Token rotation").

**Agents never open `/setup` or call `/api/setup/*`.** An agent that takes the token first leaves the token marked shown. The Human then sees "already shown" instead of the token, and has to reset it.

## What this protects against (one machine)

1. **An agent limited to the tool API approving its own work.** This is the main case: an LLM agent, or a prompt-injected tool call, talking to `/api/agent-tools`.
   - No agent tool decides.
   - The agent surface refuses the approver token, so an agent that was wrongly handed it is caught rather than silently empowered.
   - The decide endpoint refuses the agent's credentials.
2. **Bait and switch.** The agent gets content A approved, changes the draft to B, then submits. The hash binding refuses it. The same happens when a master-data change, such as a tax rate, would change what posts. Content is checked at request time and at decision time on the content as it would be written, and by the gate on the content actually being written. The core's `LedgerPosting` refuses ledger rows if the content changed after the gate allowed it.
3. **Forged or edited approval rows.** These are changes made by something with write access to the SQLite file but without the approver token:
   - **Status flipped to `approved`.** The HMAC signature does not verify, so the gate answers `APPROVAL_INVALID`.
   - **Recorded decision reason rewritten.** The signature covers the reason, so this has the same effect.
   - **Snapshot swapped.** The snapshot is what the approver is shown. It must hash to `contentHash`; if it does not, the approval shows `effectiveStatus: "invalid"` (and a warning in `yarn approvals show`), decide refuses with `APPROVAL_INVALID`, and so does the gate.
   - Unit tests cover all three.
4. **Silent history rewrites.** Approvals, decisions, posting records and every agent call (`AgentToolCall`: agent id, reason, request, response) are kept in the company file and can be listed.
5. **Replay.** Retrying a write with the same idempotency key returns the original result. A decision cannot be flipped, and an approval is consumed by the posting it authorised.
6. **A what-if copy taken for the books** (issue 234). A copy (`create_whatif`, [README](README.md#what-if-copies-issue-234)) carries a marker table, and the books' open path, the launcher's backup and unarchive read every company file for it before connecting: a copy renamed to `pacioli.books.db`, moved into `companies/<id>/`, restored by hand or pointed at by `PACIOLI_DB` is refused (`WHATIF_FILE_NOT_BOOKS`, `whatif_copy`), and so is one whose marker was dropped but which holds a copy's postings (an AuditRecord `WhatIfPosted`, which nothing in the books can write; never a document's name). The refusal names the file, the reason, the evidence and the way out, and a refused main leaves the server at the company list, the other companies open. Making a copy lapses every open approval in it (`WHATIF_COPY`) and revokes its sign-ins. Like every in-file check, a person editing the SQLite file by hand can defeat it (item 1 below).

## What it does not protect against

1. **An agent running as the same OS user, with a shell.** It can read the server's environment (`ps eww <pid>` on macOS, `/proc/<pid>/environ` on Linux) or any file holding the token. It can also edit `pacioli.books.db` directly, or attach a debugger to the server. Token separation is a **policy boundary for API-limited agents, not a security boundary against a local process with the same privileges.** For that:
   - Run the server and its approver token under a different OS user than the agent.
   - Keep the agent's shell out of the server user's home and data directory.
   - Use a sandbox that only allows the agent to reach the HTTP port.
   - With all of that, a rule can also ask for a passkey on the approver's own device (Passkeys, above, with what they don't stop).
2. **A compromised approver.** Whoever holds the approver token can approve anything. With the owner key, `approverId` is asserted by the key holder (once `ownerApproverName` is set, only that name or a Delegate); a named approver's sign-in (#95) binds the name to the person's own token. The owner key can still make sign-ins, so whoever holds it can act as anyone it makes.
   - **`agentDraftsFor` is the owner's statement, not proof** (#95 P2). The agent's key is the company's, bound to a workspace, never to a person: someone can run the agent from another person's workspace, and Pacioli can't tell. With the setting empty, Pacioli doesn't know for whom the agent drafted, and a second-approver rule doesn't stop a person approving what they had the agent draft. **A Delegate is outside this rule:** it decides under its mandate, not as one of the company's people, so `draftedFor` never makes its approval a self-approval (today's gate for Delegates, unchanged; lead, `core-r93-95-calls-answer.md`).
3. **Token rotation (replacing the approver key).**
   - Approvals signed with an old token stop verifying, so approved but unposted drafts need a new approval after rotation.
   - Posted documents are unaffected.
   - `keyId` on each decision records which key signed it. #87: a decision that names a key other than today's is said as one (`signatureCheck: "earlierKey"`, "Decided with an earlier approver key, replaced since"), not as tampered. Its other states stay (`posted`, `lapsed`, `unused`, `stale`). An approved one not posted reads `effectiveStatus: "unverifiable"` and posts nothing: the gate answers `APPROVAL_INVALID` with `signature: "earlierKey"` and says to ask again. `request_approval` for the same draft then makes a new request (a till session's batch is requested again at closing), and an approver approves that one. In the approval UI, the owner's till session page offers "Request again" for such a batch, and a draft made in the approval UI is asked for again from its approval's page (verifier-2 r117).
   - `invalid` stays for a signature that fails under the key it names (today's), and for one signed with another open company's key (a copy from its file). An approved one that reads `invalid` posts nothing either, so asking again (`request_approval`, `request_batch_approval`) makes a new request too (lead r167); the invalid one stays as it is.
   - A decision with no `keyId` (a row written without one) that today's key doesn't verify reads `signatureCheck: "noKey"`: unchecked, not tampered, and the same as `earlierKey` otherwise.
   - `keyId` isn't signed: editing it to name another key turns `invalid` into `earlierKey`, and still posts nothing.
   - **Recorded at the start** (#87 3c, lead r170): each open company keeps the id of the key it last ran with (`ApproverKey.keyId`, a hash, never the key). A start with a different key records one approver action, `approver_key_replaced`, by `approverKind: "system"` (`approverId: "pacioli"`), with `detail: { from, to }`, the two ids and nothing else; Settings' log says "Approver key replaced: from → to". The same key again records nothing. A file with no stored id takes the newest decision's `keyId` as the last one, so a key replaced since that decision is recorded too. Nothing is recorded for a key changed while no decision and no stored id exist.
4. **Code that builds its own `Fyo` and registers its own gate**, or turns `requirePostingApproval` off in the file. Since Spike 03 the check is in the core: the server's in-process `doc.submit()` meets the gate, and code that registers none (Frappe Books' desktop app, for example) cannot post at all while approval is required. A gate is registered once per `Fyo` and cannot be swapped afterwards, but a separate script with file access can open the company with a gate of its own. That is the same-OS-user case of item 1.
5. **Network exposure.** The server binds `127.0.0.1`. Anyone who exposes it through a proxy should require TLS. The tokens are bearer secrets.
6. **What the approver reads.** The snapshot is verified against the hash, and the hash is of the content as it would post. The approver still has to read it. `yarn approvals show` and the approval UI show the lines, taxes and totals before you decide.
7. **A browser the agent drives.** The approval UI keeps the token in the tab's `sessionStorage`. An agent that controls that browser (for example through a browser automation session) can read it. Sign in only in a browser window the agent does not drive. This is the same-OS-user case of item 1.

## Human CLI

```sh
export PACIOLI_APPROVER_TOKEN=...            # same value the server runs with
yarn approvals list                         # pending approvals
yarn approvals show APR-0007                # what exactly would be posted
yarn approvals approve APR-0007 --reason "matches PO 4411"
yarn approvals reject  APR-0008 --reason "duplicate bill"
yarn approvals show APB-0002 [--items]      # a batch: summary per account, date range, batch hash
yarn approvals approve APB-0002 --reason "2025 opening balances, checked against the trial balance"
```

The approver id defaults to `PACIOLI_APPROVER_ID`, then the OS user name, and `--kind` defaults to `human`. Use `--kind delegate --approver <delegate-id>` when a Delegate decides. Wiring approvals to RealTimeX approval cards was dropped from Spike 03 by the Human (no supported host path yet; see `team/agent-dev/notes-spike-03.md`). The approver surface is the approver token, used by this CLI or by the approval UI below.

## Approval UI (Spike 06)

The server serves a web page at `/`: the same approver surface, for a person. It is also the Local App's home page (`local-app/README.md`). Build it with `yarn ui:build` (the Local App build does this itself).

- **Sign in.** The page asks for the approver token (the contents of `<data dir>/approver.token`, by default `~/.pacioli/approver.token`) and the approver's name. It checks the token with a harmless read (`GET /api/approvals?status=pending&limit=1`). A wrong token is refused with the server's message, and the agent token is refused as the agent's. Sign out clears it.
- **List (the inbox, task 70).** Two tabs, from `GET /api/approvals?kind=all`:
  - **Waiting for you** opens first, oldest first, with its count. **Decided** is newest first, with one filter: each word a decided row's badge can show (Approved, Posted, Not used, Asked again, Needs a new request, Superseded, Rejected …) or Self-approved. Old addresses (`?status=pending`, `?status=self-approved` …) open the right tab. The action filter (post, cancel, confirm an order) is in both.
  - **Each row:** what ("5 sales invoices"; a single: "Sales invoice SINV-1007"), the total and currency, who ("Blue Door Café and 4 more"), the dates, when it was asked, then the agent's note, clamped to two lines and marked "Agent:". All of it comes from the request's `overview`, read from the signed snapshots. A batch with mixed types or currencies has no one total: each type shows its own.
  - **Decided rows** name who decided (a Delegate is said to be one) and, for a batch, how many of its documents posted.
  - **Review the oldest** is the primary action. 100 rows at a time, then Show more.
  - Unbalanced totals or documents, integrity problems, changed drafts and lapsed approvals are flagged in the list already.
- **Batch detail** (`GET /api/approvals/APB-n?snapshots=1`). The stored summary: documents by type, date range, and debit and credit per account with totals. Totals that do not balance are shown as an error with the difference. Also the batch hash and its integrity, documents that changed since the request, documents that do not balance, and documents summarised in part. Then the documents in posting order, each opening its stored snapshot: ledger lines with account, party, debit and credit, plus the currency, foreign amount and rate on foreign-currency lines. Invoice items and taxes and payment references are shown too.
- **Single approval detail** (`GET /api/approvals/APR-n`). The same for one document, including whether the document changed since the request and a CANCEL banner for cancel approvals.
- **Decide.** Approve or Reject, with a required reason. Afterwards the UI shows the recorded decision: who, when, the reason, and whether the signature is valid. A decided request shows its decision and cannot be decided again from the UI.
  - **Deciding as.** "Human" is the default; it sends `approverKind: "human"` with the name given at sign-in as `approverId`. "Delegate" sends `approverKind: "delegate"` with a delegate id (for example `pacioli-lead`) as `approverId`. It also needs "on whose authority", which is stored at the start of the reason: `On the authority of <authority>: <reason>`, always in English.
  - **The confirm step** repeats the id, the document count and the totals, and who decides ("As Delegate: pacioli-lead").
  - **Labels.** The detail labels every decision with its kind and id: "Human: …" or "Delegate: …". The list names the decider ("by Lan", "by the Delegate pacioli-lead").
  - **Who may decide.** A Delegate decides with the same approver token, so the token holder chooses the kind, as with `yarn approvals --kind delegate`. The kind records who decided; it grants nothing. The agent token is refused whatever kind it claims. Pacioli takes the kind as sent and never reads it from the id: an id such as `delegate:pacioli-lead` sent with `approverKind: "human"` is stored as a Human's decision. So a Delegate always sends `delegate` (the UI's "Delegate", `--kind delegate`); the record can't tell otherwise.
- **Approve is withheld** when the batch fails its integrity check or is invalid, when a document changed since the request, or when a document does not balance. Reject stays available. The server enforces its own rules regardless. This only makes the UI stricter.
- **Money.** Amounts are exact decimal strings, never floats. They are grouped by thousands, shown with the currency's decimals (VND 0, USD 2), and right-aligned. Non-zero digits beyond those decimals are shown, never rounded away. Account and party names are shown as stored. Labels go through one translation table (`ui/src/lib/i18n.ts`), in English and Vietnamese.

What the UI does not change:
- The UI is static files (`ui/dist`, served at `/` and `/assets/*`). No route it adds reads or writes data, and none decides.
- Every call goes to `/api/approvals` with `Authorization: Bearer <approver token>`, or to `/api/health`. There is no loopback exemption and no token in the page, the build or any response. The one exception is a plugin install's first run: one answer from `POST /api/setup/claim`, given once ("First run of a plugin install", above).
- The token is kept in memory and in `sessionStorage` (this tab, until sign-out or the tab closes). It is never in `localStorage` or a cookie.
- What the page shows is the stored summary and snapshots, never a recomputation from live drafts. The one check the page runs itself, a journal entry whose stored lines do not add up, is computed from the stored snapshot. It only adds a warning.

`ui/scripts/browser-check.mjs` drives the UI against a running server on a synthetic company and saves screenshots.

### Read-only views (Spike 06 WP5)

Signed in, the UI also shows the books, read-only, from the `/api/view/…` routes ([VIEW.md](VIEW.md)). Those routes take the same approver token and refuse the agent token. Nothing on these pages posts, edits or decides.

| Page | Route in the UI | API |
|---|---|---|
| Home: the company, what waits for approval, bank accounts (the ledger; the latest statement next to the books on its date; a difference, as the API states it after the reconciling items, is a warning), the agent's last actions | `#/` | `company`, `/api/approvals`, `bank`, `agent-actions` |
| Trial balance: a period, plain or TT133, each account (a TT133 group too) linking to its ledger | `#/tb` | `trial-balance` |
| Account ledger: opening, posted lines with the running balance, closing, and the foreign amounts and balance on a foreign account. A group shows the leaf account on each line. Each line opens its document. | `#/ledger?account=` | `ledger` |
| Document (sales and purchase invoices, payments, journal entries): status (an invoice's payment status too), content (the same renderer as an approval; a journal entry's lines, an invoice's items and taxes, a payment's cash and party accounts), the ledger entries it posted (reversed rows struck through), and the approvals and batches it went through | `#/doc/<schema>/<name>` | `document` |
| Bank: per account, statement lines filtered by matched or not matched, each match linking to its document (a match to a draft says so) | `#/bank` | `bank`, `bank/lines` |
| VAT lists: sales or purchases for a period, totals by rate | `#/vat` | `vat-invoices` |
| Agent activity: newest first, paged, each action linking to what it touched | `#/activity` | `agent-actions` |

Balances, totals and differences are shown as the API returns them. The only arithmetic in the browser is a consistency check of a ledger against itself: the opening, plus every line, must give each running balance and the closing, in the company currency and on a foreign account in its own. If it doesn't, the page shows a warning. The approvals list moved from `#/` to `#/approvals`.

## A household owner's answers (#138)

- `POST /api/approvals/household-owner-answer` `{ schemaName, name, answer, approverId, approverKind, reason }` (#138): whether an entry of a household is the owner's own money (`owner`), the business's (`business`), or the answer taken back (`undone`). The owner's or a named approver's; no agent tool sets one. `approverKind` is recorded as given (`human`, or `delegate` for a Delegate with the owner's key); a named approver's is always `human`. Recorded as `answer_household_owner_money`. Posts, approves and cancels nothing. Refused for an entry Pacioli doesn't ask about (`NOT_ASKED`), and for one whose cancel is waiting or approved (`CORRECTION_WAITING`). Answers `{ ownerAnswer: { schemaName, name, answer, changed, actionId } }`.

## Answers about a purchase bill (issue 293)

- `POST /api/approvals/purchase-payment-answer` `{ about, answer, bills: [{ invoice, day, dueDate? }], daysAfter?, payment?, day?, inWriting?, papers?, approverId, approverKind }`, in Vietnam: when a purchase bill of 5 million đồng or more was due by contract (`about: dueDate`; `agreed`, `noneAgreed`), or how a payment was made whose account doesn't say cash or bank (`about: payment`; `bank`, `cash`, `setOffGoods`, `setOffDebt`, `thirdParty`, `employee`); `undone` takes the answer back. The owner's or a named approver's; no agent tool gives one. `approverKind` is recorded as given, a Delegate as a Delegate.
- A set-off, a third party and an employee only from a person (`NEEDS_PERSON`), with the `day` it counts from and the `papers`; a Delegate can't replace or take back such an answer either. That goes by the `approverKind` declared, as elsewhere on this surface: the owner's key proves the owner's sign-in, not who holds it. `agreed` only with `inWriting` (`NOT_IN_WRITING`) and the `papers`.
- Up to 100 bills of one supplier in one answer, only with `agreed` and `daysAfter`: each with the `dueDate` the page showed, and one that isn't that many days after its bill refuses all.
- Refused, with nothing recorded, for a bill or a payment Pacioli doesn't ask about (`NOT_ASKED`; also an entry partly in cash, a row `withCash`: one answer would hide the cash the books show), one changed since the page showed it (`BILL_CHANGED`), and with nothing to take back (`NOTHING_TO_UNDO`).
- One `answer_purchase_payment` ApproverAction plus one PurchasePaymentAnswer row for each bill. Rows are only added; the latest counts, for as long as the bill and the payment stay posted. It moves a bill between the lists of `notByBank` and names it in `answered` of every period whose lists it changes; cash that it allows, of the same supplier and day, is there with its amount (`restInCash`). It changes no figure of a return, posts nothing, and a locked period takes one. Answers `{ changed, bills, actionId }`.

## Control finding answers and sign-offs (issue 237 round 3)

- `POST /api/approvals/control-finding-answer` `{ fromDate, toDate, fingerprint, answer: dismissed | undone, category?, note, approverId, approverKind }`: a person dismisses a control finding of that period, or takes the dismissal back. The owner's key or a named approver (in their sign-in's name); never the agent's key, never a Delegate (`NEEDS_PERSON`). One ApproverAction plus one ControlFindingAnswer row. See README, Control findings.
- `POST /api/approvals/fixed-asset-match` `{ answer: matched | unmatched, entry, account, fingerprint?, entryAmount?, allocations?, acknowledge?, match?, note, approverId, approverKind }` (#246 round 2): a person matches a posted entry naming no asset to fixed assets, or takes the match back (`match`, its id as read, is then required: only that match is taken back). The owner's key or a named approver (in their sign-in's name); never the agent's key, a viewer or a cashier, never a Delegate (`NEEDS_PERSON`). One ApproverAction (`match_fixed_asset_entry` / `unmatch_fixed_asset_entry`) plus one FixedAssetMatch row. See README, Matching posted entries to assets.
- `POST /api/approvals/loyalty-points-correction` `{ sale, points, currencyWasWhy?, reason, approverId, approverKind }` (issue 290): the owner corrects the points of a posted sale in another currency to the program's rule. `points` is the number shown; when it is another one by now, `CONFLICT` (`POINTS_CHANGED`) and nothing is written. `currencyWasWhy: true` is required for a sale that earned none. The owner's key only, as a Human: a named approver, a viewer, the agent's key and a Delegate are refused. Point entries, which never post, plus one ApproverAction (`correct_loyalty_points`), together or not at all. See README, issue 290.
- `POST /api/approvals/put-lines-back` `{ invoices: [{ schemaName, name }], reason, approverId, approverKind }` (issue 384): the owner puts the lines of posted invoices back to what was approved, where a version up to 0.4.57 had changed them. At most 1,000 invoices. The owner's key only, as a Human: a named approver, a viewer, the agent's key and a Delegate are refused. Only from the one approval, or batch item, that the invoice posted with, and only if its signature verifies and all else is as approved: amounts, tax rows, totals, the ledger, and the approved prices and discounts come to them. Only a signature that today's key verifies counts, as for a posting: one decided with a key replaced since is `keyReplaced`, and its lines stay. If a passkey signed the decision too, that has to have held when it was decided; revoked since, it still counts, as the invoice is posted. While the passkeys are damaged it is `passkeysDamaged`. Nothing posts and none of those is written. Afterwards the invoice has the approved content again, by its hash, or nothing is written. Each invoice by itself: `{ changed, invoices: [{ schemaName, name, why, actionId? }] }`, `changed` false where none was put back, `why` null where it was put back, else `noApproval`, `notGenuine`, `keyReplaced`, `passkeysDamaged`, `otherAmounts`, `discountUnclear`, `tillOpen` (a return of it that the till paid out hasn't posted: its session posts first) or `nothingMoved`. One ApproverAction (`put_lines_back`) and one AuditRecord (`InvoiceLinesPutBack`, with both sides) per invoice.
- `POST /api/approvals/control-signoff` `{ fromDate, toDate, note, digest, approverId, approverKind }`: a person signs off the period's review. The list is computed again in the write's transaction; another digest is `CONFLICT`. One ApproverAction plus one ControlSignOff row holding the list. Both tables are insert-only.

## Donor values and letters (#91)

Three approver-token POSTs for the Donors page. None posts or changes an approval; each change leaves an `AuditRecord`.

- `POST /api/approvals/contribution-value` `{ schemaName, name, row?, value, description?, approverId, approverKind, reason }`: a contribution line's value in return, as `set_contribution_value`. Answers `{ contributionValue }`.
- `POST /api/approvals/donor-settlement-purpose` `{ invoice, sourceType, sourceName, sourceRow, purpose, evidence, approverId, approverKind, reason }` (#220): the **owner** classifies one posted settlement allocation's non-cash part as `processor_fee`, `forgiven`, or `unknown`, with an evidence note. A named approver gets `OWNER_ONLY`; a viewer or the agent key is refused. The decision is dated, audited, and correctable, and changes no posting. An unclassified legacy amount holds a letter containing that gift. Answers `{ settlementPurpose }`.
- `POST /api/approvals/donor-restrictions` `{ action: "create" | "update", name, purpose, kind?, availableFrom?, donor?, longLivedAssets?, disabled?, approverId, approverKind, reason }` (core2 r169, #90): the restriction form. The **owner** only (a named approver: 403 `OWNER_ONLY`; a viewer: 403 `VIEWER_NOT_ALLOWED`; the agent key: 403). It is `create_donor_restriction` / `update_donor_restriction`, audited, and posts nothing; `disabled` retires one or brings it back. Answers `{ restriction, changed?, auditRecord }`.
- `POST /api/approvals/donor-letter` `{ party, year, approverId, approverKind, reason }`: the donor's letter for the year, as `print_donor_letter`, recorded as produced. Answers `{ letter }` (`pdfBase64`, `fileName`, `sha256`, `acknowledgment`, `covered`).

The agent token is refused (403), as on every approver route.

