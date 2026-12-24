#!/usr/bin/env node
/**
 * Build the Pacioli RealTimeX plugin (Spike 07 WP3) from a git ref.
 *
 *   node plugin/build.mjs [--ref HEAD] [--out plugin/dist] [--node <path>]
 *        [--archive-only]
 *        [--release | --artifact-base-url https://…]
 *        [--display-name "Pacioli (test)"] [--port 7436] [--validator <path>]
 *
 * --node is the Node the host runs a plugin's `node` command with. RealTimeX
 * uses its managed runtime, Node 24.22.2 (ABI 137): the default
 * (local-app/build.mjs picks it). better-sqlite3 is built for it, and
 * local-app/start.js refuses another ABI.
 *
 * 1. local-app/build.mjs builds the app folder for --node (git archive of the
 *    ref, node_modules copied, better-sqlite3 rebuilt for --node, the UI
 *    built). Nothing is forked: this script calls it.
 * 2. That folder is staged with only the packages the server runs with
 *    (runtimePackages below), without symbolic links (the host refuses an
 *    artifact holding any; only node_modules/.bin has them, and nothing runs
 *    from there), and without the app's tests folders (specs and fixture
 *    company files). The staged app must load the server's module graph on
 *    --node. It is packed as pacioli-<version>-<platform>-<arch>.tar.gz,
 *    with <archive>.json beside it (target, file, sha256, node, abi, sha).
 *    The host takes at most 500 MB extracted and 100,000 files; the build
 *    stops above 90% of either.
 * 3. Unless --archive-only: plugin/assemble.mjs makes the plugin folder and
 *    ZIP from this archive (see there for --release, --artifact-base-url,
 *    --display-name and --port).
 *
 * Builds for the platform it runs on (darwin arm64/x64, linux x64, win32
 * x64): better-sqlite3 is native. CI (.github/workflows/plugin.yml) runs
 * this with --archive-only on each platform, then assemble.mjs once with
 * every archive. Local only: nothing is uploaded, published or installed.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { archiveNameFor, assemble, releaseBaseUrl } from './assemble.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const log = (m) => console.error(`[plugin build] ${m}`);
const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  }).trim();

const ref = arg('ref', 'HEAD');
const out = path.resolve(arg('out', path.join(root, 'plugin', 'dist')));
// --node: passed through; local-app/build.mjs defaults to the host's Node.
const nodeArg = arg('node');
const archiveOnly = process.argv.includes('--archive-only');

const sha = run('git', ['rev-parse', '--short=8', ref]);
const pkg = JSON.parse(run('git', ['show', `${ref}:package.json`]));
const version = pkg.pacioliVersion;
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(String(version))) {
  console.error(
    `package.json pacioliVersion at ${ref} is not semver: ${version}`
  );
  process.exit(2);
}
const target = `${process.platform}_${process.arch}`;
// Checked before the long build: the manifest must carry this version.
const sourceManifest = JSON.parse(
  run('git', ['show', `${ref}:plugin/manifest.json`])
);
if (sourceManifest.version !== version) {
  console.error(
    `plugin/manifest.json version ${sourceManifest.version} is not pacioliVersion ${version} at ${ref}`
  );
  process.exit(2);
}
const archiveName = archiveNameFor(version, target);
const baseUrl = process.argv.includes('--release')
  ? releaseBaseUrl(version)
  : arg('artifact-base-url', '');

/* 1. The app folder, built by local-app/build.mjs. */
const appOut = path.join(out, 'app');
log(`local-app/build.mjs --ref ${ref}${nodeArg ? ` for ${nodeArg}` : ''}`);
const built = JSON.parse(
  run(process.execPath, [
    path.join(root, 'local-app', 'build.mjs'),
    '--ref',
    ref,
    '--out',
    appOut,
    ...(nodeArg ? ['--node', path.resolve(nodeArg)] : []),
  ])
    .split('\n')
    .pop()
);
const node = built.nodePath;

/*
 * 2. Stage the packages the server needs at run time: the ref's
 * dependencies, the dev dependencies the server loads (server/register.js
 * uses ts-node for a file the build didn't translate, and its map of a
 * trace's lines; backend/database uses fs-extra), and what they
 * depend on, resolved as Node resolves them. The checkout's node_modules
 * holds more: dev tools, and packages left over from older lockfiles (the
 * Electron build's app-builder-bin alone is 130 MB). They stay out.
 */
const RUNTIME_DEV = [
  'fs-extra',
  'ts-node',
  'tsconfig-paths',
  'typescript',
  'tslib',
];

function resolvePackage(name, from, appDir) {
  for (let d = from; ; d = path.dirname(d)) {
    const candidate = path.join(d, 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
    if (d === appDir || d === path.dirname(d)) return null;
  }
}

function runtimePackages(appDir, roots) {
  const keep = new Set();
  const missing = [];
  const queue = roots.map((name) => ({ name, from: appDir, required: true }));
  while (queue.length) {
    const { name, from, required } = queue.shift();
    const dir = resolvePackage(name, from, appDir);
    if (!dir) {
      if (required)
        missing.push(
          `${name} (for ${path.relative(appDir, from) || 'the app'})`
        );
      continue;
    }
    if (keep.has(dir)) continue;
    keep.add(dir);
    const pj = JSON.parse(
      fs.readFileSync(path.join(dir, 'package.json'), 'utf8')
    );
    for (const dep of Object.keys(pj.dependencies ?? {})) {
      queue.push({
        name: dep,
        from: dir,
        required: !(dep in (pj.optionalDependencies ?? {})),
      });
    }
    for (const dep of Object.keys({
      ...pj.optionalDependencies,
      ...pj.peerDependencies,
    })) {
      queue.push({ name: dep, from: dir, required: false });
    }
  }
  return { keep, missing };
}

/*
 * #36: dependencies the app is built with, not run with. local-app/build.mjs
 * removes them from the app folder (local-app/buildPrune.js): pdfjs-dist,
 * whose two files the UI build copies into ui/dist (and with it its optional
 * @napi-rs/canvas).
 */
const BUILD_ONLY = ['pdfjs-dist'];
const roots = [
  ...Object.keys(pkg.dependencies ?? {}).filter((d) => !BUILD_ONLY.includes(d)),
  ...RUNTIME_DEV,
];
const { keep, missing } = runtimePackages(built.dir, roots);
if (missing.length) {
  throw new Error(
    `packages the server needs are not in node_modules: ${missing.join(', ')}`
  );
}
const scopes = new Set(
  [...keep]
    .map((d) => path.dirname(d))
    .filter((d) => path.basename(d).startsWith('@'))
);
log(`${keep.size} packages needed at run time (from ${roots.join(', ')})`);

const stage = path.join(out, 'stage', `pacioli-${version}-${sha}-${target}`);
if (fs.existsSync(stage)) fs.renameSync(stage, `${stage}.old-${Date.now()}`);
fs.mkdirSync(stage, { recursive: true });
const skipped = new Set();
let testDirs = 0;
function copyTree(from, to) {
  const inModules = path.basename(from) === 'node_modules';
  const inScope =
    path.basename(from).startsWith('@') &&
    path.basename(path.dirname(from)) === 'node_modules';
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (inModules || inScope) {
      // A package position: node_modules/<name>, node_modules/@scope/<name>.
      const wanted =
        entry.name.startsWith('@') && inModules
          ? scopes.has(src)
          : keep.has(src);
      if (!wanted) {
        skipped.add(path.relative(built.dir, src));
        continue;
      }
    }
    const stat = fs.lstatSync(src);
    // The app's own tests (specs and their fixture company files) are not shipped.
    const ownCode = !path
      .relative(built.dir, src)
      .split(path.sep)
      .includes('node_modules');
    if (ownCode && stat.isDirectory() && entry.name === 'tests') {
      testDirs++;
      continue;
    }
    if (stat.isSymbolicLink()) {
      throw new Error(`a symbolic link in a package the app needs: ${src}`);
    } else if (stat.isDirectory()) {
      fs.mkdirSync(dest, { mode: stat.mode });
      copyTree(src, dest);
    } else if (stat.isFile()) {
      fs.copyFileSync(src, dest, fs.constants.COPYFILE_FICLONE);
      fs.chmodSync(dest, stat.mode);
    }
  }
}
log(`staging ${built.dir} → ${stage}`);
copyTree(built.dir, stage);
// #36: nothing the app only builds with, and the pdf.js files the UI serves.
const pruned = createRequire(import.meta.url)(
  '../local-app/buildPrune.js'
).prunedProblems(stage);
if (pruned.length) {
  throw new Error(
    `the staged app is not as built for running: ${pruned.join('; ')}`
  );
}
log(
  `left out ${skipped.size} entries of node_modules (dev tools, leftovers, .bin links) and ${testDirs} tests folders`
);

// The staged app loads the whole server module graph on the host Node, with
// the build's translation and not the compiler (issue 374).
log(`checking that the staged app loads the server on ${node}`);
run(node, ['server/translate.js', '--check'], {
  cwd: stage,
  env: { PATH: process.env.PATH, HOME: os.tmpdir() },
});

// #6: the staged app prints a Vietnamese PDF with its bundled fonts
// (agent-tools/print/selfCheck.ts): the fonts, their licence and the PDF
// packages shipped.
log('checking that the staged app prints with its bundled fonts');
log(
  run(
    node,
    [
      '-e',
      "process.argv[2] = 'agent-tools/print/selfCheck.ts'; require('./server/start.js');",
    ],
    {
      cwd: stage,
      env: {
        PATH: process.env.PATH,
        HOME: os.tmpdir(),
        PACIOLI_PRINT_SELF_CHECK: '1',
      },
    }
  )
);

fs.writeFileSync(
  path.join(stage, '.pacioli-plugin.json'),
  JSON.stringify(
    { version, sha, target, node: built.node, abi: built.abi },
    null,
    2
  ) + '\n'
);

const artifacts = path.join(out, 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const archive = path.join(artifacts, archiveName);
if (fs.existsSync(archive))
  fs.renameSync(archive, `${archive}.old-${Date.now()}`);

// Counted from the staged folder: tar's listing differs between GNU tar and
// bsdtar. The host's limits (localAppsStorage.js): 500 MB, 100,000 files.
let archiveFiles = 0;
let extractedBytes = 0;
(function count(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    archiveFiles++;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) count(p);
    else extractedBytes += fs.statSync(p).size;
  }
})(stage);
if (extractedBytes > 0.9 * 500 * 1024 * 1024 || archiveFiles > 90000) {
  throw new Error(
    `the artifact is near the host's limits: ${extractedBytes} bytes extracted, ${archiveFiles} entries`
  );
}

log(`packing ${archive}`);
// Owner 0 for every entry: GNU tar (Linux) and bsdtar (macOS, Windows) spell
// it differently. Paths relative to the stage: GNU tar reads "C:\\…" as a host.
const gnuTar = run('tar', ['--version']).includes('GNU tar');
run(
  'tar',
  [
    '-czf',
    path.relative(stage, archive),
    ...(gnuTar
      ? ['--owner=0', '--group=0', '--numeric-owner']
      : ['--uid', '0', '--gid', '0']),
    '.',
  ],
  { cwd: stage, env: { ...process.env, COPYFILE_DISABLE: '1' } }
);
const sha256 = createHash('sha256')
  .update(fs.readFileSync(archive))
  .digest('hex');
const fragment = {
  version,
  sha,
  target,
  file: archiveName,
  sha256,
  bytes: fs.statSync(archive).size,
  extractedBytes,
  files: archiveFiles,
  node: built.node,
  abi: built.abi,
};
fs.writeFileSync(`${archive}.json`, JSON.stringify(fragment, null, 2) + '\n');

/* 3. The plugin folder and ZIP (plugin/assemble.mjs). */
const assembled = archiveOnly
  ? null
  : assemble({
      ref,
      out,
      fragments: [{ ...fragment, archive }],
      baseUrl,
      displayName: arg('display-name'),
      port: arg('port'),
      validator: arg('validator'),
    });

console.log(
  JSON.stringify({
    ...fragment,
    archive,
    ...(assembled
      ? {
          pluginDir: assembled.pluginDir,
          zip: assembled.zip,
          bundled: assembled.bundled,
          validated: assembled.validated,
        }
      : { archiveOnly: true }),
  })
);
