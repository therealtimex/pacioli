#!/usr/bin/env node
/**
 * Scripted check for local-app/build.mjs (Spike 06): a build from a checkout
 * whose node_modules is a symlink leaves the linked modules untouched.
 *
 *   node local-app/check-build.mjs [--ref HEAD]
 *        [--node ~/.nvm/versions/node/v24.22.2/bin/node]
 *
 * --node defaults to the RealTimeX host's Node, 24.22.2 (PACIOLI_HOST_NODE,
 * else nvm's). Node 24.22.2 is the only Node Pacioli supports (core r91), so
 * this Node and --node are usually the same: a rebuild in the wrong place
 * could leave the same bytes, so the check compares more than bytes.
 *
 * 1. A detached worktree of --ref in a temporary directory, its node_modules
 *    a symlink to a copy-on-write clone of this checkout's modules, with
 *    better-sqlite3 in the clone rebuilt for the Node running this check.
 * 2. local-app/build.mjs from that worktree, for --node, into a temporary
 *    --out.
 * 3. Passes if every file and folder in the clone's better-sqlite3/build is
 *    as it was (the same names, inode, size, modified and changed times
 *    and, for files, sha256) and still loads on
 *    this Node, and the built app has a node_modules directory of its own
 *    whose better-sqlite3 resolves inside the app and loads on --node.
 * 4. #36: the built app has no @napi-rs/canvas and no pdfjs-dist, and has the
 *    pdf.js files in ui/dist (local-app/buildPrune.js); the server starts from
 *    it on --node (a scratch data folder) and serves the PDF viewer's frame
 *    and both pdf.js files (/pdf-frame/…).
 *
 * Takes a few minutes (npm rebuild twice, the UI build). Local only. The
 * temporary directory is left for inspection (it is printed); the worktree
 * is removed with `git worktree remove`.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const ref = arg('ref', 'HEAD');
const target = path.resolve(
  arg(
    'node',
    process.env.PACIOLI_HOST_NODE ||
      path.join(
        process.env.NVM_DIR || path.join(os.homedir(), '.nvm'),
        'versions/node/v24.22.2/bin/node'
      )
  )
);
const log = (m) => console.error(`[check-build] ${m}`);
const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    ...opts,
  }).trim();
const report = (m) => {
  console.error(`[check-build] FAIL: ${m}`);
  process.exitCode = 1;
};
// Thrown inside the worktree's try, so its finally removes the worktree.
class CheckFailed extends Error {}
const fail = (m) => {
  throw new CheckFailed(m);
};

const targetAbi = run(target, ['-p', 'process.versions.modules']);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-check-build-'));

const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

/** Start the built app on --node; [] if it serves the frame files. */
async function serveFrame(appDir) {
  const port = await freePort();
  const data = path.join(tmp, 'data');
  fs.mkdirSync(data, { recursive: true });
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([k]) => !k.startsWith('PACIOLI_') && !k.startsWith('RTX_')
    )
  );
  const child = spawn(target, ['local-app/start.js', '--port', String(port)], {
    cwd: appDir,
    env: { ...env, PACIOLI_DATA_DIR: data, PACIOLI_NODE: target },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d));
  const base = `http://127.0.0.1:${port}`;
  const problems = [];
  try {
    let up = false;
    for (let i = 0; i < 240 && !up; i++) {
      try {
        up = (await fetch(`${base}/api/health`)).status === 200;
      } catch {}
      if (!up) await new Promise((r) => setTimeout(r, 500));
    }
    if (!up) return [`did not start: ${stderr.slice(-400)}`];
    for (const file of [
      'pdf-frame/pdf-frame.html',
      'pdf-frame/pdfjs/pdf.min.mjs',
      'pdf-frame/pdfjs/pdf.worker.min.mjs',
    ]) {
      const res = await fetch(`${base}/${file}`);
      const body = await res.text();
      if (res.status !== 200 || !body.length)
        problems.push(`/${file}: ${res.status}`);
    }
    return problems;
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => child.once('exit', r));
  }
}
const checkout = path.join(tmp, 'checkout');
// Named node_modules, so packages inside it find each other (bindings).
const modules = path.join(tmp, 'linked', 'node_modules');
const outDir = path.join(tmp, 'out');
const nodeFile = (dir) =>
  path.join(dir, 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node');
const sha256 = (file) =>
  createHash('sha256').update(fs.readFileSync(file)).digest('hex');
/**
 * Every entry under a folder, the folder included: its inode, size,
 * modified and changed times, and a file's sha256. A rebuild for the same
 * Node can leave the bytes, inode, size and mtime as they were:
 * prebuild-install rewrites the .node file in place and sets its mtime back
 * to the archive's (checked on npm 11.19.1, core r91). Only ctime, which no
 * write can set back, shows it; node-gyp would also replace build/.
 */
const snapshot = (dir) => {
  const entries = {};
  const walk = (p, rel) => {
    const st = fs.lstatSync(p);
    entries[rel] = [
      st.isDirectory() ? 'dir' : st.isSymbolicLink() ? 'link' : 'file',
      st.ino,
      st.size,
      st.mtimeMs,
      st.ctimeMs,
      st.isFile() ? sha256(p) : null,
    ].join(' ');
    if (st.isDirectory())
      for (const name of fs.readdirSync(p).sort())
        walk(path.join(p, name), rel ? `${rel}/${name}` : name);
  };
  walk(dir, '');
  return entries;
};
const changes = (before, after) =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((k) => before[k] !== after[k])
    .map(
      (k) => `${k || '.'}: ${before[k] ?? '(none)'} → ${after[k] ?? '(none)'}`
    );
const loads = (node, cwd) =>
  run(
    node,
    [
      '-e',
      "const D=require('better-sqlite3');new D(':memory:').close();console.log('ok')",
    ],
    { cwd }
  );

log(`temporary directory: ${tmp}`);
run('git', ['worktree', 'add', '--detach', checkout, ref], { cwd: root });
try {
  log(
    "cloning this checkout's node_modules (copy-on-write) and linking the worktree to it"
  );
  fs.mkdirSync(path.dirname(modules));
  run('cp', ['-cR', fs.realpathSync(path.join(root, 'node_modules')), modules]);
  fs.symlinkSync(modules, path.join(checkout, 'node_modules'));

  log(
    `rebuilding the linked better-sqlite3 for this Node (${process.version}, ABI ${process.versions.modules})`
  );
  const npm = path.join(path.dirname(process.execPath), 'npm');
  const env = {
    ...process.env,
    PATH: `${path.dirname(process.execPath)}:${process.env.PATH}`,
  };
  execFileSync(npm, ['rebuild', 'better-sqlite3'], {
    cwd: checkout,
    env,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const linkedBuild = path.join(modules, 'better-sqlite3', 'build');
  const before = snapshot(linkedBuild);
  const beforeSha = sha256(nodeFile(modules));

  log(`building the app for ${target} (ABI ${targetAbi}) from the worktree`);
  // build.mjs prints its result as the last line (npm may print before it).
  const result = JSON.parse(
    run(
      process.execPath,
      [
        path.join(checkout, 'local-app', 'build.mjs'),
        '--ref',
        'HEAD',
        '--out',
        outDir,
        '--node',
        target,
      ],
      {
        cwd: checkout,
      }
    )
      .split('\n')
      .pop()
  );

  const changed = changes(before, snapshot(linkedBuild));
  if (changed.length)
    fail(
      `the linked better-sqlite3 build folder changed: the build rebuilt modules it does not own (${changed
        .slice(0, 5)
        .join('; ')})`
    );
  if (loads(process.execPath, checkout) !== 'ok')
    fail('the linked better-sqlite3 no longer loads on this Node');
  const built = path.join(result.dir, 'node_modules');
  const stat = fs.lstatSync(built);
  if (!stat.isDirectory() || stat.isSymbolicLink())
    fail(`${built} is not a directory of its own`);
  const own = fs.realpathSync(nodeFile(built));
  if (!own.startsWith(fs.realpathSync(result.dir) + path.sep))
    fail(`the app's better_sqlite3.node resolves outside the app (${own})`);
  if (fs.statSync(own).ino === fs.statSync(nodeFile(modules)).ino)
    fail("the app's better_sqlite3.node is the linked one");
  if (loads(target, result.dir) !== 'ok')
    fail("the app's better-sqlite3 does not load on --node");

  // 4. #36: built for running, and the PDF frame served from it.
  const problems = createRequire(import.meta.url)(
    './buildPrune.js'
  ).prunedProblems(result.dir);
  if (problems.length) fail(`the built app: ${problems.join('; ')}`);
  const served = await serveFrame(result.dir);
  if (served.length)
    fail(`the server from the built app: ${served.join('; ')}`);
  log(
    `the built app has no @napi-rs/canvas or pdfjs-dist, starts on --node and serves /pdf-frame/ and both pdf.js files`
  );

  log(
    `PASS: linked module unchanged (${
      Object.keys(before).length
    } entries in its build folder; sha256 ${beforeSha.slice(
      0,
      12
    )}…, loads on ${process.version}); app ${
      result.dir
    } has its own node_modules, loading on ABI ${targetAbi}`
  );
} catch (error) {
  if (!(error instanceof CheckFailed)) throw error;
  report(error.message);
} finally {
  run('git', ['worktree', 'remove', '--force', checkout], { cwd: root });
}
