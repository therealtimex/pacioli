#!/usr/bin/env node
/**
 * Build a runnable Pacioli Local App folder for the RealTimeX host's Node
 * (24.22.2, module ABI 137) from a commit, without touching this checkout's
 * node_modules (which may be a symlink to another checkout's, or rebuilt
 * there at any time).
 *
 *   node local-app/build.mjs [--ref HEAD] [--out ~/.pacioli/app]
 *                            [--node <path to node>] [--force-node]
 *
 * --node defaults to PACIOLI_HOST_NODE, else nvm's v24.22.2, else the Node
 * running this script if it is 24.22.2 (CI), else it stops. A --node that
 * isn't 24.22.2 is refused unless --force-node is given. Runs on macOS,
 * Linux and Windows.
 *
 * Result: <out>/<short-sha>/ (git archive of the commit + node_modules
 * cloned from this checkout, better-sqlite3 rebuilt for --node, the approval
 * UI built into ui/dist, which the server serves at /, and the server's
 * TypeScript translated into translated/, issue 374) and the
 * symlink <out>/current → <short-sha>. Packages the app is built with but
 * does not run with are left out (#36, local-app/buildPrune.js):
 * @napi-rs/canvas, and pdfjs-dist once the UI build has copied its files.
 * Point the Local App's source folder
 * at <out>/current; a later build only moves the symlink.
 *
 * Local only: nothing is published or uploaded.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...opts }).trim();

/** The RealTimeX host's Node (its managed runtime, 1.2.284). */
export const HOST_NODE_VERSION = 'v24.22.2';

function defaultNode() {
  if (process.env.PACIOLI_HOST_NODE) return process.env.PACIOLI_HOST_NODE;
  const nvmDir = process.env.NVM_DIR || path.join(os.homedir(), '.nvm');
  const nvm = path.join(
    nvmDir,
    'versions',
    'node',
    HOST_NODE_VERSION,
    'bin',
    'node'
  );
  if (fs.existsSync(nvm)) return nvm;
  if (process.version === HOST_NODE_VERSION) return process.execPath;
  return nvm;
}

/** npm's CLI script beside a Node binary (unix: <prefix>/lib/…, Windows: <dir>/…). */
function npmCliFor(nodeBin) {
  const dir = path.dirname(nodeBin);
  return [
    path.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(dir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ].find((p) => fs.existsSync(p));
}
const log = (m) => console.error(`[local-app build] ${m}`);

const ref = arg('ref', 'HEAD');
const out = path.resolve(arg('out', path.join(os.homedir(), '.pacioli', 'app')));
const node = path.resolve(arg('node', defaultNode()));
if (!fs.existsSync(node)) {
  console.error(
    `Node not found at ${node}; pass --node <path to node ${HOST_NODE_VERSION}>`
  );
  process.exit(2);
}

const sha = run('git', ['rev-parse', '--short=8', ref]);
if (ref === 'HEAD' && run('git', ['status', '--porcelain', '--untracked-files=no'])) {
  log('warning: uncommitted changes are NOT included (the build is a git archive of HEAD)');
}
const nodeVersion = run(node, ['-p', 'process.version']);
// core r102 (milestone v0.4.5 note 2): only the host's Node, so a wrong-ABI
// build fails here, not at launch. --force-node builds for another anyway.
if (nodeVersion !== HOST_NODE_VERSION) {
  if (!process.argv.includes('--force-node')) {
    console.error(
      `${node} is Node ${nodeVersion}, but the RealTimeX host runs ${HOST_NODE_VERSION}: an app built for ${nodeVersion} won't load better-sqlite3 there. Pass --node <path to node ${HOST_NODE_VERSION}>, or --force-node to build for ${nodeVersion} on purpose. Nothing was built.`
    );
    process.exit(2);
  }
  log(`warning: --force-node: building for Node ${nodeVersion}, not the host's ${HOST_NODE_VERSION}`);
}
const nodeAbi = run(node, ['-p', 'process.versions.modules']);
const dest = path.join(out, sha);
const marker = path.join(dest, '.pacioli-build.json');

fs.mkdirSync(out, { recursive: true });
if (fs.existsSync(marker) && JSON.parse(fs.readFileSync(marker, 'utf8')).abi === nodeAbi) {
  log(`${dest} already built for ABI ${nodeAbi}; reusing it`);
} else {
  if (fs.existsSync(dest) && fs.readdirSync(dest).length) {
    console.error(`${dest} exists but is incomplete; move it aside and rerun`);
    process.exit(2);
  }
  fs.mkdirSync(dest, { recursive: true });

  log(`git archive ${ref} (${sha}) → ${dest}`);
  // Next to dest, and named relative to it: GNU tar (Git's, on Windows)
  // reads "C:\\…" as a remote host.
  const tar = path.join(out, `.archive-${sha}-${process.pid}.tar`);
  run('git', ['archive', '--format=tar', '-o', tar, ref]);
  run('tar', ['-xf', path.relative(dest, tar)], { cwd: dest });
  fs.renameSync(tar, `${tar}.used`);

  // The real directory: a checkout's node_modules may be a symlink to
  // another checkout's, and `cp -R <link>` copies the link, so the rebuild
  // below would rebuild that checkout's better-sqlite3 in place (Spike 06).
  const sourceModules = fs.realpathSync(path.join(root, 'node_modules'));
  const destModules = path.join(dest, 'node_modules');
  log(`cloning node_modules from ${sourceModules} (copy-on-write where supported)`);
  let cloned = false;
  if (process.platform === 'darwin') {
    try {
      run('cp', ['-cR', sourceModules, destModules]);
      cloned = true;
    } catch {
      // not APFS: copy below
    }
  }
  if (!cloned)
    fs.cpSync(sourceModules, destModules, {
      recursive: true,
      verbatimSymlinks: true,
    });
  const copied = fs.lstatSync(destModules);
  const sqlite = path.join(destModules, 'better-sqlite3');
  if (!copied.isDirectory() || copied.isSymbolicLink()) {
    console.error(`${destModules} is not a directory of its own; refusing to rebuild modules through it`);
    process.exit(1);
  }
  if (!fs.realpathSync(sqlite).startsWith(fs.realpathSync(dest) + path.sep)) {
    console.error(`${sqlite} resolves outside ${dest} (${fs.realpathSync(sqlite)}); refusing to rebuild it`);
    process.exit(1);
  }
  const prune = createRequire(import.meta.url)('./buildPrune.js');
  const leftOut = prune.pruneAfterClone(dest);
  if (leftOut.length)
    log(`left out ${leftOut.join(', ')} (not used by the app, #36)`);

  log(`rebuilding better-sqlite3 for Node ${nodeVersion} (ABI ${nodeAbi})`);
  const env = {
    ...process.env,
    PATH: `${path.dirname(node)}${path.delimiter}${process.env.PATH}`,
  };
  // npm through its CLI script on --node: no npm.cmd shell on Windows, and
  // never another Node's npm.
  const npmCli = npmCliFor(node);
  if (npmCli) {
    execFileSync(node, [npmCli, 'rebuild', 'better-sqlite3'], {
      cwd: dest,
      env,
      stdio: ['ignore', 'inherit', 'inherit'],
    });
  } else {
    const npm = path.join(
      path.dirname(node),
      process.platform === 'win32' ? 'npm.cmd' : 'npm'
    );
    execFileSync(npm, ['rebuild', 'better-sqlite3'], {
      cwd: dest,
      env,
      stdio: ['ignore', 'inherit', 'inherit'],
      shell: process.platform === 'win32',
    });
  }

  const check = run(
    node,
    ['-e', "const D=require('better-sqlite3');const d=new D(':memory:');console.log(d.prepare('select sqlite_version() v').get().v);d.close()"],
    { cwd: dest }
  );
  log(`better-sqlite3 loads on ${nodeVersion}: sqlite ${check}`);

  log('building the approval UI (ui/build.mjs → ui/dist)');
  execFileSync(node, ['ui/build.mjs', '--quiet'], { cwd: dest, env, stdio: ['ignore', 'inherit', 'inherit'] });
  if (!fs.existsSync(path.join(dest, 'ui', 'dist', 'index.html'))) {
    console.error('the UI build produced no ui/dist/index.html');
    process.exit(1);
  }
  // #36: the pdf.js files are in ui/dist now; the app never requires pdfjs-dist.
  leftOut.push(...prune.pruneAfterUiBuild(dest));
  log(
    `left out pdfjs-dist after the UI build copied ${prune.PDFJS_FILES.join(
      ', '
    )} into ${prune.PDFJS_DIR}`
  );

  // Issue 374: the server's TypeScript, translated once here and not at
  // every start. The app must then load without the compiler.
  // (A --ref from before that has no such step.)
  if (fs.existsSync(path.join(dest, 'server', 'translate.js'))) {
    log('translating the server (server/translate.js → translated/)');
    log(run(node, ['server/translate.js'], { cwd: dest, env }));
    run(node, ['server/translate.js', '--check'], { cwd: dest, env });
  }

  fs.writeFileSync(
    marker,
    JSON.stringify(
      {
        sha,
        ref,
        node: nodeVersion,
        abi: nodeAbi,
        ui: 'ui/dist',
        leftOut,
        builtAt: new Date().toISOString(),
      },
      null,
      2
    ) + '\n'
  );
}

const current = path.join(out, 'current');
const tmpLink = path.join(out, `.current-${process.pid}`);
// Windows: a junction (no privilege needed), which takes an absolute path.
if (process.platform === 'win32') {
  fs.symlinkSync(dest, tmpLink, 'junction');
  // Renaming onto an existing junction fails there: drop the old link first.
  if (fs.existsSync(current)) fs.rmdirSync(current);
} else {
  fs.symlinkSync(sha, tmpLink);
}
fs.renameSync(tmpLink, current);
log(`${current} → ${sha}`);
console.log(
  JSON.stringify({
    dir: dest,
    current,
    sha,
    node: nodeVersion,
    abi: nodeAbi,
    nodePath: node,
  })
);
