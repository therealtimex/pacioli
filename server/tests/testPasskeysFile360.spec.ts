/**
 * Issue 360, part 3, on real files: the copy of the passkeys' chain beside
 * each company file (server/rulesMemory.ts), and what goes back from it.
 *
 * Synthetic companies in the run's temp folder only (shared rule 9).
 */
import BetterSqlite3 from 'better-sqlite3';
import type { Fyo } from 'fyo';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { runInCompany } from '../../agent-tools/companyContext';
import { inOneTurn } from '../../agent-tools/invoke';
import { usable } from '../../agent-tools/passkeyChain';
import { passkeyRepair, putPasskeysBack } from '../../agent-tools/passkeyCopy';
import { readPasskeys } from '../../agent-tools/passkeys';
import { Device } from '../../agent-tools/tests/passkeyDevice360';
import { Person } from '../../agent-tools/tests/passkeyPerson360';
import { companies } from '../companies';
import {
  PASSKEYS_FILE,
  SIGN_IN_SLOTS_FILE,
  SIGN_INS_FILE,
} from '../rulesMemory';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const OWNER = 'main-approver-token-for-passkeys-file-0123456789';
const AGENT = 'main-agent-token-for-passkeys-file-0123456789ab';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-passkeys-file-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const copyFile = path.join(dir, PASSKEYS_FILE);
const acmeCopy = path.join(dir, 'companies', 'acme', PASSKEYS_FILE);

let running: RunningServer | null = null;
async function start() {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Synthetic Passkey Co', country: 'Vietnam' },
  });
}
async function stop() {
  await running?.close();
  running = null;
}
/** In a company's own context, as a request runs. */
const within = <T>(id: string, fn: (fyo: Fyo) => Promise<T>) => {
  const c = companies().find((x) => x.id === id)!;
  return runInCompany(c, () => inOneTurn(() => fn(c.fyo()!)));
};
const names = (file: string) =>
  (
    JSON.parse(fs.readFileSync(file, 'utf8')) as {
      passkeys: { deviceName: string }[];
    }
  ).passkeys
    .map((p) => p.deviceName)
    .sort();
const works = (device: Device) =>
  within(
    'main',
    async (fyo) =>
      !!usable(
        await readPasskeys(fyo),
        device.key.credentialId,
        new Date().toISOString()
      )
  );

let phone: Device;
let laptop: Device;

test('360: each company keeps its passkeys beside its file', async (t) => {
  await start();
  const made = await fetch(`${running!.url}/api/companies`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${OWNER}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      id: 'acme',
      companyName: 'Synthetic Acme Co',
      country: 'Vietnam',
    }),
  });
  t.equal(made.status, 200, 'a further company');
  t.notOk(fs.existsSync(copyFile), 'no passkeys, nothing kept');
  const code = await within('main', async (fyo) => {
    const owner = new Person(fyo);
    const first = await owner.first();
    phone = first.device;
    laptop = await owner.another(phone);
    return first.code;
  });
  t.deepEqual(names(copyFile), ['Laptop', 'Phone']);
  t.notOk(fs.existsSync(acmeCopy), 'the other company has none');
  await within('acme', (fyo) => new Person(fyo).first(new Device(), 'Tablet'));
  t.deepEqual(names(acmeCopy), ['Tablet'], 'each its own');
  t.deepEqual(names(copyFile), ['Laptop', 'Phone']);
  if (process.platform !== 'win32')
    t.equal(fs.statSync(copyFile).mode & 0o777, 0o600, 'the owner’s only');
  const text = fs.readFileSync(copyFile, 'utf8');
  t.notOk(
    [OWNER, AGENT, code].some((s) => text.includes(s)),
    'no secret'
  );

  // Issue 401: each page looks into the other company; neither waits for it.
  const acme = path.join(dir, 'companies', 'acme', 'approver.token');
  const page = async (key: string) => {
    const stop = new AbortController();
    const late = setTimeout(() => stop.abort(), 20_000);
    const res = await fetch(`${running!.url}/api/approvals/passkeys`, {
      headers: { authorization: `Bearer ${key}` },
      signal: stop.signal,
    });
    clearTimeout(late);
    return [res.status, ((await res.json()) as Any).sameElsewhere];
  };
  t.deepEqual(
    await Promise.all([OWNER, fs.readFileSync(acme, 'utf8').trim()].map(page)),
    [
      [200, false],
      [200, false],
    ],
    'both pages at once'
  );
  // Issue 303: nor while the other one is in the middle of an act.
  let end = () => undefined as void;
  const act = within('acme', () => new Promise<void>((done) => (end = done)));
  const during = await page(OWNER);
  end();
  await act;
  t.deepEqual(during, [200, false], 'answered during the other’s act');
  await stop();
});

test('360: a copy that is gone is made again at the start', async (t) => {
  fs.unlinkSync(copyFile);
  await start();
  t.deepEqual(names(copyFile), ['Laptop', 'Phone']);
  await stop();
});

test('360: a row damaged between two starts goes back', async (t) => {
  const before = fs.readFileSync(copyFile, 'utf8');
  const db = new BetterSqlite3(dbPath, { fileMustExist: true });
  db.exec(
    "UPDATE ApproverPasskey SET addProof = '{' WHERE deviceName = 'Phone'"
  );
  db.close();
  await start();
  t.equal(fs.readFileSync(copyFile, 'utf8'), before, 'the copy stays good');
  t.notOk(await works(laptop), 'nothing opens');
  await within('main', async (fyo) => {
    t.ok((await passkeyRepair(fyo)).chain, 'offered');
    await putPasskeysBack(fyo, {
      approverId: 'Owner (synthetic)',
      reason: 'synthetic',
    });
  });
  t.ok(await works(laptop));
  await stop();
  await start();
  t.ok((await works(phone)) && (await works(laptop)), 'after a restart');
  await stop();
});

test('360: another company is made where one was', async (t) => {
  // Issue 414: the sign-ins' two files beside it go aside with it.
  await start();
  const tried = await fetch(`${running!.url}/api/sign-in`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Nobody (synthetic)', password: 'not it' }),
  });
  t.equal(tried.status, 401, 'a wrong sign-in, counted beside the file');
  await stop();
  const signIns = [SIGN_INS_FILE, SIGN_IN_SLOTS_FILE];
  t.ok(
    signIns.every((f) => fs.existsSync(path.join(dir, f))),
    'both sign-ins files are there'
  );
  const own = path.join(dir, 'own.db');
  fs.renameSync(dbPath, own);
  await start();
  t.notOk(fs.existsSync(copyFile), 'the other’s copy isn’t this one’s');
  const aside = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith('approval-passkeys.before-'));
  t.equal(aside.length, 1, 'it is moved aside, not deleted');
  for (const f of signIns) {
    const { name } = path.parse(f);
    t.notOk(fs.existsSync(path.join(dir, f)), `${f}: not the new one’s`);
    t.equal(
      fs.readdirSync(dir).filter((x) => x.startsWith(`${name}.before-`)).length,
      1,
      `${f}: moved aside too`
    );
  }
  await stop();
});

test('360: teardown', async (t) => {
  await stop();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
