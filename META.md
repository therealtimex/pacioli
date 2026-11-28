This `md` lays out how this project is structured.

## Execution

Pacioli runs as one Node process: the server (`server/start.js` → `server/index.ts`, or `local-app/start.js` as a RealTimeX Local App). It opens one company file (`.books.db`, SQLite) and serves HTTP on `127.0.0.1`:

- `/api/agent-tools/*`: the tools agents call (`agent-tools/`);
- `/api/approvals/*` and `/api/view/*`: the approvals and the read-only views the approval UI uses;
- `/`: the approval UI, static files built from `ui/` with Vite.

`server/core.ts` owns the single `fyo` instance. It passes fyo `backend/database/manager.ts` as its `DatabaseDemux`, so the models reach the database in the same process. The test suite does the same (`tests/helpers.ts`).

Frappe Books, which Pacioli is built on, was an Electron app: the renderer ran fyo and the models, and the main process held the database, reached over IPC through `fyo/demux/*`. Pacioli removed the Electron app in Spike 07; the demux seam stays, and its defaults no longer use IPC.

## Code Structure

| Folder        | Description                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------- |
| `schemas`     | Database schemas in `json` and the code that combines them (from Frappe Books)                        |
| `backend`     | Database management, CRUD calls and patches (from Frappe Books)                                       |
| `fyo`         | The framework: documents, the database and auth handlers, formatting, translation (from Frappe Books) |
| `models`      | Business rules and ledger posting, one `Model.ts` per schema; the posting gate (`models/posting`)     |
| `reports`     | Report logic: general ledger, trial balance, P&L, balance sheet, the Vietnam reports                  |
| `regional`    | Country records created at setup (India, Vietnam)                                                     |
| `setup`       | Creating a company file (`setupInstance`) and opening one (`initializeInstance`)                      |
| `fixtures`    | Country information, ISO 4217 minor units and the verified charts of accounts                         |
| `utils`       | Code used by every side: types, formatting, the database and auth base classes                        |
| `server`      | The HTTP server and the open company file                                                             |
| `agent-tools` | The agent tool API, approvals, imports and their command-line tools                                   |
| `ui`          | The approval UI (Vue 3, Vite, Tailwind)                                                               |
| `local-app`   | The RealTimeX Local App launcher, build and build check                                               |
| `scripts`     | Tasks run separately (the test runner, the RTA check, profiling)                                      |
| `dummy`       | Dummy data for tests                                                                                  |
| `tests`       | Test helpers, fixtures and the invariant checks (`tests/invariants`)                                  |

### Special Files

#### `**/types.ts`

These contain the type information. They should only import code from other type files.

The type information contained depends on the folder it is under, i.e. where the code associated with the types is written.

#### `**/tests/*.spec.ts`

These contain tests, run with `tape` (`yarn test` runs every `**/tests/**/*.spec.ts`). The test files are in `tests` folders nested under the directories of what they test. No code from these files is called at runtime.
