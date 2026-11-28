#!/usr/bin/env node
/**
 * Pacioli as a RealTimeX Local App: `npm run start` (what the host runs for
 * a source folder whose package.json has a start script).
 *
 * Contract (same shape as Signals, docs/local-app.md):
 *   port      --port, else RTX_PORT, else PORT, else PACIOLI_PORT, else 7430
 *   health    GET /api/health → { status: "ok", app: "pacioli", rtx, runtime, ... }
 *   home      GET / (the approval UI, built into ui/dist); GET /api is a JSON index
 *   data dir  PACIOLI_DATA_DIR, else ~/.pacioli  (company file pacioli.books.db,
 *             approver token approver.token). PACIOLI_DB overrides the file.
 *   runtime   Node 22.16 / module ABI 127 (the host's managed Node). Another
 *             ABI is refused unless better-sqlite3 was built for it.
 *
 * Approver token: PACIOLI_APPROVER_TOKEN if set, else the contents of
 * PACIOLI_APPROVER_TOKEN_FILE (default <data dir>/approver.token), created
 * with mode 0600 on first start. `yarn approvals` reads the same file.
 */
/* eslint-disable */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOST_ABI = '127'; // Node 22.x, the RealTimeX host runtime

function argValue(name) {
  const i = process.argv.indexOf(`--${name}`);
  if (i !== -1 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')) {
    return process.argv[i + 1];
  }
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : undefined;
}

function fail(message) {
  console.error(`[pacioli] ${message}`);
  process.exit(1);
}

const root = path.resolve(__dirname, '..');

/*
 * PACIOLI_NODE: the Node binary to run on (the host's Node 22.16). A source
 * Local App is started as `npm run start` with whatever npm the host finds,
 * which may belong to another Node; re-run this launcher under PACIOLI_NODE
 * then, forwarding signals and the exit code.
 */
const wanted = process.env.PACIOLI_NODE?.trim();
if (wanted && fs.realpathSync(path.resolve(wanted)) !== fs.realpathSync(process.execPath)) {
  const { spawn } = require('child_process');
  console.log(`[pacioli] ${process.execPath} (${process.version}) → re-running under PACIOLI_NODE ${wanted}`);
  const child = spawn(wanted, [__filename, ...process.argv.slice(2)], { stdio: 'inherit', env: process.env });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => child.kill(signal));
  }
  child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
  child.on('error', (err) => fail(`cannot run PACIOLI_NODE ${wanted}: ${err.message}`));
  return;
}

/* runtime */
const abi = process.versions.modules;
if (abi !== HOST_ABI) {
  console.warn(
    `[pacioli] running on Node ${process.version} (ABI ${abi}); the RealTimeX host runs Node 22.16 (ABI ${HOST_ABI}).`
  );
}
try {
  const Database = require(path.join(root, 'node_modules', 'better-sqlite3'));
  new Database(':memory:').close();
} catch (err) {
  fail(
    `better-sqlite3 does not load on Node ${process.version} (ABI ${abi}): ${err.message.split('\n')[0]}\n` +
      `  Build the app for this Node with: node local-app/build.mjs --node ${process.execPath}\n` +
      `  (or run \`npm rebuild better-sqlite3\` with this Node in ${root}).`
  );
}

/* port */
const port = argValue('port') ?? process.env.RTX_PORT ?? process.env.PORT ?? process.env.PACIOLI_PORT ?? '7430';
if (!/^\d+$/.test(String(port)) || Number(port) > 65535) {
  fail(`invalid port "${port}"`);
}

/* data dir and company file */
const dataDir = path.resolve(process.env.PACIOLI_DATA_DIR?.trim() || path.join(os.homedir(), '.pacioli'));
fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
const dbPath = path.resolve(process.env.PACIOLI_DB?.trim() || path.join(dataDir, 'pacioli.books.db'));

/* approver token */
let tokenSource = 'env PACIOLI_APPROVER_TOKEN';
if (!process.env.PACIOLI_APPROVER_TOKEN?.trim()) {
  const tokenFile = path.resolve(process.env.PACIOLI_APPROVER_TOKEN_FILE?.trim() || path.join(dataDir, 'approver.token'));
  try {
    fs.writeFileSync(tokenFile, crypto.randomBytes(32).toString('hex') + '\n', { flag: 'wx', mode: 0o600 });
    console.log(`[pacioli] created approver token ${tokenFile} (mode 0600)`);
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
  process.env.PACIOLI_APPROVER_TOKEN = fs.readFileSync(tokenFile, 'utf8').trim();
  tokenSource = tokenFile;
  // The file in use, so the sign-in page can name it (GET /api/sign-in-help;
  // the path only, never the token).
  process.env.PACIOLI_APPROVER_TOKEN_FILE = tokenFile;
} else {
  // From the environment: no file to name.
  delete process.env.PACIOLI_APPROVER_TOKEN_FILE;
}

process.env.PACIOLI_PORT = String(port);
process.env.PACIOLI_DB = dbPath;
console.log(
  `[pacioli] local app: node ${process.version} (ABI ${abi}), port ${port}, company ${dbPath}, approver token from ${tokenSource}` +
    (process.env.RTX_APP_ID ? `, RealTimeX app ${process.env.RTX_APP_ID}` : '')
);

// server/start.js reads an optional entry point from argv[2].
process.argv = process.argv.slice(0, 2);
require(path.join(root, 'server', 'start.js'));
