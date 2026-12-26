/**
 * Issue 398, from the customer check of v0.4.65: a cashier whose sign-in the
 * owner makes new while one of their sessions isn't posted. The new one is
 * told that the session was opened with the earlier one, and stays out of it
 * as before; and the owner reads when a session only waits for them.
 */
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import { companies } from 'server/companies';
import test from 'tape';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-renewed398-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const KEY = 'approver-token-for-renewed-398-0123456789';
const saved = process.env.PACIOLI_APPROVER_TOKEN;
let running: RunningServer;

type Json = Record<string, any>;
async function call(method: string, p: string, token: string, body?: unknown) {
  const res = await fetch(`${running.url}${p}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as Json };
}
const act = { approverId: 'owner-1', reason: 'issue 398 test' };
async function make(fullName: string, more: Json = {}) {
  const body = { ...act, fullName, ...more };
  const { json } = await call('POST', '/api/till/cashiers', KEY, body);
  if (!json.token) throw new Error(JSON.stringify(json));
  return { id: json.cashier.id as string, token: json.token as string };
}
let calls = 0;
const till = (token: string, p: string, body: Json) =>
  call('POST', `/api/till/sessions${p}`, token, {
    idempotencyKey: `renewed-398-${String(++calls).padStart(8, '0')}`,
    ...body,
  });
const db = () =>
  companies()
    .find((c) => c.id === 'main')!
    .fyo()!.db;

const told = ({ status, json }: { status: number; json: Json }) => {
  const details = (json.details ?? json.error?.details ?? {}) as Json;
  return {
    status,
    code: json.error?.code ?? json.code,
    reason: details.reason,
    openedBy: details.openedBy,
    words: String(json.error?.message ?? json.error),
  };
};
/** All that somebody can try in a session that isn't theirs. */
const tries = async (token: string, session: string) => [
  ...(await Promise.all(
    [
      ['/sales', { lines: [], payments: [] }],
      ['/price', { lines: [] }],
      ['/returns', { returnAgainst: 'SINV-1001', lines: [] }],
      ['/close-preview', { closingCount: [] }],
      ['/close', { closingCount: [] }],
    ].map(([p, body]) => till(token, `/${session}${p as string}`, body as Json))
  )),
  await call('GET', `/api/view/till-sessions/${session}`, token),
];

let lan: { id: string; token: string };
let session: string;

test('398 renewed: setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = KEY;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Cửa Hàng Mẫu', country: 'Vietnam' },
  });
  lan = await make('Lan Mẫu');
  const opened = await till(lan.token, '', {
    openingCount: [{ denomination: '100000', count: 1 }],
  });
  session = opened.json.session?.name as string;
  t.ok(session, JSON.stringify(opened.json).slice(0, 160));
});

test('398 renewed: the owner reads when a session only waits for them (BP)', async (t) => {
  const row = async () => {
    const { json } = await call('GET', '/api/till/cashiers', KEY);
    const { openSession, sessionWaits } = json.cashiers[0] as Json;
    return [openSession === session, sessionWaits];
  };
  const as = async (status: string) => {
    await db().update('TillSession', { name: session, status });
    return await row();
  };
  t.deepEqual(await row(), [true, undefined], 'open: the cashier closes it');
  t.deepEqual(await as('closingRequested'), [true, true], 'closed, waits');
  t.deepEqual(await as('approved'), [true, true], 'approved, not posted');
  t.deepEqual(await as('rejected'), [true, undefined], 'to be counted again');
  for (const done of ['posted', 'closed'])
    t.deepEqual(await as(done), [false, undefined], done);
  t.deepEqual(await as('open'), [true, undefined]);
});

test('398 renewed: the new sign-in stays out, and is told why (BQ)', async (t) => {
  const minh = await make('Minh Mẫu');
  const namesake = await make('Lan Mẫu');
  const second = await make('Lan Mẫu', { replaces: lan.id });
  const third = await make('Lan Mẫu', { replaces: second.id });
  const stored = async () =>
    JSON.stringify([
      await db().getAllRaw('TillSession', { fields: ['*'] }),
      await db().getAllRaw('SalesInvoice', { fields: ['name'] }),
    ]);
  const before = await stored();

  for (const [who, { token }] of Object.entries({ third, minh, namesake })) {
    const answers = (await tries(token, session)).map(told);
    const mine = who === 'third';
    t.deepEqual(
      answers.map(({ status, code, reason }) => [status, code, reason]),
      answers.map((_, i) => [
        403,
        i < 5 ? 'SESSION_NOT_YOURS' : 'FORBIDDEN',
        'TILL_SESSION_NOT_YOURS',
      ]),
      `${who}: refused, whatever they try`
    );
    t.deepEqual(
      [...new Set(answers.map((a) => a.openedBy))],
      [mine ? 'yourself' : 'cashier'],
      `${who}: opened by ${mine ? 'their earlier sign-in' : 'another'}`
    );
    t.ok(
      answers.every(({ words }) =>
        mine
          ? /opened with your earlier sign-in/.test(words) &&
            /Ask the owner to close it/.test(words) &&
            !/another cashier/.test(words)
          : /opened by another cashier, Lan Mẫu/.test(words)
      ),
      answers[0].words
    );
  }
  t.equal(await stored(), before, 'nothing changed');
  t.equal(
    (await call('GET', '/api/session', second.token)).status,
    401,
    'the one in between ended'
  );
  t.deepEqual(
    (await call('GET', '/api/view/till-sessions', third.token)).json.sessions,
    [],
    'nor is it in their list'
  );
});

test('398 renewed: what the owner’s acts say changes words only', async (t) => {
  // Written into the file while Pacioli is stopped: it refuses such a change.
  const forged = [
    [
      'took the place of Lan’s',
      (id: string) => ({ replaces: lan.id, cashier: id }),
    ],
    ['of its own', (id: string) => ({ replaces: id, cashier: id })],
    ['nothing in it', () => null],
    ['can’t be read', () => undefined],
  ] as const;
  const made: { id: string; token: string }[] = [];
  for (const [what] of forged) made.push(await make(`Giả ${what}`));
  await running.close();
  const file = new Database(dbPath);
  forged.forEach(([, detail], i) => {
    const { changes } = file
      .prepare(
        "update ApproverAction set detail = ? where action = 'cashier_create' and detail like ?"
      )
      .run(JSON.stringify(detail(made[i].id)) ?? '{', `%${made[i].id}%`);
    t.equal(changes, 1, `made up: ${forged[i][0]}`);
  });
  file.close();
  running = await startServer({ port: 0, dbPath, newCompany: {} });
  for (const [i, { token }] of made.entries()) {
    const answers = (await tries(token, session)).map(told);
    t.ok(
      answers.every(
        ({ status, reason }) =>
          status === 403 && reason === 'TILL_SESSION_NOT_YOURS'
      ),
      `still refused, whatever they try: ${forged[i][0]}`
    );
    t.deepEqual(
      [...new Set(answers.map((a) => a.openedBy))],
      [i ? 'cashier' : 'yourself'],
      'only the words follow it'
    );
  }
});

test('398 renewed: cleanup', async (t) => {
  await running.close();
  if (saved === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = saved;
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
