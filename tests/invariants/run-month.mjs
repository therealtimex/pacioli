#!/usr/bin/env node
/**
 * One command for Spike 01 acceptance: fresh company -> month scenario over
 * HTTP -> all five invariant checks (with replay + probe) -> scenario re-run
 * -> invariants again. Run from the repository root (needs server/ and
 * agent-tools/scenario.mjs, i.e. spike/agent-api or master after the merge).
 *
 *   node tests/invariants/run-month.mjs [--month 2026-10] [--country "United States"] [--port 17439] [--keep]
 *
 * Starts its own server on a new temp `.books.db`, stops it (by PID) at the
 * end. --keep leaves the temp directory for inspection. Exit 0 = all passed.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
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
    ['invariants 1-5 (+ replay of every write, + live draft/submit/pay probe)', process.execPath, [...check, '--replay', '--probe']],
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
