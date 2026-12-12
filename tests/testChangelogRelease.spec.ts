/**
 * Pacioli (task ci1): changelog entries are one file per change in
 * changelog.d/, and scripts/changelog-release.mjs gathers them at a
 * release, so two changes never edit the same CHANGELOG lines.
 *
 * - This repository: every changelog.d file is in form, and CHANGELOG.md's
 *   `## Unreleased` holds no entry (a line there is what merges met on).
 * - A release: the new section goes just above the newest released one,
 *   Added, Changed, Fixed, newest change first (by the commit that added
 *   the file); every older section byte for byte as it was; the gathered
 *   files removed, README.md kept.
 * - Refused, nothing written: a file not in form (named), a version
 *   already released, no entries, a malformed version or date.
 */
import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';

const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'changelog-release.mjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-changelog-'));

const CHANGELOG = [
  '# Changelog',
  '',
  'Intro.',
  '',
  '## Unreleased',
  '',
  'New entries wait in changelog.d/.',
  '',
  '## v0.1.1 (preview), 2026-01-08',
  '',
  'Summary of 0.1.1.',
  '',
  '### Fixed',
  '- **Old fix.**',
  '',
  '## v0.1.0 (preview), 2026-01-01',
  '',
  '### Added',
  '- **First.**',
  '',
].join('\n');

let n = 0;
/** A fresh folder (a git repository when `withGit`) with CHANGELOG.md and these entries. */
function rig(entries: Record<string, string>, withGit = false) {
  const root = path.join(dir, `rig-${++n}`);
  fs.mkdirSync(path.join(root, 'changelog.d'), { recursive: true });
  fs.writeFileSync(path.join(root, 'CHANGELOG.md'), CHANGELOG);
  fs.writeFileSync(
    path.join(root, 'changelog.d', 'README.md'),
    '# How\n\nNot an entry.\n'
  );
  if (withGit) execFileSync('git', ['init', '-q'], { cwd: root });
  for (const [name, text] of Object.entries(entries)) {
    fs.writeFileSync(path.join(root, 'changelog.d', name), text);
  }
  return root;
}

function release(cwd: string, ...args: string[]) {
  const out = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 60000,
  });
  return { status: out.status, stdout: out.stdout, stderr: out.stderr };
}

const read = (root: string, f: string) =>
  fs.readFileSync(path.join(root, f), 'utf8');
const from = (text: string, heading: string) =>
  text.slice(text.indexOf(heading));

test("changelog.d: this repository's entries are in form", (t) => {
  const out = release(ROOT, '--check');
  t.deepEqual([out.status, out.stderr], [0, ''], out.stdout.trim());
  t.end();
});

test('CHANGELOG.md: no entry under ## Unreleased (they go in changelog.d)', (t) => {
  const text = read(ROOT, 'CHANGELOG.md').split('\n');
  const a = text.indexOf('## Unreleased');
  const b = text.findIndex((l, i) => i > a && /^## v\d/.test(l));
  t.ok(
    a !== -1 && b > a,
    'the Unreleased heading, above the released sections'
  );
  const entries = text
    .slice(a + 1, b)
    .filter((l) => /^(- |### |\s+- )/.test(l));
  t.deepEqual(entries, [], 'no bullet or kind heading under it');
  t.end();
});

test('changelog-release: gathers the entries above the newest release', (t) => {
  const root = rig({
    'b-fix.md': '### Fixed\n- **A fix** (Refs #9). Words.\n',
    'a-add.md':
      '### Added\n- **A feature.** Words:\n  - a nested line;\n  - another.\n',
    'c-change.md': '\n### Changed\n- **A change.**\n\n',
    'd-add.md': '### Added\n- **Another feature.**\n',
  });
  const out = release(root, '0.2.0', '2026-02-01');
  t.equal(out.status, 0, out.stderr || 'exit 0');
  t.ok(/4 entries gathered/.test(out.stdout), out.stdout.split('\n')[0]);
  const text = read(root, 'CHANGELOG.md');
  t.equal(
    text,
    CHANGELOG.replace(
      '## v0.1.1 (preview), 2026-01-08',
      [
        '## v0.2.0 (preview), 2026-02-01',
        '',
        '### Added',
        '- **A feature.** Words:',
        '  - a nested line;',
        '  - another.',
        '- **Another feature.**',
        '',
        '### Changed',
        '- **A change.**',
        '',
        '### Fixed',
        '- **A fix** (Refs #9). Words.',
        '',
        '## v0.1.1 (preview), 2026-01-08',
      ].join('\n')
    ),
    'the whole file: new section in place, kinds in order, nested lines kept'
  );
  t.equal(
    from(text, '## v0.1.1 '),
    from(CHANGELOG, '## v0.1.1 '),
    'the released sections byte for byte'
  );
  t.deepEqual(
    fs.readdirSync(path.join(root, 'changelog.d')),
    ['README.md'],
    'entries removed, README kept'
  );
  t.end();
});

test('changelog-release: newest change first, by the commit that added the file', (t) => {
  const root = rig({}, true);
  const commit = (file: string, title: string, when: string) => {
    fs.writeFileSync(
      path.join(root, 'changelog.d', file),
      `### Added\n- **${title}**\n`
    );
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: 'c',
      GIT_AUTHOR_EMAIL: 'c@example.com',
      GIT_COMMITTER_NAME: 'c',
      GIT_COMMITTER_EMAIL: 'c@example.com',
      GIT_AUTHOR_DATE: when,
      GIT_COMMITTER_DATE: when,
    };
    execFileSync('git', ['add', '-A'], { cwd: root, env });
    execFileSync('git', ['commit', '-q', '-m', file], { cwd: root, env });
  };
  commit('a-older.md', 'Older', '2026-01-10T10:00:00Z');
  commit('z-newer.md', 'Newer', '2026-01-11T10:00:00Z');
  fs.writeFileSync(
    path.join(root, 'changelog.d', 'm-uncommitted.md'),
    '### Added\n- **Not committed**\n'
  );
  t.equal(release(root, '0.2.0', '2026-02-01').status, 0, 'exit 0');
  const added = read(root, 'CHANGELOG.md')
    .split('\n')
    .filter((l) => l.startsWith('- **') && !/Old fix|First/.test(l));
  t.deepEqual(
    added,
    ['- **Not committed**', '- **Newer**', '- **Older**'],
    'not yet committed first, then by commit date, newest first (not by name)'
  );
  t.end();
});

test('changelog-release: a file not in form is named, and nothing is written', (t) => {
  const bad: Record<string, RegExp> = {
    'removed.md': /removed\.md: "### Removed" isn't Added, Changed or Fixed/,
    'no-heading.md': /no-heading\.md: its first line must be/,
    'two.md': /two\.md: it holds 2 top-level lines; one bullet only/,
    'no-bullet.md': /no-bullet\.md: its bullet must follow the heading/,
    'blank.md': /blank\.md: a blank line inside the bullet/,
  };
  const root = rig({
    'good.md': '### Fixed\n- **Fine.**\n',
    'removed.md': '### Removed\n- **Gone.**\n',
    'no-heading.md': '- **No heading.**\n',
    'two.md': '### Added\n- **One.**\n- **Two.**\n',
    'no-bullet.md': '### Added\nJust words.\n',
    'blank.md': '### Added\n- **One.**\n\n  - nested after a blank\n',
  });
  for (const args of [['--check'], ['0.2.0', '2026-02-01']]) {
    const out = release(root, ...args);
    t.equal(out.status, 1, `${args.join(' ')}: exit 1`);
    for (const [file, re] of Object.entries(bad))
      t.ok(re.test(out.stderr), `${args[0]}: ${file} named`);
    t.notOk(/good\.md/.test(out.stderr), 'the good file not named');
  }
  t.equal(read(root, 'CHANGELOG.md'), CHANGELOG, 'CHANGELOG.md untouched');
  t.equal(
    fs.readdirSync(path.join(root, 'changelog.d')).length,
    7,
    'every file still there'
  );
  t.end();
});

test('changelog-release: refused with nothing written', (t) => {
  const root = rig({ 'x.md': '### Fixed\n- **X.**\n' });
  const again = release(root, 'v0.1.1', '2026-02-01');
  t.deepEqual(
    [again.status, /already has a v0\.1\.1 section/.test(again.stderr)],
    [1, true],
    'a released version (given with its v)'
  );
  for (const args of [
    ['0.2', '2026-02-01'],
    ['0.2.0', '1 Feb 2026'],
    ['0.2.0'],
    [],
  ]) {
    const out = release(root, ...args);
    t.deepEqual(
      [out.status, /^usage:/.test(out.stderr)],
      [2, true],
      `usage for ${JSON.stringify(args)}`
    );
  }
  t.equal(read(root, 'CHANGELOG.md'), CHANGELOG, 'CHANGELOG.md untouched');
  t.ok(fs.existsSync(path.join(root, 'changelog.d', 'x.md')), 'the entry kept');
  const empty = rig({});
  const none = release(empty, '0.2.0', '2026-02-01');
  t.deepEqual(
    [none.status, /no entries in changelog\.d/.test(none.stderr)],
    [1, true],
    'no entries'
  );
  t.equal(read(empty, 'CHANGELOG.md'), CHANGELOG, 'and nothing written');
  t.end();
});

test('changelog-release: cleanup', (t) => {
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
