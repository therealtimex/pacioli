/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 414: viewers and cashiers who sign in with a name and a password,
 * through the server. A temporary passphrase is shown once and works once; of
 * two with the same one, one gets in. A browser opens exactly what the same
 * person's long key opens, at every route. Whoever is removed is out from the
 * next request on. What the owner's key hasn't signed gets no password.
 * And no passphrase, password or key is in any file, act or printed line.
 * Made-up names only (rule 9).
 */
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { companyFyo } from '../companies';
import { Router } from '../http';
import { personShown } from '../people';
import { registerRoutes } from '../routes';

type Any = any;
const KEY = 'users-414-approver-key-0123456789abcdefghijkl';
const NEXT_KEY = 'users-414-another-approver-key-0123456789abcd';
const AGENT = 'users-414-agent-key-0123456789abcdefghijklmno';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-users414-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const act = {
  approverId: 'Sample Owner',
  approverKind: 'human',
  reason: 'synthetic',
};
const PASSWORD = 'river under seven bridges';
const HOUR = 3_600_000;
const SECRET =
  /pacioli-(owner|viewer|cashier)-[0-9a-f]{64}|"(token|passphrase)":/;

/** Every secret that was given out, and what the server printed. */
const secrets = new Set<string>([PASSWORD]);
const said: string[] = [];
let running: RunningServer | null = null;
const stop = async () => {
  await running?.close();
  running = null;
};
async function start(key = KEY) {
  process.env.PACIOLI_APPROVER_TOKEN = key;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Synthetic Users Co', country: 'Vietnam' },
  });
}
async function call(method: string, p: string, token = '', body?: unknown) {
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
    // The page itself.
  }
  for (const k of ['token', 'passphrase'])
    if (typeof json?.[k] === 'string') secrets.add(json[k]);
  const code = String(json?.error?.code ?? json?.code ?? '');
  return {
    status: res.status,
    json,
    text,
    code,
    told: `${res.status} ${code}`.trim(),
  };
}
const make = (kind: string, fullName: string, more: object = {}) =>
  call('POST', '/api/users', KEY, { ...act, kind, fullName, ...more });
const does = (id: string, what: string, key = KEY) =>
  call('POST', `/api/users/${id}/${what}`, key, act);
const signIn = (name: string, password: string, newPassword?: string) =>
  call('POST', '/api/sign-in', '', { name, password, newPassword });
const user = async (id: string): Promise<Any> =>
  (await call('GET', '/api/users', KEY)).json.users.find(
    (u: Any) => u.signIn === id
  );
const alive = async (token: string) =>
  (await call('GET', '/api/session', token)).status === 200;
const longKey = async (kind: 'viewer' | 'cashier', fullName: string) => {
  const { json } = await call(
    'POST',
    kind === 'cashier' ? '/api/till/cashiers' : '/api/approvals/credentials',
    KEY,
    { ...act, fullName, ...(kind === 'viewer' ? { kind } : {}) }
  );
  return {
    id: (json.cashier ?? json.credential).id as string,
    token: json.token as string,
  };
};
/** A row as only another program would change it. */
const change = (sql: string, ...values: unknown[]) => {
  const file = new BetterSQLite3(dbPath);
  try {
    return file.prepare(sql).run(...values).changes;
  } finally {
    file.close();
  }
};
async function later<T>(ms: number, work: () => Promise<T>): Promise<T> {
  const now = Date.now;
  Date.now = () => now() + ms;
  try {
    return await work();
  } finally {
    Date.now = now;
  }
}

const print = { log: console.log, error: console.error, warn: console.warn };
test('414 users: setup', async (t) => {
  for (const k of ['error', 'warn'] as const)
    console[k] = (...a: unknown[]) => {
      said.push(a.map(String).join(' '));
      print[k](...a);
    };
  await start();
  t.ok(running);
});

for (const kind of ['viewer', 'cashier'] as const)
  test(`414 users: a ${kind} from the passphrase to the end`, async (t) => {
    const name = kind === 'viewer' ? 'Mai Sample' : 'Lan Sample';
    const made = await make(kind, name);
    t.equal(made.status, 201, made.text.slice(0, 200).replace(SECRET, '…'));
    const { signIn: id, passphrase } = made.json;
    t.notOk('token' in made.json, 'no long key is offered beside it');
    t.equal((await user(id)).password, 'waits');
    t.equal((await user(id)).hasOldKey, false);

    const first = await signIn(name, passphrase.toUpperCase());
    t.deepEqual(
      [first.status, first.json.choosePassword, first.json.token],
      [200, true, undefined],
      'they choose their own password first'
    );
    t.equal((await user(id)).password, 'waits', 'and nothing is spent by it');
    for (const [weak, why] of [
      ['short', 'too short'],
      [name + name, 'the name'],
      [passphrase, 'the passphrase itself'],
    ])
      t.equal((await signIn(name, passphrase, weak)).status, 400, why);

    const inside = await signIn(name, passphrase, PASSWORD);
    t.equal(inside.status, 200);
    const { token } = inside.json;
    t.deepEqual([inside.json.kind, inside.json.signIn], [kind, id]);
    t.ok(token.startsWith(`pacioli-${kind}-`));
    t.ok(await alive(token), 'in at once');
    t.equal(
      (await signIn(name, passphrase, 'another one of twelve')).told,
      '401 SIGN_IN_REFUSED',
      'the passphrase works once'
    );
    let row = await user(id);
    t.deepEqual(
      [row.password, row.isSeen, row.browsers.length],
      ['own', false, 1]
    );
    t.equal((await does(id, 'confirm')).status, 200);
    row = await user(id);
    t.ok(row.isSeen && row.firstSignInAt, 'the owner has seen it');
    change(
      `UPDATE "SignInUser" SET "confirmedAt" = NULL, "confirmedBy" = NULL WHERE "signIn" = ?`,
      id
    );
    await stop();
    await start();
    const { status } = await call('GET', '/api/session', token);
    t.equal(
      status,
      401,
      'a row changed by another program counts for nothing: its signature is over all of it'
    );

    const again = await does(id, 'passphrase');
    t.equal(again.status, 200, 'a new passphrase');
    t.equal((await signIn(name, PASSWORD)).status, 401, 'the old password');
    const back = (await signIn(name, again.json.passphrase, PASSWORD)).json;
    const other = (await signIn(name, PASSWORD)).json;
    t.ok((await alive(back.token)) && (await alive(other.token)));
    t.equal(
      (await call('POST', '/api/my-sign-in/sign-out', other.token, {})).status,
      200
    );
    t.notOk(await alive(other.token), 'signed out here');
    t.ok(await alive(back.token), 'and not there');
    const third = (await signIn(name, PASSWORD)).json;
    const changed = await call(
      'POST',
      '/api/my-sign-in/change-password',
      back.token,
      { present: PASSWORD, password: `${PASSWORD} ${kind}` }
    );
    secrets.add(`${PASSWORD} ${kind}`);
    t.deepEqual([changed.status, changed.json.endedBrowsers], [200, 1]);
    t.ok(await alive(back.token));
    t.notOk(await alive(third.token), 'their other browsers end');

    t.equal((await does(id, 'remove')).status, 200);
    const gone = await call('GET', '/api/session', back.token);
    t.equal(gone.status, 401, 'removed: out from the next request on');
    t.equal((await signIn(name, `${PASSWORD} ${kind}`)).status, 401);
    t.equal(await user(id), undefined);
    await stop();
    await start();
    t.notOk(await alive(back.token), 'also after a restart');
  });

test('414 users: two at once with one passphrase', async (t) => {
  for (let i = 0; i < 4; i++) {
    const name = `Twice Sample ${i}`;
    const { passphrase, signIn: id } = (await make('viewer', name)).json;
    const own = [0, 1].map((n) => `their own password ${i} ${n}`);
    own.forEach((p) => secrets.add(p));
    const both = await Promise.all(own.map((p) => signIn(name, passphrase, p)));
    t.deepEqual(
      both.map((r) => r.told).sort(),
      ['200', '401 SIGN_IN_REFUSED'],
      'one gets in, the other is refused'
    );
    const won = both.findIndex((r) => r.status === 200);
    t.ok(await alive(both[won].json.token));
    t.equal((await user(id)).browsers.length, 1, 'one browser');
    t.equal((await signIn(name, own[1 - won])).status, 401);
    t.equal((await signIn(name, own[won])).status, 200, 'and its password');
  }
});

test('414 users: late, unknown and ended are refused alike', async (t) => {
  const { passphrase, signIn: id } = (await make('viewer', 'Late Sample')).json;
  const words = new Set<string>();
  const refused = async (what: string, r: ReturnType<typeof signIn>) => {
    const { status, text } = await r;
    t.equal(status, 401, what);
    words.add(text);
  };
  await later(25 * HOUR, async () => {
    await refused('after 24 hours', signIn('Late Sample', passphrase));
    await refused(
      'also with a password chosen',
      signIn('Late Sample', passphrase, PASSWORD)
    );
    t.equal((await user(id)).password, 'late');
  });
  t.equal((await signIn('Late Sample', passphrase)).status, 200, 'in time');
  const next = await does(id, 'passphrase');
  await refused('the one before', signIn('Late Sample', passphrase));
  await does(id, 'remove');
  await refused('removed', signIn('Late Sample', next.json.passphrase));
  await refused('nobody', signIn('Nobody Sample', passphrase));
  t.equal(words.size, 1, 'in the same words');
});

test('414 users: one name, one person', async (t) => {
  const taken = async (name: string, kind = 'viewer') => {
    const { status, json } = await make(kind, name);
    return [status, json?.error?.details?.reason ?? json?.details?.reason];
  };
  const old = await longKey('viewer', 'Binh Sample');
  t.deepEqual(await taken('binh  sample', 'cashier'), [400, 'taken']);
  // U3: an approver with a password too, under a name nobody has.
  t.equal((await make('approver', 'Chief Sample')).status, 201, 'an approver');
  t.deepEqual(await taken('chief  SAMPLE', 'viewer'), [400, 'taken']);
  const cashier = (await make('cashier', 'Hoa Sample')).json;
  const second = await call('POST', '/api/till/cashiers', KEY, {
    ...act,
    fullName: 'HOA sample',
  });
  t.equal(second.status, 400, 'nor a second long key for a name with one');
  const mine = await make('cashier', 'Hoa Sample', {
    replaces: cashier.signIn,
  });
  t.equal(mine.status, 201, 'in place of the one before');
  t.equal((await signIn('Hoa Sample', cashier.passphrase)).status, 401);
  t.equal((await signIn('Hoa Sample', mine.json.passphrase)).status, 200);

  // Another's sign-in is no cashier's to replace: 400, not 500 (339177b3's S4).
  // Nor does the owner's name become a user's (339177b3's S3): in Settings,
  // or when the owner's account is made anew.
  const reasonOf = (r: Any) => [
    r.status,
    r.json?.error?.details?.reason ?? r.json?.details?.reason,
  ];
  const wrong = await make('cashier', 'Hoa Sample', { replaces: old.id });
  t.deepEqual(reasonOf(wrong), [400, 'cashier_replaces']);
  const settings = await call('POST', '/api/approvals/settings', KEY, {
    ...act,
    ownerApproverName: 'hoa  SAMPLE',
  });
  t.deepEqual(reasonOf(settings), [400, 'taken'], 'not in Settings');
  const { json: ready } = await call(
    'POST',
    '/api/owner-account/prepare',
    KEY,
    {
      password: PASSWORD,
      fullName: 'Hoa Sample',
    }
  );
  const anew = await call('POST', '/api/owner-account', KEY, {
    ...act,
    ticket: ready?.ticket,
    fullName: 'Hoa Sample',
  });
  t.deepEqual(reasonOf(anew), [400, 'taken'], 'nor for the account');
  t.notEqual(
    (await call('GET', '/api/approvals/settings', KEY)).json?.ownerApproverName,
    'hoa  SAMPLE'
  );
  await does(old.id, 'remove');
  await does(mine.json.signIn, 'remove');
});

/** Every route of the server, as one of the two keys of a person finds it. */
async function everywhere(token: string) {
  const router = new Router();
  registerRoutes(router);
  const out: Record<string, string> = {};
  for (const { method, pattern } of router.routes) {
    if (!pattern.startsWith('/api/') || method === 'HEAD') continue;
    if (/^\/api\/(health|setup|sign-in|my-sign-in)/.test(pattern)) continue;
    const { told, json } = await call(
      method,
      pattern.replace(/:\w+/g, 'none'),
      token,
      method === 'GET' ? undefined : {}
    );
    const reason = json?.error?.details?.reason ?? json?.details?.reason ?? '';
    out[`${method} ${pattern}`] = `${told} ${reason}`.trim();
  }
  return out;
}

for (const kind of ['viewer', 'cashier'] as const)
  test(`414 users: a ${kind}'s browser opens what their long key opens`, async (t) => {
    const name = `Both ${kind}`;
    const old = await longKey(kind, name);
    t.ok(await alive(old.token));
    t.equal((await user(old.id)).password, 'none', 'nothing changed for them');
    const { json } = await does(old.id, 'passphrase');
    const { token } = (await signIn(name, json.passphrase, PASSWORD)).json;
    const [byKey, byBrowser] = [
      await everywhere(old.token),
      await everywhere(token),
    ];
    t.deepEqual(byBrowser, byKey, `${Object.keys(byKey).length} routes`);
    const open = Object.entries(byKey).filter(([, v]) => v.startsWith('200'));
    t.ok(open.length > 0, `${open.length} answer`);
    t.notOk(
      open.some(([r]) => /users|credentials|cashiers|token/.test(r)),
      'none about sign-ins'
    );
    for (const what of ['passphrase', 'confirm', 'end-old-key', 'remove'])
      t.ok((await does(old.id, what, token)).status >= 401, `not ${what}`);
    t.equal(
      (await call('POST', '/api/my-sign-in/sign-out', old.token, {})).status,
      403,
      'a long key has no browser to sign out'
    );
    // Whichever key of theirs an agent sends: refused, and the owner is told.
    const refusals = async () =>
      (
        (await call('GET', '/api/agent-access', KEY)).json.company
          .byReason as Any[]
      ).find((r) => r.reason === `${kind}_key`)?.count ?? 0;
    const told = await refusals();
    for (const theirs of [token, old.token]) {
      const r = await call('GET', '/api/agent-tools', theirs);
      t.deepEqual(
        [r.told, r.json.details?.reason],
        [`403 ${kind.toUpperCase()}_NOT_ALLOWED`, `${kind}_key`]
      );
    }
    t.equal(await refusals(), told + 2, 'both on the owner’s record');
    const session = await call('GET', '/api/session', token);
    t.notOk(/"browser"|digest|signature/i.test(session.text));

    t.ok((await alive(old.token)) && (await alive(token)), 'both count');
    const digest = 'SELECT "tokenDigest" AS d FROM';
    const table = kind === 'viewer' ? 'ApproverCredential' : 'TillCashier';
    const read = () => {
      const file = new BetterSQLite3(dbPath);
      try {
        return (
          file
            .prepare(`${digest} "${table}" WHERE "name" = ?`)
            .get(old.id) as Any
        ).d as string;
      } finally {
        file.close();
      }
    };
    const before = read();
    t.equal((await does(old.id, 'end-old-key')).status, 200);
    t.notEqual(read(), before, 'an older Pacioli refuses it too');
    t.notOk(await alive(old.token), 'the long key is out');
    t.ok(await alive(token), 'the browser goes on');
    t.equal((await does(old.id, 'end-old-key')).status, 409, 'once');
    await stop();
    await start();
    t.notOk(await alive(old.token));
    t.ok(await alive(token), 'also after a restart');
    await does(old.id, 'remove');
  });

/** The company file as it is now; what comes back puts it in its place. */
const fileNow = async () => {
  await stop();
  const copy = fs.readFileSync(dbPath);
  await start();
  return async () => {
    await stop();
    for (const end of ['-wal', '-shm'])
      fs.rmSync(`${dbPath}${end}`, { force: true });
    fs.writeFileSync(dbPath, copy);
    await start();
  };
};

test('414 users: an older file brings nobody back', async (t) => {
  const people = [];
  for (const kind of ['viewer', 'cashier'] as const) {
    const old = await longKey(kind, `Older File ${kind}`);
    const { json } = await does(old.id, 'passphrase');
    const { token } = (
      await signIn(`Older File ${kind}`, json.passphrase, PASSWORD)
    ).json;
    t.ok((await alive(old.token)) && (await alive(token)), kind);
    people.push({ kind, old, token });
  }
  const putBack = await fileNow();
  for (const { old, token } of people) {
    await does(old.id, 'end-old-key');
    await does(old.id, 'passphrase');
    t.notOk(await alive(token));
  }
  await putBack();
  for (const { kind, old, token } of people) {
    t.notOk(await alive(old.token), `${kind}: not the long key that was ended`);
    t.notOk(await alive(token), 'nor the browser');
    t.equal(
      (await signIn(`Older File ${kind}`, PASSWORD)).status,
      401,
      'nor a password'
    );
  }
});

/** A viewer and a cashier, each signed in with a password. */
async function bothIn(t: test.Test, called: string) {
  const people: { kind: string; name: string; id: string; token: string }[] =
    [];
  for (const kind of ['viewer', 'cashier']) {
    const name = `${called} ${kind}`;
    const { signIn: id, passphrase } = (await make(kind, name)).json;
    const { token } = (await signIn(name, passphrase, PASSWORD)).json;
    t.ok(await alive(token), kind);
    people.push({ kind, name, id, token });
  }
  const nobodyIsIn = async (why: string) => {
    for (const { kind, name, token } of people) {
      t.notOk(await alive(token), `${why}: ${kind}, not the browser`);
      t.notEqual(
        (await signIn(name, PASSWORD)).status,
        200,
        'nor the password'
      );
    }
  };
  return { people, nobodyIsIn };
}

test('414 users: ended by a Pacioli that knows no passwords', async (t) => {
  const { people, nobodyIsIn } = await bothIn(t, 'Elsewhere');
  // It records the act; the account and its browser it can't end.
  await stop();
  for (const { kind, id } of people)
    change(
      `INSERT INTO "ApproverAction" ("name", "action", "detail", "approverId", "approverKind", "reason", "created", "createdBy", "modified", "modifiedBy")
       VALUES (?, ?, ?, 'Sample Owner', 'human', 'synthetic', ?, 'x', ?, 'x')`,
      `elsewhere-${kind}`,
      kind === 'viewer' ? 'credential_revoke' : 'cashier_revoke',
      JSON.stringify({ [kind === 'viewer' ? 'credential' : 'cashier']: id }),
      '2026-01-01T00:00:00.000Z',
      '2026-01-01T00:00:00.000Z'
    );
  await start();
  await nobodyIsIn('revoked there');
});

test("414 users: what the owner's key hasn't signed gets no password", async (t) => {
  for (const [kind, table] of [
    ['viewer', 'ApproverCredential'],
    ['cashier', 'TillCashier'],
  ] as const) {
    const old = await longKey(kind, `Unsigned ${kind}`);
    await stop();
    change(`UPDATE "${table}" SET "signature" = NULL WHERE "name" = ?`, old.id);
    await start();
    t.equal((await user(old.id)).makeNew, true);
    for (const what of ['passphrase', 'end-old-key']) {
      const { told, json } = await does(old.id, what);
      t.equal(told, '409 CONFLICT', `${kind}: ${what}`);
      t.equal((json.error?.details ?? json.details)?.reason, 'not_signed');
    }
    const made = await make(kind, `Unsigned ${kind}`, { replaces: old.id });
    t.equal(made.status, 201, 'made new in its place');
    t.notOk(await alive(old.token));
    t.equal(
      (await signIn(`Unsigned ${kind}`, made.json.passphrase)).status,
      200
    );
  }
});

test('414 users: the phone shows a name only from a signed row', async (t) => {
  // The Lead's question at 00c9b16d: a name changed in the file before Pacioli
  // read it isn't shown as whose passphrase it is.
  for (const [kind, table] of [
    ['viewer', 'ApproverCredential'],
    ['cashier', 'TillCashier'],
  ] as const) {
    const old = await longKey(kind, `Shown ${kind}`);
    const shown = async () => personShown(companyFyo()!, old.id);
    t.deepEqual(await shown(), { id: old.id, kind, name: `Shown ${kind}` });
    await stop();
    change(
      `UPDATE "${table}" SET "fullName" = ? WHERE "name" = ?`,
      'Other',
      old.id
    );
    await start();
    t.equal(await shown(), null, `${kind}: changed in the file, no name`);
    await stop();
    change(
      `UPDATE "${table}" SET "fullName" = ? WHERE "name" = ?`,
      `Shown ${kind}`,
      old.id
    );
    await start();
    t.equal((await shown())?.name, `Shown ${kind}`, 'as it was, it is shown');
    await does(old.id, 'remove');
  }
});

test('414 users: what another program wrote into the open file is never signed', async (t) => {
  /** One field of a row, changed while Pacioli runs, and what it was. */
  const changed = async (
    [table, by, id, field, value]: [string, string, string, string, string],
    then: () => Promise<{ told: string }>
  ) => {
    const file = new BetterSQLite3(dbPath);
    const read = () =>
      file
        .prepare(
          `SELECT "${field}" AS v, "signature" AS s FROM "${table}" WHERE "${by}" = ?`
        )
        .get(id) as { v: string; s: string };
    const write = (v: string) =>
      file
        .prepare(`UPDATE "${table}" SET "${field}" = ? WHERE "${by}" = ?`)
        .run(v, id);
    const before = read();
    write(value);
    const { told } = await then();
    const after = read();
    write(before.v);
    file.close();
    return [told, after.v === value && after.s === before.s];
  };
  for (const [kind, table] of [
    ['viewer', 'ApproverCredential'],
    ['cashier', 'TillCashier'],
  ] as const) {
    const old = await longKey(kind, `Changed ${kind}`);
    const { passphrase } = (await does(old.id, 'passphrase')).json;
    const mine = ['SignInUser', 'signIn', old.id] as const;
    t.deepEqual(
      await changed([...mine, 'expiresAt', '2099-01-01T00:00:00.000Z'], () =>
        signIn(`Changed ${kind}`, passphrase, PASSWORD)
      ),
      ['401 SIGN_IN_REFUSED', true],
      `${kind}: the first sign-in`
    );
    const { token } = (await signIn(`Changed ${kind}`, passphrase, PASSWORD))
      .json;
    t.ok(token, 'as it was, it lets them in');
    t.deepEqual(
      await changed([...mine, 'madeBy', 'Somebody Else'], () =>
        does(old.id, 'confirm')
      ),
      ['409 CONFLICT', true],
      '"Seen"'
    );
    t.deepEqual(
      await changed([...mine, 'madeBy', 'Somebody Else'], () =>
        call('POST', '/api/my-sign-in/change-password', token, {
          present: PASSWORD,
          password: 'another one of twelve',
        })
      ),
      ['401 SIGN_IN_REFUSED', true],
      'their own new password'
    );
    t.deepEqual(
      await changed([table, 'name', old.id, 'fullName', 'Sample Owner'], () =>
        does(old.id, 'end-old-key')
      ),
      ['409 CONFLICT', true],
      'the end of their old key'
    );
    t.ok(await alive(old.token), 'which goes on');
    for (const what of ['confirm', 'end-old-key'])
      t.equal((await does(old.id, what)).status, 200, `as it was: ${what}`);
    t.ok(await alive(token), 'and so do they');
  }
});

test('414 users: signed no longer, or by another key: the browser is out too', async (t) => {
  for (const [kind, table] of [
    ['viewer', 'ApproverCredential'],
    ['cashier', 'TillCashier'],
  ] as const) {
    const name = `Later unsigned ${kind}`;
    const { signIn: id, passphrase } = (await make(kind, name)).json;
    const { token } = (await signIn(name, passphrase, PASSWORD)).json;
    t.ok(await alive(token));
    await stop();
    change(`UPDATE "${table}" SET "madeBy" = 'Else' WHERE "name" = ?`, id);
    await start();
    t.equal((await user(id)).makeNew, true, `${kind}: changed in the file`);
    const { status, code } = await call('GET', '/api/session', token);
    t.equal(status, 401, `the browser counts no more: ${code}`);
    t.equal((await signIn(name, PASSWORD)).status, 401, 'nor the password');
    await does(id, 'remove');
  }

  const { signIn: id, passphrase } = (await make('viewer', 'Under Key')).json;
  const { token } = (await signIn('Under Key', passphrase, PASSWORD)).json;
  await stop();
  await start(NEXT_KEY);
  t.notOk(await alive(token), 'the key replaced: every password is out');
  t.equal((await signIn('Under Key', PASSWORD)).status, 401);
  await stop();
  await start();
  t.ok(await alive(token), 'and back with the key that signed it');
  await does(id, 'remove');
});

// Marked for good: nothing but the last test comes after it.
test('414 users: in a copy nobody signs in with a password', async (t) => {
  const { nobodyIsIn } = await bothIn(t, 'Copied');
  const marked = await call('POST', '/api/company-copy/mark', KEY, {
    ...act,
    name: 'Test copy',
    documents: 'try',
  });
  t.equal(marked.status, 200, marked.text.slice(0, 200));
  await nobodyIsIn('a copy');
});

test('414 users: nothing secret is left anywhere', async (t) => {
  const acts = await call('GET', '/api/approvals/actions', KEY);
  const list = await call('GET', '/api/users', KEY);
  await stop();
  Object.assign(console, print);
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of fs.readdirSync(d, { withFileTypes: true }))
      f.isDirectory()
        ? walk(path.join(d, f.name))
        : files.push(path.join(d, f.name));
  };
  walk(dir);
  t.ok(files.some((f) => f.endsWith('sign-ins.json')));
  const bytes = files.map((f) => fs.readFileSync(f, 'latin1'));
  let found = 0;
  for (const s of secrets)
    if ([...bytes, ...said, acts.text, list.text].some((b) => b.includes(s)))
      found++;
  t.equal(found, 0, `none of ${secrets.size} in ${files.length} files`);
  t.notOk(SECRET.test(list.text), 'the list has nothing like a key');
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
});
