/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 414, asked for by name (team/task/signin/LEAD-3.md, 5a, c and g), on a
 * server that runs as it does for its owner, in a program of its own: a wrong
 * name and a wrong password can't be told apart, by words or by time; a try
 * counts although the server was killed while it was checked; and fifty wrong
 * ones at once stop nobody's work. Synthetic (rule 9).
 */
import { ChildProcess, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';

type Any = any;
const KEY = 'sign-in-server-414-approver-key-0123456789abcdef';
const NAME = 'Sample Owner';
const PASSWORD = 'river under seven bridges';
const root = path.resolve(__dirname, '..', '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-server414-'));
let child: ChildProcess | null = null;
let url = '';

/** The server's own start, on any free port; its address is what it prints. */
async function start() {
  const out: string[] = [];
  child = spawn(process.execPath, ['server/start.js'], {
    cwd: root,
    env: {
      ...process.env,
      PACIOLI_PORT: '0',
      PACIOLI_DB: path.join(dir, 'pacioli.books.db'),
      PACIOLI_COMPANY_NAME: 'Synthetic Server Co',
      PACIOLI_COUNTRY: 'Vietnam',
      PACIOLI_APPROVER_TOKEN: KEY,
      PACIOLI_AGENT_TOOL_TOKEN: 'sign-in-server-414-agent-key-0123456789abcd',
    },
  });
  const said = (d: Buffer) => void out.push(d.toString());
  child.stdout?.on('data', said);
  child.stderr?.on('data', said);
  for (let i = 0; i < 480 && child.exitCode === null; i++) {
    url = /listening on (http:\S+)/.exec(out.join(''))?.[1] ?? '';
    if (url && (await call('GET', '/api/session', KEY)).status === 200) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`the server didn't start: ${out.join('').slice(-800)}`);
}
async function kill() {
  const gone = new Promise((r) => child!.once('exit', r));
  child!.kill('SIGKILL');
  await gone;
}
async function call(method: string, p: string, key = '', body?: unknown) {
  const res = await fetch(`${url}${p}`, {
    method,
    headers: {
      ...(key ? { authorization: `Bearer ${key}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, text, json: JSON.parse(text) as Any };
}
const signIn = (name: string, password: string) =>
  call('POST', '/api/sign-in', '', { name, password });
const account = async () =>
  (await call('GET', '/api/owner-account', KEY)).json as Any;

test('414: setup', async (t) => {
  await start();
  const { json } = await call('POST', '/api/owner-account/prepare', KEY, {
    password: PASSWORD,
    fullName: NAME,
  });
  const made = await call('POST', '/api/owner-account', KEY, {
    ticket: json.ticket,
    fullName: NAME,
    approverId: NAME,
    approverKind: 'human',
    reason: 'synthetic',
  });
  t.equal(made.status, 201);
  t.equal((await signIn(NAME, PASSWORD)).status, 200);
});

test('414: a wrong name and a wrong password: the same words, the same time', async (t) => {
  const times: Record<'name' | 'password', number[]> = {
    name: [],
    password: [],
  };
  const said = new Set<string>();
  for (let i = 0; i < 9; i++)
    for (const what of ['name', 'password'] as const) {
      const from = process.hrtime.bigint();
      const { status, text } =
        what === 'name'
          ? await signIn(`Nobody ${i}`, 'not this one at all')
          : await signIn(NAME, 'not this one at all');
      times[what].push(Number(process.hrtime.bigint() - from) / 1e6);
      said.add(`${status} ${text}`);
      // Four wrong ones don't make anybody wait; the right one clears them.
      if (what === 'password' && i % 4 === 3) await signIn(NAME, PASSWORD);
    }
  t.equal(said.size, 1, [...said].join(' | ').slice(0, 200));
  const middle = (x: number[]) => x.sort((a, b) => a - b)[4];
  const [name, password] = [middle(times.name), middle(times.password)];
  t.ok(
    name > password * 0.6 && name < password * 1.6,
    `a wrong name ${name.toFixed(0)} ms, a wrong password ${password.toFixed(
      0
    )} ms`
  );
});

test('414: a try counts although the server was killed while it was checked', async (t) => {
  t.equal((await signIn(NAME, PASSWORD)).status, 200);
  t.equal((await account()).wrongTries, 0, 'none before');
  const list = path.join(dir, 'sign-ins.json');
  const before = fs.readFileSync(list, 'utf8');
  let answered = false;
  const trying = signIn(NAME, 'not this one at all').then(
    () => (answered = true),
    () => null
  );
  while (!answered && fs.readFileSync(list, 'utf8') === before)
    await new Promise((r) => setTimeout(r, 1));
  await kill();
  await trying;
  t.notOk(answered, 'nobody got an answer');
  await start();
  t.equal((await account()).wrongTries, 1, 'and it is counted');
  t.equal((await signIn(NAME, PASSWORD)).status, 200, 'the right one goes in');
});

test('414: fifty wrong tries at once: the books go on answering', async (t) => {
  const read = async () => {
    const from = Date.now();
    const { status } = await call('GET', '/api/approvals', KEY);
    return status === 200 ? Date.now() - from : Infinity;
  };
  const rss = () => {
    const at = `/proc/${child!.pid ?? 0}/status`;
    return fs.existsSync(at)
      ? Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(at, 'utf8'))?.[1]) / 1024
      : 0;
  };
  const before = rss();
  let most = before;
  let done = false;
  const tries = Promise.all(
    Array.from({ length: 50 }, (_, i) => signIn(`Nobody at once ${i}`, 'x'))
  ).finally(() => (done = true));
  const waits: number[] = [];
  while (!done) {
    waits.push(await read());
    most = Math.max(most, rss());
  }
  const codes = (await tries).map((r) => r.status);
  t.deepEqual(
    [...new Set(codes)].sort(),
    [401, 429],
    'wrong, or told to come again'
  );
  t.ok(waits.length > 3, `${waits.length} reads in the meantime`);
  t.ok(Math.max(...waits) < 2000, `the slowest took ${Math.max(...waits)} ms`);
  t.ok(most - before < 300, `${(most - before).toFixed(0)} MB more at most`);
  t.equal((await signIn(NAME, PASSWORD)).status, 200, 'and the owner gets in');
});

test('414: closed', async () => {
  await kill();
  fs.rmSync(dir, { recursive: true, force: true });
});
