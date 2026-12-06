#!/usr/bin/env node
/**
 * #77 G1b (lead ui r98): what may be published of the design gallery.
 *
 *   node ui/gallery/check.cjs <dir>   → exit 0, or 1 with one line per problem
 *
 * The Pages workflow runs it on the built folder before uploading it, and
 * testGallery runs the same functions on a fresh build, so the suite and
 * the site check one list:
 * - no fetch or other network call, no /api/ address, no Authorization
 *   header, no token-shaped string, no absolute local path, in any HTML,
 *   JS or CSS file;
 * - no host but the two the gallery may name (lead r117): GitHub (the
 *   repository's links) and www.w3.org (SVG's namespace); no local
 *   address (localhost, a loopback or any-address IP, a .local name);
 * - index.html refers to its files relatively only (the site is served
 *   under /pacioli/), and its icon is inline (no /favicon.ico request);
 * - the script and styles are under assets/.
 *
 * CommonJS, so plain Node and the specs (ts-node) both load it.
 */
'use strict';
const fs = require('fs');
const path = require('path');

/** What may not be in a published file, as "file: what". */
function publishProblems(name, text) {
  const out = [];
  const add = (what) => out.push(`${name}: ${what}`);
  if (/\bfetch\s*\(/.test(text)) add('a fetch');
  if (/XMLHttpRequest|sendBeacon|new WebSocket|EventSource/.test(text))
    add('a network call');
  if (/["'`]\/api\//.test(text)) add('an /api/ address');
  if (/Bearer\s/.test(text)) add('an Authorization header');
  // Pacioli's tokens: 64 hex digits (32 random bytes), some with a prefix.
  if (/[0-9a-f]{32,}/i.test(text)) add('a token-shaped string');
  if (/\/Users\/|\/home\/|\/private\/|\/tmp\/|[A-Za-z]:\\\\/.test(text))
    add('a local path');
  for (const host of hostsIn(text))
    if (!HOSTS.includes(host)) add(`another host (${host})`);
  if (
    /\blocalhost\b|\b127\.\d+\.\d+\.\d+\b|\b0\.0\.0\.0\b|\[::1?\]|\b[a-z0-9-]+\.local\b/i.test(
      text
    )
  )
    add('a local address');
  return out;
}

/** The hosts a published file may name (lead r117). */
const HOSTS = ['github.com', 'www.w3.org'];

/** Every host named in an address (scheme://host), lowercased, once. */
function hostsIn(text) {
  return [
    ...new Set(
      [...text.matchAll(/\b[a-z][a-z0-9+.-]*:\/\/([^/\s"'`()<>?#\\:]+)/gi)].map(
        (m) => m[1].toLowerCase()
      )
    ),
  ];
}

/** index.html's src/href values that name files (data: ones aside). */
function fileRefs(html) {
  return [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((r) => !r.startsWith('data:'));
}

function filesIn(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? filesIn(p) : [p];
  });
}

/** Every problem with a built gallery folder; [] when it may be published. */
function checkBuild(dir) {
  const problems = [];
  const files = filesIn(dir).map((f) => path.relative(dir, f));
  if (!files.includes('index.html')) return ['index.html: missing'];
  if (
    !files.some((f) => /^assets\/.*\.js$/.test(f)) ||
    !files.some((f) => /^assets\/.*\.css$/.test(f))
  )
    problems.push('assets/: the script or the styles missing');
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const refs = fileRefs(html);
  if (refs.length < 2)
    problems.push('index.html: fewer than two file references');
  for (const r of refs)
    if (!r.startsWith('./'))
      problems.push(
        `index.html: ${r} is not relative (served under /pacioli/)`
      );
  if (!/<link[^>]*rel="icon"[^>]*href="data:image\/svg\+xml,/.test(html))
    problems.push(
      'index.html: the icon is not inline (a /favicon.ico request)'
    );
  for (const f of files)
    if (/\.(html|js|css)$/.test(f))
      problems.push(
        ...publishProblems(f, fs.readFileSync(path.join(dir, f), 'utf8'))
      );
  return problems;
}

module.exports = { publishProblems, fileRefs, checkBuild, hostsIn, HOSTS };

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir || !fs.existsSync(path.join(dir, '.'))) {
    console.error('usage: node ui/gallery/check.cjs <built gallery folder>');
    process.exit(2);
  }
  const problems = checkBuild(dir);
  for (const p of problems) console.error(p);
  if (problems.length) process.exit(1);
  console.log(`${dir}: may be published`);
}
