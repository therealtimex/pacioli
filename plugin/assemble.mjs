#!/usr/bin/env node
/**
 * Assemble the Pacioli RealTimeX plugin from built archives (Spike 07 WP3).
 *
 *   node plugin/assemble.mjs --ref <commit> --artifacts <dir> [--out plugin/dist]
 *        [--release | --artifact-base-url https://…]
 *        [--display-name "Pacioli (test)"] [--port 7436] [--validator <path>]
 *
 * <dir> holds what plugin/build.mjs wrote for each platform:
 * pacioli-<version>-<platform>-<arch>.tar.gz and, next to it, the same name
 * plus .json (target, file, sha256, …). One per target; CI builds each on its
 * own runner and brings them together here.
 *
 * - --release: each archive is named by the URL a GitHub release v<version>
 *   of therealtimex/pacioli would give it, with its SHA-256. Nothing is
 *   uploaded; making that release is lead's, with the Human's go.
 * - --artifact-base-url: the same with another https base (no trailing /).
 * - Neither: the archives are copied into the plugin (artifacts/…), for a
 *   test install on this machine.
 *
 * Writes <out>/pacioli-plugin-<version>/ and pacioli-plugin-<version>.zip,
 * and runs the RealTimeX plugin validator when one is found.
 * --display-name and --port are for test builds only.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const RELEASE_REPO = 'therealtimex/pacioli';
export const TARGETS = ['darwin_arm64', 'darwin_x64', 'linux_x64', 'win32_x64'];

const log = (m) => console.error(`[plugin assemble] ${m}`);
const git = (args) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
  });

/** The base URL of a GitHub release v<version> of RELEASE_REPO. */
export function releaseBaseUrl(version) {
  return `https://github.com/${RELEASE_REPO}/releases/download/v${version}`;
}

export function archiveNameFor(version, target) {
  const [platform, arch] = target.split('_');
  return `pacioli-${version}-${platform}-${arch}.tar.gz`;
}

/** The fragments in `dir` for `version`, checked against their archives. */
export function readFragments(dir, version) {
  const out = [];
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith('.tar.gz.json')) continue;
    const fragment = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    if (fragment.version !== version) continue;
    if (!TARGETS.includes(fragment.target)) {
      throw new Error(`${name}: unknown target ${fragment.target}`);
    }
    if (fragment.file !== archiveNameFor(version, fragment.target)) {
      throw new Error(
        `${name}: archive ${fragment.file} is not named for ${fragment.target}`
      );
    }
    const archive = path.join(dir, fragment.file);
    const sha256 = createHash('sha256')
      .update(fs.readFileSync(archive))
      .digest('hex');
    if (sha256 !== fragment.sha256) {
      throw new Error(
        `${fragment.file}: SHA-256 ${sha256} is not the recorded ${fragment.sha256}`
      );
    }
    out.push({ ...fragment, archive });
  }
  const targets = out.map((f) => f.target);
  const twice = targets.find((t, i) => targets.indexOf(t) !== i);
  if (twice) throw new Error(`two archives for ${twice} in ${dir}`);
  return out;
}

/** The manifest's artifact map for these fragments. */
export function artifactMap(fragments, baseUrl) {
  const map = {};
  for (const f of fragments) {
    map[f.target] = {
      path: baseUrl ? `${baseUrl}/${f.file}` : `artifacts/${f.file}`,
      sha256: f.sha256,
    };
  }
  return map;
}

/**
 * The skill, its helper (#83) and the agent docs of the same ref as its
 * references, into <pluginDir>/skills/pacioli. Returns the skill's folder.
 */
export function writeSkill(ref, pluginDir) {
  const skillDir = path.join(pluginDir, 'skills', 'pacioli');
  fs.mkdirSync(path.join(skillDir, 'references'), { recursive: true });
  fs.writeFileSync(
    path.join(skillDir, 'SKILL.md'),
    git(['show', `${ref}:plugin/skills/pacioli/SKILL.md`])
  );
  // #83: the helper that calls a tool with the key from rtxexec's env.
  fs.mkdirSync(path.join(skillDir, 'scripts'), { recursive: true });
  const helper = path.join(skillDir, 'scripts', 'pacioli-call.js');
  fs.writeFileSync(
    helper,
    git(['show', `${ref}:plugin/skills/pacioli/scripts/pacioli-call.js`])
  );
  // Whatever the umask, and over a file already there.
  fs.chmodSync(helper, 0o755);
  for (const doc of [
    'README.md',
    'APPROVALS.md',
    'VIEW.md',
    'JOURNAL_RECIPES.md',
  ]) {
    fs.writeFileSync(
      path.join(skillDir, 'references', doc),
      git(['show', `${ref}:agent-tools/${doc}`])
    );
  }
  return skillDir;
}

/**
 * #83: copy the workspace templates the manifest names (each provision
 * template's workingDirectory.source) from `ref` into the plugin folder,
 * byte for byte: the host renders their {{…}} when it makes a workspace.
 * Returns the files copied, relative to the plugin folder.
 */
export function copyTemplates(ref, manifest, pluginDir) {
  const copied = [];
  for (const template of manifest.provisions?.templates ?? []) {
    const source = template.workingDirectory?.source;
    if (!source) continue;
    if (!/^templates\/[a-z0-9-]+$/.test(source)) {
      throw new Error(
        `template ${template.key}: source ${source} is not templates/<name>`
      );
    }
    const files = git([
      'ls-tree',
      '-r',
      '--name-only',
      ref,
      `plugin/${source}/`,
    ])
      .split('\n')
      .filter(Boolean);
    if (!files.length)
      throw new Error(
        `template ${template.key}: plugin/${source} is empty at ${ref}`
      );
    for (const file of files) {
      const rel = file.slice('plugin/'.length);
      const target = path.join(pluginDir, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(
        target,
        execFileSync('git', ['show', `${ref}:${file}`], {
          cwd: root,
          stdio: ['ignore', 'pipe', 'inherit'],
          maxBuffer: 64 * 1024 * 1024,
        })
      );
      copied.push(rel);
    }
  }
  return copied;
}

export function assemble({
  ref,
  artifactsDir,
  out,
  fragments: given,
  baseUrl = '',
  displayName,
  port,
  validator: validatorArg,
}) {
  if (baseUrl && !/^https:\/\/[^\s]+[^/]$/.test(baseUrl)) {
    throw new Error(
      'the artifact base URL must be https, without a trailing /'
    );
  }
  const sha = git(['rev-parse', '--short=8', ref]).trim();
  const version = JSON.parse(
    git(['show', `${ref}:package.json`])
  ).pacioliVersion;
  const manifest = JSON.parse(git(['show', `${ref}:plugin/manifest.json`]));
  if (manifest.version !== version) {
    throw new Error(
      `plugin/manifest.json version ${manifest.version} is not pacioliVersion ${version} at ${ref}`
    );
  }

  const fragments = given ?? readFragments(artifactsDir, version);
  if (!fragments.length)
    throw new Error(`no archives for ${version} in ${artifactsDir}`);
  for (const f of fragments) {
    if (f.sha !== sha)
      log(`warning: ${f.file} was built from ${f.sha}, not ${sha}`);
  }

  const pluginDir = path.join(out, `pacioli-plugin-${version}`);
  if (fs.existsSync(pluginDir))
    fs.renameSync(pluginDir, `${pluginDir}.old-${Date.now()}`);
  fs.mkdirSync(path.join(pluginDir, 'skills'), { recursive: true });

  const app = manifest.local_apps.find((a) => a.key === 'pacioli');
  if (displayName) app.display_name = displayName;
  if (port) app.config.port = Number(port);
  app.artifact = artifactMap(fragments, baseUrl);
  if (!baseUrl) {
    fs.mkdirSync(path.join(pluginDir, 'artifacts'));
    for (const f of fragments)
      fs.copyFileSync(f.archive, path.join(pluginDir, 'artifacts', f.file));
  }
  fs.writeFileSync(
    path.join(pluginDir, 'realtimex.plugin.json'),
    JSON.stringify(manifest, null, 2) + '\n'
  );

  writeSkill(ref, pluginDir);
  // #83: the "Company books" workspace template.
  const templates = copyTemplates(ref, manifest, pluginDir);
  for (const file of ['LICENSE', 'NOTICE']) {
    fs.writeFileSync(
      path.join(pluginDir, file),
      git(['show', `${ref}:${file}`])
    );
  }

  const zip = path.join(out, `pacioli-plugin-${version}.zip`);
  if (fs.existsSync(zip)) fs.renameSync(zip, `${zip}.old-${Date.now()}`);
  execFileSync('zip', ['-X', '-q', '-r', zip, '.'], {
    cwd: pluginDir,
    stdio: ['ignore', 2, 2],
  });

  const validator =
    validatorArg ||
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
      // Its report to stderr: stdout carries only the JSON result.
      stdio: ['ignore', 2, 2],
    });
    validated = true;
  } else {
    log('no validator found (pass --validator); the plugin was not validated');
  }

  return {
    version,
    sha,
    pluginDir,
    zip,
    targets: fragments.map((f) => f.target),
    missingTargets: TARGETS.filter(
      (t) => !fragments.some((f) => f.target === t)
    ),
    artifact: app.artifact,
    templates,
    bundled: !baseUrl,
    validated,
  };
}

// As a command.
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const arg = (name, fallback) => {
    const i = process.argv.indexOf(`--${name}`);
    return i !== -1 &&
      process.argv[i + 1] &&
      !process.argv[i + 1].startsWith('--')
      ? process.argv[i + 1]
      : fallback;
  };
  const ref = arg('ref', 'HEAD');
  const version = JSON.parse(
    git(['show', `${ref}:package.json`])
  ).pacioliVersion;
  const result = assemble({
    ref,
    artifactsDir: path.resolve(
      arg('artifacts', path.join(root, 'plugin', 'dist', 'artifacts'))
    ),
    out: path.resolve(arg('out', path.join(root, 'plugin', 'dist'))),
    baseUrl: process.argv.includes('--release')
      ? releaseBaseUrl(version)
      : arg('artifact-base-url', ''),
    displayName: arg('display-name'),
    port: arg('port'),
    validator: arg('validator'),
  });
  console.log(JSON.stringify(result));
}
