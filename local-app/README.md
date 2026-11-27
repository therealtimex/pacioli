# Pacioli as a RealTimeX Local App

Pacioli runs as a RealTimeX Local App, using its startup contract: a health endpoint, an `/api` index and a launcher on the port the host gives. It runs **on this machine only**: nothing is published or submitted anywhere.

| Item | Value |
|---|---|
| Runtime | The host's Node 22.16.0 (module ABI 127). If `PACIOLI_NODE` names another binary than the one running, `local-app/start.js` re-runs itself under it, forwarding signals. On any other ABI it warns, and it stops if `better-sqlite3` does not load. |
| Command | `npm run start`, which is `node local-app/start.js`. The host runs `npm run start` for a source folder whose `package.json` has a `start` script. |
| Health check | `GET /api/health` returns `{ status: "ok", app: "pacioli", version, company, approvals, rtx, runtime }`, where `version` is Pacioli's release version (`docs/versioning.md`). While the company file opens it returns 503 `{ status: "starting" }`. |
| Home URL | `http://localhost:{port}/`: the approval UI, where the Human signs in with the approver token and approves or rejects what the agent drafted (see `agent-tools/APPROVALS.md`, "Approval UI"). `GET /api` stays a JSON index of the endpoints. If the UI is not built, `/` answers 503 with a short note. |
| Port | `--port`, else `RTX_PORT`, else `PORT`, else `PACIOLI_PORT`, else `7430`. The server binds `127.0.0.1` only. |
| Data directory | `PACIOLI_DATA_DIR`, else `~/.pacioli/`. It holds the company file `pacioli.books.db` (override with `PACIOLI_DB`), `backups/`, and `approver.token`. |
| Approver token | `PACIOLI_APPROVER_TOKEN`, else the file `PACIOLI_APPROVER_TOKEN_FILE` (default `<data dir>/approver.token`, created with mode 0600 on first start). `yarn approvals` reads the same file. |
| Host variables | `RTX_APP_ID` and `RTX_APP_NAME` are reported in `/api/health.rtx`. Pacioli registers no SDK permissions yet (`rtx-manifest.json` `permissions: []`). |
| Manifest | `rtx-manifest.json` and `rtx-local-app.example.json` at the repo root |

The company file plus `approver.token` are the state to back up. Back up the whole data directory.

## Build for the host Node

One `node_modules` holds `better-sqlite3` for one Node ABI. A development checkout may be built for Node 24 (for `yarn test`), but the host runs Node 22.16 (ABI 127). So build a separate folder for the app:

```sh
node local-app/build.mjs                # or: yarn local-app:build
#  --ref <commit>  (default HEAD)  --out <dir> (default ~/.pacioli/app)
#  --node <path to node 22.16>     (default ~/.nvm/versions/node/v22.16.0/bin/node)
```

The build:
1. Writes `git archive <ref>` to `<out>/<sha>/`.
2. Clones this checkout's `node_modules` into it (copy-on-write). If `node_modules` is a symlink, it clones the directory the link points to, and it refuses to go on unless the app ends up with a `node_modules` directory of its own. So the rebuild never touches another checkout's modules. `node local-app/check-build.mjs`, run with a Node other than 22.16, checks this from a symlinked checkout.
3. Runs `npm rebuild better-sqlite3` with Node 22.16.
4. Checks that the module loads.
5. Builds the approval UI (`node ui/build.mjs`) into `<out>/<sha>/ui/dist`, which the server serves at `/`.
6. Points `<out>/current` at the new folder.

Rebuilding later only moves the symlink.

## Register it on this machine

Use the `realtimex-local-apps` skill (`realtimex-pp-cli`):

```sh
realtimex-pp-cli create-local-app --agent --display-name "Pacioli" \
  --source-type source --source-path ~/.pacioli/app/current \
  --home-url "http://localhost:{port}/" \
  --description "Agent-first accounting: agents draft, an approver approves" \
  --env '{"PACIOLI_NODE":"<path to node 22.16>"}'
realtimex-pp-cli start-local-app <appId> --agent
realtimex-pp-cli get-local-app-status <appId> --agent
```

The host runs `npm run start` with the `npm` it finds itself. On this machine that is Node 24's `npm`, even with Node 22's `bin` first in the app's `PATH`. So `PACIOLI_NODE` selects the runtime: the launcher re-runs itself under that Node.

An app registered before Spike 06 has the home URL `http://localhost:{port}/api`. Change it to `http://localhost:{port}/` so the panel opens the approval UI. The health check (`/api/health`) is unchanged.
