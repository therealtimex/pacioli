/**
 * Issue 372: a company made at the start, from the environment, asks for the
 * agent's key from the first call, as one made on the setup page does
 * (issue 363). Existing companies stay as they are. And the owner reads when
 * a call last came without the key, answered or refused.
 *
 * Synthetic companies in the run's temp folder only (shared rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { agentKeyWords } from '../agentKeyMemory';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const OWNER = 'main-approver-token-for-key-at-start-000001';
const AGENT = 'main-agent-token-for-key-at-start-0000000001';
const VARS = [
  'PACIOLI_APPROVER_TOKEN',
  'PACIOLI_AGENT_TOOL_TOKEN',
  'PACIOLI_AGENT_TOOL_TOKEN_FILE',
] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const who = { approverId: 'Sample Owner', reason: 'synthetic test' };
const newDir = () =>
  fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-key-start-'));

let running: RunningServer | null = null;
async function start(dir: string | null, agent: string | null = AGENT) {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN_FILE;
  if (agent === null) delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  else process.env.PACIOLI_AGENT_TOOL_TOKEN = agent;
  running = await startServer({
    port: 0,
    dbPath: dir ? path.join(dir, 'pacioli.books.db') : ':memory:',
    newCompany: { companyName: 'Synthetic Start Co', country: 'Vietnam' },
  });
}
async function stop() {
  await running?.close();
  running = null;
}
async function send(
  method: string,
  p: string,
  token?: string | null,
  body?: unknown
): Promise<{ status: number; json: Any }> {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as Any };
}
const tool = (name: string, token?: string | null, input: Any = {}) =>
  send('POST', `/api/agent-tools/${name}`, token, input);
const access = async () =>
  (await send('GET', '/api/agent-access', OWNER)).json.company;
const always = (on: boolean) =>
  send('POST', '/api/agent-access/always', OWNER, { always: on, ...who });

test('issue 372: a company made at the start asks for the key', async (t) => {
  const dir = newDir();
  for (const where of [null, dir]) {
    const what = where ? 'in a file' : 'in memory';
    await start(where);
    const refused = await tool('get_company_context');
    t.equal(refused.status, 401, `${what}: no key, refused`);
    t.equal(refused.json.details?.reason, 'agent_key_always', `${what}: why`);
    t.equal(
      (await tool('get_company_context', AGENT)).status,
      200,
      `${what}: with the key`
    );
    t.equal((await access()).key.stored, 'on', `${what}: the owner reads it`);
    await stop();
  }
  // Turned off by the owner: the next start changes nothing.
  await start(dir);
  t.equal((await access()).key.stored, 'on', 'on at the next start');
  t.equal((await always(false)).status, 200, 'the owner turns it off');
  await stop();
  await start(dir);
  t.equal((await access()).key.stored, 'off', 'and it stays off');
  t.equal((await tool('get_company_context')).status, 200, 'no key needed');
  await stop();
});

test('issue 372: without an agent key, and an existing company', async (t) => {
  const dir = newDir();
  await start(dir, null);
  t.equal((await access()).key.stored, null, 'no key: nothing is set');
  t.ok(
    (await agentKeyWords()).includes('any program on this computer can read'),
    'and the start says what that means'
  );
  await stop();
  await start(dir);
  t.equal(
    (await access()).key.stored,
    null,
    'a company that exists: nothing changes by itself'
  );
  t.equal((await tool('get_company_context')).status, 200, 'as before');
  await stop();
});

test('issue 372: the start says where the key is, never the key', async (t) => {
  await start(newDir());
  const plain = await agentKeyWords();
  t.ok(plain.includes('is in PACIOLI_AGENT_TOOL_TOKEN;'), plain);
  process.env.PACIOLI_AGENT_TOOL_TOKEN_FILE = '/sample/agent.token';
  const file = await agentKeyWords();
  t.ok(file.includes('is in /sample/agent.token;'), file);
  t.notOk((plain + file).includes(AGENT), 'the key itself isn’t said');
  await always(false);
  t.ok(
    (await agentKeyWords()).includes('could not be turned on'),
    'not on: it doesn’t say that it is'
  );
  await stop();
});

test('issue 372: when a call last came without the key', async (t) => {
  const dir = newDir();
  await start(dir);
  const last = async () => (await access()).withoutKey;
  t.equal(await last(), null, 'none yet');
  await tool('get_company_context', AGENT);
  await send('GET', '/api/agent-tools');
  await tool('get_company_context', OWNER);
  t.equal(
    await last(),
    null,
    'not one with the key, the bare tool list, or the approver’s key'
  );
  await tool('get_company_context');
  const refused = await last();
  t.equal(refused?.answered, false, 'refused: said as refused');
  t.ok(Math.abs(Date.now() - Date.parse(refused.at)) < 60000, 'with its time');
  await tool('get_company_context', AGENT);
  t.deepEqual(await last(), refused, 'a call with the key leaves it');

  await always(false);
  const cases: [string, string | null, Any][] = [
    ['get_company_context', null, {}],
    ['get_company_context', 'another-key', {}],
    ['get_party_ledger', null, { wrong: true }],
  ];
  for (const [name, key, input] of cases) {
    const h = await last();
    await new Promise((r) => setTimeout(r, 5));
    const r = await tool(name, key, input);
    const now = await last();
    t.equal(now?.answered, true, `${name}, ${key ?? 'no key'}: ${r.status}`);
    t.ok(now.at > h.at, 'with its own time');
  }
  const kept = await last();
  await new Promise((r) => setTimeout(r, 5));
  t.equal((await send('GET', '/api/agent-tools')).status, 200, 'the bare list');
  t.deepEqual(await last(), kept, 'answered, and not counted');
  await stop();
  const file = path.join(dir, 'agent-refusals.json');
  const text = fs.readFileSync(file, 'utf8');
  t.notOk(text.includes('another-key'), 'what was sent is not kept');
  await start(dir);
  t.deepEqual(await last(), kept, 'kept over a restart');
  await stop();

  const put = async (withoutKey: unknown) => {
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(text), withoutKey }));
    await start(dir);
    const v = await last();
    await stop();
    return v;
  };
  t.equal(await put('yes'), null, 'a value it didn’t write: dropped');
  t.equal(await put({ at: '2026', answered: true }), null, 'nor a bare year');
  const ahead = await put({ at: '2099-01-01T00:00:00.000Z', answered: true });
  t.ok(Date.parse(ahead.at) <= Date.now(), 'a time ahead of now: now');
  t.equal((await put(undefined)) ?? null, null, 'an older file has none');
});

test('issue 372: cleanup', async (t) => {
  await stop();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  t.end();
});
