/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Customer check of v0.4.76, CL: a cashier whose old sign-in the owner made
 * new (Users, "Make a new one") signs in with their password and lands on
 * their till, where their own closed session waits for the owner. The till
 * must say that, not "opened by another cashier … Try again". An old sign-in
 * as v0.4.65 signed it, and one from before (unsigned), as the check had them.
 * Made-up names only (rule 9).
 */
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { companies } from '../companies';

type Any = any;
const KEY = 'till-cl-414-approver-key-0123456789abcdefghi';
const AGENT = 'till-cl-414-agent-key-0123456789abcdefghijkl';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-tillcl414-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic',
};
let running: RunningServer | null = null;
let seq = 0;
async function start() {
  [process.env.PACIOLI_APPROVER_TOKEN, process.env.PACIOLI_AGENT_TOOL_TOKEN] = [
    KEY,
    AGENT,
  ];
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Sample Shop', country: 'United States' },
  });
}
async function call(method: string, p: string, token = '', body?: Any) {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: Any = null;
  try {
    json = JSON.parse(text);
  } catch {
    // The page.
  }
  return { status: res.status, json, text };
}
const wrote = (p: string, token: string, body: Any) =>
  call('POST', p, token, {
    idempotencyKey: `till-cl-414-${++seq}-abcdefgh`,
    ...body,
  });
const till = (token: string, p: string, body: Any) =>
  wrote(`/api/till/sessions${p}`, token, body);
const sale = {
  customer: 'Walk-in',
  lines: [{ item: 'Service', quantity: 1, rate: '100' }],
  payments: [{ method: 'Cash', amount: '100' }],
};

test('CL: setup', async (t) => {
  await start();
  const fyo = companies()
    .find((c) => c.id === 'main')!
    .fyo()!;
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'isGroup'],
  })) as Any[];
  const tool = (name: string, input: Any) =>
    wrote(`/api/agent-tools/${name}`, AGENT, {
      agentId: 'cl-setup',
      reason: 'setup',
      ...input,
    });
  await tool('create_party', {
    name: 'Walk-in',
    role: 'Customer',
    defaultAccount: 'Debtors',
  });
  const item = await tool('create_item', {
    name: 'Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: accounts.find((a) => !a.isGroup && a.rootType === 'Expense')
      ?.name,
    tax: null,
  });
  t.equal(item.status, 200, item.text.slice(0, 160));
});

test('CL: two tills; her closed session on one, his open one on the other', async (t) => {
  const fyo = () =>
    companies()
      .find((c) => c.id === 'main')!
      .fyo()!;
  await fyo().doc.getNewDoc('Location', { name: 'Kho' }).sync();
  for (const name of ['Main till', 'Quầy 2'])
    await fyo().doc.getNewDoc('POSProfile', { name, inventory: 'Kho' }).sync();
  const old: Record<string, { id: string; token: string }> = {};
  for (const name of ['Thu Sample', 'Nam Sample']) {
    const made = await call('POST', '/api/till/cashiers', KEY, {
      ...act,
      fullName: name,
    });
    old[name] = { id: made.json.cashier.id, token: made.json.token };
  }
  const open = async (who: string, at: string) => {
    const opened = await till(old[who].token, '', {
      till: at,
      openingCount: [{ denomination: '100', count: 1 }],
    });
    const name = opened.json.session?.name as string;
    t.ok(name, opened.text.slice(0, 160));
    t.equal((await till(old[who].token, `/${name}/sales`, sale)).status, 200);
    return name;
  };
  const hers = await open('Thu Sample', 'Main till');
  const closed = await till(old['Thu Sample'].token, `/${hers}/close`, {
    closingCount: [{ denomination: '100', count: 2 }],
    cashOut: null,
  });
  t.ok(closed.json.batch?.id, closed.text.slice(0, 160));
  const his = await open('Nam Sample', 'Quầy 2');
  if (!process.env.CL_SIGNED) {
    await running!.close();
    const file = new BetterSQLite3(dbPath);
    file.prepare('update TillCashier set signature = null').run();
    file.close();
    await start();
  }
  const anew = await call('POST', '/api/users', KEY, {
    ...act,
    kind: 'cashier',
    fullName: 'Thu Sample',
    replaces: old['Thu Sample'].id,
  });
  t.equal(anew.status, 201, anew.text.slice(0, 200));
  const inside = await call('POST', '/api/sign-in', '', {
    name: 'Thu Sample',
    password: anew.json.passphrase,
    newPassword: 'the till of Thu Sample at dusk',
  });
  const token = inside.json?.token as string;
  t.ok(token, inside.text.slice(0, 160));
  const tillsOf = async (tok: string) =>
    Object.fromEntries(
      ((await call('GET', '/api/view/tills', tok)).json.tills as Any[]).map(
        (x) => [
          x.name,
          [
            x.openSession,
            x.openSessionBy ?? null,
            x.waitingSession?.name ?? null,
          ],
        ]
      )
    );
  t.deepEqual(
    await tillsOf(token),
    {
      'Main till': [null, null, hers],
      'Quầy 2': [his, 'cashier', null],
    },
    'her: Quầy 2 holds another cashier’s session; hers waits on Main till'
  );
  for (const [session, openedBy] of [
    [hers, 'yourself'],
    [his, 'cashier'],
  ])
    t.deepEqual(
      [
        (await call('GET', `/api/view/till-sessions/${session}`, token)).json
          .details?.openedBy,
      ],
      [openedBy],
      `the refusals say the same of ${session}`
    );
  t.deepEqual(
    await tillsOf(old['Nam Sample'].token),
    {
      'Main till': [null, null, hers],
      'Quầy 2': [his, 'you', null],
    },
    'him: his own'
  );
  t.deepEqual(
    await tillsOf(KEY),
    {
      'Main till': [null, null, hers],
      'Quầy 2': [his, null, null],
    },
    'the owner: nothing more than before'
  );

  // His sign-in made anew while his session is open: his earlier one's.
  const hisAnew = await call('POST', '/api/users', KEY, {
    ...act,
    kind: 'cashier',
    fullName: 'Nam Sample',
    replaces: old['Nam Sample'].id,
  });
  const him = (
    await call('POST', '/api/sign-in', '', {
      name: 'Nam Sample',
      password: hisAnew.json.passphrase,
      newPassword: 'the till of Nam Sample at dawn',
    })
  ).json?.token as string;
  t.ok(him, 'he is in anew');
  t.deepEqual(
    (await tillsOf(him))['Quầy 2'],
    [his, 'yourself', null],
    'him anew: opened with his earlier sign-in'
  );
  // He opens his own on another till (verifier 339177b3, S3): both said.
  await fyo()
    .doc.getNewDoc('POSProfile', { name: 'Quầy 4', inventory: 'Kho' })
    .sync();
  const hisNew = await till(him, '', {
    till: 'Quầy 4',
    openingCount: [{ denomination: '100', count: 1 }],
  });
  t.ok(hisNew.json.session?.name, hisNew.text.slice(0, 160));
  const hisTills = await tillsOf(him);
  t.deepEqual(
    [hisTills['Quầy 2'], hisTills['Quầy 4']],
    [
      [his, 'yourself', null],
      [hisNew.json.session?.name, 'you', null],
    ],
    'him: his earlier one’s and his own'
  );

  // The owner's own session on a third till.
  await fyo()
    .doc.getNewDoc('POSProfile', { name: 'Quầy 3', inventory: 'Kho' })
    .sync();
  const owners = await till(KEY, '', {
    till: 'Quầy 3',
    openedBy: 'Sample Owner',
    openingCount: [],
  });
  t.ok(owners.json.session?.name, owners.text.slice(0, 160));
  t.deepEqual(
    (await tillsOf(token))['Quầy 3'],
    [owners.json.session?.name, 'owner', null],
    'the owner’s session: the owner’s'
  );
});

test('CL: end', async (t) => {
  await running?.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.pass();
});
