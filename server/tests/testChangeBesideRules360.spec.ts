/**
 * Issue 360: a change that the owner's passkey signed, while the approval
 * rules wait for the owner's own look. It says nothing about the rules: it is
 * done, it answers so, and the rules wait as before. A real server, a
 * synthetic company in the run's temp folder (shared rule 9).
 *
 * 1. The owner's key was replaced: today's key verifies no version.
 * 2. The company file is older than the rules Pacioli last ran with.
 * 3. The file came to another computer: nothing there says what rules it had.
 */
import fs from 'fs';
import { storedTimeZone } from 'models/companyTimeZone';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { approvalRules, rulesToConfirm } from '../../agent-tools/approvalRules';
import type { ApproverWho } from '../../agent-tools/approverHttp';
import { runInCompany } from '../../agent-tools/companyContext';
import { inOneTurn } from '../../agent-tools/invoke';
import { finishChange, startChange } from '../../agent-tools/passkeyChanges';
import { Device, ORIGIN } from '../../agent-tools/tests/passkeyDevice360';
import { Person } from '../../agent-tools/tests/passkeyPerson360';
import { companyById, companyFyo } from '../companies';
import { performer } from '../passkeyGuard';
import { RULES_FILE } from '../rulesMemory';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const KEYS = [
  'main-approver-token-for-change-beside-rules-01',
  'main-approver-token-for-change-beside-rules-02',
];
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const ME: ApproverWho = { kind: 'owner' };
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic test',
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-beside-'));
const DB = path.join(dir, 'pacioli.books.db');
const KEPT = path.join(dir, RULES_FILE);

let running: RunningServer | null = null;
let owner: Person;
let phone: Device;
async function start(key: string) {
  await running?.close();
  process.env.PACIOLI_APPROVER_TOKEN = key;
  process.env.PACIOLI_AGENT_TOOL_TOKEN =
    'main-agent-token-for-change-beside-rules-0001';
  running = await startServer({
    port: 0,
    dbPath: DB,
    newCompany: { companyName: 'Synthetic Rules Co', country: 'Vietnam' },
  });
  owner = new Person(companyFyo()!);
}
const inCompany = <T>(run: () => Promise<T>) =>
  runInCompany(companyById('main')!, () => inOneTurn(run));
const state = () =>
  inCompany(async () => {
    const s = (await approvalRules(companyFyo()!)) as Any;
    return `${String(s.state)} ${String(s.why ?? s.version ?? '')}`.trim();
  });

/** Asked with the owner's key, then signed on the owner's phone. */
async function signedChange(route: string, body: object): Promise<string> {
  const res = await fetch(`${running!.url}${route}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${process.env.PACIOLI_APPROVER_TOKEN!}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ ...act, ...body }),
  });
  const { change } = (await res.json()) as Any;
  if (res.status !== 202) return `asked: ${res.status}`;
  return inCompany(async () => {
    const perform = performer(running!.router);
    try {
      const by = await owner.name(phone);
      const asked = (await startChange(
        owner.here,
        { id: change, by },
        ME,
        perform
      )) as Any;
      const challenge = Buffer.from(asked.options.challenge, 'base64url');
      const done = await finishChange(
        owner.here,
        asked.ceremony,
        phone.sign({ challenge }),
        ME,
        perform
      );
      return String(done.status);
    } catch (error) {
      const { code, details } = error as Any;
      return `${String(code)} ${String(details?.reason ?? '')}`;
    }
  });
}
const zone = (timeZone: string) =>
  signedChange('/api/approvals/settings', { timeZone });
const rules = async (above: string, from: Any) =>
  signedChange('/api/approvals/rules', {
    rules: [
      {
        approvers: ['owner'],
        above,
        kinds: [{ schemaName: 'SalesInvoice', action: 'submit' }],
        together: 0,
        passkey: true,
      },
    ],
    from,
  });
const from = () =>
  inCompany(async () => {
    const s = (await approvalRules(companyFyo()!)) as Any;
    return { version: s.version, hash: s.hash };
  });

test('360: the owner’s key was replaced: another change is done, and says so', async (t) => {
  await start(KEYS[0]);
  phone = (await inCompany(() => owner.first())).device;
  await companyFyo()!.db.update('AccountingSettings', {
    approvalOrigin: ORIGIN,
  });
  t.equal(await rules('100', null), '200');
  t.equal(await state(), 'inForce 1');
  t.equal(await zone('Asia/Tokyo'), '200', 'with rules in force');

  const kept = fs.readFileSync(KEPT, 'utf8');
  await start(KEYS[1]);
  t.equal(await state(), 'unverified unsigned');
  t.equal(await zone('Asia/Seoul'), '200', 'the change’s own answer');
  t.equal(await storedTimeZone(companyFyo()!), 'Asia/Seoul', 'it is done');
  t.equal(await state(), 'unverified unsigned', 'the rules wait as before');
  t.equal(fs.readFileSync(KEPT, 'utf8'), kept, 'and so does their copy');
  await start(KEYS[0]);
  t.equal(await state(), 'inForce 1');
});

test('360: a file older than the rules: another change doesn’t confirm it', async (t) => {
  await running?.close();
  running = null;
  const older = path.join(dir, 'older.db');
  fs.copyFileSync(DB, older);
  await start(KEYS[0]);
  t.equal(await rules('50', await from()), '200');
  t.equal(await state(), 'inForce 2');
  await running!.close();
  running = null;
  for (const end of ['-wal', '-shm'])
    if (fs.existsSync(DB + end)) fs.renameSync(DB + end, `${older}${end}.new`);
  fs.copyFileSync(older, DB);
  const kept = fs.readFileSync(KEPT, 'utf8');

  await start(KEYS[0]);
  const waits = await state();
  t.match(waits, /^unverified /, waits);
  t.equal(await zone('Asia/Manila'), '200');
  t.equal(await state(), waits, 'the owner is still asked which rules apply');
  t.equal(fs.readFileSync(KEPT, 'utf8'), kept, 'the newer copy stays');

  // The owner's own look ends it, and that is kept beside the file.
  const { offered, seen } = (await inCompany(() =>
    rulesToConfirm(companyFyo()!)
  ))!;
  const [{ version, hash }] = offered;
  t.equal(
    await signedChange('/api/approvals/rules/confirm', {
      choice: { version, hash },
      seen,
    }),
    '200'
  );
  t.match(await state(), /^inForce /, 'confirmed');
  t.notEqual(fs.readFileSync(KEPT, 'utf8'), kept, 'the copy goes with it');

  // Where it can't be kept, the owner is told: Pacioli would ask again.
  fs.mkdirSync(`${KEPT}.tmp`);
  t.equal(
    await rules('70', await from()),
    'EXECUTION_ERROR RULES_COPY_NOT_WRITTEN'
  );
});

test('360: on another computer: another change doesn’t confirm the rules', async (t) => {
  const here = () =>
    inCompany(
      async () =>
        ((await approvalRules(companyFyo()!)) as Any).confirmedHere as boolean
    );
  const elsewhere = async () => {
    await running?.close();
    running = null;
    if (fs.existsSync(KEPT)) fs.renameSync(KEPT, `${KEPT}.${Date.now()}`);
    await start(KEYS[0]);
  };
  if (fs.existsSync(`${KEPT}.tmp`)) fs.rmdirSync(`${KEPT}.tmp`);
  await elsewhere();
  t.match(await state(), /^inForce /, 'they apply');
  t.equal(await here(), false, 'and the owner is asked to look once');
  t.equal(await zone('Asia/Dhaka'), '200');
  t.equal(await here(), false, 'still asked');
  t.notOk(fs.existsSync(KEPT), 'nothing is kept');
  await start(KEYS[0]);
  t.equal(await here(), false, 'after a restart too');

  const was = await state();
  t.equal(
    await signedChange('/api/approvals/rules/confirm-here', {
      shown: await from(),
    }),
    '200'
  );
  t.equal(await here(), true, 'the owner’s own look');
  t.equal(await state(), was, 'it is the same version');
  t.ok(fs.existsSync(KEPT), 'kept beside the file');

  await elsewhere();
  t.equal(await here(), false);
  t.equal(await rules('80', await from()), '200');
  t.equal(await here(), true, 'or the owner saves rules');
});

test('teardown', async (t) => {
  await running?.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  t.end();
});
