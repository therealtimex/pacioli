# The Pacioli RealTimeX plugin

The plugin puts Pacioli on a RealTimeX desktop. It does two things:

- registers Pacioli as a **Local App**, which the host starts and opens in a tab;
- gives the host's agents the **Pacioli skill**, which says how to draft, ask for approval and post.

The Human installs one plugin. The app's code comes in a per-platform archive that the plugin names.

Nothing here publishes anything. `plugin/build.mjs` builds files on this machine; uploading them and submitting the plugin is the Human's step (see "Marketplace" below).

## Layout

In the repository:

```
plugin/
  manifest.json          → realtimex.plugin.json (the build fills in the artifact map)
  skills/pacioli/SKILL.md  the skill; its references/ are copied in at build time
  build.mjs              builds the plugin from a git ref
  README.md              this file
local-app/start.js       the launcher; plugin mode is in local-app/plugin.js
local-app/backup.js      the backup before a new build opens the company file
server/routes/setup.ts   the first run: the approver token, shown once
```

The built plugin (`<out>/pacioli-plugin-<version>/`, zipped as `pacioli-plugin-<version>.zip`):

```
realtimex.plugin.json
skills/pacioli/SKILL.md
skills/pacioli/references/{README,APPROVALS,VIEW,JOURNAL_RECIPES}.md   (agent-tools/ at the same ref)
artifacts/pacioli-<version>-<platform>-<arch>.tar.gz                   (only in a local build)
LICENSE, NOTICE
```

The archive holds the app folder:

- the ref's files, without its `tests` folders;
- the approval UI, built;
- `node_modules` with only the packages the server runs with: the `dependencies`, plus `ts-node`, `typescript`, `tsconfig-paths`, `tslib` and `fs-extra`, and what those depend on;
- `.pacioli-plugin.json`: `{ version, sha, target, node, abi }`.

At 0.1.0 on darwin arm64 that is 3,950 entries, 108 MB extracted and a 23 MB archive. The host refuses more than 500 MB or 100,000 files, and the build stops above 90% of either. The archive holds no symbolic links, because the host refuses any.

## Build

```sh
node plugin/build.mjs --ref <commit> [--out plugin/dist]
     [--node ~/.nvm/versions/node/v24.22.2/bin/node]
     [--artifact-base-url https://github.com/therealtimex/pacioli/releases/download/v<version>]
     [--display-name "Pacioli (test)"]
```

1. `local-app/build.mjs` builds the app folder for `--node`. Nothing is forked: the same script builds the developer install.
2. The folder is staged, keeping only the runtime packages. The staged app must load `server/app.ts` on `--node`. Then it is packed.
3. The manifest's `version` must equal `package.json` `pacioliVersion` at the ref. A test (`testPluginLaunch`) pins this too.
4. The plugin is zipped and checked with the RealTimeX plugin validator (`validate-plugin.cjs`).

The artifact can go into the plugin in two ways:

- **Without `--artifact-base-url`:** the archive is bundled in the plugin, under `artifacts/`. This is for a test install on this machine.
- **With it:** the manifest names `<base>/<archive>` and its SHA-256. The archive is left next to the plugin, for upload to that GitHub release. This is the Marketplace shape: a small ZIP, and one archive per platform.

`--display-name` renames the Local App for a test install. The host wants unique display names, and a machine that has a developer install named "Pacioli" would refuse a second app with that name.

## Runtime

The manifest's command is `node` with `local-app/start.js --plugin`, run in the artifact folder.

**Which Node.** RealTimeX (1.2.284) replaces a bare `node` command with its managed runtime: `$NVM_DIR/versions/node/v24.22.2/bin/node`. That is **Node 24.22.2, module ABI 137**, not Node 22. Three variables can override it (`REALTIMEX_NODE_PATH`, `REALTIMEX_NODE_BINARY`, `NODE_BINARY`), and none is set by default.

- Pacioli's suite runs on Node 22.16 and Node 24, so the artifact is built for Node 24.22.2.
- `better-sqlite3` is native, so each artifact is for one platform and one ABI. `.pacioli-plugin.json` records the ABI, and the launcher refuses another one with a clear message rather than failing inside the server.
- If a host update moves to another Node ABI, the plugin needs a rebuild.

**Other platforms.** `better-sqlite3` is native, so each target is built on its own platform with that platform's host Node: `darwin_x64`, `linux_x64`, `linux_arm64` and `win32_x64`.

- That is a CI matrix: one job per target running `plugin/build.mjs --artifact-base-url …`.
- The jobs' artifact maps are merged into one manifest.
- `npm rebuild better-sqlite3` takes the prebuilt binary for the target when one exists, else it compiles.
- Only darwin arm64 has been built and tried, on this machine.
- `win32` needs a check of its own: the host starts apps through a shell.

**Port.** The host does not choose ports. Without one in the config, it gives `RTX_PORT=8080`. The manifest therefore sets `"port": 7430`, Pacioli's default. If 7430 is taken, the app does not start, and its log says so.

**Placeholders.** The host replaces `{artifact_dir}` in `command`, `args`, `working_dir` and `home_url`, but not in `env`. It replaces `{port}` only in `home_url`, when it opens the tab. The args are relative (`local-app/start.js`), because the host joins the command line through `/bin/sh` without quoting.

**App id.** The id is derived from the plugin id and the app key: `582d5dd7-9152-517a-9cfe-8c8f2d50849a`. The manifest gives no `id`, so the id cannot collide with a developer install's.

## Data folder

The host gives a Local App no data folder in its environment. It answers `GET /sdk/local-apps/data-dir` (header `x-app-id`) with `~/.realtimex.ai/Resources/local-apps/<app id>`.

In plugin mode, the launcher (`local-app/plugin.js`) does the following at every start:

1. Refuses `PACIOLI_DATA_DIR`, `PACIOLI_DB`, `PACIOLI_APPROVER_TOKEN`, `PACIOLI_APPROVER_TOKEN_FILE` and `PACIOLI_NODE`. These are for the developer install.
2. Asks the host for the folder, on the loopback address only.
3. Refuses a folder inside `~/.pacioli`, and a folder inside the app folder, which an update replaces. The check follows symbolic links, takes the on-disk letter case (`realpathSync.native`), and compares without letter case. On macOS and Windows volumes `~/.PACIOLI/rta` is `~/.pacioli/rta` (agent-verify r16).
4. Creates the folder with mode 0700.

The company file, `approver.token`, `approver.claimed`, `last-opened.json` and `backups/` all live there. A plugin install cannot open `~/.pacioli` or `~/.pacioli/rta`. `testPluginLaunch` and `testPluginStart` test this, with a scratch `~/.pacioli/rta` that stays empty.

The host keeps that folder through updates, uninstalling the plugin and deleting the app. The app's own folder, `<storage>/local-apps/<app id>/v<version>`, goes away when the app is deleted.

The folder is under the home folder, not under one RealTimeX profile. Two profiles on one machine that both install the plugin would use the same company file. They would also both want port 7430.

## First run: the approver token

The approver token is what lets the Human approve. It is also the key that signs approvals, so the server must hold it. A plugin install has no person who reads `~/.pacioli/approver.token`, so the token is shown in the app, once (`server/routes/setup.ts`):

1. On first start the launcher creates `approver.token` (mode 0600, 32 random bytes in hex) in the data folder. It sets `PACIOLI_SETUP_CLAIM_FILE` to `<data folder>/approver.claimed`.
2. Until the token is shown, `GET /` redirects to `/setup`. That page is static: it holds no token and no company data. It says what the token is and asks the Human to save it in a password manager.
3. **Show my approver token** sends `POST /api/setup/claim`. The server answers only when:
   - `Sec-Fetch-Site` is `same-origin`;
   - `Origin` is this server on the loopback address, and `Host` is a loopback host;
   - there is no `Authorization` header;
   - the body is `{ "confirm": "show-once" }`.
4. The server creates `approver.claimed` (O_EXCL, mode 0600, `{ shownAt }`) **before** it answers.
   - Of concurrent claims, exactly one gets the token.
   - If the answer is lost, the token is not shown again (see Reset).
5. Every later claim answers 410 `already_shown` with the time. `/setup`, `/api/setup` and `/api/health` (`setup: { firstRun, shownAt }`) say when the token was shown. Anything at the marker's path, a dangling link included, counts as shown. `/api/setup` gives the data folder as `~/…`, without the OS user name.
   - A Human who finds it already shown knows someone else took it.
6. The Human signs in to the approval UI with the token. The UI keeps it in the tab's `sessionStorage` only.

**Reset.** Reset needs the data folder, which is the point:

1. Stop the app.
2. Move `approver.claimed` away to show the same token again. Or move `approver.token` and `approver.claimed` away for a new token. With a new token, approved but unposted drafts need approving again, and posted documents are not affected.
3. Start the app.

**What it does not stop.** These are the cases `agent-tools/APPROVALS.md` says token separation does not defend:

- An agent running as the same OS user can send the browser headers itself, or read `approver.token` from the data folder.
- If it takes the token first, the Human sees "already shown".

The skill tells agents never to open `/setup` or call `/api/setup/*`. It names the plugin's app by its id and has the agent check `rtx.appId` in `/api/health`, never pick an app by name: one computer may run other Pacioli apps. The `/api` index marks `/setup` as not for agents.

The token is not in the server's start environment: the launcher reads it from the file after the process starts. So `ps eww` does not show it, unlike a token passed in by the host.

## Updates and the backup

Reinstalling the plugin with a new `version` (the Marketplace update, or `install-plugin --force`) works like this:

1. The host extracts the new archive next to the old one (`local-apps/<app id>/v<version>`).
2. It stops the app (SIGTERM, then SIGKILL after 5 s).
3. It points `current` at the new version and starts it.
4. It waits up to 30 s for `GET /api/health` to answer 2xx. If it does not, the host rolls back to the old version.

Reinstalling the same `version` reuses the extracted folder as it is.

Before the new version's server opens the company file, the launcher backs the file up (`local-app/README.md`, "Backup before a new build opens the company file"): SQLite online backup, mode 0600, integrity check. If the backup fails, the new version does not start. The host's health check then fails, and it rolls back to the old version, which opens the file the old version left.

The host has no migration hook. Pacioli's patches run when the server opens the file, as they always have.

## Uninstall

Uninstalling the plugin (RealTimeX: Plugins → Pacioli → Uninstall) removes the plugin's folder and its skill. On 1.2.284 it does nothing to the Local App: the app row, a running process, the version folders and the data folder all stay.

- `realtimex-pp-cli` 2.0.89 has no uninstall command.
- Deleting the Local App removes `local-apps/<app id>/` (all versions), not the data folder.
- Reading the host code, a fresh install after an uninstall gets a new plugin id. It then finds the app owned by the old one ("Local app is owned by another plugin"). Delete the app first.

## Marketplace

What a submission needs from the Human (none of it is done here):

1. **A release to host the archives.** For example, a GitHub release `v<version>` of `therealtimex/pacioli`, with one `pacioli-<version>-<platform>-<arch>.tar.gz` per platform. The host accepts GitHub release hosts, HTTPS with a SHA-256, up to 500 MB.
2. **Builds for each platform** (CI, above), and the merged artifact map in `realtimex.plugin.json`.
3. **The plugin id.** It is `pacioli` now. The Marketplace may want a reverse-domain id (`com.realtimex.pacioli`). Changing the id changes the derived app id, so choose it before the first release.
4. **The display name.** "Pacioli" collides with a developer install of the same name on the same machine.
5. **The submission itself, and its listing:** description, icon, screenshots, AGPL-3.0 licence and source link.
6. **A decision on profiles**, because the data folder is shared across RealTimeX profiles.
