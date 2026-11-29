#!/usr/bin/env node
/**
 * Build the Pacioli RealTimeX plugin (Spike 07 WP3) from a git ref.
 *
 *   node plugin/build.mjs [--ref HEAD] [--out plugin/dist]
 *        [--node ~/.nvm/versions/node/v24.22.2/bin/node]
 *        [--artifact-base-url https://github.com/<org>/<repo>/releases/download/<tag>]
 *        [--validator <path to validate-plugin.cjs>]
 *        [--display-name "Pacioli (test)"]
 *
 * --node is the Node the host runs a plugin's `node` command with: RealTimeX
 * 1.2.284 uses its managed runtime, Node 24.22.2 (ABI 137). The artifact's
 * better-sqlite3 is built for it, and local-app/start.js refuses another ABI.
 * --display-name renames the Local App for a test install on a machine where
 * an app named "Pacioli" exists already (the host wants unique names).
 *
 * 1. local-app/build.mjs builds the app folder for --node (git archive of the
 *    ref, node_modules cloned, better-sqlite3 rebuilt for --node, the UI
 *    built). Nothing is forked: this script calls it.
 * 2. That folder is staged with only the packages the server runs with
 *    (runtimePackages below) and without symbolic links (the host refuses
 *    an artifact holding any; only node_modules/.bin has them, and nothing
 *    runs from there), and without the app's tests folders (specs and
 *    fixture company files). The staged app must load the server's module graph
 *    on --node. Then it is packed as
 *    pacioli-<version>-<platform>-<arch>.tar.gz, with its SHA-256. The host
 *    takes at most 500 MB extracted and 100,000 files; the build stops
 *    above 90% of either.
 * 3. The plugin folder: realtimex.plugin.json from plugin/manifest.json
 *    (whose version must be package.json pacioliVersion; the artifact map
 *    filled in),
 *    the Pacioli skill (plugin/skills/pacioli) with the agent docs of the
 *    same ref copied into references/.
 *    - Without --artifact-base-url the archive is bundled in the plugin
 *      (artifacts/…): a local test install.
 *    - With it, the manifest names <base>/<archive> and its SHA-256, and the
 *      archive is left next to the plugin for upload to that release: the
 *      Marketplace shape (a small ZIP; one archive per platform).
 * 4. pacioli-plugin-<version>.zip, then the RealTimeX plugin validator when
 *    one is found.
 *
 * Builds for the platform it runs on: better-sqlite3 is native. Other
 * targets are built the same way on their own platform (CI), and their
 * archives are added to the artifact map with --artifact-base-url.
 *
 * Local only: nothing is uploaded, published or installed.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
const node = path.resolve(
  arg(
    'node',
    process.env.PACIOLI_HOST_NODE ||
      path.join(os.homedir(), '.nvm/versions/node/v24.22.2/bin/node')
  )
);
const baseUrl = arg('artifact-base-url', '');
if (baseUrl && !/^https:\/\/[^\s]+[^/]$/.test(baseUrl)) {
  console.error(
    '--artifact-base-url must be an https URL without a trailing /'
  );
  process.exit(2);
}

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
const archiveName = `pacioli-${version}-${process.platform}-${process.arch}.tar.gz`;

/* 1. The app folder, built by local-app/build.mjs. */
const appOut = path.join(out, 'app');
log(`local-app/build.mjs --ref ${ref} for ${node}`);
const built = JSON.parse(
  run(process.execPath, [
    path.join(root, 'local-app', 'build.mjs'),
    '--ref',
    ref,
    '--out',
    appOut,
    '--node',
    node,
  ])
    .split('\n')
    .pop()
);

/*
 * 2. Stage the packages the server needs at run time: the ref's
 * dependencies, the dev dependencies the server loads (server/start.js runs
 * TypeScript through ts-node; backend/database uses fs-extra), and what they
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

const roots = [...Object.keys(pkg.dependencies ?? {}), ...RUNTIME_DEV];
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
log(
  `left out ${skipped.size} entries of node_modules (dev tools, leftovers, .bin links) and ${testDirs} tests folders`
);

// The staged app loads the whole server module graph on the host Node.
log(`checking that the staged app loads server/app.ts on ${node}`);
run(
  node,
  [
    '-e',
    "process.argv[2] = 'server/app.ts'; require('./server/start.js'); console.log('loaded');",
  ],
  { cwd: stage, env: { PATH: process.env.PATH, HOME: os.tmpdir() } }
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
log(`packing ${archive}`);
// Deterministic order and owner; COPYFILE_DISABLE keeps macOS ._ files out.
run('tar', ['-czf', archive, '--uid', '0', '--gid', '0', '-C', stage, '.'], {
  env: { ...process.env, COPYFILE_DISABLE: '1' },
});
const sha256 = createHash('sha256')
  .update(fs.readFileSync(archive))
  .digest('hex');
let archiveFiles = 0;
let extractedBytes = 0;
for (const line of run('tar', ['-tvzf', archive]).split('\n')) {
  archiveFiles++;
  extractedBytes += Number(line.trim().split(/\s+/)[4]) || 0;
}
// The host's limits (localAppsStorage.js): 500 MB extracted, 100,000 files.
if (extractedBytes > 0.9 * 500 * 1024 * 1024 || archiveFiles > 90000) {
  throw new Error(
    `the artifact is near the host's limits: ${extractedBytes} bytes extracted, ${archiveFiles} entries`
  );
}

/* 3. The plugin folder. */
const pluginDir = path.join(out, `pacioli-plugin-${version}`);
if (fs.existsSync(pluginDir))
  fs.renameSync(pluginDir, `${pluginDir}.old-${Date.now()}`);
fs.mkdirSync(path.join(pluginDir, 'skills'), { recursive: true });

const manifest = sourceManifest;
const app = manifest.local_apps.find((a) => a.key === 'pacioli');
const displayName = arg('display-name');
if (displayName) app.display_name = displayName;
let artifactEntry;
if (baseUrl) {
  artifactEntry = { path: `${baseUrl}/${archiveName}`, sha256 };
} else {
  fs.mkdirSync(path.join(pluginDir, 'artifacts'));
  fs.copyFileSync(archive, path.join(pluginDir, 'artifacts', archiveName));
  artifactEntry = { path: `artifacts/${archiveName}`, sha256 };
}
app.artifact = { [target]: artifactEntry };
fs.writeFileSync(
  path.join(pluginDir, 'realtimex.plugin.json'),
  JSON.stringify(manifest, null, 2) + '\n'
);

// The skill, and the agent docs of the same ref as its references.
const skillDir = path.join(pluginDir, 'skills', 'pacioli');
fs.mkdirSync(path.join(skillDir, 'references'), { recursive: true });
fs.writeFileSync(
  path.join(skillDir, 'SKILL.md'),
  run('git', ['show', `${ref}:plugin/skills/pacioli/SKILL.md`]) + '\n'
);
for (const doc of [
  'README.md',
  'APPROVALS.md',
  'VIEW.md',
  'JOURNAL_RECIPES.md',
]) {
  fs.writeFileSync(
    path.join(skillDir, 'references', doc),
    run('git', ['show', `${ref}:agent-tools/${doc}`]) + '\n'
  );
}
for (const file of ['LICENSE', 'NOTICE']) {
  fs.writeFileSync(
    path.join(pluginDir, file),
    run('git', ['show', `${ref}:${file}`]) + '\n'
  );
}

/* 4. The ZIP, and the validator. */
const zip = path.join(out, `pacioli-plugin-${version}.zip`);
if (fs.existsSync(zip)) fs.renameSync(zip, `${zip}.old-${Date.now()}`);
run('zip', ['-X', '-q', '-r', zip, '.'], { cwd: pluginDir });

const validator =
  arg('validator') ||
  [
    path.join(
      root,
      '.agents/skills/realtimex-plugin-developer/scripts/validate-plugin.cjs'
    ),
    path.join(
      root,
      '../../.agents/skills/realtimex-plugin-developer/scripts/validate-plugin.cjs'
    ),
  ].find((p) => fs.existsSync(p));
let validated = null;
if (validator) {
  log(`validating with ${validator}`);
  execFileSync(process.execPath, [validator, pluginDir], {
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  validated = true;
} else {
  log('no validator found (pass --validator); the plugin was not validated');
}

console.log(
  JSON.stringify({
    version,
    sha,
    target,
    node: built.node,
    abi: built.abi,
    pluginDir,
    zip,
    archive,
    archiveSha256: sha256,
    archiveFiles,
    extractedBytes,
    archiveBytes: fs.statSync(archive).size,
    bundled: !baseUrl,
    validated,
  })
);
