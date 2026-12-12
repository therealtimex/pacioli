# Contributing to Pacioli

Thank you for helping. Pacioli is open-source, agent-first accounting: an AI agent drafts the bookkeeping, a person approves it, and only approved drafts post to the ledger. It is a fork of [Frappe Books](https://github.com/frappe/books) v0.37.0 and runs as a local Node server and a [RealTimeX](https://realtimex.ai) Local App.

Please raise issues and pull requests on [therealtimex/pacioli](https://github.com/therealtimex/pacioli). Don't take them to the Frappe Books tracker: that repository is archived, and Frappe is not responsible for this fork.

- [The one rule: synthetic data only](#the-one-rule-synthetic-data-only)
- [Running Pacioli](#running-pacioli)
- [Reporting a bug](#reporting-a-bug)
- [Proposing a change](#proposing-a-change)
- [Code](#code)
- [Tests](#tests)
- [Licence](#licence)

## The one rule: synthetic data only

**Never put a real company's books in an issue, a pull request, a test or a commit.** That covers company and party names, tax codes, invoice numbers, amounts, balances, bank statements, payroll, and `.books.db` files. Reproduce the problem on a sample company with made-up names and numbers, as `docs/getting-started.md` does. If something only happens with real data, describe its shape (for example "an invoice with three tax rates and a line discount"), not its contents.

Never post an approver token, an agent token or a file from your data directory (`~/.pacioli` by default).

## Running Pacioli

Follow [`docs/getting-started.md`](../docs/getting-started.md). It goes from a clone to a running server, the approval UI and an agent posting an approved batch, in about ten minutes.

- **Node 24.22.2** for the server. It is the Node the RealTimeX host runs Local Apps on, and the only one Pacioli supports. `better-sqlite3` is a native module built for one Node version: after switching Node, run `yarn rebuild:node`.
- **yarn** classic (1.x): `yarn install --frozen-lockfile`.
- **The tests:** `yarn test`. CI runs them on Node 24.22.2. On each push and pull request: on Linux under `TZ=UTC`, `TZ=Asia/Ho_Chi_Minh` and `TZ=America/Los_Angeles`, and on macOS under `TZ=Asia/Ho_Chi_Minh`. Nightly, on a `v*` tag, and when run by hand with "full", macOS also runs `TZ=UTC` and `TZ=America/Los_Angeles`. A newer push cancels the older run of the same branch. It builds the approval UI (`yarn ui:build`) and runs a month (`tests/invariants/run-month.mjs`) on Linux every time, and on macOS too in a full run. Each spec file runs as if alone in the one tape process (`tests/harness/isolate.ts`: env, umask, working folder, the repo's class methods and temp folders are put back around every file); a file that leaves something changed is named in a `# isolate:` comment.

[`META.md`](../META.md) explains how the code is laid out.

## Reporting a bug

Use the bug report template. A good report has:

- **The version:** `version` from `/api/health`, e.g. `curl -s http://127.0.0.1:7430/api/health`. The same response gives the Node version (`runtime.node`). Also say how you run Pacioli: as a RealTimeX Local App, with `yarn start` or with `yarn server`.
- **The company's country** (it decides the chart of accounts, the taxes and the reports).
- **Steps to reproduce** on a sample company. For an agent tool, give the tool name, the input you sent and the response: the error `code` and `message`, with synthetic values.
- **What you expected and what happened.** For a wrong figure, give the document and the expected and actual ledger rows, still with synthetic numbers.

## Proposing a change

- **Open an issue first** for anything larger than a small fix, so we can agree on the approach.
- **Keep pull requests small**, and describe what changes and why. Add screenshots when the approval UI changes.
- **Commit messages** are conventional (`feat:`, `fix:`, `test:`, `docs:`, `chore:`), and each commit builds.
- **Accounting correctness comes first.** Never change ledger posting, rounding or stock valuation to make a test pass. If a core rule looks wrong, open an issue that shows it on a sample company.
- **Nothing posts without an approval.** Changes must keep the posting gate in front of every ledger write (`agent-tools/APPROVALS.md`). Agent tools draft; only an approved draft posts.
- **Keep Frappe's history and credit:** the copyright notices, `NOTICE` and `LICENSE`.
- **Translators are welcome.** The approval UI is in English, Vietnamese and Polish (machine-assisted, needing a native speaker's review). To add a language or correct one, follow ["How to add a language" in `ui/README.md`](../ui/README.md#how-to-add-a-language).

## Code

These rules of thumb come from the Frappe Books contributing guide:

- **Readability over succinctness.** Write short functions whose names say what they do. Use early exits. Don't nest conditionals and loops; move the inner block into a function.
- **Succinctness over readability only when it is significantly faster.** Then add a comment that explains it.
- **Comment why, not what.** Write a comment when the code can't explain itself from its context.
- **Use TypeScript**, including in `.vue` files.
- **Format with Prettier** (`yarn format`) before you push.

## Tests

If a change touches business logic, add tests. Tests live in `tests/` folders next to the code they test, are named `*.spec.ts` and run with `tape`. Tests use synthetic companies only (`tests/helpers.ts` sets one up).

- Test the values that should change, and the ones that shouldn't.
- Don't change existing tests unless the behaviour they pin is meant to change, and say so in the pull request.
- Write tests for the edge cases you find, then make the code handle them.

## Licence

Pacioli is licensed under the [GNU Affero General Public License v3.0](../LICENSE) (`AGPL-3.0-only`), like Frappe Books. By contributing, you agree that your contribution is licensed under the same licence. Only contribute code you have the right to license this way.

The fonts in `agent-tools/print/fonts/` are the exception: Noto Sans, under the SIL Open Font License 1.1 (`OFL.txt` beside them), not AGPL. Keep `OFL.txt` with them, don't rename or modify them (a modified font may not keep the name), and add a font only under a licence that allows bundling.

The AGPL also covers network use: anyone who runs a modified Pacioli as a service for others must offer those users its source code.

---

This guide is adapted from [Frappe Books' contributing guide](https://github.com/frappe/books/blob/master/.github/CONTRIBUTING.md), © Frappe Technologies Pvt. Ltd. and contributors.
