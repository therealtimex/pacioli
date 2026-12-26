/**
 * Issue 363: "agents always need their key", a company's setting.
 *
 * 1. A company made on the setup page has it on: no key, a wrong key and
 *    the approver's key are refused, with the reason, and Home's record
 *    names it; the agent's key works. A caller named `localhost` by a proxy
 *    is no exception.
 * 2. Only the owner changes it, with a name and a reason, recorded. Off, it
 *    opens no more than before: with a cashier the key is still needed.
 * 3. An older copy put back (its own recorded "off" included) doesn't open
 *    the tools: the key stays needed until the owner decides.
 * 4. Nothing remembered: the file counts. Anything unreadable counts as on.
 * 5. An older company has nothing set and works as before; without an agent
 *    key it can't be turned on.
 * 6. The company is asked for once per call.
 * 7. A further company, archived and back.
 *
 * Synthetic companies in the run's temp folder only (shared rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { runInCompany } from '../../agent-tools/companyContext';
import { handleAgentToolsRequest } from '../../agent-tools/http';
import { mainCompany } from '../companies';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const OWNER = 'main-approver-token-for-agent-key-always-01';
const AGENT = 'main-agent-token-for-agent-key-always-00001';
const VARS = [
  'PACIOLI_APPROVER_TOKEN',
  'PACIOLI_AGENT_TOOL_TOKEN',
  'PACIOLI_COMPANY_SETUP',
] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-key-always-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const memoryFile = path.join(dir, 'agent-key-always.json');
const who = { approverId: 'Sample Owner', reason: 'synthetic test' };

let running: RunningServer | null = null;
async function start(options: Any = {}) {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  if (options.agent === null) delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  else process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath: options.dbPath ?? dbPath,
    ...(options.server ?? {}),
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
const access = async (token = OWNER) =>
  (await send('GET', '/api/agent-access', token)).json.company;
const always = (on: unknown, token: string | null = OWNER, act: Any = who) =>
  send('POST', '/api/agent-access/always', token, { always: on, ...act });
const code = (r: { json: Any }) => r.json.error?.code ?? r.json.code;

/** Refused, for the setting, in the words an older skill knows too. */
function refusedForSetting(t: test.Test, r: Any, what: string) {
  t.equal(r.status, 401, `${what}: 401`);
  t.equal(r.json.code, 'UNAUTHORIZED', `${what}: the code an agent knows`);
  t.equal(r.json.details?.reason, 'agent_key_always', `${what}: the reason`);
  t.ok(
    String(r.json.error).endsWith(
      'Ask the owner to open Connect your agent in Pacioli; Home shows why.'
    ),
    `${what}: what to do`
  );
}

test('issue 363: a company made on the setup page asks for the key from the first call', async (t) => {
  await start({ server: { companySetup: 'page', newCompany: {} } });
  const pending = await tool('get_setup_status');
  t.equal(pending.status, 200, 'before there is a company: answered');
  t.equal(pending.json.result.setupNeeded, true, 'setup is needed');
  t.equal(pending.json.result.agentKeyRequired, true, 'the key will be');
  t.ok(
    pending.json.result.message.includes('ask the owner for it'),
    'and it says to ask for it then'
  );
  t.equal((await tool('get_company_context')).status, 503, 'the rest: 503');

  const made = await send('POST', '/api/setup/company', OWNER, {
    companyName: 'Synthetic Key Co',
    country: 'Vietnam',
  });
  t.equal(
    made.status,
    200,
    `made (${JSON.stringify(made.json).slice(0, 200)})`
  );
  refusedForSetting(t, await tool('get_company_context'), 'no key');
  refusedForSetting(t, await tool('get_setup_status'), 'no key, the status');
  refusedForSetting(
    t,
    await send('GET', '/api/agent-tools'),
    'no key, the list'
  );
  refusedForSetting(
    t,
    await tool('get_company_context', 'wrong-key'),
    'a wrong key'
  );
  const approver = await tool('get_company_context', OWNER);
  t.equal(approver.status, 403, 'the approver’s key: 403');
  t.equal(approver.json.details?.reason, 'approver_key', 'as ever');
  const ok = await tool('get_setup_status', AGENT);
  t.equal(ok.status, 200, 'the agent’s key works');
  t.equal(ok.json.result.agentKeyRequired, true, 'and is told it is needed');
  t.equal(ok.json.result.keptOn, false, 'not kept on: set');
  const context = await tool('get_company_context', AGENT);
  t.equal(
    context.json.result.agentKeyRequired,
    true,
    'the context says it too'
  );

  const a = await access();
  t.deepEqual(
    a.key,
    {
      agentKeyRequired: true,
      because: ['agent_key_always'],
      keptOn: false,
      stored: 'on',
      exists: true,
    },
    'the owner reads why'
  );
  const reasons = a.byReason.map((b: Any) => b.reason);
  t.ok(reasons.includes('agent_key_always'), 'Home’s record names the cause');
  t.notOk(reasons.includes('remote_bad_key'), 'and not a wrong one');
});

test('issue 363: the tool list read without a key is refused, and no alert for the owner', async (t) => {
  const counts = async () => {
    const a = await access();
    const n = (r: string) =>
      a.byReason.find((b: Any) => b.reason === r)?.count ?? 0;
    return [n('agent_key_always'), a.open];
  };
  // The approver key sent above keeps its alert up until it's dismissed.
  await send('POST', '/api/agent-access/dismiss', OWNER, {
    scope: 'company',
    ...who,
  });
  // The agent works with its key: nothing is open.
  t.equal((await tool('get_setup_status', AGENT)).status, 200, 'answered');
  const [before, open] = await counts();
  t.equal(open, false, 'no alert');
  for (const p of ['/api/agent-tools', '/api/agent-tools/'])
    t.equal((await send('GET', p)).status, 401, `${p}: refused`);
  t.deepEqual(await counts(), [before, false], 'not recorded, no alert');
  const wrong = await send('GET', '/api/agent-tools', 'wrong-key');
  t.equal(wrong.status, 401, 'with a wrong key: refused');
  // A new run after the dismissal: counted from one.
  t.deepEqual(await counts(), [1, true], 'recorded, with an alert');
  t.equal((await tool('get_setup_status')).status, 401, 'a call without one');
  t.deepEqual(await counts(), [2, true], 'recorded too');
});

test('issue 363: only the owner changes it, recorded; off opens no more than before', async (t) => {
  t.equal((await always(false, null)).status, 401, 'no key: refused');
  t.ok((await always(false, AGENT)).status >= 401, 'the agent: refused');
  t.equal((await always(false, OWNER, {})).status, 400, 'no name and reason');
  t.equal((await always('off')).status, 400, 'neither true nor false');
  refusedForSetting(t, await tool('get_setup_status'), 'after all that');

  const same = await always(true);
  t.equal(same.json.changed, false, 'on when it is on: nothing changed');
  t.equal(same.json.actionId, null, 'nothing recorded');
  const off = await always(false);
  t.equal(off.status, 200, 'the owner turns it off');
  t.equal(off.json.changed, true, 'changed');
  t.equal(off.json.key.agentKeyRequired, false, 'no longer needed');
  const log = await send('GET', '/api/approvals/actions', OWNER);
  const actions = (log.json.actions ?? []) as Any[];
  const entry = actions.find((x) => x.id === off.json.actionId);
  t.equal(entry?.action, 'set_agent_key_always', 'in the owner’s log');
  t.equal(entry?.reason, who.reason, 'with the reason');
  const open = await tool('get_setup_status');
  t.equal(open.status, 200, 'without a key: as before the setting');
  t.equal(open.json.result.agentKeyRequired, false, 'and it says so');

  const till = await send('POST', '/api/till/cashiers', OWNER, {
    fullName: 'Sample Cashier',
    ...who,
  });
  t.equal(till.status, 200, 'a cashier');
  t.equal(till.json.agentTokenNowRequired, true, 'the key is needed from now');
  const refused = await tool('get_setup_status');
  t.equal(refused.status, 401, 'the setting is off, and the key is needed');
  t.equal(refused.json.details?.reason, 'cashier_sign_ins', 'for the cashier');
  t.deepEqual(
    (await access()).key.because,
    ['cashier_sign_ins'],
    'the owner reads that'
  );
  const both = await always(true);
  t.deepEqual(
    both.json.key.because,
    ['cashier_sign_ins', 'agent_key_always'],
    'on: both reasons'
  );
  const id = till.json.cashier.id;
  const gone = await send(
    'POST',
    `/api/till/cashiers/${id}/revoke`,
    OWNER,
    who
  );
  t.equal(gone.status, 200, 'the cashier goes');
  const next = await send('POST', '/api/till/cashiers', OWNER, {
    fullName: 'Second Sample Cashier',
    ...who,
  });
  t.equal(
    next.json.agentTokenNowRequired,
    undefined,
    'a first cashier with the setting on: the key was needed already'
  );
  await send(
    'POST',
    `/api/till/cashiers/${next.json.cashier.id}/revoke`,
    OWNER,
    who
  );
  refusedForSetting(t, await tool('get_setup_status'), 'the setting stays');
});

test('issue 363: no other change of the field', async (t) => {
  const fyo = mainCompany().fyo()!;
  const doc = (await fyo.doc.getDoc('SystemSettings')) as Any;
  for (const v of ['off', '', null, 'maybe']) {
    let said = '';
    try {
      await doc.set('agentKeyAlways', v);
      await doc.sync();
    } catch (e) {
      said = (e as Error).message;
    }
    t.ok(/Only the owner/.test(said), `the model refuses ${JSON.stringify(v)}`);
  }
  await doc.set('agentKeyAlways', 'on');
  await doc.setAndSync('timeZone', 'Asia/Ho_Chi_Minh');
  t.equal((await access()).key.stored, 'on', 'other settings save as before');
  // No tool takes the field, and none changes it.
  const list = await send('GET', '/api/agent-tools', AGENT);
  const tools = list.json.tools as Any[];
  t.ok(tools.length > 100, `${tools.length} tools`);
  t.deepEqual(
    tools
      .filter((x) =>
        JSON.stringify(x.inputSchema ?? x).includes('agentKeyAlways')
      )
      .map((x) => x.name),
    [],
    'none names it'
  );
  let passed = 0;
  for (const x of tools) {
    const r = await tool(x.name, AGENT, {
      idempotencyKey: `key-always-${x.name}`,
      agentId: 'agent',
      reason: 'synthetic test',
      agentKeyAlways: 'off',
      schemaName: 'SystemSettings',
      name: 'SystemSettings',
      fields: { agentKeyAlways: 'off' },
    });
    if (r.status === 200) passed += 1;
  }
  t.equal(passed, 0, 'every tool refuses a call with it');
  t.equal((await access()).key.stored, 'on', 'and it is still on');
});

test('issue 363: an older copy put back doesn’t open the tools', async (t) => {
  const keep = (name: string) => {
    fs.copyFileSync(dbPath, path.join(dir, name));
  };
  const back = async (name: string) => {
    await stop();
    fs.copyFileSync(path.join(dir, name), dbPath);
    for (const x of ['-wal', '-shm'])
      if (fs.existsSync(dbPath + x)) fs.unlinkSync(dbPath + x);
    await start();
  };
  // The owner's own "off", recorded, is in this copy.
  await always(false);
  await stop();
  keep('off.db');
  await start();
  t.equal((await tool('get_setup_status')).status, 200, 'off: open');
  await always(true);
  await back('off.db');
  refusedForSetting(t, await tool('get_setup_status'), 'the copy is back');
  const a = await access();
  t.equal(a.key.stored, 'off', 'the file says off');
  t.equal(a.key.keptOn, true, 'Pacioli kept it on');
  t.equal(
    (await tool('get_setup_status', AGENT)).json.result.keptOn,
    true,
    'the agent is told'
  );
  // Any other act of the owner in the copy makes no difference.
  const shown = await send('POST', '/api/agent-token', OWNER, {
    confirm: 'show',
    ...who,
  });
  t.equal(shown.status, 200, 'another recorded act');
  refusedForSetting(t, await tool('get_setup_status'), 'after it');
  await stop();
  await start();
  refusedForSetting(t, await tool('get_setup_status'), 'after a restart');

  // The owner decides: keep it.
  const kept = await always(true);
  t.equal(kept.json.changed, true, 'kept on by the owner');
  t.equal(kept.json.key.stored, 'on', 'the file says on again');
  t.equal(kept.json.key.keptOn, false, 'nothing left to decide');
  // The same again, and the owner decides: off.
  await back('off.db');
  t.equal((await access()).key.keptOn, true, 'back once more');
  const off = await always(false);
  t.equal(
    off.json.changed,
    true,
    'turned off: a decision, though the file says off'
  );
  t.ok(off.json.actionId, 'recorded');
  t.equal((await tool('get_setup_status')).status, 200, 'open');
  await stop();
  await start();
  t.equal((await tool('get_setup_status')).status, 200, 'after a restart too');
});

test('issue 363: nothing remembered, and what can’t be read', async (t) => {
  await always(true);
  await stop();
  t.equal(
    JSON.parse(fs.readFileSync(memoryFile, 'utf8')).always,
    'on',
    'remembered beside the file'
  );
  t.equal(fs.statSync(memoryFile).mode & 0o777, 0o600, 'the owner’s only');
  t.notOk(fs.readFileSync(memoryFile, 'utf8').includes(AGENT), 'no key in it');
  // The file moved to another computer: on is on, and is remembered there.
  fs.unlinkSync(memoryFile);
  await start();
  refusedForSetting(t, await tool('get_setup_status'), 'on, not remembered');
  t.ok(fs.existsSync(memoryFile), 'remembered now');
  // Off, on another computer: the file counts, nobody is shut out.
  await stop();
  fs.copyFileSync(path.join(dir, 'off.db'), dbPath);
  fs.unlinkSync(memoryFile);
  await start();
  t.equal((await tool('get_setup_status')).status, 200, 'off, not remembered');
  await stop();
  for (const bad of ['', 'not json', '{}', '{"always":"maybe"}', 'null']) {
    fs.writeFileSync(memoryFile, bad);
    await start();
    refusedForSetting(
      t,
      await tool('get_setup_status'),
      `remembered as ${JSON.stringify(bad)}`
    );
    await stop();
  }
  fs.unlinkSync(memoryFile);
  await start();
  const fyo = mainCompany().fyo()!;
  await fyo.db.update('SystemSettings', { agentKeyAlways: 'maybe' });
  refusedForSetting(
    t,
    await tool('get_setup_status'),
    'a value it doesn’t know'
  );
  t.equal((await access()).key.stored, 'unreadable', 'said so');
  const fixed = await always(false);
  t.equal(fixed.json.key.agentKeyRequired, false, 'the owner can still decide');
  await stop();
});

test('issue 363: an older company works as before', async (t) => {
  const older = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-key-older-'));
  const file = path.join(older, 'pacioli.books.db');
  const server = {
    newCompany: { companyName: 'Synthetic Older Co', country: 'Vietnam' },
  };
  // Made without an agent key, so nothing is set, as in an older company.
  await start({ dbPath: file, server, agent: null });
  await stop();
  await start({ dbPath: file, server });
  t.equal((await tool('get_setup_status')).status, 200, 'no key needed');
  const a = await access();
  t.equal(a.key.stored, null, 'nothing set');
  t.equal(a.key.agentKeyRequired, false, 'not needed');
  t.notOk(
    fs.existsSync(path.join(older, 'agent-key-always.json')),
    'nothing remembered'
  );
  await stop();
  await start({ dbPath: file, agent: null });
  const none = await always(true);
  t.equal(none.status, 422, 'no agent key at all: it can’t be turned on');
  t.equal(code(none), 'no_agent_key', 'said why');
  t.equal((await access()).key.exists, false, 'the page can say it first');
  t.equal((await tool('get_setup_status')).status, 200, 'nothing changed');
  await stop();
});

test('issue 363: a further company, archived and back', async (t) => {
  await start();
  const made = await send('POST', '/api/companies', OWNER, {
    id: 'synth-two',
    companyName: 'Synthetic Second Co',
    country: 'Vietnam',
  });
  t.equal(made.status, 200, 'made');
  const { approverToken, agentToken } = made.json;
  t.deepEqual(
    (await access(approverToken)).key.because,
    ['several_companies', 'agent_key_always'],
    'on from the start'
  );
  t.equal(
    (await tool('get_setup_status', agentToken)).status,
    200,
    'its key works'
  );
  t.equal((await access()).key.stored, 'off', 'main’s is main’s own');
  const gone = await send(
    'POST',
    '/api/companies/synth-two/archive',
    OWNER,
    who
  );
  t.equal(gone.status, 200, 'archived');
  const again = await send(
    'POST',
    '/api/companies/synth-two/unarchive',
    OWNER,
    who
  );
  t.equal(again.status, 200, 'and back');
  t.equal(
    again.json.key.agentKeyRequired,
    true,
    'the answer says the key is needed'
  );
  t.equal(again.json.key.stored, 'on', 'by its own setting');
  await stop();
});

test('issue 363: the company is asked for once per call', async (t) => {
  await start();
  await always(true);
  const fyo = mainCompany().fyo()!;
  const call = (getFyo: () => Any, headers: Any = {}) =>
    runInCompany(mainCompany(), () =>
      handleAgentToolsRequest(
        {
          method: 'POST',
          subpath: 'get_setup_status',
          body: {},
          headers: { host: 'localhost:7463', ...headers },
        },
        { getFyo, token: AGENT }
      )
    );
  let asked = 0;
  // It opens right after the first look.
  const opening = await call(() => (asked++ ? fyo : null));
  t.equal(asked, 1, 'asked once');
  t.equal(opening.status, 503, 'not open yet: 503, as ever, not a refusal');
  t.equal((await call(() => fyo)).status, 401, 'open: the key is needed');
  t.equal(
    (await call(() => fyo, { authorization: `Bearer ${AGENT}` })).status,
    200,
    'with the key'
  );
  const broken = () => {
    throw new Error('synthetic');
  };
  t.equal((await call(broken)).status, 401, 'it can’t be asked: closed');
  await stop();
});

test('cleanup', async () => {
  await stop();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
});
