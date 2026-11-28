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
 * 2. That folder is staged without symbolic links (the host refuses an
 *    artifact holding any; only node_modules/.bin has them, and nothing
 *    runs from there) and packed as
 *    pacioli-<version>-<platform>-<arch>.tar.gz, with its SHA-256.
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

/* 2. Stage without symbolic links, then pack. */
const stage = path.join(out, 'stage', `pacioli-${version}-${sha}-${target}`);
if (fs.existsSync(stage)) fs.renameSync(stage, `${stage}.old-${Date.now()}`);
fs.mkdirSync(stage, { recursive: true });
let dropped = 0;
function copyTree(from, to) {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    const stat = fs.lstatSync(src);
    if (stat.isSymbolicLink()) {
      if (!src.split(path.sep).includes('.bin')) {
        throw new Error(`a symbolic link outside node_modules/.bin: ${src}`);
      }
      dropped++;
    } else if (stat.isDirectory()) {
      fs.mkdirSync(dest, { mode: stat.mode });
      copyTree(src, dest);
    } else if (stat.isFile()) {
      fs.copyFileSync(src, dest, fs.constants.COPYFILE_FICLONE);
      fs.chmodSync(dest, stat.mode);
    }
  }
}
log(`staging ${built.dir} → ${stage} (no symbolic links)`);
copyTree(built.dir, stage);
log(`dropped ${dropped} links under node_modules/.bin`);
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
const counts = run('tar', ['-tzf', archive]).split('\n').length;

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
    archiveFiles: counts,
    archiveBytes: fs.statSync(archive).size,
    bundled: !baseUrl,
    validated,
  })
);
