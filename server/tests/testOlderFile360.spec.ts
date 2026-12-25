/**
 * Issue 360, on real files: an older company file beside a newer copy of the
 * passkeys, the owner's route to go on with it, and that no route brings one
 * there: unarchiving opens what is in the folder, and a used name is refused.
 *
 * Synthetic companies in the run's temp folder only (shared rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { setBackupAppRoot } from '../companyArchive';
import { PASSKEYS_FILE, RULES_FILE } from '../rulesMemory';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const OWNER = 'main-approver-token-for-older-file-0123456789';
const AGENT = 'main-agent-token-for-older-file-0123456789ab';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-older-file-'));
const RULES = '/api/approvals/rules';
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic',
};
/** One made-up passkey: nothing in the copy is believed, only looked at. */
const COPY = JSON.stringify({
  passkeys: [
    {
      name: 'APK-0001',
      addedAt: '2026-12-20T03:00:00.000Z',
      addProof: '{"statement":{"v":"passkey-first-1"}}',
    },
  ],
  acts: [],
});

let running: RunningServer | null = null;
let acme = '';
async function call(method: string, p: string, body?: unknown, token = OWNER) {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as Any };
}
const rules = async () =>
  (await call('GET', RULES, undefined, acme)).json.rules;

test('360: the owner goes on with an older file', async (t) => {
  [process.env.PACIOLI_APPROVER_TOKEN, process.env.PACIOLI_AGENT_TOOL_TOKEN] = [
    OWNER,
    AGENT,
  ];
  setBackupAppRoot(fs.mkdtempSync(path.join(dir, 'app-')));
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: { companyName: 'Synthetic Older Co', country: 'Vietnam' },
  });
  const made = await call('POST', '/api/companies', {
    id: 'acme',
    companyName: 'Synthetic Acme Co',
    country: 'Vietnam',
  });
  t.equal(made.status, 200);
  const folder = path.join(dir, 'companies', 'acme');
  acme = fs.readFileSync(path.join(folder, 'approver.token'), 'utf8').trim();
  t.equal((await rules()).state, 'none');

  const beside = path.join(folder, PASSKEYS_FILE);
  fs.writeFileSync(beside, COPY);
  const { state, toConfirm } = await rules();
  t.deepEqual(
    [state, toConfirm.why, toConfirm.way, toConfirm.passkeysSince],
    ['unverified', 'before_passkeys', 'goOn', '2026-12-20T03:00:00.000Z']
  );

  const goOn = (body: object, token = acme) =>
    call('POST', `${RULES}/older-file`, { ...act, ...body }, token);
  const { seen } = toConfirm;
  t.equal((await goOn({ seen }, AGENT)).status, 403, 'not the agent');
  t.equal((await goOn({ seen, reason: '' })).status, 400, 'a reason');
  t.equal((await goOn({ seen: 'x' })).status, 409, 'what was shown');
  t.equal((await goOn({ seen, choice: { rules: [] } })).status, 400);
  t.equal((await goOn({ seen, approverKind: 'delegate' })).status, 403);
  t.equal((await rules()).state, 'unverified');

  // Archived and opened again it is the same file, beside the same copy.
  for (const what of ['archive', 'unarchive']) {
    const done = await call('POST', `/api/companies/acme/${what}`, act);
    t.equal(done.status, 200, what);
  }
  t.equal(fs.readFileSync(beside, 'utf8'), COPY, 'nothing moved');
  t.equal((await rules()).toConfirm?.why, 'before_passkeys');
  const again = await call('POST', '/api/companies', {
    id: 'acme',
    companyName: 'Synthetic Acme Co',
    country: 'Vietnam',
  });
  t.deepEqual(
    [again.status, JSON.stringify(again.json).includes('company_exists')],
    [409, true],
    'a used name'
  );

  const done = await goOn({ seen: (await rules()).toConfirm.seen });
  t.equal(done.status, 200, JSON.stringify(done.json));
  t.equal((await rules()).state, 'none');
  t.equal(fs.readFileSync(beside, 'utf8'), COPY, 'the copy stays');
  t.notOk(fs.existsSync(path.join(folder, RULES_FILE)));
});

test('teardown', async (t) => {
  await running?.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
