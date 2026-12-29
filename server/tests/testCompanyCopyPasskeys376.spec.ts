/**
 * Issue 376: a company with passkeys, marked as a copy. A change that waited
 * for a passkey when it was marked isn't carried out, and taking the mark off
 * waits for one. A real server, a synthetic company (shared rule 9).
 */
import fs from 'fs';
import { storedTimeZone } from 'models/companyTimeZone';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import type { ApproverWho } from '../../agent-tools/approverHttp';
import { keyIdFor } from '../../agent-tools/approvals';
import { companyCopy } from '../../agent-tools/companyCopy';
import { runInCompany } from '../../agent-tools/companyContext';
import { inOneTurn } from '../../agent-tools/invoke';
import { finishChange, startChange } from '../../agent-tools/passkeyChanges';
import { Device, ORIGIN } from '../../agent-tools/tests/passkeyDevice360';
import { Person } from '../../agent-tools/tests/passkeyPerson360';
import { companyById, companyFyo } from '../companies';
import { PLACE_FILE } from '../companyCopyPlace';
import { performer } from '../passkeyGuard';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const OWNER = 'main-approver-token-for-copy-passkeys-0123456789';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = [...VARS, 'PACIOLI_APPROVER_TOKEN_FILE'].map(
  (k) => [k, process.env[k]] as const
);
const ME: ApproverWho = { kind: 'owner' };
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic test',
};

let running: RunningServer | null = null;
async function post(
  p: string,
  body: object,
  headers: Record<string, string> = {}
) {
  const res = await fetch(`${running!.url}${p}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${OWNER}`,
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify({ ...act, ...body }),
  });
  return { status: res.status, json: (await res.json()) as Any };
}

test('376: passkeys and the mark', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN =
    'main-agent-token-for-copy-passkeys-0123456789ab';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-copy-pk-'));
  // As the launcher keeps them, so that they could be replaced.
  const files = ['approver.token', 'agent.token'].map((f) => path.join(dir, f));
  fs.writeFileSync(files[0], `${OWNER}\n`);
  fs.writeFileSync(files[1], `${process.env.PACIOLI_AGENT_TOOL_TOKEN}\n`);
  process.env.PACIOLI_APPROVER_TOKEN_FILE = files[0];
  const keysNow = () => [
    ...files.map((f) => fs.readFileSync(f, 'utf8').trim()),
    ...VARS.map((k) => process.env[k]),
  ];
  const keys = keysNow();
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: { companyName: 'Synthetic Copy Co', country: 'Vietnam' },
  });
  const fyo = companyFyo()!;
  const inCompany = <T>(run: () => Promise<T>) =>
    runInCompany(companyById('main')!, () => inOneTurn(run));
  const owner = new Person(fyo);
  const phone: Device = (await inCompany(() => owner.first())).device;
  await fyo.db.update('AccountingSettings', { approvalOrigin: ORIGIN });
  const confirm = (id: string) =>
    inCompany(async () => {
      const perform = performer(running!.router);
      const by = await owner.name(phone);
      const asked = (await startChange(
        owner.here,
        { id, by },
        ME,
        perform
      )) as Any;
      if (!asked.options) return asked;
      const signed = phone.sign({
        challenge: Buffer.from(asked.options.challenge, 'base64url'),
      });
      return finishChange(owner.here, asked.ceremony, signed, ME, perform);
    });
  const said = async (id: string): Promise<string> => {
    try {
      return JSON.stringify(await confirm(id));
    } catch (error) {
      return `${String((error as Any).code)} ${(error as Error).message}`;
    }
  };
  const state = () => inCompany(() => companyCopy(fyo));

  const before = await storedTimeZone(fyo);
  const zone = { timeZone: 'Asia/Tokyo' };
  const waits = await post('/api/approvals/settings', zone);
  t.equal(waits.status, 202, 'a change waits for a passkey');

  const marked = await post('/api/company-copy/mark', {
    name: 'Laptop',
    documents: 'read',
  });
  t.equal(marked.status, 200, 'marking needs the owner’s key only');
  t.match(await said(waits.json.change), /COMPANY_COPY_READ_ONLY/);
  t.equal(await storedTimeZone(fyo), before, 'nothing was changed');
  t.equal(
    (await post('/api/approvals/settings', zone)).status,
    409,
    'a new one isn’t kept to wait either'
  );
  t.equal(
    (await post('/api/company-copy/change', { name: 'Old laptop' })).status,
    200,
    'a name refuses nothing'
  );

  // New keys are shown on this computer only, never through a web server.
  const through = await post(
    '/api/company-copy/new-keys',
    {},
    { 'x-forwarded-for': '192.0.2.7' }
  );
  t.deepEqual(
    [through.status, through.json.error?.code, through.json.approverToken],
    [403, 'keys_through_web_server', undefined],
    'new keys are not made through a web server'
  );
  t.deepEqual(keysNow(), keys, 'and the keys are as they were');

  // Whoever has the owner's key can mark the books, but not shut the owner out.
  const anew = await post('/api/company-copy/new-keys', {});
  t.deepEqual(
    [anew.status, anew.json.details?.reason],
    [409, 'PASSKEYS'],
    'the keys are not replaced'
  );
  t.notOk(anew.json.approverToken ?? anew.json.agentToken, 'none is shown');
  t.deepEqual(keysNow(), keys, 'both are as they were, in the files too');

  // The keys of a copy that was tried here: the owner replaces them by hand.
  const note = path.join(dir, PLACE_FILE);
  const kept = fs.readFileSync(note, 'utf8');
  fs.writeFileSync(
    note,
    JSON.stringify({
      ...JSON.parse(kept),
      ownKeys: [keyIdFor(OWNER)],
    })
  );
  const no = await post('/api/company-copy/books', {});
  t.equal(no.status, 202, 'asked for, and tried only once it is signed');
  const refused = await said(no.json.change);
  t.match(refused, /COPY_KEYS/, 'then refused');
  t.notOk(/approverToken|agentToken/.test(refused), 'no key goes to the phone');
  t.deepEqual(keysNow(), keys, 'neither is replaced');
  t.ok((await state()).mark, 'it stays a copy');
  fs.writeFileSync(note, kept);

  const books = await post('/api/company-copy/books', {});
  t.equal(books.status, 202, 'taking the mark off waits');
  t.ok((await state()).mark, 'and is still on');
  const done = await said(books.json.change);
  t.equal((await state()).mark, null, `signed: off ${done.slice(0, 200)}`);
  t.notOk(/approverToken|agentToken/.test(done), 'and none here');
  t.deepEqual(keysNow(), keys, 'the books keep theirs');
  t.equal(
    (await post('/api/approvals/settings', zone)).status,
    202,
    'the books: as before, with the same key'
  );
});

test('cleanup', async (t) => {
  await running?.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  t.end();
});
