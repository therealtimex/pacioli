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
| `PACIOLI_APPROVAL_HOST` | `127.0.0.1` | The IP address of this machine that the approval listener is bound to. **Set it whenever passkeys should protect something:** the web server then has to run on another machine and can't reach `127.0.0.1` here. The default is only for a try on one computer. |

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

A new company starts with "Agents always need their key" on when there is an
agent key (`PACIOLI_AGENT_TOOL_TOKEN`; `yarn start` makes one), and the start
says where that key is (#372). Without one, any program on this computer can
read the company and make drafts, and the start says that instead. A company
that exists already keeps its own setting.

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

**Before you start, in short:**
- **This is for an administrator.** The phone's approval address needs a web
  server in front of Pacioli. Here that is **nginx**, a free program that
  receives the phone's https requests on a name of yours and passes them on to
  Pacioli. Somebody with an administrator's account installs and sets it up,
  usually on a second machine, with a certificate for that name.
- **The trial on one computer shows passkeys only.** Its address is
  `http://localhost`, which takes no password. To try an approver's password at
  the phone's address you need the full set-up: a name with https, the web
  server on another machine, and nginx with the `X-Forwarded-Proto` line below.
- **The trial needs Pacioli's source folder.** The archive for the Mac is the
  RealTimeX plugin's build: it keeps its data in RealTimeX's folder and refuses
  `PACIOLI_DATA_DIR`, so it can't be used for the trial.

**Passkeys protect nothing where an agent can restart Pacioli.** Whoever starts it
decides its settings, and can run code of their own in it. That is so wherever
RealTimeX starts Pacioli ("When RealTimeX starts Pacioli" below).

Passkeys are registered and used only on a listener of its own, turned on with
`PACIOLI_APPROVAL_PORT`. It speaks https with its own certificate, which is
made at the first start with that variable and kept in `approval-listener.pem`
beside the company file. It serves the approval pages and what they need, and
nothing else.

**`approval-listener.pem` holds a private key** (mode 0600). It is made even if
the listener can't start yet, so that you can set the web server up before the
list is there. Every copy of the data folder has it too. Whoever reads it could
pose as the listener while Pacioli is stopped. The key alone approves nothing,
but an owner's key or a recovery code that somebody types there would be theirs.
With both, any device that reaches the approval address can register a passkey.
So keep copies of the folder as safe
as the folder. If a copy got into other hands, stop Pacioli, move the
file away and start again: Pacioli makes a new one, and the web server has to
trust that one.

It answers only a web server that shows a client certificate which **both** the
System admin has listed and the owner has set, under the address the owner has
set. Until then it refuses every connection and logs the fingerprint of the
certificate it was shown, and why. If it can't start, the rest of Pacioli runs
on and `GET /api/approvals/passkeys` says why.

**First decide what you want:**

- **Only to see how passkeys work,** with a made-up company: "To try passkeys on
  one computer" below. That protects nothing.
- **To protect approvals:** the steps here. You need a second machine for the web
  server, and a Pacioli that no agent can restart.

**In this order:**

1. Make the web server's certificate, on the web server ("The web server" below).
2. Copy `pacioli-client.pem`, never the key, to the machine that runs Pacioli,
   and make the System admin's list from it.
3. Start Pacioli with `PACIOLI_APPROVAL_PORT` and `PACIOLI_APPROVAL_HOST`. It
   makes its own certificate.
4. Give that one to the web server, and set the web server up.
5. Shut this machine out at the web server's front, and check it (below).
6. The owner sets the address and the web server's fingerprint in Settings,
   Passkeys, and then registers the first passkey at that address. **The
   fingerprint is that of `pacioli-client.pem`,** the same as in the list. It
   isn't that of the certificate which browsers see. This prints it:

   ```sh
   openssl x509 -in pacioli-client.pem -noout -fingerprint -sha256
   ```

**The System admin's list** is `/etc/pacioli/approval-web-servers`: one SHA-256
fingerprint a line, with `#` for comments. Make it as root:

```sh
sudo mkdir -p -m 755 /etc/pacioli
openssl x509 -in pacioli-client.pem -noout -fingerprint -sha256 |
  cut -d= -f2 | sudo tee /etc/pacioli/approval-web-servers
sudo chmod 644 /etc/pacioli/approval-web-servers
```

- **Root owns the file and every folder above it, and nobody else can write to
  them.** Otherwise a program with the owner's key could list a certificate of
  its own and register the first passkey in the owner's place. Pacioli checks
  this, and without a list that holds the listener stays down. Pacioli itself
  must not run as root, and its agents must not be able to use `sudo` without a
  password.
- **Whoever can restart Pacioli with their own settings can run their own code
  in it** (`NODE_OPTIONS`, for example). Passkeys then protect nothing. Start it
  as a service that only the System admin can change, under an account that no
  agent uses. Pacioli can't check this itself.
- **In a rootless container,** or another user namespace, root inside is the
  account outside that started it. The list then counts only if the host's own
  root wrote it, and the agents don't run as that account. Pacioli can't see the
  difference. Better: don't run Pacioli with passkeys that way.
- No setting and no variable moves the file elsewhere.
- Pacioli needs the list when it starts. After that it reads it for each
  request, so a line taken out ends that web server's access at once.
- **Windows:** there is no approval listener for now. Pacioli can't tell there
  who may change the file.

**The web server** therefore needs a certificate and key for this one purpose.
The account that runs Pacioli and the agents must not be able to read that key:
whoever has it can reach the listener. Make both on the web server:

```sh
sudo openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
  -days 3650 -subj /CN=pacioli-web-server \
  -keyout /etc/nginx/pacioli-client.key -out /etc/nginx/pacioli-client.pem
```

It trusts exactly Pacioli's own certificate. Take that out of
`approval-listener.pem`, as the account that runs Pacioli, and copy the new file
to `/etc/nginx/pacioli-approvals.pem`. The key in the old one stays where it is:

```sh
openssl x509 -in approval-listener.pem -out pacioli-approvals.pem
```

For nginx (tried with 1.26):

```nginx
server {
  listen 443 ssl;
  server_name approvals.example.com;
  # ssl_certificate … for the browsers, as for any other site

  location / {
    # PACIOLI_APPROVAL_HOST and PACIOLI_APPROVAL_PORT
    proxy_pass https://192.0.2.10:7431;
    proxy_set_header Host $http_host;             # the address the owner set
    # Approvers' passwords (issue 414): set it, never pass the browser's on.
    proxy_set_header X-Forwarded-Proto https;
    proxy_ssl_certificate     /etc/nginx/pacioli-client.pem;
    proxy_ssl_certificate_key /etc/nginx/pacioli-client.key;
    # Pacioli's own certificate, taken out of approval-listener.pem
    proxy_ssl_trusted_certificate /etc/nginx/pacioli-approvals.pem;
    proxy_ssl_verify on;
    proxy_ssl_name pacioli-approvals;
  }
}

# Port 80 only sends the browser to https.
server {
  listen 80;
  server_name approvals.example.com;
  return 301 https://$host$request_uri;
}
```

**Approvers' passwords at this address** (issue 414, from v0.4.85 on) are taken only when the
web server says that the request came in over https: exactly one
`X-Forwarded-Proto: https`, which the web server has to **set**, as above:
never pass on what the browser sent, nor add to it. Without that line every approver's password is
refused there, with words that say the web server needs it; passkeys and keys
work as before. Pacioli can't see the difference between a web server that sets
the header and one that passes the browser's own on: check that yours sets it.
A trial address (`http://localhost`) takes no password at all.

**A known browser.** A browser in which an approver has signed in here with
their right password is known for them, for 180 days: wrong tries with their
name from other browsers never keep it waiting. A new password, Remove, "It
wasn't them" and the owner's No end that, in every browser of theirs; signing
out doesn't.

**A new browser can be kept waiting.** While somebody tries an approver's name
with wrong passwords, a browser that isn't known for them waits too, up to a
minute at a time, even with the right password: a new phone, a private window,
a page added to the home screen, or a chat app's own browser. Users shows the
owner how many such tries there were. What helps: open the address in the
browser you usually use, or sign in at the computer. These counts are kept
beside the company file, so a restart doesn't end them; a name nobody tried
for a day is forgotten.

**Never put a web server in front of Pacioli's main port** (`PACIOLI_PORT`),
for this address or any other: that port is for this computer alone, and its
sign-in takes whoever comes as this computer. Phones come to the approval
listener only, as above.

**Let this address's name serve nothing else, on any port.** The browser keeps
a known approver's mark by the name alone, whatever the port: a page served
under the same name could replace it (never forge it), and the approver would
then wait as a stranger does after wrong tries. The next right sign-in puts it
back.

**The machine that runs Pacioli and the agents must not be able to open the web
server's address.** The web server shows its certificate for whoever comes to
its front. A program on that machine that has read the owner's key could come
in there like a browser, and register the first passkey itself. So:

1. Run the web server on another machine. Set `PACIOLI_APPROVAL_HOST` to this
   machine's address in that network, use it in `proxy_pass`, and let only the
   web server reach that port.
2. Refuse this machine at the web server's front, by every address it can come
   from: in the firewall, or in the `server` block above with
   `deny 203.0.113.7;`. If this machine and the approvers' devices go out by
   one shared address, that rule can't tell them apart: use a private network
   or VPN that only the devices are in.
3. Check it before the first passkey is registered. On this machine, as the
   account that runs the agents, `curl -m 10 https://approvals.example.com/`
   must not show the page.
4. Let the owner register the first passkey right after the listener is turned
   on, and then check that the one listed is theirs.

On one person's Mac this works only with both: agents that can't use `sudo`
without a password, and a web server that this Mac's agents can't reach.
Without them passkeys protect nothing there.

#### When RealTimeX starts Pacioli

**Passkeys can be tried there, but they protect nothing.** RealTimeX runs
Pacioli under the same account as the agents. An agent that has read the owner's
key can give Pacioli other settings with the command below, or restart it with
code of its own. No setting of Pacioli changes that.

To try them, give Pacioli the port in its Local App settings, then stop and start
it (tried with v0.4.59):

```sh
realtimex-pp-cli update-local-app <appId> --agent \
  --env '{"PACIOLI_APPROVAL_PORT":"7431"}'
realtimex-pp-cli stop-local-app <appId> --agent
realtimex-pp-cli start-local-app <appId> --agent
```

- **The same by hand:** in RealTimeX open **Local Apps**, press **Stop** at
  Pacioli, wait until **Start** is there again, and press it.
- **`restart-local-app` isn't enough,** nor is anything else that restarts
  Pacioli in one step: it then goes on with the old values. It has to be
  stopped first, and started after that.
- **A plugin update clears the values.** Pacioli keeps them until it is next
  started, and then the approval pages are off. So after every update set them
  again, stop, start, and read the log. Home tells the owner when the pages are
  off though passkeys are in use.
- Pacioli's log and Settings, Passkeys say whether the listener is up, and if
  not, why.
- `<appId>` is `707b1aaa-16ed-5549-a5d6-740ccaff75aa` for the plugin. Otherwise
  `realtimex-pp-cli list-local-apps --agent` names it.
- **`--env` replaces every value that was set for the app before,** and doesn't
  show them. Give all that it needs each time, for example `PACIOLI_NODE` for an
  app that was registered by hand. `'{}'` clears them.
- `PACIOLI_APPROVAL_HOST` goes in the same place, if the web server for the try
  runs on another machine.
- The plugin keeps `approval-listener.pem` in RealTimeX's folder for the app,
  `~/.realtimex.ai/Resources/local-apps/<appId>`.

**To protect approvals,** Pacioli has to run outside RealTimeX: as a service of
the system, under an account of its own that no agent uses, and with its data
folder and its program files out of the agents' reach. Both variables then go
into that service's settings, which only root can change. The plugin can't run
this way: it asks RealTimeX for its data folder. A developer install can
(`local-app/README.md`).

#### To try passkeys on one computer

With a made-up company only: **this protects nothing**, and it shows passkeys
only, never an approver's password (see "Before you start" above). You need
nginx, an administrator's password for the list, and Pacioli's source folder
after `yarn install` and `yarn ui:build` (not the archive for the Mac). Browsers take passkeys at `http://localhost`
without a certificate, so you need no domain. A phone can't open that address.
Tried on Debian 13 with nginx 1.26 and Chromium's simulated passkey, not yet on a
Mac.

1. Make a folder and the web server's certificate in it:

   ```sh
   mkdir ~/pacioli-trial && cd ~/pacioli-trial
   openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes \
     -days 30 -subj /CN=pacioli-trial \
     -keyout pacioli-client.key -out pacioli-client.pem
   ```

2. In that folder, make the System admin's list with the commands above. They
   replace a list that is already there: don't do this on a computer where
   passkeys are in use.
3. In Pacioli's source folder, start it with a data folder of its own. It goes on
   running in this window:

   ```sh
   PACIOLI_DATA_DIR=~/pacioli-trial/books PACIOLI_COMPANY_NAME="Trial" \
     PACIOLI_APPROVAL_PORT=7441 node local-app/start.js --port 7440
   ```

4. In another window, take out Pacioli's certificate:

   ```sh
   cd ~/pacioli-trial
   openssl x509 -in books/approval-listener.pem -out pacioli-approvals.pem
   ```

5. Save this as `trial.conf` in the same folder:

   ```nginx
   pid nginx.pid;
   events {}
   http {
     access_log off;
     client_body_temp_path tmp-body;
     proxy_temp_path tmp-proxy;
     fastcgi_temp_path tmp-fastcgi;
     uwsgi_temp_path tmp-uwsgi;
     scgi_temp_path tmp-scgi;
     server {
       listen 127.0.0.1:7442;
       location / {
         proxy_pass https://127.0.0.1:7441;
         proxy_set_header Host $http_host;
         proxy_ssl_certificate     pacioli-client.pem;
         proxy_ssl_certificate_key pacioli-client.key;
         proxy_ssl_trusted_certificate pacioli-approvals.pem;
         proxy_ssl_verify on;
         proxy_ssl_name pacioli-approvals;
       }
     }
   }
   ```

6. Start nginx under your own account:

   ```sh
   nginx -p "$PWD" -e nginx-error.log -c "$PWD/trial.conf"
   ```

7. Open `http://127.0.0.1:7440` and sign in with the key in
   `~/pacioli-trial/books/approver.token`. In Settings, Passkeys, set the address
   `http://localhost:7442` and the fingerprint of `pacioli-client.pem` (the
   command is in step 6 of the order above).
8. Open `http://localhost:7442`, sign in with the same key, and add the first
   passkey. If the computer has no fingerprint reader or security key, Chrome's
   developer tools have a simulated one (More tools, WebAuthn).

Afterwards, stop both and take the list away:

```sh
nginx -p "$PWD" -e nginx-error.log -c "$PWD/trial.conf" -s stop
sudo rm /etc/pacioli/approval-web-servers
```

Pacioli stops with Ctrl+C in its window. Then delete the folder.

## HTTP

- `GET /health` → `{ ok, dbPath, companyName, countryCode, currency, pacioliVersion, appVersion, dbVersion, created }` (the versions: `docs/versioning.md`)
- `GET /` and `GET /assets/<file>` → the approval UI (static files from `PACIOLI_UI_DIR`; see `agent-tools/APPROVALS.md`, "Approval UI"). `GET /api` → a JSON index, `GET /api/health` → the Local App health check (`local-app/README.md`).
- Several companies, the agent's refused calls (`GET /api/agent-access`) and showing an agent token (`POST /api/agent-token`): `docs/several-companies.md`.
- What another program changed in the ledger (`/api/books-check`, the owner's): `docs/changes-outside.md`.
- Whether the figures of an open page may be old (`GET /api/books-mark`, for whoever reads views): a value made at random that is another one after each change that was saved. Views bring the one their figures were read at in the header `x-pacioli-books`. A new table has to be sorted in `agent-tools/booksMarkTables.ts`.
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

**A new route that writes** (every method but `GET` and `HEAD`) is also entered
in `IN_READ_ONLY_COPY` (`server/copyGuard.ts`): whether it works in a company
file that is only read, a copy or one nobody has decided about, and why.
Refused where it keeps anything that the books or their figures would go by; a
route that does what an agent tool does answers as that tool. One that is
missing is refused there, and `server/tests/testCompanyCopy376.spec.ts` names
it.

Requests are handled one at a time (one queue) unless a route passes
`{ concurrent: true }`. fyo has one SQLite connection and a submit is many
awaits; the queue stops writes and report reads interleaving.

**Every write to an open company holds that company's write queue**
(`serialized` in `agent-tools/invoke.ts`): one that doesn't is undone when
another act that runs then is refused, though its caller was told it is done.
A request that isn't concurrent has it from its start to its end. A concurrent
route, a timer and the start of the server take it themselves for what they
write. Tests refuse a write without it (`server/oneQueue.ts`); in use the log
says so. Only an act of the first company (`main`) may wait for another
company's queue.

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
