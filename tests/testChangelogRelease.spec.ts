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

/* --append (task tl1, Refs #166) */

/** CHANGELOG with an untagged v0.2.0 gathered above v0.1.1: Fixed and Known limits only. */
const GATHERED = CHANGELOG.replace(
  '## v0.1.1 (preview), 2026-01-08',
  [
    '## v0.2.0 (preview), 2026-02-01',
    '',
    'Summary of 0.2.0.',
    '',
    '### Fixed',
    '- **Gathered fix.**',
    '',
    '### Known limits',
    '- A limit.',
    '',
    '## v0.1.1 (preview), 2026-01-08',
  ].join('\n')
);

/** A git rig with GATHERED, these entries, and these tags on a first commit. */
function appendRig(entries: Record<string, string>, tags: string[] = []) {
  const root = rig({}, true);
  fs.writeFileSync(path.join(root, 'CHANGELOG.md'), GATHERED);
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: 'c',
    GIT_AUTHOR_EMAIL: 'c@example.com',
    GIT_COMMITTER_NAME: 'c',
    GIT_COMMITTER_EMAIL: 'c@example.com',
  };
  execFileSync('git', ['add', '-A'], { cwd: root, env });
  execFileSync('git', ['commit', '-q', '-m', 'release'], { cwd: root, env });
  for (const tag of tags) execFileSync('git', ['tag', tag], { cwd: root, env });
  for (const [name, text] of Object.entries(entries)) {
    fs.writeFileSync(path.join(root, 'changelog.d', name), text);
  }
  return root;
}

test('changelog-release --append: into an untagged section, each at the top of its kind', (t) => {
  const root = appendRig({
    'a-add.md': '### Added\n- **Late feature.** Words:\n  - nested.\n',
    'b-fix.md': '### Fixed\n- **Late fix** (Refs #9).\n',
    'c-change.md': '### Changed\n- **Late change.**\n',
    'd-fix.md': '### Fixed\n- **Another late fix.**\n',
  });
  const out = release(root, '--append', 'v0.2.0');
  t.equal(out.status, 0, out.stderr || 'exit 0');
  t.ok(
    /v0\.2\.0: 4 entries appended \(Added 1, Changed 1, Fixed 2\)/.test(
      out.stdout
    ),
    out.stdout.split('\n')[0]
  );
  const text = read(root, 'CHANGELOG.md');
  t.equal(
    text,
    GATHERED.replace(
      ['### Fixed', '- **Gathered fix.**', ''].join('\n'),
      [
        '### Added',
        '- **Late feature.** Words:',
        '  - nested.',
        '',
        '### Changed',
        '- **Late change.**',
        '',
        '### Fixed',
        '- **Late fix** (Refs #9).',
        '- **Another late fix.**',
        '- **Gathered fix.**',
        '',
      ].join('\n')
    ),
    'the whole file: missing kinds made above Fixed, late fixes above the gathered one (both uncommitted: by name, as the gather)'
  );
  const heads = text
    .slice(text.indexOf('## v0.2.0'), text.indexOf('## v0.1.1'))
    .split('\n')
    .filter((l) => l.startsWith('### '));
  t.deepEqual(
    heads,
    ['### Added', '### Changed', '### Fixed', '### Known limits'],
    'subsection order kept: Added, Changed, Fixed, then Known limits'
  );
  t.ok(text.includes('Summary of 0.2.0.\n\n### Added'), 'summary kept on top');
  t.equal(
    from(text, '## v0.1.1 '),
    from(CHANGELOG, '## v0.1.1 '),
    'the older sections byte for byte'
  );
  t.deepEqual(
    fs.readdirSync(path.join(root, 'changelog.d')),
    ['README.md'],
    'entries removed, README kept'
  );
  t.end();
});

test('changelog-release --append: newest change first, by the commit that added the file (task w1215b, tl1 FU 5)', (t) => {
  const root = appendRig({});
  const commit = (file: string, title: string, when: string) => {
    fs.writeFileSync(
      path.join(root, 'changelog.d', file),
      `### Fixed\n- **${title}**\n`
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
  commit('a-older.md', 'Older late fix.', '2026-02-02T10:00:00Z');
  commit('z-newer.md', 'Newer late fix.', '2026-02-03T10:00:00Z');
  fs.writeFileSync(
    path.join(root, 'changelog.d', 'm-uncommitted.md'),
    '### Fixed\n- **Not committed late fix.**\n'
  );
  t.equal(release(root, '--append', '0.2.0').status, 0, 'exit 0');
  const section = read(root, 'CHANGELOG.md').split('## v0.1.1')[0];
  t.deepEqual(
    section.split('\n').filter((l) => l.startsWith('- **')),
    [
      '- **Not committed late fix.**',
      '- **Newer late fix.**',
      '- **Older late fix.**',
      '- **Gathered fix.**',
    ],
    'at the top of Fixed: not yet committed first, then by commit date, newest first (not by name); the gathered entry after them'
  );
  t.end();
});

test('changelog-release --append: a missing kind goes above Known limits, or at the end', (t) => {
  const root = appendRig({ 'z.md': '### Fixed\n- **Z.**\n' });
  // A section holding Added only, then Known limits.
  const onlyAdded = GATHERED.replace(
    '### Fixed\n- **Gathered fix.**',
    '### Added\n- **A.**'
  );
  fs.writeFileSync(path.join(root, 'CHANGELOG.md'), onlyAdded);
  t.equal(release(root, '--append', '0.2.0').status, 0, 'exit 0');
  t.equal(
    read(root, 'CHANGELOG.md'),
    onlyAdded.replace(
      '### Known limits',
      '### Fixed\n- **Z.**\n\n### Known limits'
    ),
    'Fixed made between Added and Known limits'
  );
  const last = appendRig({ 'y.md': '### Changed\n- **Y.**\n' });
  const bare =
    '# Changelog\n\n## v0.3.0 (preview), 2026-03-01\n\n### Added\n- **A.**\n';
  fs.writeFileSync(path.join(last, 'CHANGELOG.md'), bare);
  t.equal(
    release(last, '--append', '0.3.0').status,
    0,
    'exit 0, the last section'
  );
  t.equal(
    read(last, 'CHANGELOG.md'),
    bare + '\n### Changed\n- **Y.**\n',
    'Changed made at the end of the file'
  );
  t.end();
});

test('changelog-release --append: refused for a tagged section, nothing written', (t) => {
  for (const tag of ['v0.2.0', '0.2.0']) {
    const root = appendRig({ 'x.md': '### Fixed\n- **X.**\n' }, [tag]);
    const out = release(root, '--append', '0.2.0');
    t.deepEqual(
      [out.status, /v0\.2\.0 is tagged/.test(out.stderr)],
      [1, true],
      `tag ${tag}: refused (${out.stderr.trim()})`
    );
    t.equal(
      read(root, 'CHANGELOG.md'),
      GATHERED,
      `tag ${tag}: CHANGELOG.md untouched`
    );
    t.ok(
      fs.existsSync(path.join(root, 'changelog.d', 'x.md')),
      `tag ${tag}: the entry kept`
    );
  }
  const other = appendRig({ 'x.md': '### Fixed\n- **X.**\n' }, [
    'v0.1.1',
    'v0.2.0-rc',
  ]);
  t.equal(
    release(other, '--append', '0.2.0').status,
    0,
    'other tags (v0.1.1, v0.2.0-rc) do not refuse v0.2.0'
  );
  const noGit = rig({ 'x.md': '### Fixed\n- **X.**\n' });
  fs.writeFileSync(path.join(noGit, 'CHANGELOG.md'), GATHERED);
  const out = release(noGit, '--append', '0.2.0');
  t.deepEqual(
    [out.status, /can't read git's tags/.test(out.stderr)],
    [1, true],
    'no git repository: refused, the tag state unknown'
  );
  t.equal(read(noGit, 'CHANGELOG.md'), GATHERED, 'and nothing written');
  t.end();
});

test('changelog-release --append: duplicates refused, nothing written', (t) => {
  const root = appendRig({
    'again.md': '### Fixed\n- **Gathered fix.**\n',
    'one.md': '### Added\n- **Twice.** One.\n',
    'two.md': '### Changed\n- **Twice.** One.\n',
    'fine.md': '### Added\n- **Fine.**\n',
  });
  const out = release(root, '--append', '0.2.0');
  t.equal(out.status, 1, 'exit 1');
  t.ok(
    /again\.md: already in v0\.2\.0's section/.test(out.stderr),
    'already in the section: named'
  );
  t.ok(
    /two\.md: the same entry as changelog\.d\/one\.md/.test(out.stderr),
    'given twice: named'
  );
  t.notOk(/fine\.md/.test(out.stderr), 'the fine one not named');
  t.equal(read(root, 'CHANGELOG.md'), GATHERED, 'CHANGELOG.md untouched');
  t.equal(
    fs.readdirSync(path.join(root, 'changelog.d')).length,
    5,
    'every file kept'
  );
  t.end();
});

test('changelog-release --append: refused with nothing written (no section, no entries, not in form, usage)', (t) => {
  const root = appendRig({ 'x.md': '### Fixed\n- **X.**\n' });
  const none = release(root, '--append', '0.3.0');
  t.deepEqual(
    [none.status, /no v0\.3\.0 section to append to/.test(none.stderr)],
    [1, true],
    'no such section'
  );
  for (const args of [
    ['--append'],
    ['--append', '0.2'],
    ['--append', '0.2.0', '2026-02-01'],
  ]) {
    const out = release(root, ...args);
    t.deepEqual(
      [out.status, /^usage:/.test(out.stderr)],
      [2, true],
      `usage for ${JSON.stringify(args)}`
    );
  }
  t.equal(read(root, 'CHANGELOG.md'), GATHERED, 'CHANGELOG.md untouched');
  t.ok(fs.existsSync(path.join(root, 'changelog.d', 'x.md')), 'the entry kept');
  const empty = appendRig({});
  const no = release(empty, '--append', '0.2.0');
  t.deepEqual(
    [no.status, /no entries in changelog\.d/.test(no.stderr)],
    [1, true],
    'no entries'
  );
  const bad = appendRig({
    'bad.md': '### Removed\n- **Gone.**\n',
    'ok.md': '### Fixed\n- **Ok.**\n',
  });
  const out = release(bad, '--append', '0.2.0');
  t.deepEqual(
    [out.status, /bad\.md: "### Removed" isn't Added/.test(out.stderr)],
    [1, true],
    'a file not in form: named'
  );
  t.equal(read(bad, 'CHANGELOG.md'), GATHERED, 'and nothing written');
  t.end();
});

test('changelog-release: cleanup', (t) => {
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
