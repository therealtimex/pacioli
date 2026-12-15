# Changelog entries waiting for a release

Each change adds one file here, `changelog.d/<slug>.md`, instead of a line under `## Unreleased` in `CHANGELOG.md`, so two changes never edit the same lines. Pick a slug no other file has (`ls changelog.d` first), such as `vietnam-cit-interest-cap.md`.

A file holds one heading, `### Added`, `### Changed` or `### Fixed`, and one bullet in an owner's words. Indent the bullet's own nested lines by two spaces; leave no blank line inside it:

```markdown
### Fixed

- **Vietnam: the CIT preview reads the interest cap's base from B02** (Refs #111). What the owner sees now, and why.
```

At a release, lead runs `node scripts/changelog-release.mjs <version> <YYYY-MM-DD>`. It writes the `## v<version> (preview), <date>` section above the newest released one, with the entries under Added, Changed and Fixed (newest change first), and removes their files. Entries that reach master after the gather, before the release is pushed, go in with `node scripts/changelog-release.mjs --append <version>`, at the top of their kind in that section; a tagged version is refused. Released sections are never edited. `node scripts/changelog-release.mjs --check` checks every file's form; `tests/testChangelogRelease.spec.ts` runs it in the suite.
