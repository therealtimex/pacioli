/**
 * Issue 416: the owner's routes for invoices from Frappe Books that showed
 * another amount open than was owed, on a real server and a file of v0.12. The
 * rules have their own spec (agent-tools/tests/testOpenAmountsList416.spec.ts).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import { companyFyo } from 'server/companies';
import test from 'tape';
import { booksProblems } from 'tests/booksSound';
import { gunzipSync } from 'zlib';
import type { OpenAmountOnList } from '../../agent-tools/viewTypes';

const VARS = [
  'PACIOLI_APPROVER_TOKEN',
  'PACIOLI_AGENT_TOOL_TOKEN',
  'PACIOLI_APPROVER_TOKEN_FILE',
] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const OWNER_KEY = 'sample-approver-token-open-amounts-416';
const AGENT_KEY = 'sample-agent-token-of-open-amounts-416';
const who = { approverId: 'Sample Owner', reason: 'synthetic test' };
const OLD = '../../tests/fixtures/open-amounts/v120.books.db.gz';

let running: RunningServer;
interface Answer {
  invoices?: OpenAmountOnList[];
  result?: { invoices: OpenAmountOnList[] };
  error?: string;
}
async function send(method: string, p: string, key: string, body?: unknown) {
  const res = await fetch(`${running.url}${p}`, {
    method,
    headers: {
      ...(key ? { authorization: `Bearer ${key}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as Answer };
}

test("open amounts from Frappe Books: the owner's routes", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-amounts-416-'));
  const dbPath = path.join(dir, 'pacioli.books.db');
  fs.writeFileSync(
    dbPath,
    gunzipSync(fs.readFileSync(path.join(__dirname, OLD)))
  );
  const keyFile = path.join(dir, 'approver.token');
  fs.writeFileSync(keyFile, `${OWNER_KEY}\n`);
  process.env.PACIOLI_APPROVER_TOKEN = OWNER_KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_KEY;
  process.env.PACIOLI_APPROVER_TOKEN_FILE = keyFile;
  running = await startServer({ port: 0, dbPath, newCompany: {} });

  const read = '/api/open-amounts';
  const write = '/api/open-amounts/answer';
  t.equal((await send('GET', read, '')).status, 401, 'no key: refused');
  t.equal((await send('GET', read, AGENT_KEY)).status, 403, 'the agent too');

  const { status, json } = await send('GET', read, OWNER_KEY);
  t.equal(status, 200, 'the owner reads the list');
  const all = json.invoices!.length;
  t.equal(all, 19, 'with every invoice that was put right');
  const asked = json.invoices!.filter(({ state }) => state !== 'putRight');
  t.deepEqual(
    asked.map(({ state, asks }) => [state, asks?.recorded, asks?.other]),
    [
      ['paidTooLittle', '233.31', '239.14'],
      ['paidTooLittle', '233.31', '256.64'],
    ],
    'two of them with a question'
  );
  const [its] = asked;
  const body = { ...who, answer: 'stillOwed', invoices: [its] };
  const agents = async () =>
    (await send('POST', '/api/agent-tools/get_open_amounts', AGENT_KEY, {}))
      .json.result?.invoices.length;
  t.equal(await agents(), all, 'as the agent does with its tool');

  const refused = async (key: string, sent: object, code: number, m: string) =>
    t.equal((await send('POST', write, key, sent)).status, code, m);
  await refused(AGENT_KEY, body, 403, 'the agent answers nothing');
  const delegate = { ...body, approverKind: 'delegate' };
  await refused(OWNER_KEY, delegate, 400, 'nor a delegate');
  await refused(OWNER_KEY, { ...body, reason: '' }, 400, 'nor without reason');
  const other = { ...body, answer: 'lessCameIn' };
  await refused(OWNER_KEY, other, 400, 'nor what is no answer to it');
  t.equal(await agents(), all, 'and nothing changed');

  const done = await send('POST', write, OWNER_KEY, body);
  t.equal(done.status, 200, "the owner's word is taken");
  t.equal(
    done.json.invoices?.find(({ name }) => name === its.name)?.answer?.answer,
    'stillOwed',
    'the owner still sees the invoice'
  );
  t.equal(await agents(), all - 1, 'the agent does not');
  t.deepEqual(await booksProblems(companyFyo()!), [], 'and the books agree');
  t.end();
});

test('close', async () => {
  await running?.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
});
