#!/usr/bin/env node
/**
 * Pacioli as a RealTimeX Local App: `npm run start` (a source folder the
 * host runs), or `node local-app/start.js` from the Pacioli plugin's
 * artifact (plugin mode, local-app/plugin.js).
 *
 * Contract (same shape as Signals, docs/local-app.md):
 *   port      --port, else RTX_PORT, else PORT, else PACIOLI_PORT, else 7430
 *   health    GET /api/health → { status: "ok", app: "pacioli", rtx, runtime, ... }
 *   home      GET / (the approval UI, built into ui/dist); GET /api is a JSON index
 *   data dir  developer install: PACIOLI_DATA_DIR, else ~/.pacioli
 *             plugin install: the host's per-app folder, nothing else
 *             (company file pacioli.books.db, approver token approver.token)
 *   runtime   developer install: the RealTimeX host's Node 24.22.2 / module
 *             ABI 137 (the only Node Pacioli supports), or the Node
 *             PACIOLI_NODE names.
 *             plugin install: the host's Node, which must match the ABI the
 *             artifact was built for.
 *
 * Approver token: PACIOLI_APPROVER_TOKEN if set, else the contents of
 * PACIOLI_APPROVER_TOKEN_FILE (default <data dir>/approver.token), created
 * with mode 0600 on first start; a file other users can read stops the
 * start (#46). `yarn approvals` reads the same file. A
 * plugin install shows it to the Human once (the setup page claims it,
 * server/routes/setup.ts), and takes it from the data folder only.
 *
 * Agent tool token (#46): PACIOLI_AGENT_TOOL_TOKEN if set, else the contents
 * of <data dir>/agent.token, created with mode 0600 on first start and never
 * overwritten. main's agent sends it on every call: a new company asks for it
 * from the first one (issue 372), and so do several companies. Only an older
 * company, alone, may still answer without it on the loopback address. It is
 * the agent's own credential and must differ from the approver token (the
 * start refuses).
 *
 * Company setup: a plugin install sets PACIOLI_COMPANY_SETUP=page unless the
 * environment sets it, so its first run waits for the Human to create the
 * company on the setup page (server/README.md). A developer install keeps
 * the server's default ("env").
 *
 * Before the server opens the company file, a build (local-app/build.mjs or
 * the plugin) that did not open it last backs it up (local-app/backup.js).
 */
/* eslint-disable */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOST_ABI = '137'; // Node 24.22.2, the RealTimeX host's managed runtime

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
const plugin = require('./plugin');
const pluginMode = plugin.isPluginMode(root);

if (pluginMode) {
  try {
    plugin.assertNoOverrides();
  } catch (err) {
    fail(err.message);
  }
  // #25: the Human creates the company on the setup page; an
  // environment value (e.g. "env") wins.
  plugin.applyCompanySetupDefault();
}

/*
 * PACIOLI_NODE (developer install): the Node binary to run on, when it is
 * not the one npm runs (Pacioli RTA pins Node 24.22.2 this way).
 * A source Local App is started as `npm run start` with whatever npm the
 * host finds, which may belong to another Node; re-run this launcher under
 * PACIOLI_NODE then, forwarding signals and the exit code.
 */
const wanted = process.env.PACIOLI_NODE?.trim();
if (
  !pluginMode &&
  wanted &&
  fs.realpathSync(path.resolve(wanted)) !== fs.realpathSync(process.execPath)
) {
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

async function main() {
  /* runtime */
  const abi = process.versions.modules;
  if (pluginMode) {
    try {
      plugin.assertAbi(plugin.pluginRecord(root));
    } catch (err) {
      fail(err.message);
    }
  } else if (abi !== HOST_ABI && !process.env.PACIOLI_NODE) {
    // A Node chosen with PACIOLI_NODE is deliberate: no warning.
    console.warn(
      `[pacioli] running on Node ${process.version} (ABI ${abi}); the RealTimeX host runs Node 24.22.2 (ABI ${HOST_ABI}).`
    );
  }
  let Database;
  try {
    Database = require(path.join(root, 'node_modules', 'better-sqlite3'));
    new Database(':memory:').close();
  } catch (err) {
    fail(
      `better-sqlite3 does not load on Node ${process.version} (ABI ${abi}): ${
        err.message.split('\n')[0]
      }\n` +
        `  Build the app for this Node with: node local-app/build.mjs --node ${process.execPath}\n` +
        `  (or run \`npm rebuild better-sqlite3\` with this Node in ${root}).`
    );
  }

  /* port */
  const port =
    argValue('port') ??
    process.env.RTX_PORT ??
    process.env.PORT ??
    process.env.PACIOLI_PORT ??
    '7430';
  if (!/^\d+$/.test(String(port)) || Number(port) > 65535) {
    fail(`invalid port "${port}"`);
  }

  /* data dir and company file */
  let dataDir;
  if (pluginMode) {
    try {
      dataDir = await plugin.pluginDataDir({ appRoot: root });
    } catch (err) {
      fail(err.message);
    }
  } else {
    dataDir = path.resolve(
      process.env.PACIOLI_DATA_DIR?.trim() ||
        path.join(os.homedir(), '.pacioli')
    );
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  }
  const dbPath = pluginMode
    ? path.join(dataDir, 'pacioli.books.db')
    : path.resolve(
        process.env.PACIOLI_DB?.trim() || path.join(dataDir, 'pacioli.books.db')
      );

  /* approver token */
  let tokenSource = 'env PACIOLI_APPROVER_TOKEN';
  // #68 (lead r99): set only when this start made main a new approver key;
  // the server then closes an alert for the old one leaked to the agent
  // tools before now (server/agentRefusals.ts). Never taken from outside.
  delete process.env.PACIOLI_APPROVER_TOKEN_CREATED_AT;
  if (!process.env.PACIOLI_APPROVER_TOKEN?.trim()) {
    const tokenFile = pluginMode
      ? path.join(dataDir, 'approver.token')
      : path.resolve(
          process.env.PACIOLI_APPROVER_TOKEN_FILE?.trim() ||
            path.join(dataDir, 'approver.token')
        );
    try {
      fs.writeFileSync(
        tokenFile,
        crypto.randomBytes(32).toString('hex') + '\n',
        { flag: 'wx', mode: 0o600 }
      );
      console.log(`[pacioli] created approver token ${tokenFile} (mode 0600)`);
      process.env.PACIOLI_APPROVER_TOKEN_CREATED_AT = new Date().toISOString();
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
    // #46 (lead r60): a token other users can read lets them approve
    // postings, so a readable file stops the start, as for agent.token.
    // The launcher makes it 0600; only a hand-made file stops here.
    const approverMode = fs.statSync(tokenFile).mode & 0o777;
    if (process.platform !== 'win32' && approverMode & 0o077)
      fail(
        `the approver token ${tokenFile} can be read by other users (mode ${approverMode.toString(8)}): chmod 600 ${tokenFile}`
      );
    process.env.PACIOLI_APPROVER_TOKEN = fs
      .readFileSync(tokenFile, 'utf8')
      .trim();
    tokenSource = tokenFile;
    // The file in use, so the sign-in page can name it (GET /api/sign-in-help;
    // the path only, never the token).
    process.env.PACIOLI_APPROVER_TOKEN_FILE = tokenFile;
  } else {
    // From the environment: no file to name.
    delete process.env.PACIOLI_APPROVER_TOKEN_FILE;
  }
  /* agent tool token: main's own (#46, lead r59) */
  // An older company, alone, may need no token on the loopback address; with
  // several, every agent call names its company with that company's agent
  // token, so main needs one too. Made once, like the approver token; the
  // env wins; the path is logged, never the token.
  let agentSource = 'env PACIOLI_AGENT_TOOL_TOKEN';
  if (!process.env.PACIOLI_AGENT_TOOL_TOKEN?.trim()) {
    const agentFile = path.join(dataDir, 'agent.token');
    try {
      fs.writeFileSync(
        agentFile,
        crypto.randomBytes(32).toString('hex') + '\n',
        { flag: 'wx', mode: 0o600 }
      );
      console.log(`[pacioli] created agent token ${agentFile} (mode 0600)`);
    } catch (err) {
      if (err.code !== 'EEXIST')
        fail(`cannot create the agent token ${agentFile}: ${err.message}`);
    }
    let agent = '';
    try {
      const mode = fs.statSync(agentFile).mode & 0o777;
      if (process.platform !== 'win32' && mode & 0o077)
        fail(
          `the agent token ${agentFile} can be read by other users (mode ${mode.toString(8)}): chmod 600 ${agentFile}, or move it away for a new one`
        );
      agent = fs.readFileSync(agentFile, 'utf8').trim();
    } catch (err) {
      fail(`cannot read the agent token ${agentFile}: ${err.message}`);
    }
    if (agent.length < 24)
      fail(
        `the agent token ${agentFile} is empty or shorter than 24 characters: move it away for a new one`
      );
    process.env.PACIOLI_AGENT_TOOL_TOKEN = agent;
    agentSource = agentFile;
    // The file in use, for the start's words (issue 372); never the token.
    process.env.PACIOLI_AGENT_TOOL_TOKEN_FILE = agentFile;
  } else {
    // From the environment: no file to name.
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN_FILE;
  }
  if (
    process.env.PACIOLI_AGENT_TOOL_TOKEN.trim() ===
    process.env.PACIOLI_APPROVER_TOKEN.trim()
  )
    fail(
      'the approver token and the agent token are the same: they must differ (the agent must not hold the approver credential)'
    );
  // #65 (agent-dev r117 note 2): never of a cashier's shape.
  for (const [name, value] of [
    ['approver', process.env.PACIOLI_APPROVER_TOKEN],
    ['agent', process.env.PACIOLI_AGENT_TOOL_TOKEN],
  ])
    if (value.trim().startsWith('pacioli-cashier-'))
      fail(
        `the ${name} token starts with pacioli-cashier-, the prefix of a cashier's till sign-in: move it away for a new one`
      );

  // The owner's release for one showing through a web server: its records
  // stay in the data folder (server/keyRelease.ts).
  process.env.PACIOLI_KEY_RELEASE_DIR = dataDir;

  if (pluginMode) {
    // The Human is shown the token once, at /setup; this file records when.
    process.env.PACIOLI_SETUP_CLAIM_FILE = path.join(
      dataDir,
      'approver.claimed'
    );
  }

  /* back up the company file before a new build opens it */
  try {
    const { backupBeforeOpen } = require('./backup');
    const { backup, reason } = await backupBeforeOpen({
      dataDir,
      dbPath,
      appRoot: root,
      Database,
    });
    console.log(
      backup
        ? `[pacioli] backed up the company file to ${backup} (${reason})`
        : `[pacioli] no backup: ${reason}`
    );
  } catch (err) {
    fail(`not opening the company file: ${err.message}`);
  }

  /* #46 P2: each further company's file too, with its own last-opened.json
     (<dataDir>/companies/<id>/), as main's above. */
  try {
    const { backupCompanyFolders } = require('./backup');
    const done = await backupCompanyFolders({ dataDir: path.dirname(dbPath), appRoot: root, Database });
    for (const { id, backup, reason } of done)
      console.log(
        backup ? `[pacioli] backed up company ${id} to ${backup} (${reason})` : `[pacioli] company ${id}: no backup: ${reason}`
      );
  } catch (err) {
    fail(`not opening the company files: ${err.message}`);
  }

  process.env.PACIOLI_PORT = String(port);
  process.env.PACIOLI_DB = dbPath;
  console.log(
    `[pacioli] ${pluginMode ? 'plugin' : 'local app'}: node ${
      process.version
    } (ABI ${abi}), port ${port}, ` +
      `company ${dbPath}, approver token from ${tokenSource}, agent token from ${agentSource}` +
      (process.env.RTX_APP_ID
        ? `, RealTimeX app ${process.env.RTX_APP_ID}`
        : '')
  );

  // server/start.js reads an optional entry point from argv[2].
  process.argv = process.argv.slice(0, 2);
  require(path.join(root, 'server', 'start.js'));
}

main().catch((err) => fail(err.stack || err.message));
