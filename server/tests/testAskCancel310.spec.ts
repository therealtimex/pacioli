/**
 * Issue 310: an approved cancellation, and an answer about the document that
 * whoever approved it wasn't shown. The document stays posted until a Human
 * has heard it. A cancellation that broke off after the books had it is only
 * finished, and names the answer.
 *
 * Synthetic company, made-up people. Nothing is ever sent or received.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { RunningServer, startServer } from 'server/app';
import test, { Test } from 'tape';
import { giveOut, reportMessage } from '../../agent-tools/asking/giving';
import { setSourcesDir } from '../../agent-tools/sources/store';
import { companyFyo } from '../companies';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const OWNER = 'sample-approver-token-of-cancel-0123456789a';
const AGENT = 'sample-agent-token-of-cancel-0123456789abcd';
const act = { approverId: 'Sample Owner', reason: 'synthetic test' };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-cancel-'));
const PARTY = 'Cty Minh An Mẫu';
const LAN = '+84900111222';
const YES = 'Vâng, đồng ý hủy đi.';

let running: RunningServer | null = null;
async function send(p: string, token: string, body?: unknown) {
  const res = await fetch(`${running!.url}${p}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as Any };
}
async function own(p: string, body?: Any): Promise<Any> {
  const r = await send(p, OWNER, body && { ...act, ...body });
  if (r.status >= 300) throw new Error(`${p}: ${JSON.stringify(r.json)}`);
  return r.json;
}
const ask = (what: string, body: Any) => own(`/api/asking/${what}`, body);
let seq = 0;
const tool = (name: string, input: Any, key = `cancel-${++seq}-key`) =>
  send(`/api/agent-tools/${name}`, AGENT, {
    idempotencyKey: key,
    agentId: 'sample-agent',
    reason: 'synthetic',
    ...input,
  });
async function made(name: string, input: Any): Promise<Any> {
  const r = await tool(name, input);
  if (r.status !== 200) throw new Error(`${name}: ${JSON.stringify(r.json)}`);
  return r.json.result;
}
const rows = (table: string, filters: Any = {}) =>
  companyFyo()!.db.getAllRaw(table, { fields: ['*'], filters }) as Promise<
    Any[]
  >;

let lan = '';
let treasurer = '';
const accounts: Record<string, string> = {};
const items = [
  { item: 'Dịch vụ mẫu', quantity: 1, rate: '1250000', tax: null },
];
interface Asked {
  schemaName: string;
  name: string;
  message: number;
}

const requested = async (d: Any, action: string) =>
  (
    await made('request_approval', {
      ...{ schemaName: d.schemaName, name: d.name, action },
    })
  ).approval.id as string;
const decide = (id: string, shown?: number[], more: Any = {}, by = OWNER) =>
  send(`/api/approvals/${id}/decide`, by, {
    ...{ decision: 'approve', approverKind: 'human', ...act },
    ...(shown ? { answersShown: shown } : {}),
    ...more,
  });
async function post(d: Any) {
  await decide(await requested(d, 'submit'));
  await made('submit_document', { schemaName: d.schemaName, name: d.name });
}
/** A message about it, one a day. */
let day = 0;
async function askAbout(d: Any): Promise<Asked> {
  const about = { type: d.schemaName, name: d.name };
  const facts = await made('write_question', {
    ...{ person: lan, about },
    ready: d.schemaName === 'PurchaseInvoice' ? 'received' : 'whichContract',
  }).catch(() =>
    made('write_question', { person: lan, about, ready: 'whatFor' })
  );
  if (!facts) throw new Error('no question');
  const at = Date.parse('2025-11-03T10:00:00+07:00') + 7 * 864e5 * day++;
  const { number } = await giveOut(
    companyFyo()!,
    { agentId: 'sample-agent', person: lan, channel: 'zalo' },
    { key: 'spec', reference: null, attach: async () => {} } as Any,
    new Date(at)
  );
  await reportMessage(
    companyFyo()!,
    { agentId: 'sample-agent', number, outcome: 'sent' },
    new Date(at + 60_000)
  );
  return { schemaName: d.schemaName, name: d.name, message: number };
}
async function sale(): Promise<Asked> {
  const { name } = await made('create_draft_sales_invoice', {
    ...{ party: PARTY, date: '2026-06-05', items },
    receivableAccount: accounts['131'],
  });
  const d = { schemaName: 'SalesInvoice', name };
  await post(d);
  return askAbout(d);
}
const answer = async (d: Asked, more: Any = {}): Promise<number> =>
  (
    await made('record_question_reply', {
      ...{ text: YES, day: '2026-06-18', channel: 'zalo' },
      ...{ fromAddress: '0900 111 222', message: d.message, ...more },
    })
  ).number;
const cancel = (d: Any, told?: number[], key?: string) =>
  tool(
    'cancel_document',
    {
      ...{ schemaName: d.schemaName, name: d.name },
      ...(told ? { toldReplies: told } : {}),
    },
    key
  );
const isCancelled = async (d: Any) =>
  Boolean((await rows(d.schemaName, { name: d.name }))[0].cancelled);
const books = async () =>
  JSON.stringify([
    await rows('AccountingLedgerEntry'),
    await rows('AgentApproval'),
    await rows('SalesInvoice'),
    await rows('PurchaseInvoice'),
    await rows('Payment'),
  ]);
/** Refused, nothing changed; then with a Human's word it goes through. */
async function stopsThenGoes(t: Test, d: Asked, numbers: number[], of: string) {
  const before = await books();
  const stop = await cancel(d);
  t.deepEqual(
    [stop.status, stop.json.code, stop.json.details?.toldReplies],
    [409, 'ANSWER_SINCE_APPROVAL', numbers],
    `${of}: ${JSON.stringify(stop.json).slice(0, 300)}`
  );
  t.equal(await books(), before, 'the document stays posted, the approval too');
  const told = await cancel(d, numbers);
  t.equal(told.status, 200, JSON.stringify(told.json).slice(0, 300));
  t.equal(await isCancelled(d), true, 'cancelled once a Human has heard it');
  return stop;
}

test('310 cancel: a company and somebody it may ask', async (t) => {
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
  for (const c of ['131', '331', '5113', '6422', '1111'])
    accounts[c] = (await getAccountByCode(fyo, c))!.name!;
  await made('create_party', { name: PARTY, role: 'Both' });
  await made('create_item', {
    ...{ name: 'Dịch vụ mẫu', for: 'Both', itemType: 'Service', tax: null },
    ...{ incomeAccount: accounts['5113'], expenseAccount: accounts['6422'] },
    rate: '1250000',
  });
  const entered = await ask('enter', {
    ...{ channel: 'zalo', person: 'Lan Mẫu', party: PARTY },
    ...{ address: LAN, language: 'vi' },
  });
  lan = entered.entered.id;
  await ask('approve', { contact: lan, mark: entered.mark });
  await ask('start', { limits: (await own('/api/asking')).limits });
  t.ok(lan);
  t.end();
});

test('310 cancel: approved, then the answer', async (t) => {
  const d = await sale();
  t.equal((await decide(await requested(d, 'cancel'), [])).status, 200);
  const n = await answer(d);
  t.equal((await cancel(d, [n + 50])).json.code, 'ANSWER_SINCE_APPROVAL');
  const key = 'cancel-without-telling';
  await cancel(d, undefined, key);
  t.equal(
    (await cancel(d, [n], key)).json.code,
    'IDEMPOTENCY_KEY_REUSED',
    'the same key isn’t another call'
  );
  const stop = await stopsThenGoes(t, d, [n], 'approved before it');
  t.deepEqual(stop.json.details.documents, [
    { schemaName: 'SalesInvoice', name: d.name, answers: [n] },
  ]);
  t.match(stop.json.error, /Nothing was cancelled: the document stays posted/);
  t.match(stop.json.error, /new idempotencyKey/);
  t.match(stop.json.error, /not whoever answered/, 'it says yes itself');
  t.notOk(/post as approved/.test(stop.json.error), 'nothing about posting');
  t.notOk(JSON.stringify(stop.json).includes(YES), 'not its words');
  t.end();
});

test('310 cancel: with its answers on the page, or with none, as before', async (t) => {
  const none = await sale();
  await decide(await requested(none, 'cancel'), []);
  const plain = await cancel(none);
  t.equal(plain.status, 200, JSON.stringify(plain.json).slice(0, 300));
  t.notOk('answersToTell' in plain.json.result);

  const d = await sale();
  const n = await answer(d);
  const id = await requested(d, 'cancel');
  const unread = await decide(id, []);
  t.equal(unread.json.details?.reason, 'ANSWERS_NOT_SHOWN');
  t.equal((await decide(id, [n])).status, 200);
  const r = await cancel(d);
  t.equal(r.status, 200, JSON.stringify(r.json).slice(0, 300));
  t.notOk('answersToTell' in r.json.result);
  t.end();
});

test('310 cancel: a yes in a reply approves nothing', async (t) => {
  const d = await sale();
  const n = await answer(d);
  for (const told of [undefined, [n]])
    t.equal((await cancel(d, told)).json.code, 'APPROVAL_REQUIRED');
  const id = await requested(d, 'cancel');
  for (const told of [undefined, [n]])
    t.equal((await cancel(d, told)).json.code, 'APPROVAL_PENDING');
  await decide(id, [n], { decision: 'reject' });
  for (const told of [undefined, [n]])
    t.equal((await cancel(d, told)).json.code, 'APPROVAL_REJECTED');
  t.equal(await isCancelled(d), false);
  t.end();
});

test('310 cancel: whoever approved wasn’t shown it', async (t) => {
  const plain = await sale();
  const a = await answer(plain);
  await decide(await requested(plain, 'cancel'));
  await stopsThenGoes(t, plain, [a], 'where answers aren’t shown');

  const byDelegate = await sale();
  const b = await answer(byDelegate);
  const said = await decide(await requested(byDelegate, 'cancel'), [b], {
    ...{ approverKind: 'delegate', approverId: 'sample-delegate' },
  });
  t.equal(said.status, 200, JSON.stringify(said.json).slice(0, 300));
  await stopsThenGoes(t, byDelegate, [b], 'a Delegate');
  t.end();
});

test('310 cancel: nobody is stuck', async (t) => {
  const back = await sale();
  const a = await answer(back);
  await decide(await requested(back, 'cancel'), [a]);
  await ask('answer', { number: a, act: 'untie' });
  const stop = await stopsThenGoes(t, back, [a], 'taken back');
  t.deepEqual(stop.json.details.documents[0].takenBack, [a]);

  const mine = await sale();
  await decide(await requested(mine, 'cancel'), []);
  const b = await answer(mine);
  await ask('answer', { number: b, act: 'onlyMe' });
  await stopsThenGoes(t, mine, [b], 'only for the owner');

  const noWords = await sale();
  await decide(await requested(noWords, 'cancel'), []);
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'),
    Buffer.alloc(32, 1),
  ]).toString('base64');
  const c = await answer(noWords, {
    text: undefined,
    files: [
      { fileName: 'mau.png', mediaType: 'image/png', contentBase64: png },
    ],
  });
  await stopsThenGoes(t, noWords, [c], 'only a file');

  // Asked for again, with the answer on the page: no word needed.
  const again = await sale();
  await decide(await requested(again, 'cancel'), []);
  const e = await answer(again);
  t.equal((await cancel(again)).json.code, 'ANSWER_SINCE_APPROVAL');
  await ask('answer', { number: e, act: 'untie' });
  t.equal((await cancel(again)).status, 200, 'it belongs elsewhere');
  t.end();
});

test('310 cancel: a bill and a payment', async (t) => {
  const { name } = await made('create_draft_purchase_invoice', {
    ...{ party: PARTY, date: '2026-06-05', items, supplierReference: 'HD 12' },
    payableAccount: accounts['331'],
  });
  const bill = { schemaName: 'PurchaseInvoice', name };
  await post(bill);
  const asked = await askAbout(bill);
  await decide(await requested(bill, 'cancel'), []);
  await stopsThenGoes(t, asked, [await answer(asked)], 'a bill');

  const invoice = await sale();
  const { payment } = await made('create_draft_payment', {
    ...{ invoiceType: 'SalesInvoice', invoice: invoice.name },
    ...{ date: '2026-06-10', amount: '1250000', paymentMethod: 'Cash' },
    cashAccount: accounts['1111'],
  });
  const paid = { schemaName: 'Payment', name: payment.name };
  await post(paid);
  const about = await askAbout(paid);
  await decide(await requested(paid, 'cancel'), []);
  await stopsThenGoes(t, about, [await answer(about)], 'a payment');
  t.end();
});

test('310 cancel: broken off, and then an answer', async (t) => {
  const db = companyFyo()!.db as Any;
  const real = db.update.bind(db);
  /** The call ends there, as if Pacioli stopped. */
  const breakAt = (when: (table: string, values: Any) => boolean) => {
    db.update = (table: string, values: Any) => {
      if (!when(table, values)) return real(table, values);
      db.update = real;
      throw new Error('synthetic: stopped here');
    };
  };

  // Before the books had it: all of it is undone, so it waits as any other.
  const early = await sale();
  await decide(await requested(early, 'cancel'), []);
  breakAt((table, v) => table === 'SalesInvoice' && !!v.cancelled);
  const off = await cancel(early, undefined, 'broken-off-early');
  t.notEqual(off.status, 200);
  t.equal(await isCancelled(early), false, 'nothing of it is in the books');
  const a = await answer(early);
  const same = await cancel(early, undefined, 'broken-off-early');
  t.equal(same.json.code, 'ANSWER_SINCE_APPROVAL', 'with the same key too');
  await stopsThenGoes(t, early, [a], 'undone');

  // After: the document is cancelled, the approval isn't used up yet.
  for (const comes of [true, false]) {
    const d = await sale();
    const id = await requested(d, 'cancel');
    await decide(id, []);
    const key = `broken-off-late-${String(comes)}`;
    breakAt((table, v) => table === 'AgentApproval' && !!v.consumedAt);
    t.notEqual((await cancel(d, undefined, key)).status, 200);
    const used = async () =>
      Boolean((await rows('AgentApproval', { name: id }))[0].consumedAt);
    t.deepEqual([await isCancelled(d), await used()], [true, false]);
    const n = comes ? await answer(d) : 0;
    const other = await cancel(d);
    t.equal(other.json.code, 'CONFLICT', 'another key changes nothing');
    t.equal(await used(), false);
    const named = other.json.details.answersToTell;
    t.deepEqual(named?.answers, comes ? [n] : undefined);
    if (comes) t.match(named.message, /with its own idempotencyKey/);
    const r = await cancel(d, undefined, key);
    t.equal(r.status, 200, JSON.stringify(r.json).slice(0, 300));
    t.equal(await used(), true, 'finished');
    const { answersToTell } = r.json.result;
    t.deepEqual(answersToTell?.answers, comes ? [n] : undefined);
    if (comes) t.match(answersToTell.message, /was cancelled already/);
    const replay = await cancel(d, undefined, key);
    t.deepEqual(replay.json.result, r.json.result, 'the same key: the same');
    const after = (await cancel(d)).json.details;
    t.deepEqual(after, { field: 'name', status: 'Cancelled' }, 'finished');
  }
  db.update = real;
  t.end();
});

test('310 cancel: under an approval rule, by the person it names', async (t) => {
  const { credential, token } = await own('/api/approvals/credentials', {
    ...{ kind: 'approver', fullName: 'Example Treasurer' },
    approverKind: 'human',
  });
  await own('/api/approvals/rules', {
    ...{ from: null, approverKind: 'human' },
    rules: [
      {
        ...{ approvers: [credential.id], above: null, together: 0 },
        kinds: [{ schemaName: 'SalesInvoice', action: 'cancel' }],
      },
    ],
  });
  treasurer = token;
  const d = await sale();
  const id = await requested(d, 'cancel');
  const by = await decide(id, [], { approverId: 'Example Treasurer' }, token);
  t.equal(by.status, 200, JSON.stringify(by.json).slice(0, 300));
  await stopsThenGoes(t, d, [await answer(d)], 'under a rule');
  t.end();
});

test('310 cancel: somebody who was removed since', async (t) => {
  const d = await sale();
  const id = await requested(d, 'cancel');
  await decide(id, [], { approverId: 'Example Treasurer' }, treasurer);
  const n = await answer(d);
  await ask('remove', { contact: lan });
  await stopsThenGoes(t, d, [n], 'removed');
  await running?.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  t.end();
});
