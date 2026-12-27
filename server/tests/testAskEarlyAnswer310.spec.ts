/**
 * Issue 310: an answer recorded before any message was given out waits for the
 * owner like any other, on their page and in Home's count.
 *
 * Synthetic company, made-up people. Nothing is ever sent or received.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { withAnswersBeside } from '../../agent-tools/asking/besideView';
import { giveOut } from '../../agent-tools/asking/giving';
import { setSourcesDir } from '../../agent-tools/sources/store';
import { companyFyo } from '../companies';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const OWNER = 'sample-approver-token-of-early-0123456789ab';
const AGENT = 'sample-agent-token-of-early-0123456789abcde';
const act = { approverId: 'Sample Owner', reason: 'synthetic test' };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-early-'));
const PARTY = 'Cty Minh An Mẫu';
const LAN = '+84900111222';

let running: RunningServer | null = null;
async function send(p: string, token: string, body?: unknown): Promise<Any> {
  const res = await fetch(`${running!.url}${p}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json()) as Any;
  if (res.status !== 200) throw new Error(`${p}: ${JSON.stringify(json)}`);
  return json;
}
const ask = (what: string, body: Any = {}) =>
  send(`/api/asking/${what}`, OWNER, { ...act, ...body });
let seq = 0;
const tool = async (name: string, input: Any) =>
  (
    await send(`/api/agent-tools/${name}`, AGENT, {
      idempotencyKey: `early-${++seq}-key`,
      agentId: 'sample-agent',
      reason: 'synthetic',
      ...input,
    })
  ).result;
const early = (text: string, more: Any = {}) =>
  tool('record_question_reply', {
    ...{ text, day: '2026-06-15', channel: 'zalo' },
    ...{ fromAddress: '0900 111 222', ...more },
  });
/** What the owner's page has, and how many Home counts. */
async function seen() {
  const { answers } = await send('/api/asking', OWNER);
  const { answers: count } = await send('/api/asking/switch', OWNER);
  return [(answers as Any[]).map((a) => [a.number, a.state, a.message]), count];
}
const beside = (name: string) =>
  withAnswersBeside(companyFyo()!, [{ schemaName: 'PurchaseInvoice', name }], {
    kind: 'owner',
  });

let bill = '';
let lan = '';
test('310 early answer: a company that gave no message out', async (t) => {
  setSourcesDir(null);
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: {
      ...{ companyName: 'Cửa Hàng Mẫu', country: 'Vietnam' },
      ...{ fiscalYearStart: '2026-01-01', fiscalYearEnd: '2026-12-31' },
    } as Any,
  });
  const fyo = companyFyo()!;
  const code = async (c: string) => (await getAccountByCode(fyo, c))!.name;
  await tool('create_party', { name: PARTY, role: 'Supplier' });
  const party = await fyo.doc.getDoc('Party', PARTY);
  await party.setAndSync({ defaultAccount: await code('331') });
  await tool('create_item', {
    ...{ name: 'Dịch vụ mẫu', for: 'Both', itemType: 'Service', tax: null },
    incomeAccount: await code('5113'),
    expenseAccount: await code('6422'),
    rate: '1250000',
  });
  bill = (
    await tool('create_draft_purchase_invoice', {
      ...{ party: PARTY, date: '2026-06-05', supplierReference: 'HD 12' },
      items: [{ item: 'Dịch vụ mẫu', quantity: 1, rate: '1250000', tax: null }],
    })
  ).name;
  t.deepEqual(await seen(), [[], 0]);
  t.end();
});

test('310 early answer: on the page and counted, before any message', async (t) => {
  const r = await early('Đây là hợp đồng số 7.');
  t.deepEqual([r.number, r.tied, r.why], [1, false, 'noNumber']);
  t.deepEqual(await seen(), [[[1, 'unmatched', null]], 1]);
  await early('Một câu khác.', { message: 4 });
  const { answers } = await send('/api/asking', OWNER);
  t.deepEqual(
    (answers as Any[]).map((a) => [a.number, a.why, a.message, a.fits]),
    [
      [2, 'noSuchMessage', 4, []],
      [1, 'noMessageYet', null, []],
    ]
  );
  t.end();
});

test('310 early answer: no message, so nothing it can belong to', async (t) => {
  // An answer reaches a document only through the message it is matched to.
  for (const message of [1, 4, null])
    await ask('answer', { number: 1, act: 'tie', message }).then(
      () => t.fail(`matched to message ${message}`),
      (e: Error) => t.match(e.message, /There is no such message/)
    );
  t.deepEqual(await beside(bill), {});
  t.end();
});

test('310 early answer: put aside, and its text removed', async (t) => {
  await ask('answer', { number: 2, act: 'putAside' });
  t.deepEqual(await seen(), [
    [
      [2, 'putAside', 4],
      [1, 'unmatched', null],
    ],
    1,
  ]);
  await ask('remove-answer', { number: 2 });
  const { answers } = await send('/api/asking', OWNER);
  t.deepEqual([answers[0].removed, answers[0].text], [true, '']);
  t.end();
});

test('310 early answer: nothing beside a draft that nobody was asked about', async (t) => {
  const entered = await ask('enter', {
    ...{ channel: 'zalo', person: 'Lan Mẫu', party: PARTY },
    ...{ address: LAN, language: 'vi' },
  });
  lan = entered.entered.id;
  await ask('approve', { contact: lan, mark: entered.mark });
  const { limits } = await send('/api/asking', OWNER);
  await ask('start', { limits });
  await tool('write_question', {
    ...{ person: lan, ready: 'received' },
    about: { type: 'PurchaseInvoice', name: bill },
  });
  t.deepEqual(await beside(bill), {}, 'its question is only written');
  t.end();
});

test('310 early answer: after the first message', async (t) => {
  const named = await early('Hợp đồng số 9.', { message: 1 });
  t.deepEqual([named.number, named.why], [3, 'noSuchMessage']);
  await giveOut(
    companyFyo()!,
    { agentId: 'sample-agent', person: lan, channel: 'zalo' },
    { key: 'spec', reference: null, attach: async () => {} } as Any,
    new Date('2026-06-16T10:00:00+07:00')
  );
  const [shown, count] = (await seen()) as [Any[], number];
  t.deepEqual(
    shown.find(([n]) => n === 1),
    [1, 'unmatched', null],
    'it is on the page'
  );
  t.equal(count, 2, 'and counted');
  t.deepEqual(
    shown.find(([n]) => n === 3),
    [3, 'unmatched', 1],
    'one that named message 1 before it was there isn’t matched by it'
  );
  t.deepEqual((await beside(bill)).answersBeside?.shown ?? [], []);
  await ask('answer', { number: 3, act: 'putAside' });
  await ask('answer', { number: 1, act: 'tie', message: 1 });
  const [then, left] = (await seen()) as [Any[], number];
  t.deepEqual(
    then.find(([n]) => n === 1),
    [1, 'tied', 1],
    'it can be matched'
  );
  t.equal(left, 0, 'and waits no more');
  const { answersBeside } = await beside(bill);
  t.deepEqual(answersBeside?.shown, [1], 'and stands beside the draft');
  await running?.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  t.end();
});
