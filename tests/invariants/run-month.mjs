#!/usr/bin/env node
/**
 * One command for the invariants: fresh company -> month scenario over
 * HTTP -> invariant checks 1-9, 11 and the HTTP half of 13 (with replay +
 * probe) -> scenario re-run -> invariants again -> server stopped -> the
 * in-process half of 13 (gate-inprocess.ts) on a copy of the company. Run from the repository root (needs server/ and
 * agent-tools/scenario.mjs, i.e. spike/agent-api or master after the merge).
 * Uses $PACIOLI_APPROVER_TOKEN / $PACIOLI_AGENT_TOOL_TOKEN if set, otherwise
 * generates both for the run.
 *
 *   node tests/invariants/run-month.mjs [--month 2026-10] [--country "United States"|India|Japan|Vietnam] [--port 17439] [--keep]
 *        [--compare-tz Pacific/Kiritimati]
 *
 * --compare-tz runs the same month again on a second fresh company with the
 * server and scenario under that TZ (port + 1), with every check, then
 * compares the two companies row by row (invariant 10, compare-tz.mjs).
 *
 * Starts its own server on a new temp `.books.db`, stops it (by PID) at the
 * end. --keep leaves the temp directory for inspection. Exit 0 = all passed.
 * The scenario must post >= 3 sales and >= 1 purchase credit notes, >= 1 of
 * them partial (Spike 03 scenario v3; --expect-credit-notes S,P,PARTIAL to
 * change, 0,0,0 to skip), and import >= 40 bank statement lines
 * (--expect-bank-lines N, 0 to skip).
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const VALUED = ['--month', '--country', '--port', '--compare-tz', '--expect-credit-notes', '--expect-bank-lines'];
const KNOWN = new Set([...VALUED, '--keep']);
const unknown = args.filter((a, i) => a.startsWith('-') && !KNOWN.has(a) && !(i > 0 && VALUED.includes(args[i - 1])));
if (unknown.length || args.includes('-h') || args.includes('--help')) {
  // Print usage and start nothing (no server, no port use).
  const head = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0];
  if (unknown.length && !unknown.some((a) => a === '-h' || a === '--help')) console.error(`error: unknown option ${unknown.join(' ')}\n`);
  console.error(head.replace(/^#!.*\n\/\*\*\n?/, '').replace(/^ \* ?/gm, ''));
  process.exit(unknown.length && !unknown.some((a) => a === '-h' || a === '--help') ? 2 : 0);
}
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const month = opt('month', '2026-10');
const country = opt('country', 'United States');
const port = opt('port', '17439');
const keep = args.includes('--keep');
const compareTz = opt('compare-tz', null);
const expectCn = opt('expect-credit-notes', '3,1,1');
// Spike 03 scenario v3: a bank statement of >= 40 lines (0 on a branch without the bank half).
const expectBank = opt('expect-bank-lines', '40');
const root = process.cwd();

for (const f of ['server/start.js', 'agent-tools/scenario.mjs']) {
  if (!fs.existsSync(path.join(root, f))) {
    console.error(`error: ${f} not found; run from the repository root of a branch with the server and scenario`);
    process.exit(2);
  }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-invariants-'));
const db = path.join(dir, 'company.books.db');
const base = `http://127.0.0.1:${port}`;
const log = fs.openSync(path.join(dir, 'server.log'), 'a');

function run(cmd, argv, env = {}, onLine) {
  return new Promise((resolve) => {
    const p = spawn(cmd, argv, { cwd: root, stdio: ['ignore', onLine ? 'pipe' : 'inherit', 'inherit'], env: { ...process.env, ...env } });
    if (onLine) {
      p.stdout.setEncoding('utf8');
      p.stdout.on('data', (chunk) => {
        process.stdout.write(chunk);
        for (const line of chunk.split('\n')) onLine(line);
      });
    }
    p.on('exit', (code) => resolve(code ?? 1));
  });
}

// Whatever has the port may take the call and never answer.
const soon = () => ({ signal: AbortSignal.timeout(10_000) });

// As long as a spec gives this start (server/tests/serverStart.ts), and why.
async function waitHealthy(server, ms = 300_000) {
  const end = Date.now() + ms;
  while (Date.now() < end && server.exitCode === null && server.signalCode === null) {
    try {
      const r = await fetch(`${base}/health`, soon());
      if (r.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

try {
  await fetch(`${base}/health`, soon());
  console.error(`error: something already listens on ${base}; pick another --port`);
  process.exit(2);
} catch {
  /* port free */
}

// Spike 02: posting needs approvals decided with the approver token; the
// scenario and the probe play the approver as a separate client. Use the
// caller's tokens if set, else fresh random ones for this run only.
const token = () => crypto.randomBytes(32).toString('hex');
const tokens = {
  PACIOLI_APPROVER_TOKEN: process.env.PACIOLI_APPROVER_TOKEN?.trim() || token(),
  PACIOLI_AGENT_TOOL_TOKEN: process.env.PACIOLI_AGENT_TOOL_TOKEN?.trim() || token(),
};
Object.assign(process.env, tokens);

console.log(`[invariants] company ${db} (${country}), month ${month}, ${base}`);
const server = spawn(process.execPath, ['server/start.js'], {
  cwd: root,
  stdio: ['ignore', log, log],
  env: { ...process.env, PACIOLI_DB: db, PACIOLI_PORT: port, PACIOLI_COUNTRY: country },
});

let code = 1;
try {
  if (!(await waitHealthy(server))) {
    const ended = server.exitCode ?? server.signalCode;
    const said = fs.readFileSync(path.join(dir, 'server.log'), 'utf8').slice(-2000);
    throw new Error(`server did not become healthy (${ended === null ? 'still running' : `it ended: ${ended}`}); see ${dir}/server.log: ${said || 'nothing'}`);
  }
  const scenario = ['agent-tools/scenario.mjs', '--base-url', base, '--month', month, '--quiet'];
  const check = [path.join(here, 'check-invariants.mjs'), '--db', db, '--base-url', base, '--month', month, '--expect-credit-notes', expectCn, '--expect-bank-lines', expectBank];

  const steps = [
    ['scenario run 1', process.execPath, [...scenario, '--out', path.join(dir, 'run1.json')]],
    [`invariants 1-9, 11, 13 over HTTP (+ replay of every write, + live approval/refusal/credit-note probe)`, process.execPath, [...check, '--replay', '--probe']],
    ['scenario run 2 (every write must replay)', process.execPath, [...scenario, '--out', path.join(dir, 'run2.json')]],
    ['invariants after re-run', process.execPath, [...check, '--replay']],
  ];
  code = 0;
  for (const [name, cmd, argv] of steps) {
    console.log(`\n[invariants] ${name}`);
    const c = await run(cmd, argv);
    if (c !== 0) {
      console.log(`[invariants] step failed (exit ${c}): ${name}`);
      code = 1;
      break;
    }
  }
} catch (err) {
  console.error(`error: ${err.message}`);
  code = 2;
} finally {
  if (server.exitCode === null && server.signalCode === null) {
    const gone = new Promise((r) => server.on('exit', r));
    server.kill('SIGINT');
    await gone;
  }
}

// 13, in-process half: on a copy of the company, with the server stopped.
if (code === 0) {
  console.log('\n[invariants] 13: in-process posting attempts (server Fyo with its gate; a Fyo with no gate) on a copy');
  const copy = path.join(dir, 'gate-copy.books.db');
  fs.copyFileSync(db, copy);
  const c = await run(process.execPath, ['--no-warnings', '-r', 'ts-node/register', '-r', 'tsconfig-paths/register', path.join(here, 'gate-inprocess.ts'), '--db', copy], {
    TS_NODE_TRANSPILE_ONLY: 'true',
    TS_NODE_COMPILER_OPTIONS: JSON.stringify({ module: 'commonjs', importHelpers: false }),
  });
  if (c !== 0) {
    console.log(`[invariants] step failed (exit ${c}): 13 in-process`);
    code = 1;
  }
}

// 10. Timezone: the same month in a second company under another TZ.
let otherDir = null;
if (code === 0 && compareTz) {
  console.log(`\n[invariants] 10: same month on a second company, server and scenario under TZ=${compareTz}`);
  const self = fileURLToPath(import.meta.url);
  const argv = [self, '--month', month, '--country', country, '--port', String(Number(port) + 1), '--keep', '--expect-credit-notes', expectCn, '--expect-bank-lines', expectBank];
  const c = await run(process.execPath, argv, { TZ: compareTz }, (line) => {
    const m = /^\[invariants\] kept (.+)$/.exec(line.trim());
    if (m) otherDir = m[1];
  });
  if (c !== 0 || !otherDir) {
    console.log(`[invariants] step failed (exit ${c}): run under TZ=${compareTz}`);
    code = 1;
  } else {
    console.log(`\n[invariants] 10: compare ${process.env.TZ || 'process TZ'} vs ${compareTz}`);
    const c2 = await run(process.execPath, [path.join(here, 'compare-tz.mjs'), '--a', db, '--b', path.join(otherDir, 'company.books.db'), '--ignore', 'keyId']);
    if (c2 !== 0) code = 1;
  }
}

for (const d of [dir, otherDir].filter(Boolean)) {
  if (!keep && code === 0) fs.rmSync(d, { recursive: true, force: true });
  else console.log(`[invariants] kept ${d}`);
}

console.log(`\n[invariants] ${code === 0 ? 'ALL PASSED' : 'FAILED'}`);
process.stdout.write('', () => process.exit(code)); // flush (async pipe on macOS)
