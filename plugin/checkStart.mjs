#!/usr/bin/env node
/**
 * Issue 374: starts a built archive the way the RealTimeX host does after an
 * install or an update, and fails if it isn't healthy within the host's 30 s.
 *
 *   node plugin/checkStart.mjs <archive.tar.gz, or the folder that holds it>
 *
 * 1. The archive is unpacked into a new folder, with a space in its name, and
 *    `current` points at it (a junction on Windows).
 * 2. `node local-app/start.js --plugin` runs in `current`, on this Node. A
 *    stand-in for the host names the data folder, a new one in the same
 *    temporary folder, which is also its home: no real data is near.
 * 3. GET /api/health has to answer 200 within 30 s: from this start, waiting
 *    for its first company, with the version of this checkout's package.json.
 *    The log must not say that the compiler was needed.
 * 4. It is stopped and started once more.
 * 5. One of the scripts that check a company file, `books:unposted`, runs as
 *    package.json says, on a file with nothing in it.
 *
 * It prints the seconds and the memory of both starts. Only the 30 s are a
 * limit: the machines differ. CI runs it for every platform
 * (.github/workflows/plugin.yml). Local only: nothing is installed.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** RealTimeX waits this long for a new version (plugin/README.md). */
const LIMIT_S = 30;
const APP_ID = 'check-start';
const windows = process.platform === 'win32';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = (...file) =>
  JSON.parse(fs.readFileSync(path.join(root, ...file), 'utf8'));
const host = json('server', 'tests', 'fixtures', 'realtimexHost.json');
const version = json('package.json').pacioliVersion;
const log = (m) => console.log(`[check start] ${m}`);

function archiveOf(given) {
  if (!given) throw new Error('name the archive, or the folder that holds it');
  if (!fs.statSync(given).isDirectory()) return path.resolve(given);
  const found = fs.readdirSync(given).filter((f) => f.endsWith('.tar.gz'));
  if (found.length !== 1)
    throw new Error(`${given} holds ${found.length} archives, not one`);
  return path.resolve(given, found[0]);
}

function unpack(archive, folder) {
  fs.mkdirSync(folder, { recursive: true });
  // From stdin: GNU tar (Git's, on Windows) reads "D:\…" as another host.
  const fd = fs.openSync(archive, 'r');
  try {
    const stdio = [fd, 'inherit', 'inherit'];
    execFileSync('tar', ['-xzf', '-'], { cwd: folder, stdio });
  } finally {
    fs.closeSync(fd);
  }
}

const listen = (server) =>
  new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });

async function freePort() {
  const server = http.createServer();
  const port = await listen(server);
  await new Promise((done) => server.close(done));
  return port;
}

/** The process's memory in MB: its peak, or on macOS what it holds now. */
function memory(pid) {
  try {
    if (process.platform === 'linux') {
      const status = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
      return Number(/VmHWM:\s+(\d+) kB/.exec(status)[1]) / 1024;
    }
    const [command, args, unit] = windows
      ? [
          'powershell',
          [
            '-NoProfile',
            '-Command',
            `(Get-Process -Id ${pid}).PeakWorkingSet64`,
          ],
          1024 * 1024,
        ]
      : ['ps', ['-o', 'rss=', '-p', String(pid)], 1024];
    return Number(execFileSync(command, args, { encoding: 'utf8' })) / unit;
  } catch {
    return NaN;
  }
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function health(port) {
  try {
    const answer = await fetch(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(2000),
    });
    return { status: answer.status, body: await answer.json() };
  } catch {
    return null;
  }
}

/** One start; what is wrong with it, in words. */
async function start(name, { home, current, sdkPort }) {
  const port = await freePort();
  // Nothing of the caller's but what a process needs to run at all.
  const env = {
    HOME: home,
    USERPROFILE: home,
    [host.env.appId]: APP_ID,
    RTX_APP_NAME: 'pacioli',
    [host.env.port]: String(port),
    [host.env.serverUrl]: `http://127.0.0.1:${sdkPort}`,
  };
  for (const key of ['PATH', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'ComSpec'])
    if (process.env[key]) env[key] = process.env[key];

  const began = performance.now();
  const seconds = () => (performance.now() - began) / 1000;
  const args = ['local-app/start.js', '--plugin'];
  const child = spawn(process.execPath, args, { cwd: current, env });
  let output = '';
  let gone = false;
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (d) => (output += d));
  const ended = new Promise((done) =>
    child.on('close', (code) => {
      gone = true;
      done(code);
    })
  );

  let answer = null;
  while (!gone && answer?.status !== 200 && seconds() < LIMIT_S) {
    answer = await health(port);
    if (answer?.status !== 200) await wait(100);
  }
  const took = seconds();
  const megabytes = gone ? NaN : memory(child.pid);
  if (!gone) child.kill('SIGTERM');
  const hard = setTimeout(() => child.kill('SIGKILL'), 5000);
  await ended;
  clearTimeout(hard);

  const problems = [];
  const { status, body } = answer ?? {};
  if (status !== 200 || took > LIMIT_S)
    problems.push(`not healthy within ${LIMIT_S} s`);
  else {
    if (body.rtx?.appId !== APP_ID) problems.push('another app answered');
    if (body.setupNeeded !== true)
      problems.push("it doesn't wait for its first company");
    if (body.version !== version)
      problems.push(`its version is ${body.version}, not ${version}`);
  }
  if (/makes this start slower/.test(output))
    problems.push('it needed the compiler');
  log(
    `${name}: ${took.toFixed(1)} s, ${
      Number.isNaN(megabytes) ? 'memory not read' : `${megabytes.toFixed(0)} MB`
    }${problems.length ? `: ${problems.join('; ')}` : ''}`
  );
  if (problems.length) console.log(output);
  return problems;
}

/** What `yarn books:unposted --db <file>` runs, by the system's own shell. */
function script({ folder, current }) {
  const file = path.join(folder, 'nothing in it.db');
  fs.writeFileSync(file, '');
  const { scripts } = JSON.parse(
    fs.readFileSync(path.join(current, 'package.json'), 'utf8')
  );
  const { status, stdout, stderr } = spawnSync(
    `${scripts['books:unposted']} --db "${file}"`,
    { cwd: current, shell: true, encoding: 'utf8', timeout: LIMIT_S * 1000 }
  );
  const ran = status === 0 && stdout.startsWith('0 submitted document(s)');
  log(`books:unposted: ${ran ? 'ran' : `rc ${status}: ${stdout}${stderr}`}`);
  return ran ? [] : ["books:unposted doesn't run"];
}

const archive = archiveOf(process.argv[2]);
const folder = fs.realpathSync.native(
  fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli check start '))
);
const home = path.join(folder, 'home');
const app = path.join(folder, 'app folder');
const current = path.join(folder, 'current');
const data = path.join(home, ...host.dataDir.underHome, APP_ID);
fs.mkdirSync(data, { recursive: true });
log(`${path.basename(archive)} on ${process.platform} ${process.arch}`);
unpack(archive, app);
fs.symlinkSync(app, current, windows ? 'junction' : 'dir');

const problems = [];
if (!fs.existsSync(path.join(app, 'translated', 'index.json')))
  problems.push('the build translated nothing');
const sdk = http.createServer((req, res) => {
  const known =
    req.url === host.dataDir.path &&
    req.headers[host.dataDir.appIdHeader] === APP_ID;
  res.writeHead(known ? 200 : 404, { 'content-type': 'application/json' });
  res.end(JSON.stringify(known ? { success: true, dataDir: data } : {}));
});
const sdkPort = await listen(sdk);
for (const name of ['first start', 'second start'])
  problems.push(...(await start(name, { home, current, sdkPort })));
problems.push(...script({ folder, current }));
sdk.closeAllConnections();
sdk.close();

if (problems.length) {
  log(`FAIL: ${problems.join('; ')} (left in ${folder})`);
  process.exitCode = 1;
} else {
  log('PASS');
  try {
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  } catch (error) {
    log(`could not remove ${folder}: ${error.message}`);
  }
}
