# Getting started

This guide takes you from a fresh clone to a running Pacioli with a sample company:
- an agent drafts invoices through the tool API;
- you approve them as a batch in the approval UI;
- the agent posts them.

It takes about ten minutes on macOS or Linux. Pacioli is a preview, so use a sample company, not your real books.

## 1. Install Node 24.22.2 and yarn

Pacioli's server runs on **Node 24.22.2**. It also works on Node 22.16, which is still tested, but 24.22.2 is what to use, for two reasons:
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

The first start creates three things in `.pacioli/`:
- the company file `pacioli.books.db`, with a chart of accounts for the country;
- an approver token, `approver.token`;
- a `backups/` folder.

You should see:

```
[pacioli] created approver token …/.pacioli/approver.token (mode 0600)
[pacioli] local app: node v24.22.2 (ABI 137), port 7430, company …/.pacioli/pacioli.books.db, approver token from …/.pacioli/approver.token
[pacioli] created "Example Co" (us, USD) at …/.pacioli/pacioli.books.db
[pacioli] listening on http://127.0.0.1:7430
```

Leave the server running. In a **second terminal**, in the same folder, check it:

```sh
export PACIOLI_DATA_DIR="$PWD/.pacioli" PACIOLI_PORT=7430
curl -s http://127.0.0.1:7430/api/health
```

The answer has `"status":"ok"` and `"version":"0.1.0"`.

The server listens on `127.0.0.1` only. `PACIOLI_COUNTRY` takes any country in `fixtures/countryInfo.json`, for example `"Vietnam"` for the TT133 chart (`docs/vietnam-pack.md`). The other settings are listed in `server/README.md` and `local-app/README.md`.

## 4. The approver token

`.pacioli/approver.token` is **yours, not the agent's**. Anything that posts to the ledger needs an approval signed with it, and the agent never sees it. So an agent can draft anything, but it can't post on its own.

```sh
cat .pacioli/approver.token
```

Keep it like a password. An agent that can read this file, or that drives the browser you sign in with, could approve for you. `agent-tools/APPROVALS.md` has the full threat model.

## 5. Open the approval UI

Open <http://127.0.0.1:7430/>. Sign in with the token and your name. The list is empty for now.

## 6. An agent calls a tool

An agent calls the tool API with plain HTTP. Every write takes:
- an `idempotencyKey`: repeating a call with the same key changes nothing;
- an `agentId`;
- a `reason`, which is stored with the write.

Money is a decimal string. Here a small shell function stands in for the agent:

```sh
tool() {
  curl -s -X POST -H 'content-type: application/json' \
    -d "$2" "http://127.0.0.1:$PACIOLI_PORT/api/agent-tools/$1"
  echo
}

curl -s http://127.0.0.1:$PACIOLI_PORT/api/agent-tools | head -c 300; echo   # the manifest: every tool and its input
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

To check this from a checkout whose `node_modules` is a symlink, run `local-app/check-build.mjs` with a **different** Node, e.g. 22.16, so a rebuild in the wrong place would show. It takes a minute or two and ends with `[check-build] PASS: linked module unchanged …`:

```sh
nvm exec 22.16.0 node local-app/check-build.mjs --node "$(nvm which 24.22.2)"
```

Then register `~/.pacioli/app/current` with RealTimeX, with the home URL `http://localhost:{port}/` and `PACIOLI_NODE` set to the Node 24.22.2 binary if the host's `npm` belongs to another Node. To install Pacioli the way a user does, use the plugin instead ([`plugin/README.md`](../plugin/README.md)). The commands are in [`local-app/README.md`](../local-app/README.md).

## Next

- The tools: [`agent-tools/README.md`](../agent-tools/README.md). Approvals, batches and the threat model: [`agent-tools/APPROVALS.md`](../agent-tools/APPROVALS.md). The read-only views: [`agent-tools/VIEW.md`](../agent-tools/VIEW.md).
- How to book common entries as journal entries: [`agent-tools/JOURNAL_RECIPES.md`](../agent-tools/JOURNAL_RECIPES.md).
- A sample month over HTTP: `yarn agent:scenario --month 2026-10` against a running server. Then check the books with `node tests/invariants/check-invariants.mjs` (see `tests/invariants/README.md`).
- Vietnam (TT133, VAT lists, e-invoice XML, Vietcombank statements): [`docs/vietnam-pack.md`](vietnam-pack.md).
- Keeping real books in parallel: [`docs/runbook-parallel-books.md`](runbook-parallel-books.md).
- Running the tests: `yarn test`.
- What's in this release and its known limits: [`CHANGELOG.md`](../CHANGELOG.md).
