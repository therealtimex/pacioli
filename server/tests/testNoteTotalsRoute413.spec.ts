/**
 * Issue 413: the owner's routes for notes from Frappe Books with a wrong total,
 * on a real server and a file that v0.31 made and v0.4.73 opened. The rules
 * have their own spec (agent-tools/tests/testNoteTotals413.spec.ts).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import { companyFyo } from 'server/companies';
import test from 'tape';
import { booksProblems, exemptBooksRule } from 'tests/booksSound';
import { gunzipSync } from 'zlib';
import type { NoteOnList } from '../../agent-tools/viewTypes';

const VARS = [
  'PACIOLI_APPROVER_TOKEN',
  'PACIOLI_AGENT_TOOL_TOKEN',
  'PACIOLI_APPROVER_TOKEN_FILE',
] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const OWNER_KEY = 'sample-approver-token-note-totals-413';
const AGENT_KEY = 'sample-agent-token-of-note-totals-413';
const who = { approverId: 'Sample Owner', reason: 'synthetic test' };
const OLD = '../../tests/fixtures/old-notes/v031-opened.books.db.gz';

let running: RunningServer;
interface Answer {
  notes?: NoteOnList[];
  result?: { notes: NoteOnList[] };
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

test("notes with a wrong total: the owner's routes", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-notes-413-'));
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

  const read = '/api/note-totals';
  const write = '/api/note-totals/answer';
  t.equal((await send('GET', read, '')).status, 401, 'no key: refused');
  t.equal((await send('GET', read, AGENT_KEY)).status, 403, 'the agent too');

  const { status, json } = await send('GET', read, OWNER_KEY);
  t.equal(status, 200, 'the owner reads the list');
  t.equal(json.notes?.length, 11, 'with every note');
  const its = json.notes!.find(({ state }) => state === 'gaveTooMuch')!;
  const body = { ...who, answer: 'kept', notes: [its] };
  const agents = async () =>
    (await send('POST', '/api/agent-tools/get_note_totals', AGENT_KEY, {})).json
      .result?.notes.length;
  t.equal(await agents(), 11, 'as the agent does with its tool');

  t.equal((await send('POST', write, AGENT_KEY, body)).status, 403, 'agent');
  const delegate = { ...body, approverKind: 'delegate' };
  t.equal(
    (await send('POST', write, OWNER_KEY, delegate)).status,
    400,
    'nor a delegate'
  );
  const silent = { ...body, reason: '' };
  t.equal(
    (await send('POST', write, OWNER_KEY, silent)).status,
    400,
    'nor without a reason'
  );
  t.equal(await agents(), 11, 'and nothing changed');

  const done = await send('POST', write, OWNER_KEY, body);
  t.equal(done.status, 200, "the owner's word is taken");
  t.equal(
    done.json.notes?.find(({ note }) => note === its.note)?.answer?.answer,
    'kept',
    'the owner still sees the note'
  );
  t.equal(await agents(), 10, 'the agent does not');

  // The file's notes stand in the ledger the wrong way: nothing else is off.
  const fyo = companyFyo()!;
  const listed = new Set(json.notes!.map(({ party }) => party));
  const off = await booksProblems(fyo);
  t.ok(off.length, 'the notes are still as they were');
  t.deepEqual(
    off.filter(({ rule, detail }) => {
      const party = /\/ party (.+?): ledger/.exec(detail)?.[1];
      return rule !== 'R4' || !party || !listed.has(party);
    }),
    [],
    "only the balances of the list's customers and suppliers"
  );
  exemptBooksRule(fyo, 'R4', 'notes that Frappe Books totalled wrongly');
  t.end();
});

test('close', async () => {
  await running?.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
});
