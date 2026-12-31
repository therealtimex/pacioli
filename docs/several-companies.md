# Several companies in one Pacioli

One Pacioli installation can keep the books of several companies. Each company has its own file, its own tokens, its own approvals and its own backups. A token reaches exactly one company. One company's books are never shown to another company's token.

With a single company, nothing on this page changes anything: Pacioli works as it always has.

## The companies and their folders

- **The installation's own company** is called `main`. It is the company file in the data folder, made on the setup page (or at the first start), as before.
- **Each further company** is a folder in the data folder:

  ```
  <data folder>/
    pacioli.books.db        main's books
    approver.token          main's approver token (the Human's)
    agent.token             main's agent token (its agent's)
    sources/                main's attached source files, by hash
    backups/                main's backups
      sources/              its source files, kept with the backups
    companies/
      example-vn/           a further company, id "example-vn"
        pacioli.books.db
        approver.token
        agent.token
        sources/
        backups/
          sources/
  ```

- **Back up the whole data folder,** `sources/` and `backups/` included. Each company's source files stay in its own folder: its backups keep its files, never another company's.

- **An id** is lowercase letters, digits and hyphens: it starts with a letter or digit, it's at most 40 characters, and it is never `main`.
- **Modes:** each company folder is 0700, and its company file and token files are 0600. Pacioli won't start while main's `approver.token` or `agent.token` can be read by group or other users: it names the file and says `chmod 600 <file>`.
- **At every start,** Pacioli opens each folder under `companies/` that has a company file and both tokens. A folder that can't be opened is listed as **broken**, with a reason:

  | Reason | Means |
  |---|---|
  | `incomplete` | no company file, or a token missing or shorter than 24 characters |
  | `company_limit` | more companies than `PACIOLI_MAX_OPEN_COMPANIES` (below) |
  | `open_failed` | the file didn't open (the error is in the server's log) |
| `whatif_copy` | the company file is a what-if copy (issue 234), which never opens as a company's books: put the company's own file back, or restore one from `backups/`. The owner's list gives the file, the marker found and the way out (`message`). If it is main's file, Pacioli still starts: main is listed here and the other companies open |
| `update_cut_off` | an update of the file's tables was cut off (a power cut, a kill) before v0.4.69, and the file was opened again since: rows of a table are only in a leftover table of the same file. Nothing is changed or deleted. (A leftover from before the table was replaced stops nothing, also after some time with an older version: Pacioli knows it by a row that both have, made at the same moment. One whose rows are all in the table is deleted at the start, and the server's log says so.) The owner's list names the table, how many rows, and the latest backup that has them (`message`). Keep a copy of the file before a backup takes its place. It can also be no loss at all: see [A file refused with `update_cut_off`](#a-file-refused-with-update_cut_off). If it is main's file, Pacioli still starts, as above |
| `duplicate_tokens` | two or more folders with a company file hold the same token (a copied company folder): none of them is opened, whatever their order or the open-company limit, and the log names them all; move all but one aside and restart. A copy of main's folder (main's token files and a company file) is `duplicate_tokens` too, and is never opened, so nothing touches its file; main itself always opens. A copy without a company file is only `incomplete`, and the real company still opens |

  A broken folder's tokens are refused (401 `company_token_required`), like an archived company's, so they never reach `main`'s books when `main` is the only company open.

## A file refused with `update_cut_off`

For whoever set up Pacioli. Rows are only in the leftover table, for one of two reasons, and Pacioli can't tell which:

- **They are lost.** The update was cut off after the table was dropped, and an empty one took its place.
- **Somebody deleted them.** The update was cut off before that, the company went back to an older version, and there every row from before the update was deleted, for example a test invoice, and others were entered.

**Don't open the file with an older version meanwhile.** It would open, and a later update there can delete the rows for good.

The message names the file and the table. The steps below are for `SalesInvoice`; put the named table in its place. They use `sqlite3` (part of macOS; on Linux, the package `sqlite3`).

1. **Stop Pacioli, and copy the whole company folder** to a place outside the data folder. Keep that copy: step 5 deletes the leftover from the file.

2. **Look at both tables.** `cd` to the company folder first. The first list is what the leftover has, the second what the table has:

   ```sh
   sqlite3 -header -column pacioli.books.db 'select * from "__SalesInvoice"'
   sqlite3 -header -column pacioli.books.db 'select * from "SalesInvoice"'
   ```

3. **Look for what still belongs to the missing rows.** Deleting an invoice deletes its lines and its ledger rows too; a cut-off update leaves them. For an invoice, a bill, a payment or an entry (the lines are in `SalesInvoiceItem`, `PurchaseInvoiceItem`, `PaymentFor`, `JournalEntryAccount`):

   ```sh
   sqlite3 -header -column pacioli.books.db '
     with missing as (select name from "__SalesInvoice" except select name from "SalesInvoice")
     select (select count(*) from missing) as missing,
       (select count(*) from "SalesInvoiceItem" where parent in missing) as lines,
       (select count(*) from "AccountingLedgerEntry"
          where referenceType = '"'SalesInvoice'"' and referenceName in missing) as ledger'
   ```

   If the named table is one of lines, look for their documents instead: a line whose document is still there may be lost, also when somebody entered lines in it again.

   ```sh
   sqlite3 -header -column pacioli.books.db '
     select name from "SalesInvoice" where name in (
       select parent from "__SalesInvoiceItem"
         where name not in (select name from "SalesInvoiceItem"))'
   ```

4. **Decide.** The rows were deleted by somebody only if **all** of this is so:
   - the company was used in an older version after the update that was cut off;
   - whoever did that knows each of the missing rows and says that they deleted it;
   - step 3 finds nothing: `missing` isn't 0, `lines` and `ledger` are 0, or, for lines, no document.

   Anything else is a loss, or may be one. Then **don't do step 5:** the leftover has the rows. A backup that has them too is named in the message; it lacks what was entered after it was made. Ask for help with the message and the numbers from step 3, not with the file: it holds the company's books. Another table (accounts, customers) has no lines to look for: without a clear answer to the second point, take it for a loss.

5. **Only if they were deleted by somebody,** delete the leftover, and start Pacioli:

   ```sh
   sqlite3 pacioli.books.db 'drop table "__SalesInvoice"'
   ```

   If Pacioli then names another table, begin again at step 2 with that one. When the company is open, compare its list of invoices with the second list of step 2.

## The owner, and making a company

- **The owner is whoever holds `main`'s approver token.** Only the owner makes companies.
- **To make one:** `POST /api/companies` with `main`'s approver token.
  - **Required:** an `id`, `companyName` and `country`.
  - **Optional, as on the setup page:** `currency`, `fullname`, `email`, `bankName`, `fiscalYearStart`, `fiscalYearEnd`, `chartOfAccounts` and `timeZone` (#84: an IANA name; without it, the country's zone, or none for a country with several).

  ```sh
  curl -s http://localhost:<port>/api/companies \
    -H "authorization: Bearer <main's approver token>" \
    -H 'content-type: application/json' \
    -d '{"id":"example-vn","companyName":"Công ty Ví Dụ","country":"Vietnam"}'
  ```

- **The answer:** the new company (`id`, `name`, `currency`, `country`) and its **two tokens**.
  - **The tokens are shown in this answer.** Keep the approver token like `main`'s, in a password manager. The owner can show either again later, on purpose and recorded (below and #64).
  - Give the agent token to that company's agent.
  - **When this makes the second open company,** the answer also has `agentKeysNowRequired: true`. From now on every agent needs its own company's agent token, `main`'s agent too: until now it could call on the loopback address without one. `POST /api/companies/<id>/unarchive` says the same when it brings the open companies from one to two.
  - Both stay in the company's folder (0600). Anyone who can read that folder can read them, as for `main`.
- **Refusals:**

  | Answer | When |
  |---|---|
  | 403 `owner_only` | any other company's approver token |
  | 403 | an agent token |
  | 400 `company_fields` | `companyName` or `country` missing |
  | 400 `company_id` | a bad id |
  | 409 `company_exists` | the id is taken |
  | 503 `company_limit` | at the limit |
  | 409 `no_data_dir` | before `main` is on a file: on a new install, make `main` on the setup page first |

- **No restart is needed:** the new company answers at once.

## Which token reaches which company

**Every token belongs to one company, and the token decides which company a request is for.**

| Who | Token |
|---|---|
| The Human, approving for `main` | `main`'s approver token (`approver.token` in the data folder, shown once on the setup page) |
| The Human, approving for a further company | that company's approver token (shown once when it was made) |
| `main`'s agent | `main`'s agent token: shown on **Connect your agent** (or `POST /api/agent-token`); also `<data folder>/agent.token` (made once by the launcher, 0600), or `PACIOLI_AGENT_TOOL_TOKEN` if that is set |
| A further company's agent | that company's agent token: shown by the owner (**Show agent key** on Companies, or `POST /api/companies/<id>/agent-token`) or on that company's **Connect your agent**; also `<data folder>/companies/<id>/agent.token` |

- **With one company,** an agent on the loopback address still needs no token, until the company has a live cashier (#65, below). Sending it anyway always works.
- **With several companies,** every agent call must carry its company's agent token. Without one, or with a token that is no company's, the answer is **401** `{ "error": { "code": "company_token_required", … } }`: the server's envelope, not the agent tools' `success: false` one. It is never taken as `main`.
- **An approver token is never an agent credential:** on the agent tools it is refused (403, `FORBIDDEN`).
- **An agent token can't approve,** and can't reach the approver surface.
- **`X-Pacioli-Company: <id>`** may be sent with a request (scripts, `yarn approvals`). If it names another company than the token's, the answer is **403 `company_mismatch`** and nothing is read.
- **`GET /api/session`** with an approver token answers which company it is for: `{ "company": { "id", "name", "currency", "country", "timeZone", "timeZoneSource" } }`. The zone (#84) is the one `get_company_context` gives, so a cashier, who can't open the company view, gets it here too.
- **`GET /api/companies`:**
  - with `main`'s approver token: every company, and the broken folders with their reasons;
  - with any other company's: only its own.
  - Each row carries that company's `timeZone` and `timeZoneSource` (#84), as its session does.
- **Routes that take no token** (`/health`, `/api/health`, the setup routes, the page itself) still answer with several companies, and name none. `GET /api/health` (the one an agent checks) then answers `"company": null` and `"companies": <n>`; the host's `/health` answers `{ "ok": true, "companies": <n> }`.
- **While the companies open** (at a start, `main` first and then the folders; lead r82): no company is named yet. `GET /api/health` answers 200 `"company": null, "companiesOpening": true`; `/health` answers `{ "ok": true, "companiesOpening": true }`. Every route that takes a token answers 503 `core_not_ready` ("retry shortly") until every folder has opened or been refused, so a further company's token is never taken as `main`'s. It stays healthy because the host's update check waits only for `main`, as before.

## The agent's refused calls, and handing over its key (#68)

Once a company has a live cashier, or the installation keeps several companies, an agent without its key is refused. Pacioli records those refusals, so the owner sees them, and lets the approver show the agent's key to hand it over.

- **What's recorded,** on the agent tools only:

  | Reason | The answer the caller gets (unchanged) | Kept in |
  |---|---|---|
  | `cashier_sign_ins` | 401 `UNAUTHORIZED`, `details.reason: "cashier_sign_ins"` (loopback, the company has a live cashier) | the company's record |
  | `agent_key_always` | 401 `UNAUTHORIZED`, `details.reason: "agent_key_always"` (loopback, the owner's setting "Agents always need their key" is on, issue 363) | the company's record |
  | `approver_key` | 403 `FORBIDDEN`, `details.reason: "approver_key"` (the approver token sent to the agent tools) | the company's record |
  | `owner_key` | 403 `FORBIDDEN`, `details.reason: "owner_key"` (the key of a browser that the owner signed in with a password) | the company's record |
  | `cashier_key`, `viewer_key` | 403 `CASHIER_NOT_ALLOWED` or `VIEWER_NOT_ALLOWED`, with that `details.reason` (a cashier's or a viewer's key, live or not) | the company's record |
  | `remote_bad_key` | 401 `UNAUTHORIZED` (through a web server or a web address, or from another computer, `details.reason: "through_web_server"`: the agent token missing or wrong) | the company's record |
  | `no_key` | 401 `company_token_required`, no token sent | the installation's record |
  | `unknown_key` | 401 `company_token_required`, a token that is no company's | the installation's record |
  | `archived_company` | 401 `company_token_required`, an archived company's token | the installation's record, with that company's id |
  | `unopened_company` | 401 `company_token_required`, the token of a folder read at start and not opened | the installation's record, with that folder's id |

- **Not recorded: the tool manifest read without a key** (`GET /api/agent-tools`, no `Authorization`). Where a key is needed it's still refused (401: `company_token_required` with several companies, `UNAUTHORIZED` with one), but it asks for no company's data, and a check after a restart or a `curl` from the skill's first step sends it: recorded, it raised the owner's alert about a minute after each restart (lead r113). The manifest read with a key that is no company's is recorded (`unknown_key`, no tool), and so is every tool call.
- **What's kept:** the time, Pacioli's own code and reason, a count, whether a token was sent, and the tool's name when the manifest has that tool (else nothing). **Never** the token or any part or digest of it, the body, the caller's `agentId` or `reason`, the address or the headers. A token that is no company's is never matched to a company.
- **Bounded:** each record keeps one count per reason (and per refused folder) and its last 20 entries, repeats within a minute merged into one.
- **Where:** a 0600 JSON file, `agent-refusals.json`, in the company's folder (`main`'s in the data folder), and `installation-agent-refusals.json` in the data folder. It's written at most once a minute, and never into a company file. With `main` in memory (no data folder) the record isn't kept across a restart.
- **`GET /api/agent-access`** (the company's approver token) answers the company's record: `open` (refused since its agent last called with its key, or with a person's key among the run's refusals, and not dismissed), `count` and `firstAt` (of the latest run of refusals: since the resolve or dismissal before it), `last`, `byReason`, `keyInUseAt` (its agent's last call with its key), `dismissedAt`, `dismissedBy` (who closed it last: `approver`, or `key_replaced`, below; it stays after a new run opens, so whether the alert is up is `open`, never `dismissedBy`) and `recent`. With `main`'s approver token (the owner), `installation` too, with `companies` naming the refused folders it mentions (`archived`, `unopened`). Another company's approver never sees the installation's record.
- **The alert goes** when the company's agent calls with its key (except when its run of refusals includes `approver_key`, `owner_key`, `cashier_key` or `viewer_key`: that one stays until it's dismissed, since the agent's key doesn't replace a person's that got out), or on `POST /api/agent-access/dismiss` `{"scope":"company"|"installation","approverId","approverKind?","reason"}` (the installation's: the owner only, else 403 `owner_only`). The dismissal is recorded in that company's approver log: `agent_refusals_dismissed`. The installation's alert also goes 7 days after its last refusal. **An `approver_key` run also closes by itself, on a real replacement only:** when `main`'s record is first read after a start at which the launcher made `main` a new approver key (its `approver.token` was moved aside; the log says `created approver token …`), after the run's last refusal. It's kept as a dismissal by `key_replaced` (in the record, not the approver log, which records an approver's acts). A key file's time isn't read, so a restart, a touched file or a copy without its times leaves the alert up. A further company's key is made only with the company, so its alert is dismissed by the owner once the key is replaced.
- **Showing the agent's key:**
  - `POST /api/agent-token` `{"confirm":"show","approverId","approverKind?","reason"}` with a company's approver token answers `{company, agentToken}`: that company's own. It's recorded in that company's approver log: `agent_token_shown`, without the token. Without `"confirm":"show"`: 400 `confirm_required`.
  - The owner, for any open company (`main` too): `POST /api/companies/<id>/agent-token`, the same body. It answers `{id, agentToken}` and is recorded in `main`'s log (`agent_token_shown`). An archived company's is refused (409 `company_archived`).
- **In the UI (#68 P2):**
  - **Home** shows one alert per open record (the company's; the installation's for the owner), in words, with one action: **Connect your agent** for the company's reasons, **Companies** for the installation's. The code is under Details. **Dismiss** asks for a reason.
  - **Agent activity** lists the latest refused calls of both records under "Refused before reaching the books": time, tool, words, count, the code under Details. A failed action's common refusal is in words too, its code under Details.
  - **Connect your agent** (`#/agent-key`, the company's approver): whether the agent has sent its key, the key after a confirmation with a reason (Copy; in memory only, gone on Hide or when the page is left), and where it goes: the `Authorization: Bearer` header, or RealTimeX secrets (the agent gets the item's name, never the key in a chat).
  - **Cashiers:** before the first live cashier, the form says the agent will need its key (or that nothing changes, when it already sends it). After it, the dialog's second step links to Connect your agent.
  - **Companies:** every open company has **Show agent key**, `main` too. Before the first further company the form says every agent will need its own company's key. When one open company becomes two (made or unarchived), **Connect your agents** offers `main`'s agent key.
- **"Agents always need their key" (issue 363),** per company:
  - **On,** every call to the agent tools needs the company's agent key, on this computer too, whatever `Host` header it carries. A new company starts with it on: made on the setup page, added on Companies, or made at the start from environment variables (issue 372). An older company, and one made while there was no agent key, stays as it was until its owner turns it on.
  - **Off,** the other reasons still hold: several open companies, or sign-ins for cashiers, approvers or viewers. **Without the setting, never put Pacioli behind a proxy that passes `Host: localhost` on:** a call from elsewhere then looks like one from this computer.
  - **Who changes it:** the company's approver token, on **Connect your agent** or by `POST /api/agent-access/always` `{"always":true|false,"approverId","approverKind?","reason"}`. It's recorded in that company's approver log: `set_agent_key_always`. No agent tool can change it. With no agent key at all it can't be turned on (`details.reason: "no_agent_key"`).
  - **`GET /api/agent-access`** has it under `company.key`: `agentKeyRequired`, `because` (`several_companies`, `cashier_sign_ins`, `person_sign_ins`, `agent_key_always`), `stored` (`on`, `off`, `unreadable` or null), `keptOn` and `exists` (there is an agent key). The answer to an unarchive has `key` too. The agent reads `agentKeyRequired` and `keptOn` in `get_setup_status` and `get_company_context`.
  - **When a call last came without the key (issue 372):** `company.withoutKey` in the same answer, `at` and `answered` (false: refused), or null. Connect your agent says it, and says it again before the setting is turned on. A call with another key counts too; the bare tool list, the approver key and a call with several companies open that names none don't. Only the time and that yes or no are kept.
  - **When an older company file is put back,** its setting comes with it. So the last choice is also kept beside the company file, in `agent-key-always.json` (0600). If that says on and the file doesn't, agents still need the key (`keptOn`), and Home asks the owner to decide. A setting that can't be read counts as on. Without that file, the company file's own setting holds.
  - **What it doesn't do:** it keeps out callers that follow the rules, such as a browser, a till, a proxy or an agent set up wrongly. It's no wall against a program on this computer that can read the data folder: the key is in it.
- **One rule for showing keys (S3-8):** a key is shown when it's made. **Agent tokens can be shown again, on purpose, and each time is recorded**: an agent token can't approve or reach the approver surface. `main`'s approver token and cashier sign-ins are never shown again (reset `main`'s on the setup page; revoke a cashier's and make a new one). A further company's approver token can be shown again by the owner, recorded (#64).

## Approvals and posting, per company

- **Each company's approvals and batches are signed with its own approver token,** and verified with it.
- **A decision copied from one company's file into another's** doesn't post there. It is refused with `APPROVAL_INVALID` and shown as `invalid` while the company it came from is open. With that company closed, its key can't be told from an earlier key of this company's (#87): it reads "decided with an earlier approver key" (`unverifiable`), and is still refused. Nothing is written.
- **Each company drafts, requests approval, decides and posts in its own file only.** One company's approver token can't decide or post another company's approval.
- **`yarn approvals`** works on a further company with `--company <id>`: it reads `<data folder>/companies/<id>/approver.token` and says `X-Pacioli-Company: <id>`. Set `PACIOLI_DATA_DIR` to the data folder for a developer install.

  ```sh
  yarn approvals list --company example-vn
  ```

## Backups

- **At every start, before the server opens the files,** the launcher backs up `main` as before. Then it backs up each company folder the same way, into **its own** `companies/<id>/backups/`, with its own `last-opened.json`.
- **If any backup fails,** Pacioli does not start, and the message names the company.
- **A company made while Pacioli runs** has no `last-opened.json` yet. So the next start backs it up once ("no build recorded as having opened …"). After that it follows the build, like `main`.
- **To keep everything,** stop Pacioli and copy the whole data folder: every company's file, tokens and backups are in it. A company's file alone is not enough to check its approvals later: keep its `approver.token` with it. **Before you work in something that you put back,** read "You put something back from a backup" in the [known limits](known-limits.md#everybody-approvals-sign-ins-passkeys-copies-and-the-company-file).

## A copy of a company file (#376)

An owner can mark a company file as a copy, so that nobody takes it for the books. The mark is in the file and goes where the file goes.

- **A marked file sends nothing:** no e-invoice goes out, and the provider isn't asked about one.
- **Nobody is asked from it** about a transaction ([people your agent may ask](asking-people.md)).
- **Read only:** nothing is drafted, approved or posted in it, by nobody, and no comparison with other books is kept in it. Keys, sign-ins, backups and taking the mark off work.
- **Documents may be tried:** everything works as in any company, but only with an approver key and an agent key that Pacioli made for this copy ("Make new keys"). With any other key, also one that the books got later, it is read only. So an approval given in the copy is worth nothing in the books. Keys that you set by hand (`PACIOLI_APPROVER_TOKEN`, `PACIOLI_AGENT_TOOL_TOKEN`) can't be the copy's own: start Pacioli without them, so that it keeps the keys in `approver.token` and `agent.token`, and make new keys there. A company with passkeys can only be read, because a copy has the books' chain of them. Approval rules have to be confirmed once in the copy.
- **Everybody sees it:** a band on every page (with one company open, on the sign-in page too), a line at the top of every page of every PDF and of what the browser prints, and `COPY-<id>-` at the front of the name of each PDF, CSV and other file saved from it. Its columns stay as they are, and a file that somebody attached keeps its own name. `GET /api/health` gives `companyCopy` when one company is open; `GET /api/session` and `GET /api/companies` always do, for a copy.
- **Passkeys** and recovery codes aren't added in a copy. Revoking one there counts only there: revoke it in the books too.
- **What was here before:** `company-copy.json`, beside each company file, says whether the books or a copy were there last. If the file that is there now doesn't fit, it is read only until the owner says "keep it as a copy" or "make this file the books". If the note can't be read, there is no choice to make: look at the note first. Moved aside, it is written again as the file says. It also has the ids of keys that were made for a copy there, never a key.
- **Made the books:** where a copy knows the keys in use, both are made anew in the same act and shown once. That is so for a copy that got keys of its own, and for your books put back where such a copy was. So nothing approved in any copy holds in the books. Sign in with the new key, give your agent its new one, and approve again what isn't posted yet. If the company has approval rules, confirm them once: they were signed with the old key. If the keys were set by hand, or the file has passkeys, Pacioli doesn't replace them: the file stays read only, and the refusal says why. Then replace the approver key as in [getting started](getting-started.md#replace-the-approver-key) and the agent key with **Replace agent key** on Companies, or both by hand, and do it again. Also, e-invoicing goes off. E-invoices that were on their way when the copy was made, and those of invoices posted in it, are held until the owner releases each one. What was posted in the copy stays. The same goes for a file without a mark, such as older books put where a copy was (since v0.4.72): what is on its way in it is held, as it may have been issued since.
- **What was posted while it was a copy** is in the books from then on. For 30 days the owner's Home says how much; Settings, **This company file** lists it for good, and each document's own page says it. A document that was only tried has to be cancelled.
- **Backups** of a copy are named `copy-<id>-…`, and never push out those of the books.
- **An older Pacioli** can't open a file that was marked once: it would send its e-invoices.
- **What it doesn't do:** a copy without the mark is still a copy that nobody notices, and an approval given in it holds in the books. A copy that can only be read still has the keys of the books. Whoever can write to the file can take the mark out.

**When you move your books to another computer,** stop Pacioli, copy the whole data folder to the new computer, and only then start the old one and mark its file as a copy, before anybody works there again. The folder has the keys, and small files in which Pacioli keeps what was last done here. If you take only the company file and its keys, you look through the people your agent may ask once, say to go on and turn on questions again, and confirm your approval rules once. Without the keys, those people have to be approved again too. If you mark the old file first, the one you take along is marked as well: choose **Make this file the books** on the new computer, and look at e-invoicing, which goes off then.

If the record of changes outside Pacioli was ever on, `ledger-record.json` and `ledger-record-earlier.json` are among these small files. With them, Pacioli on the new computer notices if an older company file was taken by mistake; without them it doesn't. Don't take the notes later than the file: marking the old file as a copy is noted too, and Pacioli would then say that the last entries are missing.

The owner's routes, each with `{"approverId","approverKind?","reason"}` and recorded: `GET /api/company-copy`; `POST /api/company-copy/mark` `{"name","documents":"read"|"try"}`, `/change` `{"name?","documents?"}`, `/keep`, `/books`, and `/new-keys`, which shows both new keys once. `/books` shows them too if it made new ones (`GET` says so before, `booksNeedNewKeys`). In a company with passkeys, `/books` waits for one and never makes keys, and `/new-keys` is refused.

Every answer to an agent has `companyCopy` while the file is marked or undecided; not there means the books. Refusals: `COMPANY_COPY_READ_ONLY`, `COMPANY_COPY_SENDS_NOTHING` and `COMPANY_COPY_PASSKEYS_IN_BOOKS` (409).

## How many open at once

- **`PACIOLI_MAX_OPEN_COMPANIES`,** in the environment Pacioli starts with, is how many companies may be open at once, `main` included.
  - The default is **10**. A value below 1, or one that isn't a whole number, means the default.
- **At the limit:**
  - making a company answers 503 `company_limit`;
  - at a start, the folders past the limit are listed as broken (`company_limit`), in id order, and not opened.
- **No company is ever closed** to make room for another.

## Archiving, renaming, and a company's approver token (#64)

Owner only: each takes `main`'s approver token, and each is recorded in `main`'s approver actions (`GET /api/approvals/actions`), with who, why, and the company's id (making a company is recorded there too). Send `approverId` and `reason` in the body; `approverKind` is `human` (the default) or `delegate`.

- **Archive:** `POST /api/companies/<id>/archive`.
  - **It never deletes.** The company stops being open; its folder, file, tokens and backups stay. A marker, `companies/<id>/archived.json` (0600), says so, with when, by whom, why and the company's name.
  - **Its tokens then get 401 `company_token_required`,** on the agent tools and on the approver's routes, like an unknown token, and also when only `main` is left open. They are never taken as `main`'s.
  - **Refused, with nothing changed,** when:
    - it's `main` (400 `main_not_archivable`), an unknown id (404 `company_not_found`) or already archived (409 `company_archived`);
    - **the company has approved work not yet posted** (409 `company_has_pending`): the answer's `error.details` names the approvals (`approvals`) and the approved batches with items left (`batches`). Post them, or let them lapse, first. Undecided requests are kept as they are;
    - its requests in progress don't finish within 30 seconds (409 `company_busy`).
  - **If it fails after the company was closed** (500 `archive_failed`, for example when the marker can't be written), the company stays closed and its tokens refused: it fails closed. Restart Pacioli to reopen it; no marker was written.
  - **It stays archived across restarts,** and the launcher skips its backups (no build opens it).
- **Unarchive:** `POST /api/companies/<id>/unarchive`. The launcher's backup is taken first, in `companies/<id>/backups/`, then the company opens and its tokens work again. At the limit: 503 `company_limit`. If another folder (or an open company) holds one of its tokens, a copied folder, say: 409 `duplicate_tokens`, naming that folder. Nothing is opened and no backup is taken; it stays archived. Move the copy aside, then unarchive again.
- **Rename:** `PATCH /api/companies/<id>` with `companyName`. It changes the name the company's books carry, never its id or its folder. `main` can be renamed (not archived); an archived company can't (409).
- **A company's approver token:** `POST /api/companies/<id>/approver-token` with `"confirm": "show"`. The answer's body gives that company's approver token, for the owner to pass to that company's approver; the record of it never holds the token. Never `main`'s (400 `main_token_not_shown`: it was shown once on the setup page), never an archived company's.
- **`GET /api/companies`** (the owner's) also lists `archived` (`id`, `name`, `archivedAt`) and `countries`, as the setup page offers them, for the owner's New company form.
- **Moving a folder aside** while Pacioli is stopped still works, but archive instead: a moved folder's tokens are simply unknown, and with only `main` left a request is taken as `main`'s.

**A company's RealTimeX workspace on Companies (#83 part 3).** The owner's Companies page shows, for each open company:
- **Its workspace,** by slug, and since when: linked by its agent's first call naming it, or by the owner. Or **not linked yet**: then its agent's first call that names a workspace links it to that one (Pacioli's skill names the workspace it calls from; a call that names none links nothing). See "One RealTimeX workspace per company" below.
- **A flag while its agent key is refused for its workspace** (its alert is up): from another workspace, from a workspace that keeps another company's books, or without naming one, with when it last happened and how many calls, and since when if more than one. It names no workspace. This is how the owner learns of a further company's refusal, which otherwise only that company's approver sees. `GET /api/companies` (the owner's) gives it as `workspaceRefusal`: `{ reason, count, firstAt, lastAt, reasons }`, or `null`. Another workspace, or one keeping another company, is told over a later call that named none; `count` is all three, and `firstAt` the earliest of them. `reasons` has each reason with its own `count`, `firstAt` and `lastAt`, the told one first, then the latest: the row says each one, with its time and its own count (lead r113), so a run that began with another workspace and went on naming none says both. A refusal from before the company's current link starts with **Before you linked it:** (or **Before it was linked:**, by its first call): the owner's Replace, Link or Unlink closes the alert (below), but a first call doesn't.
- **A tie** (#83 P4): the company's folder and another's name one workspace from the same moment, so neither is linked (see "A restart" below). Both rows say so, naming the other company. `GET /api/companies` gives it as `workspaceContest`: `{ workspaceSlug, with: [<the other ids>] }`, or `null`. During a tie the row is the tie line only (lead r113): no "Not linked yet", and a call refused from the tied workspace isn't a sentence saying that workspace keeps another company (none does): the tie line counts them, "(N refused calls from it since …)". `workspaceRefusal.tied` and each reason's `tied` say a refusal came from a tie.
- **Settled** (lead r113): a tied company linked as the only one left set to that workspace says so on its row: "Linked …, by you, as the only company left set to it" after your Link, or "…when the other company's agent called from another workspace" after that agent's first call. **Link** on a company in a tie says what happens to the other either way, and the notice after it says the other is now linked.
- **Replace agent key**, **Unlink** (when linked) and **Link to a workspace** (when not). Each asks for a reason, sends the owner's name and is recorded in `main`'s log, through the owner's routes below. Replace and Unlink show the new key once, on the page only, with where it goes: the workspace's secret in RealTimeX (**Settings → Secrets**), a **Login** item named `pacioli-agent-<company id>` with the key in its **API key / Token** field, limited to that workspace. The skill reads `secret://pacioli-agent-<company id>`, which is that field when the item has no password. Link asks for the workspace's slug; ask the agent in that workspace for it.
- **With one company,** a line says when the link keeps no one out: with no sign-ins and "Agents always need their key" off, calls on this computer are answered without a key.

Home's **Open Companies** on the three workspace alerts opens Companies on that company's row (`#/companies?company=<id>`). The owner's Home also has one line for each further company whose row is flagged ("…before it was linked", when every refusal came before its link by its first call), and one line for each tie, naming its companies and its workspace, each with **Open Companies** to that row (lead r113); `main`'s own alert from a tie isn't shown above its tie line: a further company's alert otherwise reaches only its own approver. A further company's approver can't replace or unlink its key, so their alert says to ask the installation's owner instead, with no Companies button. A refusal from a tied workspace says so: "This company's agent key came at … from a RealTimeX workspace that two companies here are set to, so Pacioli refused it until the owner links one of them. Ask the owner on Companies." Once the tie has ended with this company linked as the only company left (by the other company's first call, which closes no alert), that alert is told in the past, with no "ask the owner" and no button but **Dismiss**: "…from a RealTimeX workspace two companies here were set to, so Pacioli refused it. Since … this company is linked to that workspace, as the only company left set to it. If its agent works now, dismiss this." (tools r116). The same goes for the owner's Home when `main` is the one left. On a company's row each reason is a line of its own. Refusals on Companies are in words; the code is on the alert as `data-code`.

## Cashier sign-ins (#65)

Each company's approver can give each cashier their own draft-only sign-in for the till.

- **Made, listed and revoked** with the company's own approver token. Main's token doesn't reach a further company's cashiers.
  - `POST /api/till/cashiers` `{fullName, approverId, approverKind?, reason}` answers `{cashier, token}`. The token is shown in that answer only. While one company is open (main), its first live cashier's answer (none before, or all revoked) also has `agentTokenNowRequired: true` and `agentTokenNote`: "From now on, agents need this company's agent token on this machine too. Show it (POST /api/agent-token) and give it to your agent." (#68: the agent token is shown on purpose, recorded, not read from a file path). With several companies open, or with "Agents always need their key" on (issue 363), the token is required already, so the answer leaves the note out. The page shows it once.
  - With `replaces` (issue 398), the id of a live sign-in of the same person's, the old one is revoked and the new one made in one step. Another person's, an unknown or a revoked one: 400 `cashier_replaces`, and nothing changes.
  - `GET /api/till/cashiers` lists `{id, fullName, madeAt, madeBy, revokedAt, revokedBy, revokeReason}`, never a digest or a signature. A live one also has `makeNew` when the owner's key hasn't signed it as it is (`none`, `earlierKey` or `changed`), and `openSession`, their session that isn't posted yet (`sessionWaits: true` once it is closed and only has to be approved and posted). `oldUntil` beside the list is the day before which no version refuses an old sign-in.
  - `POST /api/till/cashiers/<id>/revoke` `{approverId, approverKind?, reason}` takes effect from the next request. It's never undone: a cashier who needs a sign-in again gets a new one.
  - Each one is recorded in that company's approver log: `cashier_create` and `cashier_revoke`, with the id and name, never the token.
- **The token** is `pacioli-cashier-` followed by 64 hex characters. Only its SHA-256 is kept, in the company's file (`TillCashier.tokenDigest`). A cashier is never deleted, and its id is `CSH-` followed by 8 hex characters.
- **Signed with the owner's key (issue 398):** Pacioli signs the row when a cashier is made and when they are revoked (`keyId`, `signature`). No version before this one did, so in this version a sign-in without a good signature **still opens the till**: Home, the Users page and `get_company_context` (`oldCashierSignIns`) name whose. A later version will refuse them. Nothing signs an old row as it stands, since nobody can tell whether it is still right: the owner makes a new one. Nor does its revoke, so a session of theirs that still waits goes on saying so. An open session isn't moved to it.
  - **Opened once with an older version, the file loses these signatures.** Nobody is locked out by that, but the owner makes the new sign-ins again.
  - **A session that waits for approval** says so when its cashier's sign-in is old, was changed in the file, isn't there, or was revoked before the session was opened (`openedWith` on the batch and in the list of sessions). It is a note: it locks nothing, and it isn't part of what is signed.
- **Which company:** the token decides it, as the other tokens do. Every open company's cashiers are compared. `X-Pacioli-Company`, if sent, must name the same company.
- **What a cashier reaches:** `GET /api/session` answers `{company, role: "cashier", cashier: {id, fullName}}` (the approver's answer has `role: "approver"`). Every other route refuses a live cashier with 403 `CASHIER_NOT_ALLOWED`, and so does any route added later unless it opens to cashiers on purpose. The agent tools refuse one too, on loopback as elsewhere. The till opens to cashiers (#65 P2, below).
- **At the till (#65 P2):** a live cashier of the company may use the till's routes (`POST /api/till/sessions…`: open, price, sales, discard, returns, close-preview, close) and its views (`/api/view/tills`, `till-items`, `till-sessions`, `till-sessions/<name>`, `till-receipt/<invoice>`, `till-return-source`). Nothing else changes.
  - **Their own sessions only.** A cashier acts in, views and prints the receipts of a session they opened (its `cashierLogin` is their id). Another's is refused: the till routes answer 403 `SESSION_NOT_YOURS`, the views 403 `FORBIDDEN`, and both carry `details.reason` `TILL_SESSION_NOT_YOURS` and `details.openedBy`: `owner`, `cashier` or `yourself`. The words say who opened it: the owner ("ask the owner to close it before you open yours"), another cashier, by full name, or the same person with the sign-in that the owner made new since (its sessions stay closed to the new one: the owner closes them); the code is never in the words. A receipt of an invoice that is no till sale says so, with the same reason. `till-sessions` lists their own only; the approver's lists all.
  - **The approver in a cashier's session** may close it or discard a sale in it (one left open, a revoked cashier's), but never price, sell or take a return there: 403 `SESSION_CASHIER_ONLY` (`details.reason` `TILL_SESSION_CASHIER_ONLY`). So every sale and return in a cashier's session is that cashier's.
  - **Who acted is the server's for a cashier:** the body's `openedBy`, `draftedBy`, `discardedBy` and `closedBy` are ignored.
    - The session records `cashierLogin` (open) and `closedByLogin` (if the cashier closed it), and its text fields their `fullName`.
    - The till's call log says `till:cashier:<id>`.
    - The session's batch is drafted by `cashier:<id>`, whoever closes it. **An approver who counts and closes it, or who asks for its approval again, made it too** (issue 199) and is recorded beside the cashier: `alsoMadeBy`, and `countedBy` when they counted. With "Require a second approver" on they can't approve it; with it off they can, as a self-approval. When the cashier closes their own session, or asks for it again, the approver decides it as usual.
      - The cashier closed it and the approver asked again: reject it, let the cashier sign in at the till and ask again, and that approver can approve.
      - The approver counted it (the cashier had left, say): another approver approves, or the owner turns the setting off.
      - One approver counted it and another asks again: neither can approve. Let the cashier (after a rejection) or the one who counted ask; then the other can.
      - The setting applies at posting too. If you turn it off to approve, post before you turn it on again; otherwise the session has to be asked for again, and another approver approves it.
    - The approver's own writes keep their free text, as before. When the approver closes a cashier's session, `closedBy` is the name on their own approver sign-in, or the owner's name as set in Settings; with no name set, whatever was typed (issue 199; a blank name is refused). **Set the owner's name (Settings, Users):** without it, the owner's key can count under one name and approve under another, as at every approval. A named approver is recorded under their own sign-in's name on every till; on a till without cashier sign-ins the owner's key is shared, so there the typed name stays. So **`closedByLogin` is the field to trust** (empty: the approver closed it).
  - **A cashier returns till sales only** (lead r122b): `till-return-source` and the till's `…/returns` take a posted, uncancelled sales invoice that a till sold (it has a `tillSession`, of any session: a customer brings a receipt back to whoever is at the till), for a return in the cashier's own session. Anything else answers 404 as an unknown name: a non-till sales invoice (an agent's or a B2B sale), a draft, an unposted till sale of another session, a cancelled invoice, a return. So a till sign-in can't read the company's sales by counting invoice names. A cashier's own unposted sale keeps the till's words (`RETURN_SOURCE_NOT_POSTED`: discard it instead). In `session`, another cashier's session is 403 and an unknown one is 404. The approver's view and returns are as before: any posted, uncancelled sales invoice. A cashier's receipt is of a sale in their own session only: a plain invoice (no till session) is 403.
  - **Idempotency keys** are the actor's and the session's: the till hashes a write's key with who acts and the session in its path. So another cashier, or another session, reusing a key gets 409 `IDEMPOTENCY_CONFLICT`, never a replay of someone else's sale or a rerun of their failed one. A retry by the same person in the same session replays as before. A record stored before this (all the approver's) still replays for the approver.
  - **A revoked cashier's** next request is 401 (`cashier_token_invalid`). Their open session stays, for the approver to close.
  - **Another company's cashier** is routed to their own company by their token: naming this company (`X-Pacioli-Company`) is 403 `company_mismatch`, and this company's session names aren't found there.
- **The agent's token on loopback:** with one company and "Agents always need their key" off (issue 363, above), the agent tools answer on the loopback address without a token. A till's browser runs on the server's machine, though. So **while the company has a live cashier**, a call there without the company's agent token gets 401 `UNAUTHORIZED` ("this company has cashier sign-ins", `details.reason: "cashier_sign_ins"`). That covers no bearer and a wrong one, and each is recorded for the company's approver (#68, above). Before the first cashier, and after the last is revoked, the setting decides, and any sign-ins for approvers or viewers. With several companies a token is always needed anyway.
- **Revoking** goes through `POST /api/till/cashiers/<id>/revoke`. The server keeps each company's cashiers in memory, read once when the company file opens. So a change made to the file outside the server isn't seen until the file reopens (a restart, or an archive and unarchive). A revoke in the approver log counts, also when the cashier's row says that they are live (issue 398).
- **At start**, an approver or agent token that begins with `pacioli-cashier-` stops the start (the launcher and `startServer`): such a token would be refused everywhere as a cashier's.
- **A cashier-shaped token that is no live cashier of an open company** gets 401 `cashier_token_invalid`, whatever the company count. That covers a revoked or unknown sign-in, a malformed one, and one of an archived or unopened company. It is never taken as `main`'s.

| Code | Status | When |
|---|---|---|
| `cashier_token_invalid` | 401 | a revoked, unknown or malformed cashier sign-in, or one of a company that isn't open |
| `CASHIER_NOT_ALLOWED` | 403 | a live cashier on any route but the session and the till |
| `SESSION_NOT_YOURS` (till routes) / `FORBIDDEN` (till views), `details.reason` `TILL_SESSION_NOT_YOURS` | 403 | a cashier in, on the view of, or on a receipt of a session they didn't open; `details.openedBy` `owner`, `cashier` or `yourself` (lead r138) |
| `SESSION_CASHIER_ONLY`, `details.reason` `TILL_SESSION_CASHIER_ONLY` | 403 | the approver pricing, selling or taking a return in a cashier's session |
| `CASHIER_TOKEN_INVALID` | 401 | the same as `cashier_token_invalid`, from the till's own check: a backstop, since the company is resolved before it |
| `cashier_fields` | 400 | `fullName` empty, over 140 characters, or holding control characters |
| `approver_fields` | 400 | `approverId` or `reason` missing |
| `cashier_not_found` | 404 | revoking an id the company doesn't have |
| `cashier_revoked` | 409 | revoking one already revoked |

## One RealTimeX workspace per company (#83)

In RealTimeX, each company's agent works in a workspace of its own, which keeps that company's books and nobody else's. Pacioli records which workspace each company is linked to, and refuses the company's agent key from any other.

### Setting it up (the Human, once per company)

**Before you update Pacioli:** if one RealTimeX workspace keeps two companies' books today, give each company its own workspace first. Otherwise the second company's agent key is refused there (`workspace_has_company`) once the first company is linked to it.

**1. Make the company's workspace from the plugin's template:** in RealTimeX, **Settings → Plugins → Pacioli → Create workspace**, template **Company books (Pacioli)**.
- **Fields:** the company's id and name (as on Pacioli's Companies page), Pacioli's address (`http://127.0.0.1:7430` unless you changed it), the agent, and the agent for scheduled tasks.
- **What it makes:** a new workspace, "Books - <company name>", with its own new slug. It's a one-time copy: a later Pacioli update doesn't change a workspace already made.
  - `BOOKS.md`: the rules for this company's books, its key's secret item (`pacioli-agent-<company id>`), and the company and workspace every call names. The rules are in `BOOKS.md`, not `AGENTS.md`, because RealTimeX writes its own `AGENTS.md` in a new workspace; the workspace's prompt, `AGENTS.md` (when RealTimeX keeps ours) and the skill point the agent to `BOOKS.md`.
  - `HEARTBEAT.md`: five scheduled tasks (what waits for approval, new findings, new source files, bank lines, the month's close), drafts and messages only. Off until you turn the heartbeat on.
    - **New findings each working morning (#308)** also needs your choice in Pacioli: Month end, Control findings, "New findings each working morning". You get one message when there is something new, and none when there isn't. Until your agent has looked for the first time, the page says that it is waiting. After that it says when your agent last looked. Pacioli can't see whether the task is scheduled: if that day falls behind, copy the request from the page and give it to your agent. Your agent asks what you want done; it cancels, discards and approves nothing by itself.
    - **What is open when you turn it on isn't sent as new,** also after a time off. What your agent told you of before comes again if it has got worse, for example a second copy of a bill that was a draft and is posted now. The message then says what changed, and since which day.
    - **When it comes:** Monday to Friday at 8:30, in the time zone set for the workspace's heartbeat. Pacioli doesn't know public holidays. If you work on Saturdays, change `1-5` to `1-6` in the task `findings`.
    - **A workspace made before v0.4.69 doesn't have this task.** Ask your agent to add it to `HEARTBEAT.md`, or copy it from [the template](../plugin/templates/company-books/HEARTBEAT.md) and put in the same `agent:` as your other tasks.
    - **What it can't know:** a message counts as given once your agent confirms it, just before it answers. If RealTimeX then can't deliver it, those findings don't come again, but they stay on the page, and the next message says when the last one was. After you put back an older company file, some can come a second time.
  - `DELEGATE.md`: a draft mandate for your Delegate, inactive until you read and activate it. It never lets anything approve a draft.
  - `sources/`: `inbox/` for new documents, `done/` for those drafted, never uploaded or sent outside.
- **Its settings:** RealTimeX's `accounting` standing permissions (posting to the books always asks first), and only the skills the books need: `pacioli`, `realtimex-secrets`, `realtimex-heartbeat`, `realtimex-human-requests` and `realtimex-authorization`.
- **The template holds no key.** The key goes in the workspace's secret, as in step 2.

**2. Put the company's agent key in that workspace:**
1. In Pacioli, **Companies → Show agent key** for the company.
2. In RealTimeX, **Settings → Secrets**: a new **Login** item named `pacioli-agent-<company id>`, with the key in its **API key / Token** field and no password, limited to that company's workspace. The skill reads `secret://pacioli-agent-<company id>`, which is that field when the item has no password.
3. The agent uses it only through `rtxexec`, which puts it in `PACIOLI_AGENT_TOOL_TOKEN` for the helper. It's never in a command line, a file or the chat.

**3. The link:** the agent's first call that names the workspace links the company to it. Pacioli's skill names the workspace it calls from; a call that names none (a `curl` without the header, say) links nothing. Companies shows each company's workspace and since when, or **Not linked yet**. To link a company ahead, so that a first call from the wrong workspace can't take it, use **Link to a workspace** on Companies with the workspace's slug: `BOOKS.md` names it in a workspace made from the template; otherwise ask the agent in that workspace.

**With one company, no sign-ins and "Agents always need their key" off, the link keeps no one out:** Pacioli answers calls on this computer without any key, or with any other key, as before. Turn the setting on, or add a second company or a sign-in, and every call needs its company's key, and its agent calls only from its company's workspace.

### If Home says…

These three stay up, even after the right workspace's next call, until the company's approver dismisses them or the owner acts on that company on Companies: **Replace agent key**, **Link to a workspace** or **Unlink** closes its alert, and a later refusal opens it again. (An alert that also says the approver key was sent to the agent stays up: a new agent key doesn't answer that.) For the owner, **Open Companies** goes to that company's row, which also carries the refusal; a further company's refusal is a line on the owner's Home too. A further company's approver is told to ask the owner, who alone can replace or unlink the key.

| Home says the company's agent key came… | What to do (the owner, on Companies) |
|---|---|
| **without naming its RealTimeX workspace** (`workspace_required`) | If the company's agent was working then, it left the workspace out: dismiss it. If not, someone else has the key: **Replace agent key**, and put the new key in the workspace's secret (step 2). |
| **from another RealTimeX workspace** (`workspace_mismatch`) | If you moved the company to a new workspace: **Unlink**, put the new key in the new workspace's secret, and delete the old secret. If not: in RealTimeX, **Settings → Secrets**, keep the item to the company's own workspace, or **Replace agent key**. |
| **from a workspace that keeps another company's books** (`workspace_has_company`) | A workspace keeps one company. Give this company a workspace of its own (step 1) and put its key there (step 2). |

**If Home says two companies are set to the same workspace:** their folders name it from the same moment, usually because a company folder was copied. Pacioli links neither, and refuses that workspace's calls for both. On Companies, **Link to a workspace** the company that keeps its books there (with that workspace's slug); the other company needs a workspace of its own.

**When a workspace goes:** Pacioli can't see a workspace deleted. On Companies, **Unlink** the company from it (its agent key is replaced), then put the new key, shown once, in the new workspace's secret, and delete the old secret in RealTimeX. Until then, a new workspace for that company gets `workspace_mismatch`.

### How it works (for developers)

Pages and these docs say **link**. The file's fields, the route paths, the codes and the log's events keep the word *bind* (`boundAt`, `boundBy`, `/workspace/unbind`, `company_bound`, `workspace_bound`): they are the API.

**The link:**
- **What it is:** `workspace.json` in the company's folder (`<data folder>/workspace.json` for `main`, `companies/<id>/workspace.json` for the others), 0600. It holds the workspace's slug, when the company was linked (`boundAt`), and how (`boundBy`: `first_call` or `owner`; with `settled: true` when it was linked as the only company left in a tie, by that act). It never holds a key, nor any part or digest of one.
- **One company, one workspace; one workspace, one company.**
- **How the agent says where it calls from:** `X-Pacioli-Workspace: <slug>`, sent the way `X-Pacioli-Company` is. The skill's helper (`scripts/pacioli-call.js`) sends both, on a tool call and on a read of the tool manifest (`--manifest`, a `GET` with the key).
- **How a company gets linked:** the first call with the company's agent key that names a workspace links the company to it. Or the owner links it ahead, so that a first call from the wrong workspace can't.
- **A restart** reads the files back when it opens the company folders, and logs a problem there, not at the first call.
  - Two folders naming one workspace (a copied folder): the company linked to it first (`boundAt`) keeps it; the other is linked to none, and the boot log says so.
  - **A tie** (the same earliest `boundAt`, as in a byte copy of the file; or two times that can't be read): none of them is linked, rather than one picked by id order. The boot log names them, the owner's Companies list gives `workspaceContest` on each, and the owner's Home has a line for each. A call naming that workspace gets 403 `workspace_has_company`, in words saying two companies are set to it, and a first call from it links nothing; the refusal is recorded with `tied: true`. The owner settles it by linking one of them to it (below); another company's Link to it gets 409 `workspace_contested`. A tied company linked elsewhere (by the owner or its first call) leaves the tie. When only one is left, it is linked to the workspace, and the log says so. Its file is written again (lead r113, Product/UX S4-3): `boundAt` is now, `boundBy` whose act it was (`owner` for the owner's Link, `first_call` for the other company's first call), and `settled: true`, so a restart reads the same. If that write fails, it is linked from its file as it was, and the log says so. The owner's Link that left it alone closes its workspace alert too, and its answer gives `settled: { id, workspace }`. Linking the others elsewhere is how the owner chooses the one that keeps that workspace, as the row says.
  - **A copy's file goes when its workspace's link changes:** when a company is linked to a workspace, or the company linked to it is unlinked, every other folder's `workspace.json` naming that workspace is removed first (logged), so a restart can't link one of them to it (a later link has a later `boundAt`). If one can't be removed, a Link is refused (503 `workspace_not_saved`, nothing linked); an Unlink still stands, and the log says a restart may link that copy.
  - A file that can't be read links nothing.
- **Before the setup page is done,** a first call still writes `main`'s link to `<data folder>/workspace.json`, so it holds after the setup.

**What each agent-key call gets:**

| The company is | The call names | Answer |
|---|---|---|
| not linked | no workspace | as before |
| not linked | workspace W, which keeps no company | **links** the company to W, logged, and answered |
| not linked | W, which keeps another company | **403 `workspace_has_company`** |
| not linked | W, which two folders name from the same time (a tie) | **403 `workspace_has_company`** (recorded with `tied`), linking nothing |
| linked to W | W | answered, with nothing written |
| linked to W | another workspace | **403 `workspace_mismatch`** |
| linked to W | no workspace | **403 `workspace_required`** |
| any | a header that isn't a slug (letters, digits, `.`, `_`, `-`, starting with a letter or digit, at most 100; capitals are read as small letters) | **400 `workspace_header`**, linking nothing |

- **Only the agent key is held to its workspace, and only on the agent tools** (`/api/agent-tools/…`). The approver's pages and a cashier's till don't send a workspace and aren't checked. Elsewhere the agent key is refused anyway (403), so a call there neither links nor is refused for its workspace.
- **A call without the agent key is unchanged.** Several companies, or cashiers: 401, as above. The same with "Agents always need their key" on. One company with no sign-ins and that off: answered on the loopback address with no key at all, as before (see step 3 above).
- **The key is the boundary.** Each company has its own key, and its secret in RealTimeX is scoped to one workspace. The header catches a key that is in the wrong workspace, as `X-Pacioli-Company` catches a wrong company id. An agent that lied in the header would still need the key.
- **Each refusal is recorded** in the company's own record of refused calls. The record keeps the workspace the refused call named, when it was a slug (`lastWorkspaceSlug`, and `workspaceSlug` in recent calls), and for `workspace_has_company` the company that workspace keeps (`lastHeldBy`, `heldBy`), or, from a tie, the other tied company, with `lastTied` / `tied` true. The slug and the company are the owner's to see, in `main`'s record: a further company's approver reads its own record with the reason, the count and `tied` (which names neither), but `null` for the slug and the company, as its Companies list names no workspace and no other company. The agent's answer names neither. `GET /api/agent-access` also gives the company's `settledAt`: when it was linked as the only company left in a tie (its `boundAt` with `settled: true`), or `null`; no slug (tools r116). Home and Agent activity show it in words (see "If Home says…" above).

**The owner's routes** (`main`'s approver token, with `approverId` and `reason`; each recorded in `main`'s log, never with a key). On Companies they are **Link to a workspace**, **Unlink** and **Replace agent key**.

| Route | Body | What it does |
|---|---|---|
| `POST /api/companies/<id>/workspace` | `workspaceSlug` | Links the company ahead of its first call (`boundBy: "owner"`). 409 `company_bound` if it's linked already (unlink first). 409 `workspace_has_company` if the workspace keeps another company; 409 `workspace_contested` if it is tied between other companies (lead r113). Linking one of a tie's companies to its workspace settles the tie: the others' files naming it are removed. 503 `workspace_not_saved` if a file can't be written or removed, with nothing linked. Recorded as `workspace_bound`. |
| `POST /api/companies/<id>/workspace/unbind` | `confirm: "unbind"` | Unlinks: deletes `workspace.json` and **replaces the company's agent key**, so the old workspace's secret stops working. The new key is in the answer, once. With `main`'s key set in `PACIOLI_AGENT_TOOL_TOKEN`, the key is kept (`agentKeyReplaced: false`, with `why`), so the old workspace's next call would link `main` to it again: link the new workspace ahead until you replace the key there. If `workspace.json` can't be deleted after the key was replaced, the answer still gives the new key, with `unbound: null`, `stillBound` and `why`: the company stays linked, the old key no longer works, and the replacement is recorded as `agent_token_replaced` (`unbindFailed: true`). 409 `company_not_bound` if not linked. Recorded as `workspace_unbound`. |
| `POST /api/companies/<id>/agent-token/replace` | `confirm: "replace"` | A new agent key for the company, in the answer once. It's written to a new 0600 file renamed over `agent.token`, so no copy of the old key stays. The old key is refused from the next request on, and the link stays. For `main`, only when the launcher keeps its key in `<data folder>/agent.token`; one set in `PACIOLI_AGENT_TOOL_TOKEN` gets 409 `agent_key_in_env`. Recorded as `agent_token_replaced`. |

- An agent key, or a further company's approver token, gets 403 on all three, from its own workspace too.
- **Each of the three closes that company's workspace alert** (#83 P4), as a new approver key closes its own (#68): `dismissedBy` is `agent_key_replaced`, `workspace_linked` or `workspace_unlinked` (an Unlink that kept the company linked but replaced its key: `agent_key_replaced`). Only an open alert with a workspace refusal, and none for the approver key sent to the agent, which stays until dismissed. The server log says so; a later refusal opens a new one.
- If the key was replaced or the workspace linked but the record can't be written, the answer is 500 `owner_act_not_recorded`, saying what was done (Show agent key gives a replaced key).
- An archived company can't be linked, unlinked or have its key replaced (409 `company_archived`). It holds no workspace: archiving removes its `workspace.json`, so its workspace is free for another company. If it was one of two companies set to the same workspace (a tie), the other is linked to that workspace at once, as the only company left set to it. Unarchived, it comes back linked to no workspace: link it on Companies, or let its agent's first call link it.
- **`GET /api/companies`** (the owner's) gives each company's `workspace`: `{ workspaceSlug, boundAt, boundBy }` (with `settled: true` when a tie's end linked it), or `null`.

## Not yet

- **The limit as a Local App setting** (#64): the plugin manifest has no settings section yet.
