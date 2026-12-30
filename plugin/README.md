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
  build.mjs              builds this platform's archive (and, locally, the plugin)
  checkStart.mjs         starts a built archive as the host does (issue 374)
  assemble.mjs           makes the plugin from every platform's archive
  LISTING.md, listing/   the Marketplace listing draft and its screenshots
  README.md              this file
.github/workflows/plugin.yml  CI: the four platforms, then the plugin (no release)
local-app/start.js       the launcher; plugin mode is in local-app/plugin.js
local-app/backup.js      the backup before a new build opens the company file
local-app/backupSources.js  the attached source files kept with each backup (issue 231)
local-app/copyPrefix.js  a copy's backups are named as such (issue 376)
local-app/whatifCheck.js  a what-if copy is never backed up or opened as books (issue 234)
server/routes/setup.ts   the first run: the approver token, shown once
```

The built plugin (`<out>/pacioli-plugin-<version>/`, zipped as `pacioli-plugin-<version>.zip`):

```
realtimex.plugin.json
skills/pacioli/SKILL.md
skills/pacioli/references/{README,APPROVALS,VIEW,JOURNAL_RECIPES}.md   (agent-tools/ at the same ref)
artifacts/pacioli-<version>-<platform>-<arch>.tar.gz                   (only in a bundled build)
LICENSE, NOTICE
```

The archive holds the app folder:

- the ref's files, without its `tests` folders;
- the approval UI, built;
- `translated/`: the server's TypeScript, translated by the build (`server/translate.js`), so that no start has to;
- `node_modules` with only the packages the server runs with: the `dependencies`, plus `ts-node`, `typescript`, `tsconfig-paths`, `tslib` and `fs-extra`, and what those depend on;
- `.pacioli-plugin.json`: `{ version, sha, target, node, abi }`.

At 0.1.0 on darwin arm64 that is 3,993 entries, 109 MB extracted and a 23 MB archive. The host refuses more than 500 MB or 100,000 files, and the build stops above 90% of either. The archive holds no symbolic links, because the host refuses any.

## Build

```sh
node plugin/build.mjs --ref <commit> [--out plugin/dist] [--node <path>]
     [--archive-only]
     [--release | --artifact-base-url https://…]
     [--display-name "Pacioli (test)"] [--port 7436]
node plugin/assemble.mjs --ref <commit> --artifacts <dir> [--out plugin/dist]
     [--release | --artifact-base-url https://…]
```

1. `local-app/build.mjs` builds the app folder for `--node`, by default the host's Node 24.22.2. Nothing is forked: the same script builds the developer install. It runs on macOS, Linux and Windows.
2. The folder is staged, keeping only the runtime packages. The staged app must load `server/app.ts` on `--node`, from `translated/` and without the compiler. Then it is packed as `pacioli-<version>-<platform>-<arch>.tar.gz`, with `<archive>.json` beside it (target, file, SHA-256, size, Node, ABI, commit).
3. Unless `--archive-only`, `assemble.mjs` makes the plugin from that one archive.

`assemble.mjs` takes every archive in `--artifacts`, checks each one's SHA-256 and name, and does the following:

- merges them into one artifact map;
- writes `realtimex.plugin.json`, whose `version` must equal `pacioliVersion` at the ref (`testPluginLaunch` pins this too);
- copies the skill and its references;
- zips the plugin;
- runs the RealTimeX plugin validator when it finds it. The validator is not in this repository, so CI skips it.

The artifact map can point at the archives in three ways:

- **`--release`:** each archive is named by the URL a GitHub release `v<version>` of `therealtimex/pacioli` would give it, `https://github.com/therealtimex/pacioli/releases/download/v<version>/<file>`, with its SHA-256. This is the Marketplace shape: a small ZIP, and the archives uploaded to that release. Nothing is uploaded here.
- **`--artifact-base-url <https base>`:** the same, with another base.
- **Neither:** the archives are bundled in the plugin, under `artifacts/`. This is for a test install.

**Test builds only:**

- `--display-name` renames the Local App. The host wants unique display names.
- `--port` changes its port, for example to run next to another install.

The released plugin is named "Pacioli" and uses port 7430.

**CI** (`.github/workflows/plugin.yml`) runs on `workflow_dispatch` and on `v*` tags:

1. One job per target builds that platform's archive with `build.mjs --archive-only` on Node 24.22.2:
   - `darwin_arm64` on macos-15 (the oldest macOS GitHub still runs; macos-14 is refused);
   - `darwin_x64` on macos-15-intel (GitHub's last x64 image; macos-13 never gets a runner);
   - `linux_x64` on ubuntu-22.04 (the oldest glibc);
   - `win32_x64` on windows-latest.
   Each job then starts its archive the way the host does, twice (`node plugin/checkStart.mjs <archive>`): healthy within 30 s, with the right version, and without the compiler. It prints the seconds and the memory.
2. One job assembles the plugin with `--release` and fails if a target is missing. On a tag, it also checks that the tag is `v<pacioliVersion>`.
3. Everything is uploaded as workflow artifacts.

**The workflow never creates a release.** Making release `v<version>` with those archives is lead's step, with the Human's go. Until then, the URLs in the CI plugin point at nothing.

## Runtime

The manifest's command is `node` with `local-app/start.js --plugin`, run in the artifact folder.

**Which Node.** RealTimeX (1.2.284) replaces a bare `node` command with its managed runtime: `$NVM_DIR/versions/node/v24.22.2/bin/node`. That is **Node 24.22.2, module ABI 137**. Three variables can override it (`REALTIMEX_NODE_PATH`, `REALTIMEX_NODE_BINARY`, `NODE_BINARY`), and none is set by default.

- Node 24.22.2 is Pacioli's only runtime. The suite runs on it.
- `better-sqlite3` is native, so each artifact is for one platform and one ABI. `.pacioli-plugin.json` records the ABI, and the launcher refuses another one with a clear message rather than failing inside the server.
- If a host update moves to another Node ABI, the plugin needs a rebuild.

**Platforms:** macOS arm64 and x64, Linux x64, and Windows x64, each built on its own platform (CI, above). `npm rebuild better-sqlite3` takes the prebuilt binary for the target when one exists, else it compiles. Only darwin arm64 has been built and installed here; CI builds the others.

**Windows.** The host starts a Local App through a shell (`cmd.exe` on Windows) and joins the command and arguments without quoting.

- The command `node` becomes the managed Node, `%NVM_HOME%\v24.22.2\node.exe` (by default `C:\nvm\…`).
- The arguments are `local-app/start.js --plugin`: no spaces or shell characters. Node takes the forward slash.
- `{artifact_dir}` is a junction the host makes; the build makes its own `current` link a junction too.
- **Limit:** an `NVM_HOME` with a space in it (for example under `C:\Program Files`) breaks the host's unquoted command line, for any app.
- File modes (0600, 0700) are POSIX only. On Windows the data folder is protected by the user profile's permissions.

**Port.** The host does not choose ports. Without one in the config, it gives `RTX_PORT=8080`. The manifest therefore sets `"port": 7430`, Pacioli's default. If 7430 is taken, the app does not start, and its log says so.

**Placeholders.** The host replaces `{artifact_dir}` in `command`, `args`, `working_dir` and `home_url`, but not in `env`. It replaces `{port}` only in `home_url`, when it opens the tab. The args are relative (`local-app/start.js`), because the host joins the command line through a shell without quoting.

**App id.** The host derives the id from the plugin id `com.realtimex.pacioli` and the app key `pacioli`: `707b1aaa-16ed-5549-a5d6-740ccaff75aa`. The manifest gives no `id`, so the id cannot collide with a developer install's. The skill names this id. The skill's own name stays `pacioli`.

## Data folder

The host gives a Local App no data folder in its environment. It answers `GET /sdk/local-apps/data-dir` (header `x-app-id`) with `~/.realtimex.ai/Resources/local-apps/<app id>`.

In plugin mode, the launcher (`local-app/plugin.js`) does the following at every start:

1. Refuses `PACIOLI_DATA_DIR`, `PACIOLI_DB`, `PACIOLI_APPROVER_TOKEN`, `PACIOLI_APPROVER_TOKEN_FILE` and `PACIOLI_NODE`. These are for the developer install.
2. Asks the host for the folder, on the loopback address only.
3. Refuses a folder inside `~/.pacioli`, and a folder inside the app folder, which an update replaces. The check follows symbolic links, takes the on-disk letter case (`realpathSync.native`), and compares without letter case. On macOS and Windows volumes `~/.PACIOLI/rta` is `~/.pacioli/rta` (agent-verify r16).
4. Creates the folder with mode 0700.

The company file, `approver.token`, `agent.token`, `approver.claimed`, `last-opened.json`, `backups/`, the record of the agent's refused calls (`agent-refusals.json` and `installation-agent-refusals.json`, 0600, #68: times, reasons and counts, never a token) and, once the owner adds a company, `companies/<id>/` (that company's own file, tokens and backups) all live there. `agent.token` is the agent tool token of the installation's own company (`main`): made once, 0600, like `approver.token`; with one company an agent on the loopback address doesn't need it, and with several every agent sends its own company's token (`docs/several-companies.md`). The company file, its `-wal`/`-shm`/`-journal` files and every backup made since round 3 are mode 0600, and `backups/` is created 0700. The core creates the company file 0600 and sets it back to 0600 on every open (`backend/database/fileMode.ts`), so the file does not depend on the folder's mode. A plugin install cannot open `~/.pacioli` or `~/.pacioli/rta`. `testPluginLaunch` and `testPluginStart` test this, with a scratch `~/.pacioli/rta` that stays empty.

**Since issue 363, "with one company an agent on the loopback address doesn't need it" is true only of an older company** whose owner hasn't turned on "Agents always need their key". A new company asks for its agent token from the first call: made on the setup page, added on Companies, or made at the start from the environment (#372). The last choice is kept in `agent-key-always.json` (0600), beside the company file.

The host keeps that folder through updates, uninstalling the plugin and deleting the app. The app's own folder, `<storage>/local-apps/<app id>/v<version>`, goes away when the app is deleted.

**Backups** live in `backups/` there: the launcher's copy before a new build opens the file, and the core's copy on every open. The app keeps its own backups by a rule:

- only the app's own backups are pruned, never anything named `manual-*` (in any letter case) and never another file;
- for each kind, these are kept: the 10 newest, the first and last of each hour for 48 hours, the last of each day for 30 days, and the last of each month for a year;
- pruning happens right after a new backup is written, and only if that backup passes its integrity check;
- `PACIOLI_BACKUP_KEEP` raises the count, and `0` turns pruning off.

The details are in `local-app/README.md`, "How long backups are kept".

## First run: the approver token

The approver token is what lets the Human approve. It is also the key that signs approvals, so the server must hold it. A plugin install has no person who reads `~/.pacioli/approver.token`, so the token is shown in the app, once (`server/routes/setup.ts`):

1. On first start the launcher creates `approver.token` (mode 0600, 32 random bytes in hex) in the data folder. It sets `PACIOLI_SETUP_CLAIM_FILE` to `<data folder>/approver.claimed`.
2. **With no company yet** (every first run: plugin mode sets `PACIOLI_COMPANY_SETUP=page` unless the environment sets it), `GET /` serves the approval UI. Its only page is then the company setup page (`ui/README.md`), which shows the token first, through the claim below. Then the Human creates the company there with it. Agents wait on `get_setup_status` until `setupNeeded` is false. A restart after that opens the books, with no setup.

   **With a company but the token not yet shown** (for example, an install pinned to `PACIOLI_COMPANY_SETUP=env`), `GET /` redirects to `/setup`. That page is static: it holds no token and no company data. It says what the token is and asks the Human to save it in a password manager.
3. **Show my approver token** sends `POST /api/setup/claim`. The server answers only when:
   - `Sec-Fetch-Site` is `same-origin`;
   - `Origin` is this server on the loopback address, and `Host` is a loopback host;
   - there is no `Authorization` header;
   - the body is `{ "confirm": "show-once" }`;
   - it did not come through a web server, or it did and also carries the owner's one-time permission ("Show keys once", below).
4. The server creates `approver.claimed` (O_EXCL, mode 0600, `{ shownAt }`) **before** it answers.
   - Of concurrent claims, exactly one gets the token.
   - If the answer is lost, the token is not shown again (see Reset).
5. Every later claim answers 410 `already_shown` with the time. `/setup`, `/api/setup` and `/api/health` (`setup: { firstRun, shownAt }`) say when the token was shown. Anything at the marker's path, a dangling link included, counts as shown. `/api/setup` gives the data folder as `~/…`, without the OS user name.
   - A Human who finds it already shown knows someone else took it.
6. The Human signs in to the approval UI with the token. The UI keeps it in the tab's `sessionStorage` only.

**Reset.** Reset needs the data folder, which is the point:

- **The same token again:** move `approver.claimed` away and open `/setup`; no restart is needed. Until the token is shown, everybody who opens Pacioli gets that page.
- **A new token:** stop the app, move `approver.token` and `approver.claimed` away, and start it. Approved but unposted drafts then need approving again, the owner's password and the sign-ins of named approvers and viewers have to be made anew, and posted documents are not affected. A cashier's sign-in made with the old token still opens the till: revoke those you don't know.

**What it does not stop.** These are the cases `agent-tools/APPROVALS.md` says token separation does not defend:

- An agent running as the same OS user can send the browser headers itself, or read `approver.token` from the data folder.
- If it takes the token first, the Human sees "already shown".

The skill tells agents never to open `/setup` or call `/api/setup/*`. It names the plugin's app by its id and has the agent check `rtx.appId` in `/api/health`, never pick an app by name: one computer may run other Pacioli apps. The `/api` index marks `/setup` as not for agents.

The token is not in the server's start environment: the launcher reads it from the file after the process starts. So `ps eww` does not show it, unlike a token passed in by the host.

## Show keys once

A company's approver key is shown only to a browser on the computer that runs Pacioli: the first key, a new company, a company's key again, and new keys for a copy. An agent's key and a named person's own key aren't covered: after signing in, the owner can show or make those at a web address too. If RealTimeX shows you the screen of the computer running Pacioli, open Pacioli there. You do not need the one-time permission steps below. Where this web address is your only way in, give Pacioli a one-time permission for each such showing:

1. Choose a new word or code of at least 12 characters, a new one each time: one that nobody could guess, and not a password you use elsewhere.
2. Restarting Pacioli interrupts everybody who is signed in and any work that is running, so pick a quiet moment. On Pacioli's Local App page in RealTimeX, press Stop and wait until Start is offered. Enter the word or code as the setting `PACIOLI_KEY_RELEASE`, then press Start. Without RealTimeX, put it in the file `key-release` in the data folder instead (with `yarn server`: the folder of the company file). A setting that is still there counts before the file, so clear an old one first.
3. Within 10 minutes, return to the Pacioli page where you want to show the key and try again. For the first key, this attempt opens the one-time permission field. Enter the same word or code there, then try to show the key again. After five wrong tries, no key is shown until Pacioli starts again. Each permission allows one showing; set a new word or code for the next.
   - The first key can be shown this way at RealTimeX's own web address. Behind a web server of your own (such as `https://books.example`) the first key can't be shown this way, even with the right word: use the SSH tunnel that the page names. The other keys work there as described. We advise against a web server of your own in front of Pacioli's main port (`server/README.md` says why). This is for a Pacioli that is already set up that way.
4. When you finish, clear the setting (or move the file away), and look at Companies: for 30 days it says whose keys were shown at a web address, and when.

If keys were shown and that wasn't you, make new keys on the computer that runs Pacioli (Reset, above).

## Cashier sign-ins (#65)

A shop with staff gives each cashier their own sign-in for the till. The company's approver makes each one (`POST /api/till/cashiers`), and can list and revoke them. Each sign-in is made for a person, never for an agent: the agent tools refuse it.

- **The sign-in** is `pacioli-cashier-` followed by 64 hex characters. It's shown once, when it's made, and never again. If it's lost, it's revoked and a new one is made.
- **Where it's kept:** only its SHA-256 digest is stored, in the company's own file (`TillCashier`), so it travels with the company's backups. It's never written to a token file, a log or a URL.
- **What it can reach:** a cashier signs in (`/api/session` answers `role: "cashier"`). Every other route refuses a cashier (403 `CASHIER_NOT_ALLOWED`), and so do the agent tools, on loopback too. The till opens to cashiers in a later step.
- **Agents send their token once a company has cashiers.** A company with "Agents always need their key" on (every new one, issue 363) needs it from the start. Otherwise, with one company, the agent tools answer on the loopback address without a token. The till's browser runs on the same machine, though. So while the company has a live cashier, the agent tools need the agent token there too (401 `UNAUTHORIZED` without it). The launcher always sets main's agent token, from the environment or `agent.token`. The Human gives it to the agent, and the skill tells the agent to ask. When the approver makes the first live cashier while only one company is open, the answer says so (`agentTokenNowRequired`, with the words for the Human). With several companies, or with "Agents always need their key" on, the token is already required, so there's no note. Each refused call is recorded for the approver (`GET /api/agent-access`), and the approver can show the agent token to hand it over (`POST /api/agent-token`, recorded). In RealTimeX, keep it in the host's secrets and give the agent the item's name; never paste it into a chat.
- **A revoked or unknown sign-in** gets 401 `cashier_token_invalid` from the next request on, whatever the company count. So does the sign-in of an archived company. It is never taken as `main`'s.

More is in `docs/several-companies.md`.

## Updates and the backup

Reinstalling the plugin with a new `version` (the Marketplace update, or `install-plugin --force`) works like this:

1. The host extracts the new archive next to the old one (`local-apps/<app id>/v<version>`).
2. It stops the app (SIGTERM, then SIGKILL after 5 s).
3. It points `current` at the new version and starts it.
4. It waits up to 30 s for `GET /api/health` to answer 2xx. If it does not, the host rolls back to the old version.

Reinstalling the same `version` reuses the extracted folder as it is.

Before the new version's server opens the company file, the launcher backs the file up (`local-app/README.md`, "Backup before a new build opens the company file"): SQLite online backup, mode 0600, integrity check. If the backup fails, the new version does not start. The host's health check then fails, and it rolls back to the old version, which opens the file the old version left.

**The token files' mode (#46).** The launcher refuses to start when `approver.token` or `agent.token` in the data folder can be read by group or other users (`mode & 0o077`): a readable approver token lets them approve postings. It names the file and the fix, `chmod 600 <file>`, and never prints the token. The launcher makes both files 0600, so only a file made or changed by hand stops a start; an update that stops this way rolls back as above until the file is fixed.

The host has no migration hook. Pacioli's patches run when the server opens the file, as they always have.

**How long a start may take (issue 374).** The host's 30 s are fixed, and the backup and the patches happen within them. Up to v0.4.55 every start translated the source first, which took about 15 s on a fast Mac and longer than 30 s on a small server, so an update that was fine could be rolled back there. From v0.4.56 on, the build translates it once. Measured as the host does it, with Pacioli held to a fifth of the CPU:

| | v0.4.55 | with the translation |
|---|---|---|
| Linux, no company yet | 65 s | 3 s |
| Linux, an update of a small company from v0.4.52, with its backup and patches | | 4 s |
| Mac, no company yet | 83 s | 4 s |
| Mac, the same update of a company with a year of books (20 MB) | | 8 s |
| Memory just after the start (Linux) | 830 MB | 200 MB |

The disk was fast and had the files in memory; a slow disk adds to it.

**What a rollback means for the company file.** The new version may have opened the file, and patched it, before the host gave up on it. The old version then finds a file that a newer one has changed. After an update, look at the version in Pacioli or in `GET /api/health`. If it is still the old one, the update was rolled back:

1. Stop the app.
2. If `backups/` has a new `pacioli.books-before-<new version>-…` file, the new version had started on the company file. Keep the current file under another name, and put that backup in its place. A further company has its own in `companies/<id>/backups/`.
3. Start the app, and find out why the start took so long before you update again.

What was entered after the rollback is only in the file you kept: do this before anyone goes on working.

**The skill after an install or an update.** Look in which workspaces the Pacioli skill is on, after an install and after every update: an install can turn it on in all of them, also in ones that talk with customers. Turn it off wherever nobody does the books. A company's agent key belongs in the one workspace that does its books, and "Agents always need their key" (Settings, Connect your agent) should be on.

## Limits

- **RealTimeX profiles share the data folder.** The folder is under the home folder, not under one RealTimeX profile. Two profiles on one machine that both install the plugin use the same company file, and both want port 7430. This is accepted for now (the Human's decision, 2026-11-28).
- **A fixed port.** If 7430 is taken, the app does not start, and its log says so.
- **Windows:** an `NVM_HOME` with a space in it (above).
- **Uninstall leaves the app running, and its data.** Deleting the app stops it; the data folder is removed only by hand (below).
- **Backups:** older ones are pruned by the rule above. Copies you want to keep for ever go in `backups/` under a `manual-…` name, or elsewhere. One that you moved out and put back under its own name stays as well (#373).

## Uninstall

**What uninstall leaves.** Uninstalling the plugin (RealTimeX: Plugins → Pacioli → Uninstall) removes only the plugin's folder and its skill copies (`.claude`, `.agents` and `.qwen` in each workspace). Everything else stays:

- **The app keeps running.** Its row stays in Local Apps, its server keeps answering on 7430, and agents with the URL can still call it. This lasts until the app is deleted.
- **The version folders stay:** `<storage>/local-apps/<app id>/` with every installed version.
- **The data folder stays:** `~/.realtimex.ai/Resources/local-apps/<app id>/`, with the company file, `approver.token`, `agent.token`, `backups/` and any `companies/<id>/`.

**What deleting the app removes.** Deleting the Local App (Local Apps → Pacioli → Delete, or `realtimex-pp-cli delete-local-app <app id> --confirm-destructive=true`) stops the server, frees 7430, and removes the row and `local-apps/<app id>/`, all versions. **The data folder survives deletion too**, which is right for a company's books: nothing in RealTimeX deletes them.

Both results were seen on RealTimeX 1.2.284 on 2026-11-28, with a test install (`host-state.sh` before uninstall, after uninstall and after deletion).

**Removing everything:**

1. **Back up the books.** Stop the app, then copy the whole data folder somewhere safe. The company file alone is not enough to check its approvals later: keep `approver.token` with it, because it is the key the approvals are signed with. A further company's approvals are signed with its own `companies/<id>/approver.token`, which the whole-folder copy keeps too.
2. **Uninstall the plugin:** Plugins → Pacioli → Uninstall.
3. **Delete the Local App:** Local Apps → Pacioli → Delete. The app id is `707b1aaa-16ed-5549-a5d6-740ccaff75aa`.
4. **Delete the data folder by hand,** after checking the backup opens: `~/.realtimex.ai/Resources/local-apps/707b1aaa-16ed-5549-a5d6-740ccaff75aa/`. Move it to the Trash, or remove it.

Other notes:

- `realtimex-pp-cli` 2.0.89 has no uninstall command.
- A fresh install after an uninstall gets a new plugin id (from reading the host code). It then finds the app owned by the old one ("Local app is owned by another plugin"). Delete the app first (step 3).
- Reinstalling the same plugin id derives the same app id, so it finds the data folder step 4 would remove. Keep the folder to reinstall with the same books.

## Marketplace

**Decided by the Human (2026-11-28):**

- the plugin id `com.realtimex.pacioli`;
- the display name "Pacioli";
- the four platforms above;
- the downloads in a GitHub release of `therealtimex/pacioli`;
- profiles share the data folder for now.

**Still the Human's or lead's:**

1. **Creating release `v<version>`.** Upload the archives that CI built, as they are: the manifest names them by URL and SHA-256.
2. **The listing.** `plugin/LISTING.md` is the draft, with screenshots in `plugin/listing/`. Lead shows it to the Human before any submission.
3. **The submission itself.**
