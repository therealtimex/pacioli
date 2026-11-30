/**
 * Pacioli installed as a RealTimeX plugin (Spike 07 WP3): where its data
 * lives and what it refuses.
 *
 * Plugin mode is on when the app folder holds .pacioli-plugin.json (written
 * by plugin/build.mjs into the plugin's artifact), or with --plugin.
 *
 * Data directory. The host gives a Local App no data directory in its
 * environment; it answers `GET /sdk/local-apps/data-dir` (header x-app-id)
 * with ~/.realtimex.ai/Resources/local-apps/<app id>. That folder is the
 * host's per-app storage: an update, an uninstall or deleting the app leaves
 * it alone, unlike the app's own folder (local-apps/<app id>/v<version>),
 * which an update leaves behind and deleting the app removes. Pacioli asks
 * for it at every start and creates it with mode 0700.
 *
 * What plugin mode refuses, so a plugin install cannot open another
 * install's books (the developer default ~/.pacioli, or ~/.pacioli/rta):
 *   - the variables that point Pacioli elsewhere (PACIOLI_DATA_DIR,
 *     PACIOLI_DB, PACIOLI_APPROVER_TOKEN, PACIOLI_APPROVER_TOKEN_FILE,
 *     PACIOLI_NODE): it stops if any is set;
 *   - a data directory inside ~/.pacioli, after resolving symbolic links;
 *   - a data directory inside the app folder (an update would orphan it);
 *   - a host address that is not this machine (the app id is only sent to
 *     the loopback address).
 */
/* eslint-disable */
const fs = require('fs');
const os = require('os');
const path = require('path');

const PLUGIN_RECORD = '.pacioli-plugin.json';

const FORBIDDEN_ENV = [
  'PACIOLI_DATA_DIR',
  'PACIOLI_DB',
  'PACIOLI_APPROVER_TOKEN',
  'PACIOLI_APPROVER_TOKEN_FILE',
  'PACIOLI_NODE',
];

class PluginModeError extends Error {}

function pluginRecord(appRoot) {
  const file = path.join(appRoot, PLUGIN_RECORD);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

function isPluginMode(appRoot, argv = process.argv) {
  return (
    argv.includes('--plugin') ||
    fs.existsSync(path.join(appRoot, PLUGIN_RECORD))
  );
}

/** Refuse the variables that would point a plugin install at other data. */
function assertNoOverrides(env = process.env) {
  const set = FORBIDDEN_ENV.filter(
    (name) => env[name] !== undefined && env[name] !== ''
  );
  if (set.length) {
    throw new PluginModeError(
      `a plugin install keeps its data in the host's per-app folder; unset ${set.join(
        ', '
      )} ` + '(they are for a developer install, local-app/README.md)'
    );
  }
}

/**
 * The path with every existing part resolved: symbolic links followed, and
 * (realpathSync.native) the letter case as it is on disk. On a
 * case-insensitive volume (macOS, Windows) ~/.PACIOLI names ~/.pacioli;
 * plain realpathSync keeps the case it was given.
 */
function realish(p) {
  let head = path.resolve(p);
  const tail = [];
  while (!fs.existsSync(head)) {
    const parent = path.dirname(head);
    if (parent === head) break;
    tail.unshift(path.basename(head));
    head = parent;
  }
  return path.join(fs.realpathSync.native(head), ...tail);
}

/**
 * Whether child is parent or below it, comparing without letter case (and in
 * one Unicode form). The parts that do not exist yet have no on-disk case,
 * and a volume may be case-insensitive; on a case-sensitive one this only
 * refuses more (~/.PACIOLI as well), never less.
 */
function inside(child, parent) {
  const fold = (p) => p.normalize('NFC').toLowerCase();
  const rel = path.relative(fold(parent), fold(child));
  // Outside is exactly ".." or "../…": a folder named "..rta" is inside.
  return (
    rel === '' ||
    (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel))
  );
}

/** Refuse a data directory under ~/.pacioli or under the app folder. */
function assertDataDir(dataDir, { appRoot, home = os.homedir() }) {
  if (!path.isAbsolute(dataDir)) {
    throw new PluginModeError(
      `the host gave a relative data directory: ${dataDir}`
    );
  }
  const resolved = realish(dataDir);
  for (const forbidden of [
    path.join(home, '.pacioli'),
    realish(path.join(home, '.pacioli')),
  ]) {
    if (
      inside(resolved, forbidden) ||
      inside(path.resolve(dataDir), forbidden)
    ) {
      throw new PluginModeError(
        `refusing the data directory ${dataDir}: it is inside ${forbidden}, which belongs to a developer install`
      );
    }
  }
  if (
    appRoot &&
    (inside(resolved, realish(appRoot)) ||
      inside(path.resolve(dataDir), path.resolve(appRoot)))
  ) {
    throw new PluginModeError(
      `refusing the data directory ${dataDir}: it is inside the app folder, which an update replaces`
    );
  }
  return resolved;
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

function hostBaseUrl(env = process.env) {
  const raw =
    env.SERVER_URL?.trim() ||
    (env.SERVER_PORT ? `http://127.0.0.1:${env.SERVER_PORT}` : '');
  if (!raw) {
    throw new PluginModeError(
      'SERVER_URL is not set: is this running under RealTimeX?'
    );
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new PluginModeError(`SERVER_URL is not a URL: ${raw}`);
  }
  if (!/^https?:$/.test(url.protocol) || !LOOPBACK.has(url.hostname)) {
    throw new PluginModeError(
      `SERVER_URL must be this machine's loopback address, got ${url.origin}`
    );
  }
  return url.origin;
}

/** Ask the host for this app's data directory. */
async function hostDataDir({
  env = process.env,
  fetchImpl = globalThis.fetch,
  timeoutMs = 10000,
} = {}) {
  const appId = env.RTX_APP_ID?.trim();
  if (!appId || !/^[0-9A-Za-z._-]+$/.test(appId)) {
    throw new PluginModeError(
      'RTX_APP_ID is not set: start Pacioli from RealTimeX (Local Apps)'
    );
  }
  const url = `${hostBaseUrl(env)}/sdk/local-apps/data-dir`;
  let res;
  try {
    res = await fetchImpl(url, {
      headers: { 'x-app-id': appId },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new PluginModeError(
      `cannot reach RealTimeX at ${url}: ${err.message}`
    );
  }
  let body = null;
  try {
    body = await res.json();
  } catch {}
  if (!res.ok || !body?.success || typeof body.dataDir !== 'string') {
    throw new PluginModeError(
      `RealTimeX did not give a data directory (${res.status}${
        body?.error ? `: ${body.error}` : ''
      })`
    );
  }
  return body.dataDir;
}

/**
 * Everything a plugin start needs: checks the environment, asks the host,
 * checks and creates the data directory (0700).
 */
async function pluginDataDir({
  appRoot,
  env = process.env,
  home = os.homedir(),
  fetchImpl,
} = {}) {
  assertNoOverrides(env);
  const given = await hostDataDir({ env, fetchImpl });
  const dataDir = assertDataDir(given, { appRoot, home });
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dataDir, 0o700);
  // Checked again now that it exists: a symbolic link created meanwhile.
  return assertDataDir(dataDir, { appRoot, home });
}

/**
 * #25: a plugin install creates its company on the setup page
 * (PACIOLI_COMPANY_SETUP=page): the Human picks the country, name and year
 * there, and agents wait on get_setup_status. A value already in the
 * environment wins, so an install can still pin "env". Returns the mode in
 * effect, and sets it on `env`.
 */
function applyCompanySetupDefault(env = process.env) {
  if (
    env.PACIOLI_COMPANY_SETUP === undefined ||
    env.PACIOLI_COMPANY_SETUP.trim() === ''
  ) {
    env.PACIOLI_COMPANY_SETUP = 'page';
  }
  return env.PACIOLI_COMPANY_SETUP;
}

/** The module ABI the artifact's better-sqlite3 was built for. */
function assertAbi(
  record,
  abi = process.versions.modules,
  version = process.version
) {
  if (record?.abi && String(record.abi) !== String(abi)) {
    throw new PluginModeError(
      `this Pacioli build is for Node ${record.node ?? '?'} (module ABI ${
        record.abi
      }), ` +
        `but RealTimeX started it with Node ${version} (ABI ${abi}). ` +
        'Install the Pacioli plugin built for this RealTimeX version.'
    );
  }
}

module.exports = {
  FORBIDDEN_ENV,
  PLUGIN_RECORD,
  PluginModeError,
  applyCompanySetupDefault,
  assertAbi,
  assertDataDir,
  assertNoOverrides,
  hostBaseUrl,
  hostDataDir,
  isPluginMode,
  pluginDataDir,
  pluginRecord,
};
