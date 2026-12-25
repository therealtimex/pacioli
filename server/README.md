# Pacioli headless server

Runs the accounting core (`fyo`, `models`, `backend`, `schemas`, `reports`,
`regional`) in one plain Node process, with no Electron, and serves HTTP on
loopback.

## Start

```sh
yarn install          # Node 24.22.2 (the RealTimeX host's)
yarn server           # = node server/start.js
```

| Variable | Default | Meaning |
|---|---|---|
| `PACIOLI_PORT` | `7430` | TCP port. `0` picks a free port. Always bound to `127.0.0.1` (not configurable). |
| `PACIOLI_DB` | `./.pacioli/pacioli.books.db` | Company database file (resolved against the current directory). Missing → a new company is created there. Present → opened and pending patches/migrations run. `:memory:` works for throwaway runs. |
| `PACIOLI_UI_DIR` | `ui/dist` | The built approval UI served at `/` (`yarn ui:build`). Missing → `/` answers 503 with a note. |
| `PACIOLI_COMPANY_SETUP` | `env` | How a missing company is created (#25). `env`: from the variables below, at start. `page`: the server starts without one and waits for the setup page (`POST /api/setup/company`, below). |
| `PACIOLI_APPROVAL_PORT` | (off) | TCP port of the approval listener (#360), the only place where a passkey is registered or used. Not set: it is off, and nothing can be signed with a passkey. See "The approval listener" below. |
| `PACIOLI_APPROVAL_HOST` | `127.0.0.1` | The IP address of this machine that the approval listener is bound to. Only needed when the web server in front of it runs on another machine. |

Used only when `PACIOLI_DB` does not exist yet (new company):

| Variable | Default |
|---|---|
| `PACIOLI_COMPANY_NAME` | `My Company` |
| `PACIOLI_COUNTRY` | `United States` (any key of `fixtures/countryInfo.json`) |
| `PACIOLI_CURRENCY` | the country's currency. Required for a country with none (Antarctica and two others). A code no longer in use (BGN, MRO, …) or one no country uses stops the start, naming the code to use (#168). An existing company keeps its own currency whatever this says |
| `PACIOLI_CHART_OF_ACCOUNTS` | from the country, else `Standard Chart of Accounts` |
| `PACIOLI_ORGANIZATION_TYPE` | the default chart's type (#107/#98: Vietnam `tt133`; the US `c-corp`; other countries none). It decides the chart; a type without a pack yet is refused, naming its issue. See `agent-tools/APPROVALS.md` |
| `PACIOLI_FISCAL_YEAR_START` / `_END` | from the country (`YYYY-MM-DD`); calendar year if the country has none |
| `PACIOLI_FULLNAME` | `Pacioli` |
| `PACIOLI_EMAIL` | `books@example.com` |
| `PACIOLI_BANK_NAME` | `Bank` |

Example:

```sh
PACIOLI_DB=/tmp/acme.books.db PACIOLI_COMPANY_NAME="Acme" yarn server
curl -s http://127.0.0.1:7430/health
```

The port is bound before the company file is created or opened: if the port
is taken (`EADDRINUSE`) the server exits and no file is created. While the
file is opening, `/health` answers 503 and other routes answer 503
`core_not_ready`. While further companies open after it
(`docs/several-companies.md`), `/health` answers 200
`{ "ok": true, "companiesOpening": true }`, naming none, and other routes
still answer 503 `core_not_ready`.

### Creating the company from a setup page (#25)

With `PACIOLI_COMPANY_SETUP=page` and no file at `PACIOLI_DB`, the server
starts with no company:

- `/health` and `/api/health` answer 200 with `setupNeeded: true`, so a host
  that waits on its health check sees it running;
- the routes that need the books answer 503: `setup_required`, or in the
  agent-tools envelope `SERVICE_UNAVAILABLE` with `details.setupRequired`;
  the agent tool `get_setup_status` answers;
- `GET /api/setup/company` (no credentials) gives `setupNeeded`, the claim
  state, the fields `POST` takes, and the countries offered, each with its
  currency, fiscal year start (MM-DD), date format, time zone (#84: null
  when the country has several), charts and default chart, and (#107/#98)
  its `organizationTypes` (each with `available`, its `chartOfAccounts`, or
  the `issue` that brings its pack) and `defaultOrganizationType`. Once a
  company exists it answers `{ "setupNeeded": false }` only;
- `POST /api/setup/company` `{ companyName, country, currency?,
  fiscalYearStart?, fiscalYearEnd?, chartOfAccounts?, timeZone?,
  organizationType? }` creates it, once (a type decides the chart; one
  without a pack yet is refused on `field: organizationType`, naming its
  issue; a chart given with it must be its own), with the same defaults as the variables would (the `PACIOLI_*`
  values fill what the page leaves out). It needs `Authorization: Bearer
  <approver token>` (the agent token is refused), and in plugin mode
  (`PACIOLI_SETUP_CLAIM_FILE` set) the approver token shown on `/setup`
  first (`409 setup_claim_pending` before). Bad input: `400 invalid_setup`
  with `field`. A company already there: `409 company_exists`.

An existing file is opened as always, in either mode.

Opening an existing file whose setup was never completed is refused (the
server will not overwrite it). A new company's records (settings, chart,
currencies, number series, ...) are written in one transaction (core r112),
so a failed creation leaves none of them: the file, with its tables only, is
moved to `<db>.failed-<timestamp>`. A file a crash mid-setup left (tables, no
accounts) is refused at the next start in words that say so; it is never
moved or deleted. As in Frappe Books, a `backups/` folder next to
the DB gets a copy before patches run.

### The approval listener (#360)

Passkeys are registered and used only on a listener of its own, turned on with
`PACIOLI_APPROVAL_PORT`. It speaks https with its own certificate, which is
made at the first start and kept in `approval-listener.pem` beside the company
file. It serves the approval pages and what they need, and nothing else.

It answers only a web server that shows the client certificate the owner has
set, under the address the owner has set (both on the passkeys' page). Until
then it refuses every connection and logs the fingerprint of the certificate it
was shown. If it can't start, the rest of Pacioli runs on and
`GET /api/approvals/passkeys` says why.

The web server therefore needs a certificate and key for this one purpose. The
account that runs Pacioli and the agents must not be able to read that key:
whoever has it can reach the listener. For nginx:

```nginx
server {
  listen 443 ssl;
  server_name approvals.example.com;
  # ssl_certificate … for the browsers, as for any other site

  location / {
    proxy_pass https://127.0.0.1:7431;            # PACIOLI_APPROVAL_PORT
    proxy_set_header Host $http_host;             # the address the owner set
    proxy_ssl_certificate     /etc/nginx/pacioli-client.pem;
    proxy_ssl_certificate_key /etc/nginx/pacioli-client.key;
    # the certificate from approval-listener.pem, without its key
    proxy_ssl_trusted_certificate /etc/nginx/pacioli-approvals.pem;
    proxy_ssl_verify on;
    proxy_ssl_name pacioli-approvals;
  }
}
```

## HTTP

- `GET /health` → `{ ok, dbPath, companyName, countryCode, currency, pacioliVersion, appVersion, dbVersion, created }` (the versions: `docs/versioning.md`)
- `GET /` and `GET /assets/<file>` → the approval UI (static files from `PACIOLI_UI_DIR`; see `agent-tools/APPROVALS.md`, "Approval UI"). `GET /api` → a JSON index, `GET /api/health` → the Local App health check (`local-app/README.md`).
- Several companies, the agent's refused calls (`GET /api/agent-access`) and showing an agent token (`POST /api/agent-token`): `docs/several-companies.md`.
- Errors: `{ "error": { "code", "message" } }` with status from `HttpError` or the fyo error's `statusCode` (e.g. `ValidationError` → 417, `NotFoundError` → 404).

## Adding routes (stable module boundaries)

| Module | Exports |
|---|---|
| `server/core.ts` | `getFyo()` the initialised in-process `Fyo`; `getCoreInfo()`; `initCore()`, `closeCore()` |
| `server/http.ts` | `Router` (`get`/`post`/`route`), `HttpError`, `RouteContext` (`params`, `query`, `body`, `fyo`) |
| `server/routes/index.ts` | `registerRoutes(router)`: add one line per route module |
| `server/app.ts` | `startServer({ port, dbPath, newCompany })` → `{ url, port, router, core, close() }` (use in tests) |

A route module:

```ts
// server/routes/agentTools.ts
import { HttpError, Router } from '../http';

export function register(router: Router) {
  router.post('/api/agent-tools/:tool', async ({ params, body, fyo }) => {
    // ... use fyo.doc / fyo.db / models
    return { ok: true };
  });
}
```

Requests are handled one at a time (one queue) unless a route passes
`{ concurrent: true }`. fyo has one SQLite connection and a submit is many
awaits; the queue stops writes and report reads interleaving.

**Filling docs:** `fyo.doc.getNewDoc(schema, data)` does not run the models'
formulas (item rate, amounts, totals, accounts). Set fields with
`doc.set(...)` / `doc.append(...)` as the form does (see
`server/tests/testServerSmoke.spec.ts`), or call `await doc.runFormulas()`
before `sync()`.

## Checks

```sh
yarn server:smoke          # temp DB: create company, invoice; unapproved submit refused, approved submit
                           # posts, ledger balances, reopen + patch
yarn server:trace          # temp DB: party, item, approved invoice submit, Trial Balance; then lists the
                           # modules Node loaded and fails if an electron package is among them or a
                           # loaded project file imports electron
yarn server:trace:static   # esbuild graph of server/index.ts + reports/index.ts; fails on electron
yarn server:typecheck      # tsc over the server import graph
                           # (1 pre-existing error: reports/ProfitAndLoss/ProfitAndLoss.ts:84, same on master)
```

## Native module

`better-sqlite3` is built for the Node that installed it. After switching Node
versions, run `yarn rebuild:node`. Pacioli has no Electron build: the desktop
app was removed in Spike 07, and `server:trace` / `server:trace:static` keep
checking that no `electron` package is reached.
