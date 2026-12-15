#!/usr/bin/env node
/*
 * Pacioli (task ci1): gathers changelog.d/ into CHANGELOG.md at a release.
 *
 * Every change adds its own changelog.d/<slug>.md, so merges never meet on
 * CHANGELOG.md's `## Unreleased` lines. Each file holds one heading,
 * `### Added`, `### Changed` or `### Fixed`, then one bullet (`- …`; its
 * own nested lines indented). changelog.d/README.md says so, and is never
 * gathered.
 *
 *   node scripts/changelog-release.mjs <version> <YYYY-MM-DD>
 *     Lead, at a release: writes `## v<version> (preview), <date>` with
 *     Added, Changed and Fixed (newest change first, by the commit that
 *     added each file) just above the newest released section, so every
 *     released section stays byte for byte as tagged (push-gated.sh and
 *     testReleaseVersion check that), and removes the gathered files.
 *     Then: add the release's summary paragraph under the heading, and
 *     `git add -A CHANGELOG.md changelog.d`.
 *   node scripts/changelog-release.mjs --append <version>
 *     Task tl1 (#166): entries that reach master after the gather, before
 *     the release is pushed, go into the v<version> section already there:
 *     each at the top of its Added, Changed or Fixed (a missing one made in
 *     that order, above Known limits), and their files removed. Refused,
 *     nothing written: a tagged version (v<version> or <version>, or git
 *     can't say), no such section, an entry already in it or given twice.
 *   node scripts/changelog-release.mjs --check
 *     Checks every file's form and writes nothing (tests/testChangelogRelease).
 *
 * Any file that isn't in that form is named and nothing is written.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KINDS = ['Added', 'Changed', 'Fixed'];
const DIR = 'changelog.d';
const README = 'README.md';

/** One file's kind and bullet, or a reason it isn't in form. */
export function parseEntry(text) {
  const lines = text.replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n');
  while (lines.length && lines[0].trim() === '') lines.shift();
  const head = /^### (.+)$/.exec(lines[0] ?? '');
  if (!head)
    return {
      error: 'its first line must be "### Added", "### Changed" or "### Fixed"',
    };
  if (!KINDS.includes(head[1])) {
    return { error: `"### ${head[1]}" isn't Added, Changed or Fixed` };
  }
  const body = lines.slice(1);
  while (body.length && body[0].trim() === '') body.shift();
  if (!body.length || !body[0].startsWith('- ')) {
    return { error: 'its bullet must follow the heading, starting "- "' };
  }
  const tops = body.filter((l) => /^\S/.test(l));
  if (tops.length !== 1) {
    return {
      error: `it holds ${tops.length} top-level lines; one bullet only (indent its nested lines)`,
    };
  }
  if (body.some((l) => l.trim() === '')) {
    return { error: 'a blank line inside the bullet; keep it one block' };
  }
  return { kind: head[1], bullet: body.join('\n') };
}

/** The entry files' names, sorted, README.md left out. */
export function entryFiles(root) {
  const dir = path.join(root, DIR);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f !== README)
    .sort();
}

/** When git first saw each file (seconds), or Infinity: not committed yet, or no git. */
function addedAt(root, file) {
  try {
    const out = execFileSync(
      'git',
      [
        'log',
        '--diff-filter=A',
        '--format=%ct',
        '-1',
        '--',
        path.join(DIR, file),
      ],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
    return out ? Number(out) : Infinity;
  } catch {
    return Infinity;
  }
}

/** Reads and checks every entry: { entries, errors }. */
export function readEntries(root) {
  const entries = [];
  const errors = [];
  for (const file of entryFiles(root)) {
    const parsed = parseEntry(
      fs.readFileSync(path.join(root, DIR, file), 'utf8')
    );
    if (parsed.error) errors.push(`${DIR}/${file}: ${parsed.error}`);
    else entries.push({ file, ...parsed });
  }
  return { entries, errors };
}

/** CHANGELOG.md's text with the new section, newest change first in each kind. */
export function withRelease(
  changelog,
  version,
  date,
  entries,
  when = () => Infinity
) {
  const heading = `## v${version} (preview), ${date}`;
  const lines = changelog.split('\n');
  if (
    lines.some((l) => l === `## v${version}` || l.startsWith(`## v${version} `))
  ) {
    throw new Error(`CHANGELOG.md already has a v${version} section`);
  }
  const at = lines.findIndex((l) => /^## v\d/.test(l));
  if (at === -1)
    throw new Error('CHANGELOG.md has no released section to go above');
  const order = entries
    .map((e) => ({ ...e, t: when(e.file) }))
    .sort((a, b) => (a.t === b.t ? a.file.localeCompare(b.file) : b.t - a.t));
  const section = [heading, ''];
  for (const kind of KINDS) {
    const these = order.filter((e) => e.kind === kind);
    if (!these.length) continue;
    section.push(`### ${kind}`, ...these.map((e) => e.bullet), '');
  }
  return [...lines.slice(0, at), ...section, ...lines.slice(at)].join('\n');
}

const isSection = (l, version) =>
  l === `## v${version}` || l.startsWith(`## v${version} `);

/**
 * Task tl1 (#166): CHANGELOG.md's text with the entries added to the
 * existing v<version> section, each at the top of its own kind (they are
 * the section's newest changes), newest first among themselves. A missing
 * kind is made in Added, Changed, Fixed order, above the next kind or any
 * other `###` subsection (Known limits), else at the section's end.
 * Everything else stays byte for byte. Throws on no such section, or on a
 * duplicate: a bullet whose first line is already in the section, or two
 * entries with the same first line.
 */
export function withAppend(changelog, version, entries, when = () => Infinity) {
  const lines = changelog.split('\n');
  const start = lines.findIndex((l) => isSection(l, version));
  if (start === -1) {
    throw new Error(
      `CHANGELOG.md has no v${version} section to append to; gather it first`
    );
  }
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end === -1) end = lines.length;
  const present = new Set(lines.slice(start + 1, end));
  const seen = new Map();
  const dups = [];
  for (const e of entries) {
    const first = e.bullet.split('\n')[0];
    if (present.has(first))
      dups.push(`${DIR}/${e.file}: already in v${version}'s section`);
    else if (seen.has(first))
      dups.push(
        `${DIR}/${e.file}: the same entry as ${DIR}/${seen.get(first)}`
      );
    else seen.set(first, e.file);
  }
  if (dups.length) {
    throw new Error(`duplicates, nothing written:\n  ${dups.join('\n  ')}`);
  }
  const order = entries
    .map((e) => ({ ...e, t: when(e.file) }))
    .sort((a, b) => (a.t === b.t ? a.file.localeCompare(b.file) : b.t - a.t));
  const out = lines.slice(0, start + 1);
  const body = lines.slice(start + 1, end);
  // Each kind's insertion, worked out on the section as it was.
  const heads = body.map((l, i) => ({ l, i })).filter((x) => /^### /.test(x.l));
  const inserts = new Map(); // body index -> lines to put before it
  const put = (i, more) => inserts.set(i, [...(inserts.get(i) ?? []), ...more]);
  KINDS.forEach((kind, k) => {
    const these = order.filter((e) => e.kind === kind).map((e) => e.bullet);
    if (!these.length) return;
    const own = heads.find((h) => h.l === `### ${kind}`);
    if (own) return put(own.i + 1, these);
    const later = heads.find(
      (h) =>
        KINDS.slice(k + 1).some((x) => h.l === `### ${x}`) ||
        !KINDS.some((x) => h.l === `### ${x}`)
    );
    if (later) return put(later.i, [`### ${kind}`, ...these, '']);
    const before = body.length && body[body.length - 1] !== '' ? [''] : [];
    put(body.length, [...before, `### ${kind}`, ...these, '']);
  });
  for (let i = 0; i <= body.length; i++) {
    if (inserts.has(i)) out.push(...inserts.get(i));
    if (i < body.length) out.push(body[i]);
  }
  return [...out, ...lines.slice(end)].join('\n');
}

/** Whether git knows a tag v<version> or <version>; null when git can't say. */
function taggedAs(root, version) {
  try {
    const out = execFileSync('git', ['tag', '-l', `v${version}`, version], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return out ? out.split('\n')[0] : '';
  } catch {
    return null;
  }
}

const USAGE =
  'usage: node scripts/changelog-release.mjs <version, e.g. 0.4.18> <date, YYYY-MM-DD>\n' +
  '       node scripts/changelog-release.mjs --append <version, e.g. 0.4.18>\n' +
  '       node scripts/changelog-release.mjs --check\n';

/** --append <version>: into the untagged section; refused for a tagged one. */
function append(root, args, entries) {
  const version = String(args[0] ?? '').replace(/^v/, '');
  if (args.length !== 1 || !/^\d+\.\d+\.\d+$/.test(version)) {
    process.stderr.write(USAGE);
    return 2;
  }
  if (!entries.length) {
    process.stderr.write(
      `changelog-release: no entries in ${DIR}/, nothing written\n`
    );
    return 1;
  }
  const tag = taggedAs(root, version);
  if (tag === null) {
    process.stderr.write(
      `changelog-release: can't read git's tags here, so v${version} may be released; nothing written\n`
    );
    return 1;
  }
  if (tag) {
    process.stderr.write(
      `changelog-release: v${version} is tagged (${tag}); a released section stays as tagged, nothing written\n`
    );
    return 1;
  }
  const file = path.join(root, 'CHANGELOG.md');
  let next;
  try {
    next = withAppend(fs.readFileSync(file, 'utf8'), version, entries, (f) =>
      addedAt(root, f)
    );
  } catch (e) {
    process.stderr.write(
      `changelog-release: ${e.message}${
        /nothing written/.test(e.message) ? '' : ', nothing written'
      }\n`
    );
    return 1;
  }
  fs.writeFileSync(file, next);
  for (const e of entries) fs.unlinkSync(path.join(root, DIR, e.file));
  const kinds = KINDS.map((k) => [
    k,
    entries.filter((e) => e.kind === k).length,
  ])
    .filter(([, n]) => n)
    .map(([k, n]) => `${k} ${n}`)
    .join(', ');
  process.stdout.write(
    `changelog-release: v${version}: ${entries.length} entries appended (${kinds}), their files removed.\n` +
      'Then: git add -A CHANGELOG.md changelog.d\n'
  );
  return 0;
}

function main(argv) {
  const root = process.cwd();
  const { entries, errors } = readEntries(root);
  if (errors.length) {
    process.stderr.write(
      `changelog-release: not in form, nothing written:\n  ${errors.join(
        '\n  '
      )}\n`
    );
    return 1;
  }
  if (argv[0] === '--check') {
    process.stdout.write(
      `changelog-release: ${entries.length} entries in form\n`
    );
    return 0;
  }
  if (argv[0] === '--append') return append(root, argv.slice(1), entries);
  const [given, date] = argv;
  const version = String(given ?? '').replace(/^v/, '');
  if (
    !/^\d+\.\d+\.\d+$/.test(version) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')
  ) {
    process.stderr.write(USAGE);
    return 2;
  }
  if (!entries.length) {
    process.stderr.write(
      `changelog-release: no entries in ${DIR}/, nothing written\n`
    );
    return 1;
  }
  const file = path.join(root, 'CHANGELOG.md');
  let next;
  try {
    next = withRelease(
      fs.readFileSync(file, 'utf8'),
      version,
      date,
      entries,
      (f) => addedAt(root, f)
    );
  } catch (e) {
    process.stderr.write(`changelog-release: ${e.message}, nothing written\n`);
    return 1;
  }
  fs.writeFileSync(file, next);
  for (const e of entries) fs.unlinkSync(path.join(root, DIR, e.file));
  process.stdout.write(
    `changelog-release: v${version} (preview), ${date}: ${entries.length} entries gathered, their files removed.\n` +
      'Add the summary paragraph under the heading, then: git add -A CHANGELOG.md changelog.d\n'
  );
  return 0;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exit(main(process.argv.slice(2)));
}
