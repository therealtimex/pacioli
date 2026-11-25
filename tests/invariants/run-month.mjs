#!/usr/bin/env node
/**
 * One command for the invariants: fresh company -> month scenario over
 * HTTP -> invariant checks 1-5, 7, 8 (with replay + probe) -> scenario re-run
 * -> invariants again. Run from the repository root (needs server/ and
 * agent-tools/scenario.mjs, i.e. spike/agent-api or master after the merge).
 * Uses $PACIOLI_APPROVER_TOKEN / $PACIOLI_AGENT_TOOL_TOKEN if set, otherwise
 * generates both for the run.
 *
 *   node tests/invariants/run-month.mjs [--month 2026-10] [--country "United States"] [--port 17439] [--keep]
 *
 * Starts its own server on a new temp `.books.db`, stops it (by PID) at the
 * end. --keep leaves the temp directory for inspection. Exit 0 = all passed.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const KNOWN = new Set(['--month', '--country', '--port', '--keep']);
const unknown = args.filter((a, i) => a.startsWith('-') && !KNOWN.has(a) && !(i > 0 && ['--month', '--country', '--port'].includes(args[i - 1])));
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

function run(cmd, argv, env = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, argv, { cwd: root, stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, ...env } });
    p.on('exit', (code) => resolve(code ?? 1));
  });
}

async function waitHealthy(ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return false;
}

try {
  await fetch(`${base}/health`);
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
  if (!(await waitHealthy())) throw new Error(`server did not become healthy; see ${dir}/server.log`);
  const scenario = ['agent-tools/scenario.mjs', '--base-url', base, '--month', month, '--quiet'];
  const check = [path.join(here, 'check-invariants.mjs'), '--db', db, '--base-url', base, '--month', month];

  const steps = [
    ['scenario run 1', process.execPath, [...scenario, '--out', path.join(dir, 'run1.json')]],
    ['invariants 1-5, 7, 8 (+ replay of every write, + live approval/refusal probe)', process.execPath, [...check, '--replay', '--probe']],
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
  server.kill('SIGINT');
  await new Promise((r) => server.on('exit', r));
  if (!keep && code === 0) fs.rmSync(dir, { recursive: true, force: true });
  else console.log(`[invariants] kept ${dir}`);
}

console.log(`\n[invariants] ${code === 0 ? 'ALL PASSED' : 'FAILED'}`);
process.exit(code);
