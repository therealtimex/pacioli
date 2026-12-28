/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 419: with passkeys, giving accounts their numbers waits for the
 * owner's passkey, and is saved once it is there: with the last filed return
 * or without, and so is taking them back. "Saved" is never said before.
 * A made-up company in the run's temp folder only (shared rule 9).
 */
import fs from 'fs';
import type { Fyo } from 'fyo';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import type { ApproverWho } from '../../agent-tools/approverHttp';
import { runInCompany } from '../../agent-tools/companyContext';
import { inOneTurn } from '../../agent-tools/invoke';
import { finishChange, startChange } from '../../agent-tools/passkeyChanges';
import { Device, ORIGIN } from '../../agent-tools/tests/passkeyDevice360';
import { Person } from '../../agent-tools/tests/passkeyPerson360';
import {
  BOTH,
  IN,
  JUNE,
  OUT,
  unnumberedCompany,
} from '../../agent-tools/tests/vatNumbers419';
import { companyById, companyFyo } from '../companies';
import { setBackupAppRoot } from '../companyArchive';
import { performer } from '../passkeyGuard';

type Any = any;
const KEY = 'numbers-419-approver-key-0123456789abcdefghijkl';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-numbers419-'));
const ME: ApproverWho = { kind: 'owner' };

let running: RunningServer;
let fyo: Fyo;
let owner: Person;
let phone: Device;

async function call(query: string, body?: object) {
  const res = await fetch(`${running.url}/api/approvals/settings${query}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      authorization: `Bearer ${KEY}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body
      ? {
          body: JSON.stringify({
            approverId: 'Sample Owner',
            approverKind: 'human',
            reason: 'synthetic',
            ...body,
          }),
        }
      : {}),
  });
  return { status: res.status, json: (await res.json()) as Any };
}
const inCompany = <T>(run: () => Promise<T>) =>
  runInCompany(companyById('main')!, () => inOneTurn(run));
/** What the page sends after the check. */
async function send(choice: Any) {
  const { json } = await call(
    `?vatNumbers=${encodeURIComponent(JSON.stringify(choice))}`
  );
  const { state } = json.settings.vatNumbersPreview;
  return call('', { vatNumbers: { ...choice, state } });
}
async function confirm(change: string) {
  const asked = (await inCompany(async () =>
    startChange(
      owner.here,
      { id: change, by: await owner.name(phone) },
      ME,
      performer(running.router)
    )
  )) as Any;
  if (!asked.options) return asked.answer as Any;
  const signed = phone.sign({
    challenge: Buffer.from(asked.options.challenge, 'base64url'),
  });
  return (await inCompany(() =>
    finishChange(
      owner.here,
      asked.ceremony,
      signed,
      ME,
      performer(running.router)
    )
  )) as Any;
}
const numbers = async () =>
  Promise.all(
    [OUT, IN].map(
      async (name) =>
        (
          (await fyo.db.getAllRaw('Account', {
            fields: ['accountNumber'],
            filters: { name },
          })) as Any[]
        )[0].accountNumber ?? null
    )
  );
const acts = async () =>
  (
    (await fyo.db.getAllRaw('ApproverAction', {
      fields: ['action'],
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  )
    .map((a) => a.action as string)
    .filter((a) => /vat_account_numbers|set_vat_filed/.test(a));

test('setup', async (t) => {
  [process.env.PACIOLI_APPROVER_TOKEN, process.env.PACIOLI_AGENT_TOOL_TOKEN] = [
    KEY,
    'numbers-419-agent-key-0123456789abcdefghijklmno',
  ];
  setBackupAppRoot(fs.mkdtempSync(path.join(dir, 'app-')));
  const dbPath = path.join(dir, 'pacioli.books.db');
  const made = getTestFyo();
  await unnumberedCompany(made, { dbPath });
  await made.close();
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  fyo = companyFyo()!;
  const method = await call('', {
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  });
  t.equal(method.status, 200, 'the VAT method, before any passkey');
  owner = new Person(fyo);
  phone = (await owner.first()).device;
  await fyo.db.update('AccountingSettings', { approvalOrigin: ORIGIN });
  t.end();
});

for (const [what, lastReturn] of [
  ['alone', null],
  ['with the last filed return', JUNE],
] as const)
  test(`given and taken back, ${what}`, async (t) => {
    const before = await acts();
    const choice = { numbers: BOTH, ...(lastReturn ? { lastReturn } : {}) };
    for (const [input, after, action] of [
      [choice, ['33311', '1331'], 'give_vat_account_numbers'],
      [
        { numbers: BOTH, takeBack: true },
        [null, null],
        'take_back_vat_account_numbers',
      ],
    ] as const) {
      const was = await numbers();
      const had = await acts();
      const asked = await send(input);
      t.equal(asked.status, 202, `${action}: it waits`);
      t.equal(asked.json.waitsFor, 'passkey');
      t.ok(
        asked.json.does.some((d: Any) => d.action === action),
        'what the device shows'
      );
      t.deepEqual([await numbers(), await acts()], [was, had], 'nothing yet');
      const done = await confirm(asked.json.change);
      t.equal(done.status, 200, JSON.stringify(done).slice(0, 300));
      t.deepEqual(await numbers(), after, 'and then it is saved');
      t.ok((await acts()).includes(action));
    }
    t.equal(
      (await acts()).length - before.length,
      lastReturn ? 3 : 2,
      'each act once'
    );
    t.end();
  });

test('the books change while it waits', async (t) => {
  const asked = await send({ numbers: BOTH });
  t.equal(asked.status, 202);
  await inCompany(() =>
    fyo.doc
      .getNewDoc('Account', {
        name: '1331 - Another',
        rootType: 'Asset',
        parentAccount: 'Tax Assets',
        accountType: 'Tax',
      })
      .sync()
  );
  const out = await confirm(asked.json.change);
  t.equal(
    (out.payload.details ?? out.payload.error?.details)?.reason,
    'STATE_CHANGED',
    JSON.stringify(out).slice(0, 300)
  );
  t.deepEqual(await numbers(), [null, null], 'nothing is saved');
  t.end();
});

test('teardown', async (t) => {
  await running.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
