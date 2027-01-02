# Getting started

This guide takes you from a fresh clone to a running Pacioli with a sample company:
- an agent drafts invoices through the tool API;
- you approve them as a batch in the approval UI;
- the agent posts them.

It takes about ten minutes on macOS or Linux. Pacioli is a preview, so use a sample company, not your real books.

## 1. Install Node 24.22.2 and yarn

Pacioli's server runs on **Node 24.22.2** only, for two reasons:
- RealTimeX runs Local Apps on its own Node 24.22.2, so 24.22.2 is what Pacioli ships on.
- Pacioli stores data with `better-sqlite3`, a native module built for one Node version. Install and run with the same Node, or it won't load.

With [nvm](https://github.com/nvm-sh/nvm):

```sh
nvm install 24.22.2
nvm use 24.22.2
npm install -g yarn      # yarn classic (1.x)
```

You also need `git` and `curl`.

## 2. Clone and install

```sh
git clone https://github.com/therealtimex/pacioli.git
cd pacioli
yarn install
yarn ui:build            # the approval UI, served at /
```

If you later switch Node versions, run `yarn rebuild:node` with the new one.

## 3. Start the server and create a company

Keep this guide's data inside the checkout: `.pacioli/` is git-ignored. Without `PACIOLI_DATA_DIR`, the data goes to `~/.pacioli/`.

```sh
export PACIOLI_DATA_DIR="$PWD/.pacioli"
export PACIOLI_PORT=7430
PACIOLI_COMPANY_NAME="Example Co" PACIOLI_COUNTRY="United States" yarn start
```

The first start creates these in `.pacioli/`:
- the company file `pacioli.books.db`, with a chart of accounts for the country;
- an approver token, `approver.token`: yours;
- an agent token, `agent.token`: your agent's;
- a `backups/` folder.

Files you or your agent attach to a draft later are kept in `sources/`, and each backup keeps a copy in `backups/sources/`. Back up the whole `.pacioli/` folder.

You should see:

```
[pacioli] created approver token …/.pacioli/approver.token (mode 0600)
[pacioli] created agent token …/.pacioli/agent.token (mode 0600)
[pacioli] local app: node v24.22.2 (ABI 137), port 7430, company …/.pacioli/pacioli.books.db, approver token from …/.pacioli/approver.token, agent token from …/.pacioli/agent.token
[pacioli] created "Example Co" (us, USD) at …/.pacioli/pacioli.books.db
[pacioli] agents need their key for the new company, from the first call. The key is in …/.pacioli/agent.token; Connect your agent in Pacioli shows it too
[pacioli] listening on http://127.0.0.1:7430
```

Leave the server running. In a **second terminal**, in the same folder, check it:

```sh
export PACIOLI_DATA_DIR="$PWD/.pacioli" PACIOLI_PORT=7430
curl -s http://127.0.0.1:7430/api/health
```

The answer has `"status":"ok"` and `"version":"0.4.101"`.

The server listens on `127.0.0.1` only. `PACIOLI_COUNTRY` takes any country in `fixtures/countryInfo.json`, for example `"Vietnam"` for the TT133 chart (`docs/vietnam-pack.md`). The other settings are listed in `server/README.md` and `local-app/README.md`.

## 4. The approver token

`.pacioli/approver.token` is **yours, not the agent's**. Anything that posts to the ledger needs an approval signed with it, and the agent never sees it. So an agent can draft anything, but it can't post on its own.

```sh
cat .pacioli/approver.token
```

Keep it like a password. An agent that can read this file, or that drives the browser you sign in with, could approve for you. `agent-tools/APPROVALS.md` has the full threat model.

The agent token is **the agent's**. It drafts, reads and posts what you approved, and can't approve anything. Show it in Pacioli on the **Connect your agent** page (or `POST /api/agent-token`, below) and give it to your agent. It's also in `.pacioli/agent.token`, which the example below reads and sends with every call.

## 5. Open the approval UI

Open <http://127.0.0.1:7430/>. Sign in with the token and your name. The list is empty for now.

## 6. An agent calls a tool

An agent calls the tool API with plain HTTP. Every write takes:
- an `idempotencyKey`: repeating a call with the same key changes nothing;
- an `agentId`;
- a `reason`, which is stored with the write.

Money is a decimal string. Here a small shell function stands in for the agent. It sends the agent token with every call (`Authorization: Bearer …`):

```sh
export PACIOLI_AGENT_TOOL_TOKEN="$(cat .pacioli/agent.token)"
tool() {
  curl -s -X POST -H 'content-type: application/json' \
    -H "authorization: Bearer $PACIOLI_AGENT_TOOL_TOKEN" \
    -d "$2" "http://127.0.0.1:$PACIOLI_PORT/api/agent-tools/$1"
  echo
}

curl -s -H "authorization: Bearer $PACIOLI_AGENT_TOOL_TOKEN" \
  http://127.0.0.1:$PACIOLI_PORT/api/agent-tools | head -c 300; echo   # the manifest: every tool and its input
tool get_company_context '{}' | head -c 300; echo

tool create_party '{"idempotencyKey":"demo-party-1","agentId":"demo-agent","reason":"New customer",
  "name":"Sample Customer","role":"Customer"}'

tool create_item '{"idempotencyKey":"demo-item-1","agentId":"demo-agent","reason":"Consulting we sell",
  "name":"Consulting","for":"Sales","itemType":"Service",
  "incomeAccount":"Service","expenseAccount":"Cost of Goods Sold","tax":null}'

tool create_draft_sales_invoice '{"idempotencyKey":"demo-sinv-1","agentId":"demo-agent","reason":"October work",
  "party":"Sample Customer","date":"2026-10-15",
  "items":[{"item":"Consulting","quantity":10,"rate":"120.00","tax":null}]}'

tool create_draft_sales_invoice '{"idempotencyKey":"demo-sinv-2","agentId":"demo-agent","reason":"November work",
  "party":"Sample Customer","date":"2026-11-16",
  "items":[{"item":"Consulting","quantity":4,"rate":"120.00","tax":null}]}'
```

Each draft's result gives its `name` (e.g. `SINV-1001`), its totals and a `contentHash`. Drafts post nothing. Try posting one directly:

```sh
tool submit_document '{"idempotencyKey":"demo-submit-1","agentId":"demo-agent","reason":"Post it",
  "schemaName":"SalesInvoice","name":"SINV-1001"}'
```

It is refused with `APPROVAL_REQUIRED`, and nothing is written.

## 7. Request a batch approval, and approve it

The agent asks for one approval covering both drafts:

```sh
tool request_batch_approval '{"idempotencyKey":"demo-batch-1","agentId":"demo-agent","reason":"October and November invoices",
  "documents":[{"schemaName":"SalesInvoice","name":"SINV-1001"},{"schemaName":"SalesInvoice","name":"SINV-1002"}]}'
```

The result names the batch, e.g. `APB-0001`, with a summary: the debit and credit per account, the date range, and whether it balances.

Now approve it, as the Human, in either of two ways:
- **In the UI:** reload <http://127.0.0.1:7430/> and open the batch. Read what it will post, enter a reason and choose **Approve**.
- **On the command line**, from the checkout (it reads `.pacioli/approver.token`):

  ```sh
  yarn approvals show APB-0001
  yarn approvals approve APB-0001 --reason "Checked against the timesheets"
  ```

The decision is signed with the token and records who decided and why. On the command line, the approver's name is `--approver "<name>"`, else `PACIOLI_APPROVER_ID`, else your OS user name. A Delegate deciding for you is recorded as a Delegate (`--kind delegate`), never as the Human.

## 8. The agent posts the batch

```sh
tool submit_batch '{"idempotencyKey":"demo-post-1","agentId":"demo-agent","reason":"APB-0001 approved",
  "batchId":"APB-0001"}'
tool list_outstanding_invoices '{}'
tool get_trial_balance '{"fromDate":"2026-01-01","toDate":"2026-12-31"}' | grep -o '"balanced":[a-z]*'
```

Both invoices are posted: receivables are 1680.00 (`totalOutstanding`), and the trial balance prints `"balanced":true`. The UI shows the batch as posted, and its pages show the trial balance, the documents and the agent's actions. A repeated `submit_batch` with the same key returns the same result and posts nothing more.

To start over, stop the server (Ctrl-C) and move `.pacioli/` aside.

## When you add a cashier or a company

**A new company asks for its agent key from the first call,** whether you make it on the setup page (issue 363), add it on the Companies page, or start Pacioli with the company's name and country, as above (issue 372). The rest of this part is about older companies, and companies made without an agent key (`yarn server` with no `PACIOLI_AGENT_TOOL_TOKEN`).

With one such company and no sign-ins, the agent tools also answer a call on `127.0.0.1` that sends no token. That stops in these cases, and an agent that sends no token is refused from then on:
- **You turn on "Agents always need their key"** (the Connect your agent page; Settings shows it too). Without the token a call gets 401 `UNAUTHORIZED`.
- **You add a cashier** (Settings, Users). A till's browser runs on this computer, so a call here must prove it's the agent: without the agent token it gets 401 `UNAUTHORIZED`.
- **The agent reaches Pacioli through a web address or a web server.** It needs its own key (Connect your agent). Agents on the same computer work as before.
- **You add a second company** (the Companies page). Every agent must then send its own company's agent token, your first company's agent too: without one, a call gets 401 `company_token_required`. The new company's tokens are shown when you make it.

An agent that sends its token from the start, as `tool()` above does, carries on as before. **Does one of yours call without it?** Connect your agent says when a call last came without the key, and whether Pacioli answered or refused it. With several companies, a call that names no company isn't counted there; Home shows it.

**When the agent is refused,** Pacioli records it: when, why, and which tool. It never keeps the token or what the call sent. Home shows an alert at the top, in words, with one thing to do, and Agent activity lists the refused calls under "Refused before reaching the books". `GET /api/agent-access` (your approver token) answers the same record. With several companies, the calls that named no company are shown to the owner only (`main`'s approver token).

**To hand over the key:**
- Your company's agent token: the **Connect your agent** page (from the alert, or after adding the first cashier) shows it after you give a reason, with Copy, and says where the agent puts it. Or `POST /api/agent-token` with your approver token and `{"confirm":"show","approverId":"<your name>","reason":"<why>"}`. Each time it's shown is recorded in your approver log, without the token. The second way is the file, `.pacioli/agent.token`.
- As the owner, any open company's agent token, your first company's too: **Show agent key** on the Companies page.
- Or `POST /api/companies/<id>/agent-token`, the same body.
- An agent token can be shown again whenever you need it, and it can't approve. Never give the agent your approver token: the agent tools refuse it (403), and Pacioli records that too.

**The sample month** (`yarn agent:scenario`) needs both tokens in the environment: `PACIOLI_APPROVER_TOKEN` and `PACIOLI_AGENT_TOOL_TOKEN`.

More: [`docs/several-companies.md`](several-companies.md).

## Replace the approver key

Replace it when someone else may have it: for example when your agent was given it. Home then says so ("Your agent sent your approver key"). Pacioli refuses that key on the agent tools, but whoever holds it can approve.

1. Take the approver key out of your agent, and give the agent its agent key (**Connect your agent**).
2. **Named approvers and viewers all need a new sign-in afterwards:** the new key hasn't signed theirs. Settings, **Users** says how many people that is. Post what they approved first: what isn't posted by then has to be approved again.
   - **Vietnam: have you recorded filed VAT returns?** They have to be recorded again afterwards. So first open the VAT return for the first period that you haven't filed yet. Write down what it names as entered or cancelled after a return was filed, and show it to your accountant. Also write down what you said that [37] and [38] of your filed returns were for. Once a return is recorded again, Pacioli takes everything entered by then as filed, and doesn't name it any more.
   - Then stop the server.
3. Move the key's file aside. Keep it until the new key works.
   - Your first company: the data folder's `approver.token` (`.pacioli/` if you started as in §3; the file `PACIOLI_APPROVER_TOKEN_FILE` names, if you set it). In RealTimeX (the Local App), also move `approver.claimed` from the data folder, so the setup page shows the new key once.
   - A further company: `.pacioli/companies/<id>/approver.token`. It isn't made again on its own, so write a new one: `openssl rand -hex 32 > .pacioli/companies/<id>/approver.token`, then `chmod 600` it.
   - If you set `PACIOLI_APPROVER_TOKEN` yourself, change that instead.
4. Start the server. For your first company the log says `created approver token …`. Sign in again with the new key, and give a further company's new key to whoever approves for it (**Show approver token** on the Companies page). Then make the new sign-ins: Settings, **Sign-ins**, **Make a new one** for each person you know. Revoke the others.
5. Approvals given with the old key for drafts not yet posted no longer verify: approve them again. Posted documents don't change. More: `agent-tools/APPROVALS.md`, "Token rotation".
6. **The alert on Home:**
   - **Your first company:** it closes by itself at this start, but only because Pacioli made the new key (the log's `created approver token …`).
   - **A further company, or a key you set in `PACIOLI_APPROVER_TOKEN`:** Pacioli didn't make the key, so it can't tell. Dismiss the alert once you've replaced the key, with a reason such as "Replaced it".
   - **What doesn't close it:**
     - a restart;
     - a key file that was only touched or saved unchanged;
     - a data folder copied or restored without its file times;
     - the agent sending its own key (step 1).

     The same key would still approve, so the alert stays until the key is new or you dismiss it.

## 9. Build the Local App

To run Pacioli inside [RealTimeX](https://realtimex.ai) as a Local App, build a separate app folder for the host's Node 24.22.2:

```sh
node local-app/build.mjs --out ~/.pacioli/app --node "$(nvm which 24.22.2)"
```

The build:
1. writes the current commit to `~/.pacioli/app/<sha>/` (uncommitted changes are left out, with a warning);
2. gives it **its own `node_modules`**, a copy-on-write clone of this checkout's;
3. rebuilds `better-sqlite3` there for Node 24.22.2;
4. builds the approval UI;
5. points `~/.pacioli/app/current` at the new folder.

**The app folder must have a real `node_modules` directory, not a symlink** to another checkout's. Otherwise the rebuild for 24.22.2 would change the other checkout's modules, and a server or test run there would stop loading `better-sqlite3`. `build.mjs` refuses to finish without a directory of its own.

To check this from a checkout whose `node_modules` is a symlink, run `local-app/check-build.mjs`. It builds into a temporary folder from a worktree whose `node_modules` links to a clone of yours, and fails if any file in the linked `better-sqlite3` build folder changed (bytes, inode, size, or modified or changed time), so a rebuild in the wrong place shows even though both are built for Node 24.22.2. It takes a minute or two and ends with `[check-build] PASS: linked module unchanged …`:

```sh
node local-app/check-build.mjs --node "$(nvm which 24.22.2)"
```

Then register `~/.pacioli/app/current` with RealTimeX, with the home URL `http://localhost:{port}/` and `PACIOLI_NODE` set to the Node 24.22.2 binary if the host's `npm` belongs to another Node. To install Pacioli the way a user does, use the plugin instead ([`plugin/README.md`](../plugin/README.md)). The commands are in [`local-app/README.md`](../local-app/README.md).

## Next

- The tools: [`agent-tools/README.md`](../agent-tools/README.md). Approvals, batches and the threat model: [`agent-tools/APPROVALS.md`](../agent-tools/APPROVALS.md). The read-only views: [`agent-tools/VIEW.md`](../agent-tools/VIEW.md).
- How to book common entries as journal entries: [`agent-tools/JOURNAL_RECIPES.md`](../agent-tools/JOURNAL_RECIPES.md).
- A sample month over HTTP: `yarn agent:scenario --month 2026-10` against a running server. Then check the books with `node tests/invariants/check-invariants.mjs` (see `tests/invariants/README.md`).
- Vietnam (TT133, VAT lists, e-invoice XML, Vietcombank statements): [`docs/vietnam-pack.md`](vietnam-pack.md).
- Keeping real books in parallel: [`docs/runbook-parallel-books.md`](runbook-parallel-books.md).
- Noticing what another program changed in the company file: [`docs/changes-outside.md`](changes-outside.md).
- Running the tests: `yarn test`.
- What's in this release and its known limits: [`CHANGELOG.md`](../CHANGELOG.md).
