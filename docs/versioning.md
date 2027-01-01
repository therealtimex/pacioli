# Versions

Pacioli has two version numbers in `package.json`:

| Field | Value | What it is |
|---|---|---|
| `pacioliVersion` | `0.4.100` | Pacioli's release. It is the version in the changelog, the git tag, `GET /api/health` (`version`) and `rtx-manifest.json`. |
| `version` | `0.37.0` | The internal version, inherited from Frappe Books v0.37.0. It decides which patches a company file runs. **Don't change it** for a release. |

`GET /health` shows both, with the version stored in the open file: `pacioliVersion`, `appVersion` (internal) and `dbVersion` (stored).

## Why the internal version stays at 0.37.0

Every company file stores the version that last opened it (`SystemSettings.version`). On open, `backend/database/manager.ts` runs a patch only if it has not run on this file yet **and** the stored version is at or below the patch's version. The server then writes `package.json`'s `version` into the file.

Every Frappe Books 0.37.0 file and every Pacioli file made so far stores `0.37.0`. If `version` became `0.1.0`:

- opening a file would write `0.1.0` into it, a downgrade that Frappe Books 0.37.0 would read as an old file;
- a new patch versioned below `0.37.0` (say `0.2.0`) would never run on a file still stored at `0.37.0`, because `0.37.0 ≤ 0.2.0` is false.

So the release number lives in `pacioliVersion`, and the internal version stays where the files are.

## Adding a patch

Give a new patch in `backend/patches/index.ts` the current internal version (`0.37.0`), as `repairReturnPostings` does. Every file stored at `0.37.0` then runs it once. `server/tests/testReleaseVersion.spec.ts` checks this for every patch that didn't come with Frappe Books.

Telemetry and error reporting, which send `version`, are off in the server (`server/core.ts`, `ServerAuthDemux`).

## Making a release

1. Set `pacioliVersion` in `package.json` and `version` in `rtx-manifest.json` to the new number (the test checks that they match).
2. Gather the entries waiting in `changelog.d/` into the new section: `node scripts/changelog-release.mjs <pacioliVersion> <YYYY-MM-DD>`, then add the release's summary under its heading. (Changes add their entry as a file in `changelog.d/`, never under `## Unreleased`; see `changelog.d/README.md`.)
3. Tag `v<pacioliVersion>` once lead has approval to publish.
