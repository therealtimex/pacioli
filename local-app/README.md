# Pacioli as a RealTimeX Local App

Pacioli runs as a RealTimeX Local App, using its startup contract: a health endpoint, an `/api` index and a launcher on the port the host gives. It runs **on this machine only**: nothing is published or submitted anywhere.

There are two ways to install it:

- **The developer install** (this page): a folder built from a checkout and registered by hand, with its data in `~/.pacioli/` or `PACIOLI_DATA_DIR`.
- **The plugin install** (`plugin/README.md`): the Pacioli RealTimeX plugin, which registers the Local App itself. `local-app/start.js` runs it in **plugin mode**. Its data is in the host's per-app folder and nowhere else. On the first run there is no company: plugin mode sets `PACIOLI_COMPANY_SETUP=page` unless the environment sets it, so the Human creates the company on the setup page at `/`, which also shows the approver token once. Agents wait on `get_setup_status` until it answers `setupNeeded: false` (`server/README.md`, "Creating the company from a setup page").

| Item | Value |
|---|---|
| Runtime | The RealTimeX host's Node 24.22.2 (module ABI 137), the only Node Pacioli supports. If `PACIOLI_NODE` names another binary than the one running, `local-app/start.js` re-runs itself under it, forwarding signals. On any other ABI it warns, unless `PACIOLI_NODE` chose that Node, and it stops if `better-sqlite3` does not load. |
| Command | `npm run start`, which is `node local-app/start.js`. The host runs `npm run start` for a source folder whose `package.json` has a `start` script. |
| Health check | `GET /api/health` returns `{ status: "ok", app: "pacioli", version, knownLimits, company, approvals, backups, rtx, runtime }`, where `version` is Pacioli's release version (`docs/versioning.md`), `knownLimits` the address of that version's page of known limits (for a build that isn't published yet, the page comes with its release), and `backups` is `{ copies, bytes }`: how many backups Pacioli has made and still keeps, of all open companies, and their size (`null` if a folder can't be read). `busy: true` is added while an act of an open company (approving or posting a large batch) has run for more than a second: that company's other requests wait until it ends. While the company file opens it returns 503 `{ status: "starting", version }`. While further companies open after it (`docs/several-companies.md`) it returns 200 with `company: null` and `companiesOpening: true`, and other routes answer 503 `core_not_ready`. |
| Home URL | `http://localhost:{port}/`: the approval UI, where the Human signs in with the approver token and approves or rejects what the agent drafted (see `agent-tools/APPROVALS.md`, "Approval UI"). `GET /api` stays a JSON index of the endpoints. If the UI is not built, `/` answers 503 with a short note. |
| Port | `--port`, else `RTX_PORT`, else `PORT`, else `PACIOLI_PORT`, else `7430`. The server binds `127.0.0.1` only. |
| Data directory | `PACIOLI_DATA_DIR`, else `~/.pacioli/`. It holds the company file `pacioli.books.db` (override with `PACIOLI_DB`), `backups/`, `approver.token` and `last-opened.json` (below). |
| Approver token | `PACIOLI_APPROVER_TOKEN`, else the file `PACIOLI_APPROVER_TOKEN_FILE` (default `<data dir>/approver.token`, created with mode 0600 on first start). `yarn approvals` reads the same file. |
| Host variables | `RTX_APP_ID` and `RTX_APP_NAME` are reported in `/api/health.rtx`. Pacioli registers no SDK permissions yet (`rtx-manifest.json` `permissions: []`). |
| Manifest | `rtx-manifest.json` and `rtx-local-app.example.json` at the repo root |

The company file plus `approver.token` are the state to back up. Back up the whole data directory.

**File modes.** The company file is readable by its owner only. The core creates it 0600 and sets it back to 0600 every time it opens it, with its `-wal`, `-shm` and `-journal` files (`backend/database/fileMode.ts`). The core's open-time backups and the repair copies are 0600 too, and it creates `backups/` 0700. A file someone made world-readable is fixed at the next start. If a mode cannot be set, the log says `[pacioli] could not make … private` and the file still opens. On Windows, chmod only sets the read-only flag, and the folder's permissions are what protect the file.

## Backup before a new build opens the company file

Opening a company file with newer code runs its patches and schema changes, which cannot be undone. So `local-app/start.js` backs the file up before the server opens it, whenever the build starting is not the one that opened it last (`local-app/backup.js`):

1. The build is read from the app folder: `.pacioli-build.json` (written by `local-app/build.mjs`) or `.pacioli-plugin.json` (a plugin artifact). A development checkout has neither and is not backed up.
2. `<data dir>/last-opened.json` (mode 0600) records the build that last started on this data directory. If it is the same build, nothing is done.
3. Otherwise the company file is copied with SQLite's online backup (what `sqlite3 .backup` does) to `<data dir>/backups/<file>-before-<version>-<sha>-<UTC time>.db`, mode 0600, in a folder of mode 0700. The copy must pass `PRAGMA integrity_check`.
4. Only then is the new build recorded, and the server opens the file.

If the copy or the check fails, the launcher stops and the server does not open the file. The failed copy is renamed `….db.failed`, and nothing is recorded, so the next start tries again.

The core makes its own backup on every open as well (`backend/database/manager.ts`, `backups/<file>_<version>_<time>_<sha12>.books.db`). That one runs after the launcher's backup. It is checked only when older backups are about to be pruned (below).

### How long backups are kept

The core prunes backups right after its open-time backup is written (`backend/database/backupRetention.ts`):

- **Only the app's own backups:** the open-time copies (`<file>_<version>_<time>_<sha12>.books.db`) and the update backups above (`<file>-before-…`). Nothing else in `backups/` is touched, and nothing named `manual-*`, in any letter case. Keep your own copies there under `manual-…`. A copy that you moved out and put back stays too (#373): Pacioli keeps the names of its copies in `backup-copies.json`, beside the company file, and one that wasn't there at the last start, though its name is older, was put back. Settings, Backups shows the folder.
- **Kept,** for each kind and company file, by the time in the name (UTC):
  - the 10 newest;
  - the first and the last of each hour, for 48 hours;
  - the last of each day, for 30 days;
  - the last of each month, for a year (366 days).
- **Checked first:** the new backup must pass `PRAGMA integrity_check`. If it doesn't, nothing is removed, and the log says `[pacioli] no backup pruned: …`.
- **A wrong clock:** a backup's age counts from the second newest one, not from now, so one start with the clock set far ahead removes nothing for it. A backup dated later than now stays and doesn't count.
- **How much room:** Settings, under Backups, says how many there are and their size, and the same for the other files in the folder.
- **Logged:** each pruned file's name, as `[pacioli] pruned backup <name>`.
- **`PACIOLI_BACKUP_KEEP`** raises the count; a value below 10 keeps 10. `0` or less turns pruning off.

**The developer install too.** The next time a folder built by `local-app/build.mjs` starts, for example the Pacioli RTA app, it finds no `last-opened.json`, so it makes a backup in `<data dir>/backups/` before the server opens the file.

## Build for the host Node

One `node_modules` holds `better-sqlite3` for one Node ABI. The host runs Node 24.22.2 (ABI 137). The app gets a folder of its own, so its modules never depend on a development checkout's (which may be rebuilt, or linked to another checkout's):

```sh
node local-app/build.mjs                # or: yarn local-app:build
#  --ref <commit>  (default HEAD)  --out <dir> (default ~/.pacioli/app)
#  --node <path to node>           (default PACIOLI_HOST_NODE, else nvm's v24.22.2,
#                                    else this Node if it is 24.22.2)
#  --force-node                    build for a --node other than 24.22.2 anyway
```

A `--node` other than 24.22.2 is refused before anything is written (exit 2), since the host couldn't load the app's `better-sqlite3`. Pass `--force-node` to build for it on purpose.

The build:
1. Writes `git archive <ref>` to `<out>/<sha>/`.
2. Clones this checkout's `node_modules` into it (copy-on-write). If `node_modules` is a symlink, it clones the directory the link points to, and it refuses to go on unless the app ends up with a `node_modules` directory of its own. So the rebuild never touches another checkout's modules. `node local-app/check-build.mjs` checks this from a symlinked checkout: the linked `better-sqlite3` build folder must be byte for byte and file for file what it was (same inode, size, and modified and changed times: a reinstall for the same Node can leave everything but the changed time as it was).
3. Runs `npm rebuild better-sqlite3` with that Node (through npm's own CLI script, so it also works on Windows).
4. Checks that the module loads.
5. Builds the approval UI (`node ui/build.mjs`) into `<out>/<sha>/ui/dist`, which the server serves at `/`.
6. Translates the server's TypeScript once, into `<out>/<sha>/translated` (`server/translate.js`), and checks that the server loads from it without the compiler. `server/register.js` uses a translation only for a source with the very bytes it was made from; anything else is translated at the start, with a line in the log.
7. Points `<out>/current` at the new folder.

Rebuilding later only moves the symlink.

## Register it on this machine

Use the `realtimex-local-apps` skill (`realtimex-pp-cli`):

```sh
realtimex-pp-cli create-local-app --agent --display-name "Pacioli" \
  --source-type source --source-path ~/.pacioli/app/current \
  --home-url "http://localhost:{port}/" \
  --description "Agent-first accounting: agents draft, an approver approves" \
  --env '{"PACIOLI_NODE":"<path to node 24.22.2>"}'
realtimex-pp-cli start-local-app <appId> --agent
realtimex-pp-cli get-local-app-status <appId> --agent
```

The host runs `npm run start` with the `npm` it finds itself, whatever comes first in the app's `PATH`. So `PACIOLI_NODE` selects the runtime: the launcher re-runs itself under that Node. It can be left out when the host's `npm` runs Node 24.22.2.

An app registered before Spike 06 has the home URL `http://localhost:{port}/api`. Change it to `http://localhost:{port}/` so the panel opens the approval UI. The health check (`/api/health`) is unchanged.
