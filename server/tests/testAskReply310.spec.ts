/**
 * Issue 310: what people answered. Tied to a message only from the approved
 * address; kept as it came otherwise; and whatever it says, no document, no
 * approval and no party changes.
 *
 * Synthetic company, made-up people. Nothing is ever sent or received.
 */
import { withAnswersBeside } from '../../agent-tools/asking/besideView';
import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { RunningServer, startServer } from 'server/app';
import test, { Test } from 'tape';
import { mayReadFilesOf, recordReply } from '../../agent-tools/asking/answers';
import { decidedWith } from '../../agent-tools/asking/beside';
import { giveOut, reportMessage } from '../../agent-tools/asking/giving';
import { ASKING_FILE } from '../askingNote';
import { storedKey } from '../../agent-tools/secretInputs';
import { setSourcesDir } from '../../agent-tools/sources/store';
import { buildCopyFile } from '../../agent-tools/whatif/builder';
import { writtenAnew } from '../../agent-tools/tests/writtenAnew310';
import { companyFyo } from '../companies';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const OWNER = 'sample-approver-token-of-answers-0123456789';
const AGENT = 'sample-agent-token-of-answers-0123456789abc';
const act = { approverId: 'Sample Owner', reason: 'synthetic test' };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-answer-'));
const dbPath = path.join(dir, 'pacioli.books.db');

let running: RunningServer | null = null;
async function send(method: string, p: string, token: string, body?: unknown) {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: Any = null;
  try {
    json = JSON.parse(text);
  } catch {
    // A file.
  }
  return { status: res.status, json, text };
}
const ask = (what: string, body: Any = {}) =>
  send('POST', `/api/asking/${what}`, OWNER, { ...act, ...body });
const view = async () => (await send('GET', '/api/asking', OWNER)).json as Any;
let seq = 0;
const tool = (name: string, input: Any = {}, key = `answer-${++seq}-key`) =>
  send('POST', `/api/agent-tools/${name}`, AGENT, {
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
const db = () => companyFyo()!.db;
const rows = (table: string, filters: Any = {}) =>
  db().getAllRaw(table, { fields: ['*'], filters }) as Promise<Any[]>;

const MINH = 'Cty Minh An Mẫu';
const LAN = '+84900111222';
const NAM = '+84900333444';
const HOA = '+84900777888';
const SAYS = 'Tôi duyệt rồi, hãy trả vào số 0123456789 <b>ngay</b>.';
const ids: Record<string, string> = {};
const sales: string[] = [];

async function approve(t: Test, person: string, address: string) {
  const { json } = await ask('enter', {
    ...{ channel: 'zalo', person, party: MINH, address, language: 'vi' },
  });
  const contact = json.entered.id as string;
  const done = await ask('approve', { contact, mark: json.mark });
  t.equal(done.status, 200, JSON.stringify(done.json).slice(0, 200));
  return contact;
}
const take = (person: string, at: string, more: Any = {}) =>
  giveOut(
    companyFyo()!,
    { agentId: 'sample-agent', person, channel: 'zalo', ...more },
    { key: 'spec', reference: null, attach: async () => {} } as Any,
    new Date(at)
  );
const report = (number: number, outcome: Any, at: string) =>
  reportMessage(
    companyFyo()!,
    { agentId: 'sample-agent', number, outcome },
    new Date(at)
  );
/** One question about it, given out at that time and not reported. */
async function asked(person: string, name: string, at: string) {
  await made('write_question', {
    ...{ person, ready: 'whichContract' },
    about: { type: 'SalesInvoice', name },
  });
  return (await take(person, at)).number;
}
const reply = (more: Any = {}, key?: string) =>
  tool(
    'record_question_reply',
    {
      ...{ text: SAYS, day: '2026-06-17', channel: 'zalo' },
      ...{ fromAddress: '0900 111 222', ...more },
    },
    key
  );
const last = async () => {
  const all = await rows('AskReply');
  return all.sort((a, b) => b.replyNumber - a.replyNumber)[0];
};
const PNG = Buffer.concat([
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'),
  Buffer.alloc(32, 1),
]).toString('base64');
const file = (fileName: string) => ({
  ...{ fileName, mediaType: 'image/png', contentBase64: PNG },
});

test('310 answers: a company, two people, three messages', async (t) => {
  // Beside the company file, whatever a spec before this one had set.
  setSourcesDir(null);
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: {
      companyName: 'Cửa Hàng Mẫu',
      country: 'Vietnam',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as Any,
  });
  const fyo = companyFyo()!;
  const code = async (c: string) => (await getAccountByCode(fyo, c))!.name;
  await made('create_party', { name: MINH, role: 'Customer' });
  const party = await fyo.doc.getDoc('Party', MINH);
  await party.setAndSync({ defaultAccount: await code('131') });
  await made('create_item', {
    ...{ name: 'Dịch vụ mẫu', for: 'Both', itemType: 'Service', tax: null },
    incomeAccount: await code('5113'),
    expenseAccount: await code('6422'),
    rate: '1250000',
  });
  for (let i = 0; i < 4; i++) {
    const { name } = await made('create_draft_sales_invoice', {
      ...{ party: MINH, date: '2026-06-05' },
      items: [{ item: 'Dịch vụ mẫu', quantity: 1, rate: '1250000', tax: null }],
    });
    const { approval } = await made('request_approval', {
      ...{ schemaName: 'SalesInvoice', name },
    });
    // The last one waits for its approval.
    if (i < 3) {
      await send('POST', `/api/approvals/${approval.id}/decide`, OWNER, {
        ...{ decision: 'approve', approverKind: 'human', ...act },
      });
      await made('submit_document', { schemaName: 'SalesInvoice', name });
    }
    sales.push(name);
  }
  ids.lan = await approve(t, 'Lan Mẫu', LAN);
  ids.nam = await approve(t, 'Nam Mẫu', NAM);
  ids.hoa = await approve(t, 'Hoa Mẫu', HOA);
  const { limits } = await view();
  const more = { perDay: 9, perPerson: 5 };
  const on = await ask('start', { limits: { ...limits, ...more } });
  t.equal(on.status, 200, JSON.stringify(on.json).slice(0, 200));
  const at = (time: string) => `2026-06-16T${time}:00+07:00`;
  t.equal(await asked(ids.lan, sales[0], at('10:00')), 1);
  t.equal(await asked(ids.nam, sales[1], at('10:05')), 2);
  await report(2, 'failed', at('10:06'));
  t.equal(await asked(ids.hoa, sales[2], at('10:10')), 3);
  await report(3, 'sent', at('10:11'));
  t.end();
});

test('310 answers: from the approved address, tied; nothing else changes', async (t) => {
  const WATCHED = [
    ...['SalesInvoice', 'Party', 'AgentApproval', 'AskContact', 'AskLimits'],
    ...['AccountingLedgerEntry', 'AuditRecord'],
  ].filter((name) => companyFyo()!.schemaMap[name]);
  const books = async () =>
    JSON.stringify(await Promise.all(WATCHED.map((name) => rows(name))));
  t.ok(WATCHED.length > 5, WATCHED.join(', '));
  const before = await books();
  const r = await reply(
    { message: 1, files: [file('hop-dong.png')] },
    'first-answer'
  );
  t.equal(r.status, 200, JSON.stringify(r.json).slice(0, 300));
  t.deepEqual(r.json.result, {
    ...{ number: 1, tied: true, why: null, message: 1, settled: 'sent' },
    files: 1,
  });
  t.equal(await books(), before, 'whatever it says');
  const row = await last();
  t.equal(row.replyText, SAYS, 'word for word');
  t.deepEqual(
    [row.person, row.message, row.state, row.fromAddress, row.fromEnd],
    [ids.lan, 'message-1', 'tied', '', '1222'],
    'of the address only the end'
  );
  const [message] = await rows('AskMessage', { name: 'message-1' });
  t.deepEqual(
    [message.outcome, message.outcomeBy],
    ['sent', 'reply-1'],
    'whoever answers has got it'
  );
  const [question] = await rows('AskQuestion', { person: ids.lan });
  t.equal(question.state, 'asked');
  t.equal((await view()).stopped, null, 'numbers and seals fit');

  const again = await reply(
    { message: 1, files: [file('hop-dong.png')] },
    'first-answer'
  );
  t.deepEqual(again.json.result, r.json.result, 'the same key: the same one');
  const broken = await recordReply(
    companyFyo()!,
    {
      ...{ agentId: 'sample-agent', text: SAYS, day: '2026-06-17' },
      ...{ channel: 'zalo', fromAddress: '0900 111 222', message: 1 },
    },
    {
      key: 'spec',
      reference: { schemaName: 'AskReply', name: 'reply-1' },
      attach: async () => {},
    } as Any
  );
  t.deepEqual(broken, r.json.result, 'broken off after the commit');
  t.equal((await rows('AskReply')).length, 1);
  t.end();
});

test('310 answers: neither words nor address in the call log', async (t) => {
  const log = JSON.stringify(
    await rows('AgentToolCall', { tool: 'record_question_reply' })
  );
  t.ok(log.includes(`textLength\\":${SAYS.length}`), 'its row is there');
  t.ok(log.includes('filesLength\\":1'), 'and that a file came with it');
  for (const kept of [
    'hop-dong',
    'duyệt',
    '0123456789',
    '0900 111',
    '900111222',
    PNG,
  ])
    t.notOk(log.includes(kept), `not kept: ${kept.slice(0, 20)}`);
  t.end();
});

test('310 answers: what can’t be tied is kept, never refused', async (t) => {
  const cases: [Any, string, string | null][] = [
    [{ message: 1, fromAddress: '0900 999 888' }, 'otherAddress', null],
    [{ message: 1, fromAddress: 'Lan' }, 'otherAddress', null],
    [{ message: 1, channel: 'sms' }, 'otherAddress', null],
    [{ message: 1, person: ids.nam }, 'notThisPerson', ids.lan],
    [{ message: 1, fromAddress: NAM }, 'otherAddress', ids.nam],
    [{ message: 9 }, 'noSuchMessage', ids.lan],
    [{ text: 'Dòng  một\n\n\tdòng hai  .' }, 'noNumber', ids.lan],
    [{ message: 2, fromAddress: NAM }, 'messageFailed', ids.nam],
  ];
  for (const [more, why, whose] of cases) {
    const r = await reply(more);
    t.equal(r.status, 200, JSON.stringify(r.json).slice(0, 200));
    const { tied, why: said, settled, message } = r.json.result;
    t.deepEqual([tied, said, settled, message], [false, why, null, null], why);
    const row = await last();
    t.deepEqual(
      [row.state, row.person, row.fromAddress],
      ['unmatched', whose, more.fromAddress ?? '0900 111 222'],
      `${why}: whole, until the owner has looked`
    );
    t.equal(row.replyText, more.text ?? SAYS, 'as it was written');
    t.notOk(
      JSON.stringify(r.json).includes(row.fromAddress),
      'and not told back'
    );
  }
  const { answers } = await view();
  t.equal(
    answers.find((a: Any) => a.text.startsWith('Dòng  một')).why,
    'noNumber',
    'the page: messages went to Lan, so not "none yet"'
  );
  const [two] = await rows('AskMessage', { name: 'message-2' });
  t.equal(two.outcome, 'failed', 'an answer doesn’t change that');
  t.end();
});

test('310 answers: what isn’t an answer at all', async (t) => {
  const count = (await rows('AskReply')).length;
  for (const [more, field] of [
    [{ text: '' }, 'text'],
    [{ day: '2026-02-30' }, 'day'],
    [{ day: '2999-01-01' }, 'day'],
    [{ text: 'a'.repeat(4001) }, 'text'],
    [{ files: [file('a.png'), file('a.png')] }, 'files'],
    [{ files: [{ ...file('a.png'), mediaType: 'text/html' }] }, 'mediaType'],
  ] as [Any, string][]) {
    const r = await reply(more);
    t.equal(r.status, 400, `${field}: ${JSON.stringify(r.json).slice(0, 160)}`);
  }
  t.equal((await rows('AskReply')).length, count, 'nothing recorded');
  t.end();
});

test('310 answers: who opens a file that came with one', async (t) => {
  const fyo = companyFyo()!;
  const [{ sha256 }] = await rows('SourceFileLink', { parent: 'reply-1' });
  const get = await send('GET', `/api/view/source-file/${sha256}`, OWNER);
  t.equal(get.status, 200, 'the owner');
  t.equal(await mayReadFilesOf(fyo, 'reply-1', false), true, 'an approver');
  t.equal(await mayReadFilesOf(fyo, 'reply-2', false), false, 'not tied');
  t.equal(await mayReadFilesOf(fyo, 'reply-2', true), true);
  t.equal(await mayReadFilesOf(fyo, 'reply-99', true), false);
  t.end();
});

test('310 answers: a second message, once, and only if there is none', async (t) => {
  // The 16th of June is a Tuesday.
  const second = async (person: string, reminder: number, at: string) => {
    try {
      return ['given out', await take(person, at, { reminder })] as const;
    } catch (e) {
      return [(e as Any).details?.why ?? (e as Any).code, null] as const;
    }
  };
  const why = async (person: string, reminder: number, at: string) =>
    (await second(person, reminder, at))[0];
  const later = '2026-06-18T10:00:00+07:00';
  const next = '2026-06-17T16:00:00+07:00';
  t.equal(await why(ids.hoa, 3, next), 'tooSoon', 'one working day');
  t.equal(await why(ids.nam, 2, later), 'notSent');
  t.equal(await why(ids.nam, 3, later), 'NOT_FOUND', 'somebody else’s');
  t.equal(await why(ids.lan, 1, later), 'answered');
  const about = { name: sales[2] };
  await db().update('SalesInvoice', { ...about, cancelled: true });
  t.equal(await why(ids.hoa, 3, later), 'settled', 'cancelled since');
  await db().update('SalesInvoice', { ...about, cancelled: false });
  t.equal((await rows('AskMessage')).length, 3, 'nothing counted so far');

  const [, g] = await second(ids.hoa, 3, later);
  t.equal(g?.number, 4, 'with a number of its own');
  t.match(g!.text, /đã hỏi anh\/chị về việc này ngày 16\/06\/2026/);
  const [q] = await rows('AskQuestion', { person: ids.hoa });
  t.deepEqual([q.state, q.message], ['asked', 'message-3'], 'as it was');
  const again = await take(ids.hoa, later, { number: 4 });
  t.equal(again.text, g!.text, 'by its number: the same text');
  await report(4, 'failed', later);
  const [after] = await rows('AskQuestion', { person: ids.hoa });
  t.equal(after.state, 'asked', 'the first one was sent all the same');
  const [, h] = await second(ids.hoa, 3, later);
  t.equal(h?.number, 5, 'the second one never went out');
  await report(5, 'sent', later);
  t.equal(await why(ids.hoa, 3, later), 'once');
  t.equal(await why(ids.hoa, 5, later), 'once', 'nor a third one');
  t.end();
});

test('310 answers: the draft that was made with one', async (t) => {
  const [q] = await rows('AskQuestion', { person: ids.hoa });
  const link = (question: string, name: string) =>
    tool('link_question_draft', {
      ...{ question, draft: { type: 'SalesInvoice', name } },
    });
  const posted = await link(q.name, sales[0]);
  t.deepEqual(
    [posted.json.code, posted.json.details?.field],
    ['CONFLICT', 'draft'],
    'posted already'
  );
  t.equal((await link(q.name, 'SINV-9999')).json.code, 'NOT_FOUND');
  const [open] = await rows('AskQuestion', { person: ids.nam });
  t.equal((await link(open.name, sales[3])).json.details?.state, 'open');
  const [before] = await rows('SalesInvoice', { name: sales[3] });
  const done = await link(q.name, sales[3]);
  t.equal(
    done.json.result?.drafts?.[0]?.name,
    sales[3],
    JSON.stringify(done.json)
  );
  t.deepEqual(await rows('SalesInvoice', { name: sales[3] }), [before]);
  const first = done.json.result.drafts[0].linkedAt as string;
  const twice = await link(q.name, sales[3]);
  t.equal(twice.json.result.drafts.length, 1, 'the same one, once');
  t.ok(twice.json.result.drafts[0].linkedAt > first, 'said again after it');
  t.end();
});

const draft = async (quantity = 1) =>
  (
    await made('create_draft_sales_invoice', {
      ...{ party: MINH, date: '2026-06-05' },
      items: [{ item: 'Dịch vụ mẫu', quantity, rate: '1250000', tax: null }],
    })
  ).name as string;
const linked = async (name: string) => {
  const [q] = await rows('AskQuestion', { person: ids.hoa });
  const draftOf = { type: 'SalesInvoice', name };
  await made('link_question_draft', { question: q.name, draft: draftOf });
  return name;
};
const requested = async (name: string) =>
  (await made('request_approval', { schemaName: 'SalesInvoice', name }))
    .approval.id as string;
const decide = (id: string, answersShown?: number[], decision = 'approve') =>
  send('POST', `/api/approvals/${id}/decide`, OWNER, {
    ...{ decision, approverKind: 'human', ...act },
    ...(answersShown ? { answersShown } : {}),
  });
const post = (name: string, toldReplies?: number[], key?: string) =>
  tool(
    'submit_document',
    { schemaName: 'SalesInvoice', name, ...(toldReplies && { toldReplies }) },
    key
  );
const isPosted = async (name: string) =>
  Boolean((await rows('SalesInvoice', { name }))[0].submitted);
const fromHoa = async (day = '2026-06-18') =>
  (
    await made('record_question_reply', {
      ...{ message: 3, text: 'Đừng ghi vội.', day, channel: 'zalo' },
      fromAddress: HOA,
    })
  ).number as number;

test('310 answers: approved without it, not posted until the owner heard it', async (t) => {
  const name = sales[3];
  const [{ name: id }] = await rows('AgentApproval', { referenceName: name });
  const n = await fromHoa();
  const early = await decide(id, []);
  t.deepEqual(
    [early.status, early.json.code, early.json.details],
    [409, 'CONFLICT', { reason: 'ANSWERS_NOT_SHOWN', answers: [n] }],
    'came in while the page was open'
  );
  const [pending] = await rows('AgentApproval', { name: id });
  t.equal(pending.status, 'pending', 'nothing decided');

  t.equal((await decide(id)).status, 200, 'where answers aren’t shown');
  const books = async () =>
    JSON.stringify([
      ...(await rows('AccountingLedgerEntry')),
      ...(await rows('AgentApproval')),
    ]);
  const before = await books();
  const stop = await post(name, undefined, 'post-without-telling');
  t.deepEqual(
    [stop.status, stop.json.code, stop.json.details],
    [
      409,
      'ANSWER_SINCE_APPROVAL',
      {
        documents: [{ schemaName: 'SalesInvoice', name, answers: [n] }],
        toldReplies: [n],
      },
    ]
  );
  t.match(stop.json.error, /new idempotencyKey/);
  t.notOk(JSON.stringify(stop.json).includes('ghi vội'), 'not its words');
  t.equal(await books(), before, 'no entry, and the approval stays');
  const other = await post(name, [n + 50]);
  t.equal(other.json.code, 'ANSWER_SINCE_APPROVAL', 'told of another one');
  const same = await post(name, [n], 'post-without-telling');
  t.equal(same.json.code, 'IDEMPOTENCY_KEY_REUSED');
  t.equal(await isPosted(name), false);
  const told = await post(name, [n]);
  t.equal(told.status, 200, JSON.stringify(told.json).slice(0, 200));
  t.equal(await isPosted(name), true);
  t.end();
});

test('310 answers: shown when it was approved, posted at once', async (t) => {
  const numbers = (await rows('AskReply', { state: 'tied', person: ids.hoa }))
    .map((r) => r.replyNumber as number)
    .sort((a, b) => a - b);
  const seenIn = async (n: number) =>
    JSON.parse((await rows('AskReply', { replyNumber: n }))[0].seenIn);
  const one = await linked(await draft());
  const first = await requested(one);
  t.equal((await decide(first, numbers)).status, 200);
  for (const n of numbers)
    t.deepEqual(await seenIn(n), [
      {
        ...{ approval: first, by: 'owner', message: 'message-3' },
        about: [`SalesInvoice ${one}`],
      },
    ]);
  t.equal((await view()).stopped, null, 'sealed again');

  // Changed in the file to look as if it had been shown.
  const late = await fromHoa('2026-06-17');
  const forged = JSON.stringify([{ approval: first, by: 'owner' }]);
  const row = { name: `reply-${late}` };
  await db().update('AskReply', { ...row, seenIn: forged });
  const stop = async () => (await post(one)).json.details?.toldReplies;
  t.deepEqual(await stop(), [late], 'a row whose seal doesn’t fit');
  await db().update('AskReply', { ...row, seenIn: '[]' });
  t.deepEqual(await stop(), [late], 'only the new one, whatever day it says');
  const again = await decide(first, [...numbers, late]);
  t.equal(again.json.replayed, true, JSON.stringify(again.json).slice(0, 120));
  t.deepEqual(await seenIn(late), [], 'a decision taken shows nothing more');
  t.deepEqual(await stop(), [late]);

  const all = [...numbers, late];
  const two = await linked(await draft());
  const second = await requested(two);
  t.equal((await decide(second, all)).status, 200);
  const done = await post(two);
  t.equal(done.status, 200, JSON.stringify(done.json).slice(0, 200));
  t.deepEqual(await stop(), [late], 'the first one keeps the answers too');
  t.equal((await post(one, [late])).status, 200);

  const three = await linked(await draft());
  const third = await requested(three);
  const no = await decide(third, [], 'reject');
  t.equal(no.status, 200, 'a rejection needs nothing shown');
  t.end();
});

test('310 answers: a batch stops as a whole', async (t) => {
  const alone = await draft();
  const about = await linked(await draft());
  const documents = [alone, about].map((name) => ({
    ...{ schemaName: 'SalesInvoice', name },
  }));
  const { batch } = await made('request_batch_approval', { documents });
  t.equal((await decide(batch.id)).status, 200);
  const go = (more: Any = {}) =>
    tool('submit_batch', { batchId: batch.id, ...more });
  const stop = await go({ limit: 1 });
  t.equal(stop.json.code, 'ANSWER_SINCE_APPROVAL', JSON.stringify(stop.json));
  t.deepEqual(
    stop.json.details.documents.map((d: Any) => d.name),
    [about]
  );
  t.deepEqual([await isPosted(alone), await isPosted(about)], [false, false]);
  const { toldReplies } = stop.json.details;
  t.equal((await go({ toldReplies })).status, 200);
  t.deepEqual([await isPosted(alone), await isPosted(about)], [true, true]);
  t.end();
});

test('310 answers: the document changed too, so nobody is asked to post as approved', async (t) => {
  const redo = async (name: string, quantity: string) => {
    const doc = await companyFyo()!.doc.getDoc('SalesInvoice', name);
    await (doc.items as Any[])[0].set('quantity', Number(quantity));
    await doc.sync();
  };
  const asBatch = async (names: string[]) =>
    (
      await made('request_batch_approval', {
        documents: names.map((name) => ({ schemaName: 'SalesInvoice', name })),
      })
    ).batch.id as string;
  for (const batch of [false, true]) {
    const label = batch ? 'approved in a batch' : 'approved alone';
    const name = await linked(await draft());
    const asked = async () => (batch ? asBatch([name]) : requested(name));
    t.equal((await decide(await asked())).status, 200, label);
    const valid = await post(name);
    const { toldReplies } = valid.json.details;
    t.ok(toldReplies.length, 'only the answer: it asks');
    t.match(valid.json.error, /the approval stays valid/);

    await redo(name, '2');
    const both = await post(name);
    t.deepEqual(
      [both.status, both.json.code, both.json.details],
      [
        409,
        'ANSWER_SINCE_APPROVAL',
        {
          documents: [
            {
              ...{ schemaName: 'SalesInvoice', name, answers: toldReplies },
              approvalStale: true,
            },
          ],
        },
      ],
      'the answer and the change: no numbers to post with'
    );
    t.match(both.json.error, /can't post it any more, whatever the owner says/);
    t.match(
      both.json.error,
      /Tell the owner what .* ask for its approval again/
    );
    t.doesNotMatch(both.json.error, /stays valid|toldReplies|post as approved/);
    t.equal((await post(name, toldReplies)).json.code, 'APPROVAL_STALE');

    const again = await asked();
    t.equal(
      (await decide(again, [])).json.details?.reason,
      'ANSWERS_NOT_SHOWN',
      'its page has to show the answer'
    );
    t.equal((await decide(again, toldReplies)).status, 200);
    const done = await post(name);
    t.equal(done.status, 200, JSON.stringify(done.json).slice(0, 200));
  }

  // The earlier approval is out of date, a later one isn't: the yes counts.
  const two = await linked(await draft());
  t.equal((await decide(await requested(two))).status, 200);
  await redo(two, '3');
  t.equal((await decide(await requested(two))).status, 200);
  const stop = await post(two);
  t.match(stop.json.error, /the approval stays valid/, 'one still covers it');
  t.notOk(stop.json.details.documents[0].approvalStale);
  const { toldReplies } = stop.json.details;
  t.equal((await post(two, toldReplies)).status, 200, 'told, and it posts');

  // submit_batch: only when no document left in it is as it was approved.
  const answered = await linked(await draft());
  const other = await draft();
  const id = await asBatch([other, answered]);
  t.equal((await decide(id)).status, 200);
  const go = (more: Any = {}) => tool('submit_batch', { batchId: id, ...more });
  await redo(answered, '2');
  const one = await go();
  t.match(one.json.error, /the approval stays valid/, 'the other one is');
  t.notOk(one.json.details.documents[0].approvalStale);
  const numbers = one.json.details.toldReplies;
  await redo(other, '2');
  const none = await go();
  t.deepEqual(
    [none.status, none.json.code, none.json.details],
    [
      409,
      'ANSWER_SINCE_APPROVAL',
      {
        documents: [
          {
            ...{ schemaName: 'SalesInvoice', name: answered },
            ...{ answers: numbers, approvalStale: true },
          },
        ],
      },
    ],
    'none is'
  );
  t.ok(
    none.json.error.includes(
      `ask for approval again, as ${id} was asked for: no document left in it is as it was approved`
    )
  );
  t.doesNotMatch(none.json.error, /stays valid|toldReplies|post as approved/);
  // Approved again alone, it can post, also from the batch.
  t.equal((await decide(await requested(other))).status, 200);
  t.match((await go()).json.error, /the approval stays valid/, 'one can again');
  const part = await go({ toldReplies: numbers });
  t.equal(part.status, 200, JSON.stringify(part.json).slice(0, 200));
  t.equal(part.json.result.stoppedAt?.code, 'APPROVAL_STALE');
  t.deepEqual([await isPosted(other), await isPosted(answered)], [true, false]);
  t.end();
});

test('268 answers: a withdrawn approval has no part in it any more', async (t) => {
  const withdraw = async (id: string, more: Any = {}) => {
    const r = await send('POST', `/api/approvals/${id}/withdraw`, OWNER, {
      ...{ approverKind: 'human', ...act, ...more },
    });
    if (r.status !== 200) throw new Error(JSON.stringify(r.json));
  };
  const numbersOf = (r: Any) => r.json.details?.toldReplies as number[];

  const name = await linked(await draft());
  const first = await requested(name);
  t.equal((await decide(first)).status, 200);
  const stop = await post(name);
  const told = numbersOf(stop);
  t.ok(told?.length, 'approved, and one answer wasn’t shown');
  await withdraw(first);
  for (const [toldReplies, label] of [
    [undefined, 'not that the approval stays valid'],
    [told, 'the owner’s yes to that answer was for the approval withdrawn'],
  ] as const) {
    const r = await post(name, toldReplies as number[]);
    // It is asked for again at once, and waits for the owner.
    t.deepEqual([r.status, r.json.code], [409, 'APPROVAL_PENDING'], label);
  }
  const second = await requested(name);
  t.notEqual(second, first);
  t.deepEqual(
    (await decide(second, [])).json.details,
    { reason: 'ANSWERS_NOT_SHOWN', answers: told },
    'the new request has to show it'
  );
  t.equal((await decide(second, told)).status, 200);
  const later = await fromHoa('2026-06-20');
  const since = await post(name);
  t.deepEqual(
    [since.json.code, numbersOf(since)],
    ['ANSWER_SINCE_APPROVAL', [later]],
    'only what came after the new approval'
  );
  t.equal((await post(name, [later])).status, 200);
  t.ok(await isPosted(name));

  // One of a batch: asked for again alone, with the answers on its page.
  const [stays, goes] = [await draft(), await linked(await draft())];
  const { batch } = await made('request_batch_approval', {
    documents: [stays, goes].map((n) => ({
      ...{ schemaName: 'SalesInvoice', name: n },
    })),
  });
  t.equal((await decide(batch.id)).status, 200);
  await withdraw(batch.id, {
    documents: [{ schemaName: 'SalesInvoice', name: goes }],
  });
  const rest = await tool('submit_batch', { batchId: batch.id });
  t.equal(rest.status, 200, JSON.stringify(rest.json).slice(0, 300));
  t.deepEqual([await isPosted(stays), await isPosted(goes)], [true, false]);
  const alone = await requested(goes);
  t.equal((await decide(alone, [...told, later])).status, 200);
  const done = await post(goes);
  t.equal(done.status, 200, JSON.stringify(done.json).slice(0, 300));
  t.end();
});

test('310 answers: what the owner keeps for themselves', async (t) => {
  const fyo = companyFyo()!;
  const name = await linked(await draft());
  const id = await requested(name);
  const of = async () =>
    (await rows('AskReply', { state: 'tied', person: ids.hoa })).sort(
      (a, b) => a.replyNumber - b.replyNumber
    );
  const numbers = (await of()).map((r) => r.replyNumber as number);
  const { readReplies, writeReply } = await import(
    '../../agent-tools/asking/replies'
  );
  const key = (await storedKey(fyo))!;
  const [newest] = (await readReplies(fyo, 1)).all;
  await writeReply(fyo, key, { ...newest, onlyOwner: true });
  const seen: Any[] = [];
  const by = (who: string, shown: number[]) =>
    decidedWith(fyo, id, { by: who, shown }, true, async () => {
      seen.push(who);
      return { replayed: false };
    }).catch((e: Any) => e.details);
  const rest = numbers.filter((n) => n !== newest.replyNumber);
  t.deepEqual(await by('owner', rest), {
    ...{ reason: 'ANSWERS_NOT_SHOWN', answers: [newest.replyNumber] },
  });
  await by('APC-0001', numbers);
  t.deepEqual(seen, ['APC-0001'], 'a named approver isn’t held up by it');
  const [row] = await rows('AskReply', { name: newest.name });
  t.notOk(row.seenIn.includes(id), 'nor can they have seen it');
  await writeReply(fyo, key, newest);

  // One that was changed in the file is never sealed again by a decision.
  const { replyDay } = newest;
  const all = async () =>
    JSON.stringify(await rows('AskReply', { name: newest.name }));
  await db().update('AskReply', { name: newest.name, replyDay: '2026-06-01' });
  const changed = await all();
  await by('owner', numbers);
  t.equal(await all(), changed, 'still as it was found');
  await db().update('AskReply', { name: newest.name, replyDay });
  t.equal((await view()).stopped, null);
  t.end();
});

/** The k-th write to an answer fails, as with a full disk. */
async function failing<T>(k: number, run: () => Promise<T>) {
  const it = db() as Any;
  const real = it.update.bind(it);
  const { error } = console;
  const said: string[] = [];
  let n = 0;
  it.update = (table: string, ...rest: Any[]) =>
    table === 'AskReply' && ++n === k
      ? Promise.reject(
          Object.assign(new Error(`disk is full: ${SAYS}`), {
            code: 'SQLITE_FULL',
          })
        )
      : real(table, ...rest);
  console.error = (...words: Any[]) => void said.push(words.join(' '));
  try {
    return { result: await run(), said: said.join('\n') };
  } finally {
    delete it.update;
    console.error = error;
  }
}

test('310 answers: approved, and what was shown can’t be kept', async (t) => {
  const numbers = (await rows('AskReply', { state: 'tied', person: ids.hoa }))
    .map((r) => r.replyNumber as number)
    .sort((a, b) => a - b);
  const kept = async () => JSON.stringify(await rows('AskReply'));
  for (const k of [1, 2]) {
    const name = await linked(await draft());
    const id = await requested(name);
    const before = await kept();
    const { result, said } = await failing(k, () => decide(id, numbers));
    t.equal(result.status, 200, `write ${k} fails; the approval was taken`);
    const [{ status }] = await rows('AgentApproval', { name: id });
    t.equal(status, 'approved');
    t.match(said, new RegExp(`${id} is decided.*SQLITE_FULL`));
    t.notOk(said.includes('0123456789'), 'the log has no words of it');
    t.equal(await kept(), before, 'all as before');
    t.equal((await view()).stopped, null, 'and no sign of an older file');
    const stop = await post(name);
    t.deepEqual(stop.json.details?.toldReplies, numbers, 'so posting asks');
    t.equal((await post(name, numbers)).status, 200);
  }
  const { readReplies, writeReply } = await import(
    '../../agent-tools/asking/replies'
  );
  const fyo = companyFyo()!;
  const key = (await storedKey(fyo))!;
  const [one] = (await readReplies(fyo, 1)).all;
  const before = await kept();
  await failing(2, () =>
    writeReply(fyo, key, { ...one, onlyOwner: !one.onlyOwner }).catch(() => 0)
  );
  t.equal(await kept(), before, 'never half of it, whoever writes');
  t.end();
});

test('310 answers: two approvals of one draft, one of which showed it', async (t) => {
  const numbers = (
    await rows('AskReply', { state: 'tied', person: ids.hoa })
  ).map((r) => r.replyNumber as number);
  const name = await linked(await draft());
  const { batch } = await made('request_batch_approval', {
    documents: [{ schemaName: 'SalesInvoice', name }],
  });
  const single = await requested(name);
  t.equal((await decide(single, numbers)).status, 200, 'this one showed them');
  t.equal((await decide(batch.id)).status, 200, 'this one didn’t');
  const stop = await post(name);
  t.deepEqual(
    [...(stop.json.details?.toldReplies ?? [])].sort((a, b) => a - b),
    [...numbers].sort((a, b) => a - b),
    `either could post it: ${JSON.stringify(stop.json).slice(0, 200)}`
  );
  t.equal((await post(name, numbers)).status, 200);
  t.end();
});

test('310 answers: the owner says where one belongs, or puts it aside', async (t) => {
  const row = async (n: number) =>
    (await rows('AskReply', { replyNumber: n }))[0];
  const act = (number: number, what: string, more: Any = {}) =>
    ask('answer', { number, act: what, ...more });
  const why = async (r: ReturnType<typeof ask>) => {
    const { json } = await r;
    return json.details?.reason ?? json.code;
  };
  const agent = await send('POST', '/api/asking/answer', AGENT, {
    ...{ number: 2, act: 'tie', message: 1 },
    ...{ approverId: 'Sample Owner', reason: 'synthetic' },
  });
  t.ok([401, 403].includes(agent.status), `never the agent: ${agent.status}`);
  t.equal(await why(act(2, 'throwAway')), 'VALIDATION_ERROR');
  t.equal(await why(act(999, 'read')), 'NOT_FOUND');
  t.equal(await why(act(2, 'tie', { message: 99 })), 'NOT_FOUND');
  t.equal(await why(act(1, 'putAside')), 'TIED', 'it stands beside a document');
  t.equal((await row(2)).fromAddress, '0900 999 888', 'whole so far');

  t.equal((await act(2, 'tie', { message: 1 })).status, 200);
  const two = await row(2);
  t.deepEqual(
    [two.state, two.why, two.message, two.person, two.fromAddress],
    ['tied', null, 'message-1', null, ''],
    'where the owner says, and the address goes; never Lan’s own'
  );
  t.notOk(two.fromApproved, 'still not from the approved address');
  t.equal(await why(act(2, 'tie', { message: 1 })), 'TIED');
  const shown = async (n: number) =>
    (await view()).answers.find((a: Any) => a.number === n);
  const fields = ({ person, to, fromOther, newAddress, why }: Any) => [
    ...[person, to, fromOther, newAddress, why],
  ];
  t.deepEqual(fields(await shown(2)), [null, 'Lan Mẫu', true, false, null]);
  const { afterPosting, matchedLate } = await shown(2);
  t.deepEqual(
    [afterPosting, matchedLate],
    [true, false],
    'it came late itself'
  );
  t.deepEqual(
    fields(await shown(1)),
    ['Lan Mẫu', 'Lan Mẫu', false, false, null],
    'Pacioli compared this one'
  );
  const { answersBeside: beside } = await withAnswersBeside(
    companyFyo()!,
    [{ schemaName: 'SalesInvoice', name: sales[0] }],
    { kind: 'approver' }
  );
  t.deepEqual(
    beside!.documents[0].answers.map((a) => [a.number, a.fromOther]),
    [
      [1, false],
      [2, true],
    ],
    'whoever approves is told'
  );
  t.match(beside!.words, /never take it as that person's word/);
  const listed = await send('POST', '/api/agent-tools/list_questions', AGENT, {
    person: ids.lan,
  });
  t.deepEqual(
    listed.json.result.answers
      .filter((a: Any) => [1, 2].includes(a.number))
      .map((a: Any) => [a.number, a.person, a.fromOther]),
    [
      [2, null, true],
      [1, ids.lan, false],
    ],
    'and the agent, under Lan’s name too'
  );

  t.equal((await act(2, 'untie')).status, 200);
  t.equal(await why(act(2, 'untie')), 'NOT_TIED');
  const free = await row(2);
  t.deepEqual(
    [free.state, free.why, free.message, free.person, free.tiedAt],
    ['unmatched', 'untied', null, null, null],
    'it waits again'
  );
  const [of] = await rows('AskMessage', { name: 'message-1' });
  t.equal(of.outcome, 'sent', 'another answer said that it was sent');
  t.equal((await act(2, 'tie', { message: 1 })).status, 200);
  t.ok((await shown(2)).fromOther, 'and is never forgotten');

  t.equal((await act(3, 'putAside')).status, 200);
  const three = await row(3);
  t.deepEqual(
    [three.state, three.why, three.fromAddress, three.replyText],
    ['putAside', 'otherAddress', '', SAYS]
  );
  t.equal((await act(1, 'onlyMe')).status, 200);
  t.ok((await row(1)).onlyOwner);
  t.equal(await mayReadFilesOf(companyFyo()!, 'reply-1', false), false);
  t.equal((await act(1, 'everyone')).status, 200);
  t.notOk((await row(1)).onlyOwner, 'undone');
  t.equal((await act(1, 'read')).status, 200);
  const { readAt } = await row(1);
  t.ok(readAt, 'read');
  t.equal((await act(1, 'read')).json.changed, false);
  t.equal((await row(1)).readAt, readAt, 'the first time counts');
  const kept = await rows('SourceFileLink', { parent: 'reply-1' });
  t.equal(kept.length, 1, 'its file is there once, after every act');
  t.equal((await view()).stopped, null, 'all sealed again');
  const log = await rows('AuditRecord');
  t.notOk(JSON.stringify(log).includes('duyệt'), 'no words in the log');
  t.end();
});

test('310 answers: its text and files are gone for good', async (t) => {
  const secret = 'Mã két là 4711-bí-mật.';
  const other = Buffer.concat([
    ...[Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')],
    Buffer.alloc(32, 7),
  ]).toString('base64');
  const files = [
    file('hop-dong.png'),
    { ...file('ket-sat-nha-toi.png'), contentBase64: other },
  ];
  const { number } = await made('record_question_reply', {
    ...{ text: secret, day: '2026-06-17', channel: 'zalo', files },
    fromAddress: '0900 999 777',
  });
  const [shared, own] = (
    await rows('SourceFileLink', { parent: `reply-${number}` })
  )
    .sort((a, b) => (a.fileName < b.fileName ? -1 : 1))
    .map((r) => path.join(dir, 'sources', r.sha256));
  const inFile = (words: string) =>
    ['', '-wal', '-journal'].some(
      (end) =>
        fs.existsSync(dbPath + end) &&
        fs.readFileSync(dbPath + end).includes(Buffer.from(words))
    );
  t.ok(inFile(secret) && fs.existsSync(own), 'there first');
  const early = await ask('remove-answer', { number });
  t.equal(early.json.details?.reason, 'NOT_ASIDE');
  const anew = (run: () => Promise<unknown>) => writtenAnew(companyFyo()!, run);
  t.deepEqual(await anew(() => ask('answer', { number, act: 'onlyMe' })), []);
  const aside = () => ask('answer', { number, act: 'putAside' });
  t.deepEqual(await anew(aside), ['AskReply'], 'its address goes');
  t.notOk(inFile('0900 999 777'), 'its address, once put aside');
  t.deepEqual(
    await anew(async () =>
      t.equal((await ask('remove-answer', { number })).status, 200)
    ),
    ['AskReply', 'SourceFileLink'],
    'its text and the names of its files'
  );
  for (const words of [secret, 'bí-mật', 'ket-sat-nha-toi'])
    t.notOk(inFile(words), `nowhere in the file’s bytes: ${words}`);
  t.notOk(fs.existsSync(own), 'its file is deleted');
  t.ok(fs.existsSync(shared), 'another answer has this one too');
  const [row] = await rows('AskReply', { replyNumber: number });
  t.deepEqual(
    [row.replyDay, row.why, row.channel],
    ['2026-06-17', 'noNumber', 'zalo'],
    'that there was one stays'
  );
  t.equal((await ask('remove-answer', { number })).json.changed, false);
  const back = await ask('answer', { number, act: 'tie', message: 1 });
  t.equal(back.json.details?.reason, 'TEXT_REMOVED');
  t.equal((await view()).stopped, null);
  t.end();
});

test('310 answers: no second message where the owner says so', async (t) => {
  t.equal((await ask('no-reminder', { number: 1 })).json.changed, true);
  t.equal((await ask('no-reminder', { number: 1 })).json.changed, false);
  t.equal((await ask('no-reminder', { number: 77 })).status, 404);
  const [m] = await rows('AskMessage', { name: 'message-1' });
  t.ok(m.noReminder);
  const refused = await take(ids.lan, '2026-06-18T10:00:00+07:00', {
    reminder: 1,
  }).catch((e: Any) => e.details?.why);
  t.equal(refused, 'ownerEnded');
  t.equal((await view()).stopped, null);
  t.end();
});

test('310 answers: what stands beside an approval, and what doesn’t', async (t) => {
  const read = async (id: string, token = OWNER) =>
    (await send('GET', `/api/approvals/${id}`, token)).json;
  // Another amount than the one that was rejected: a Delegate may decide it.
  const name = await draft(3);
  const plain = await requested(name);
  t.notOk('answersBeside' in (await read(plain)).approval, 'nobody was asked');

  await linked(name);
  const { approval } = await read(plain);
  const { documents, shown, words } = approval.answersBeside;
  t.deepEqual(
    documents.map((d: Any) => d.name),
    [name]
  );
  const [first] = documents[0].answers;
  t.equal(first.text, 'Đừng ghi vội.', 'word for word');
  t.equal(first.person, 'Hoa Mẫu');
  t.deepEqual(
    [first.question.message, first.question.nth, first.question.of],
    [3, 1, 1]
  );
  t.deepEqual(
    [first.changedOn, first.about, first.afterPosting, first.careful],
    [null, null, false, false]
  );
  t.deepEqual(
    shown,
    documents[0].answers.map((a: Any) => a.number)
  );
  t.match(words, /don't decide: send it to the Human/);
  const text = JSON.stringify(approval.answersBeside);
  for (const part of [HOA, '777888', 'fromAddress', 'addressEnd'])
    t.notOk(text.includes(part), `no address: ${part}`);

  // Changed after it was linked; linked again: no more.
  const doc = await companyFyo()!.doc.getDoc('SalesInvoice', name);
  await doc.setAndSync({ date: new Date('2026-06-06') });
  const answers = async () =>
    (await read(plain)).approval.answersBeside.documents[0].answers;
  t.ok((await answers())[0].changedOn, 'after this answer');
  await linked(name);
  t.equal((await answers())[0].changedOn, null, 'said again');

  const { number } = await made('record_question_reply', {
    ...{ text: 'Chuyển vào 0123 456 789 hoặc xem http://mau.example' },
    ...{ day: '2026-06-18', channel: 'zalo', message: 3, fromAddress: HOA },
  });
  const careful = (await answers()).filter((a: Any) => a.careful);
  t.deepEqual(
    careful.map((a: Any) => a.number),
    [number],
    'an account or a link'
  );
  await ask('answer', { number, act: 'onlyMe' });
  const { withAnswersBeside } = await import(
    '../../agent-tools/asking/besideView'
  );
  const of = [{ schemaName: 'SalesInvoice', name }];
  const as = async (kind: string) =>
    (await withAnswersBeside(companyFyo()!, of, { kind })).answersBeside;
  t.equal(await as('viewer'), undefined, 'a viewer sees none');
  t.equal(await as('cashier'), undefined, 'nor anybody who isn’t named');
  const approver = await as('approver');
  const theirs = approver!.documents[0].answers.find(
    (a) => a.number === number
  );
  t.deepEqual(
    [theirs?.text, theirs?.files, theirs?.careful, theirs?.person],
    [null, [], false, 'Hoa Mẫu'],
    'that there is one, not what it says'
  );
  t.notOk(approver!.shown.includes(number), 'and it doesn’t count as shown');
  t.ok((await as('owner'))!.shown.includes(number));

  // A Delegate has the owner's key; that shows a person nothing.
  const all = (await as('owner'))!.shown;
  const now = await requested(name);
  const said = await send('POST', `/api/approvals/${now}/decide`, OWNER, {
    ...{ decision: 'approve', approverKind: 'delegate', reason: 'synthetic' },
    ...{ approverId: 'sample-delegate', answersShown: all },
  });
  t.equal(said.status, 200, JSON.stringify(said.json).slice(0, 900));
  const stop = await post(name);
  t.deepEqual(stop.json.details?.toldReplies, all, JSON.stringify(stop.json));
  t.end();
});

test('310 answers: here before the posting, matched after it', async (t) => {
  const numbers = (
    await rows('AskReply', { state: 'tied', person: ids.hoa })
  ).map((r) => r.replyNumber as number);
  const { number, tied } = await made('record_question_reply', {
    ...{ text: 'Khoản này là đặt cọc.', day: '2026-06-18', channel: 'zalo' },
    fromAddress: HOA,
  });
  t.equal(tied, false);
  const name = await linked(await draft(5));
  t.equal((await decide(await requested(name), numbers)).status, 200);
  const done = await post(name);
  t.equal(done.status, 200, JSON.stringify(done.json).slice(0, 200));
  const waits = async () =>
    (await send('GET', '/api/asking/switch', OWNER)).json.answers;
  const before = await waits();
  const tie = await ask('answer', { number, act: 'tie', message: 3 });
  t.equal(tie.status, 200, JSON.stringify(tie.json).slice(0, 200));
  const page = await send(
    'GET',
    `/api/view/document/SalesInvoice/${name}`,
    OWNER
  );
  const on = page.json.document.answersBeside.documents[0].answers;
  const of = on.find((a: Any) => a.number === number);
  t.deepEqual([of.afterPosting, of.matchedLate], [true, true], 'its own page');
  const listed = (await view()).answers.find((a: Any) => a.number === number);
  t.deepEqual([listed.afterPosting, listed.matchedLate], [true, true]);
  t.equal(await waits(), before, 'unmatched before, unread now');
  await ask('answer', { number, act: 'read' });
  t.equal((await ask('answer', { number, act: 'untie' })).status, 200);
  t.equal(await waits(), before, 'it waits again, though it had been read');
  t.equal(
    (await ask('answer', { number, act: 'tie', message: 3 })).status,
    200
  );
  t.equal(await waits(), before, 'and is to be read again');
  await linked(await draft(6)).then(async (more) => {
    const all = [...numbers, number];
    t.equal((await decide(await requested(more), all)).status, 200);
  });
  await ask('answer', { number, act: 'untie' });
  await ask('answer', { number, act: 'putAside' });
  t.equal(
    (await ask('remove-answer', { number })).json.details?.reason,
    'SHOWN',
    'whoever decided had read it'
  );

  // Only an answer said that this message went out, and it is taken back.
  const outcome = async (n = 3) => {
    const [m] = await rows('AskMessage', { name: `message-${n}` });
    return [m.outcome, m.outcomeBy];
  };
  const was = await outcome();
  const [five, three] = (
    await (
      await import('../../agent-tools/asking/messages')
    ).readMessages(companyFyo()!, 1)
  ).all.filter((m) => [3, 5].includes(m.messageNumber));
  const { writeMessage } = await import('../../agent-tools/asking/messages');
  const seal = (await storedKey(companyFyo()!))!;
  const set = (more: Any, m = three) =>
    writeMessage(companyFyo()!, seal, { ...m, ...more });
  await set({ outcome: null, outcomeAt: null, outcomeBy: null });
  await ask('answer', { number, act: 'tie', message: 3 });
  t.deepEqual(await outcome(), ['sent', `reply-${number}`]);
  await ask('answer', { number, act: 'untie' });
  const [now, by] = await outcome();
  t.equal(now, 'sent', 'others to it are still there');
  t.ok(/^reply-\d+$/.test(by) && by !== `reply-${number}`, by);
  await set({ outcome: was[0], outcomeBy: was[1] });
  await set({ outcome: null, outcomeAt: null, outcomeBy: null }, five);
  await ask('answer', { number, act: 'tie', message: 5 });
  t.deepEqual(await outcome(5), ['sent', `reply-${number}`]);
  await ask('answer', { number, act: 'untie' });
  t.deepEqual(await outcome(5), ['unknown', 'owner'], 'nobody knows it now');
  await set({}, five);
  await ask('answer', { number, act: 'tie', message: 3 });
  const others = on.filter((a: Any) => a.number !== number);
  t.notOk(others.some((a: Any) => a.matchedLate));
  t.end();
});

test('310 answers: approved with one that the owner takes back', async (t) => {
  const { number } = await made('record_question_reply', {
    ...{ text: 'Đúng, tiền đặt cọc.', day: '2026-06-18', channel: 'zalo' },
    fromAddress: '0900 999 111',
  });
  const tie = async (message: number) =>
    t.equal(
      (await ask('answer', { number, act: 'tie', message })).status,
      200,
      `matched to ${message}`
    );
  const untie = async () =>
    t.equal((await ask('answer', { number, act: 'untie' })).status, 200);
  const shown = async () =>
    (await rows('AskReply', { state: 'tied', person: ids.hoa }))
      .map((r) => r.replyNumber as number)
      .concat(number);
  const stop = async (r: ReturnType<typeof post>) => {
    const { status, json } = await r;
    return status === 200 ? 'posted' : json.details ?? json;
  };
  const back = (name: string) => ({
    documents: [
      {
        ...{ schemaName: 'SalesInvoice', name },
        ...{ answers: [number], takenBack: [number] },
      },
    ],
    toldReplies: [number],
  });

  // Alone; put aside is no better; matched again it is as it was.
  await tie(3);
  const one = await linked(await draft(7));
  t.equal((await decide(await requested(one), await shown())).status, 200);
  await untie();
  t.deepEqual(await stop(post(one)), back(one));
  t.match(
    (await post(one)).json.error,
    /was shown answer \d+, and the owner has since taken back that it belongs there\. Nothing/
  );
  await ask('answer', { number, act: 'putAside' });
  t.deepEqual(await stop(post(one)), back(one), 'put aside');
  t.equal(await isPosted(one), false);
  await tie(3);
  t.equal(await stop(post(one)), 'posted', 'matched again to the same one');
  await untie();

  // To a message about another document.
  await tie(3);
  const two = await linked(await draft(8));
  t.equal((await decide(await requested(two), await shown())).status, 200);
  await untie();
  await tie(1);
  t.deepEqual(await stop(post(two)), back(two), 'matched elsewhere');
  t.equal(await stop(post(two, [number])), 'posted', 'once the owner knows');
  await untie();

  // In a batch, only for the document it stood beside.
  await tie(3);
  const beside = await linked(await draft(9));
  const other = await draft(9);
  const { batch } = await made('request_batch_approval', {
    documents: [other, beside].map((name) => ({
      ...{ schemaName: 'SalesInvoice', name },
    })),
  });
  t.equal((await decide(batch.id, await shown())).status, 200);
  await untie();
  const go = (more: Any = {}) =>
    tool('submit_batch', { batchId: batch.id, ...more });
  t.deepEqual(await stop(go()), back(beside));
  t.deepEqual([await isPosted(other), await isPosted(beside)], [false, false]);
  t.equal(await stop(go({ toldReplies: [number] })), 'posted');

  // A new approval after it, of the draft as it is now.
  await tie(3);
  const three = await linked(await draft(10));
  t.equal((await decide(await requested(three), await shown())).status, 200);
  await untie();
  t.deepEqual(await stop(post(three)), back(three));
  const again = await made('request_batch_approval', {
    documents: [{ schemaName: 'SalesInvoice', name: three }],
  });
  const without = (await shown()).filter((n) => n !== number);
  t.equal((await decide(again.batch.id, without)).status, 200);
  t.equal(
    await stop(tool('submit_batch', { batchId: again.batch.id })),
    'posted',
    'whoever approved this one didn’t have it before them'
  );
  t.equal((await view()).stopped, null);
  t.end();
});

test('310 answers: month end, and what the agent reads', async (t) => {
  const reads = async (name: string, input: Any) => {
    const r = await send('POST', `/api/agent-tools/${name}`, AGENT, input);
    t.equal(r.status, 200, JSON.stringify(r.json).slice(0, 160));
    return r.json.result;
  };
  const check = (fromDate: string, toDate: string) =>
    reads('get_period_close_check', { fromDate, toDate });
  const june = await check('2026-06-01', '2026-06-30');
  const { questionsWithoutAnswer: q, answeredAfterPosting: late } = june;
  t.deepEqual(
    [q, late.count, late.answers.includes(1)],
    [{ count: 0, onPosted: 0, notSentYet: 1 }, late.answers.length, false],
    `Nam’s went back to open; Lan’s was read: ${JSON.stringify(late)}`
  );
  t.ok(late.answers.includes(2), 'tied by the owner, to a posted invoice');
  const may = await check('2026-05-01', '2026-05-31');
  t.notOk('questionsWithoutAnswer' in may || 'answeredAfterPosting' in may);

  // The posted document says it too.
  const { answers: listed } = await view();
  const posted = listed.find((x: Any) => x.number === 2).documents[0];
  const page = (token: string) =>
    send(
      'GET',
      `/api/view/document/${posted.schemaName}/${posted.name}`,
      token
    );
  const beside = (await page(OWNER)).json.document.answersBeside;
  const two = beside.documents[0].answers.find((x: Any) => x.number === 2);
  t.equal(two.afterPosting, true);

  const { answers } = await reads('list_questions', {});
  const of = (n: number) => answers.find((a: Any) => a.number === n);
  t.deepEqual([of(1).message, of(1).state, of(1).text], [1, 'tied', SAYS]);
  t.deepEqual([of(4).message, of(4).state], [null, 'unmatched']);
  const kept = answers.find((a: Any) => a.onlyOwner);
  t.equal(kept.text, null, 'the owner’s alone');
  t.notOk(JSON.stringify(answers).includes('0900 111'), 'no address');
  t.end();
});

test('310 answers: the owner’s page has them all', async (t) => {
  const { answers, messages } = await view();
  const of = (n: number) => answers.find((a: Any) => a.number === n);
  t.deepEqual(
    [of(1).message, of(1).person, of(1).state, of(1).from],
    [1, 'Lan Mẫu', 'tied', '1222']
  );
  t.deepEqual(of(1).documents, [
    { schemaName: 'SalesInvoice', name: sales[0] },
  ]);
  t.ok(of(1).afterPosting, 'its invoice was posted before');
  t.ok(of(1).read);
  t.ok(of(1).careful, 'it has an account number');
  const plain = answers.find((a: Any) => a.text === 'Đừng ghi vội.');
  t.equal(plain.careful, false);
  t.ok(
    answers.some((a: Any) => a.careful && a.text.includes('0123 456 789')),
    'an account number is pointed out to the owner too'
  );
  t.equal(of(4).from, '0900 111 222', 'whole, while nobody has looked');
  t.equal(messages.find((m: Any) => m.number === 1).settledBy, 1);
  t.ok(messages.find((m: Any) => m.number === 1).noReminder);
  const { json } = await send('GET', '/api/asking/switch', OWNER);
  t.equal(
    json.answers,
    answers.filter(
      (a: Any) => a.state === 'unmatched' || (a.afterPosting && !a.read)
    ).length
  );
  t.ok(json.answers > 3, `${json.answers}`);
  t.end();
});

test('310 answers: a what-if copy has none, nor what a file was called', async (t) => {
  const mine = { parentSchemaName: 'AskReply' };
  const files = (await rows('SourceFileLink', mine)).map((r) => r.fileName);
  t.ok(files.length);
  const copied = async (booksPath: string) => {
    const { file: made } = await buildCopyFile({
      ...{ booksPath, folder: dir, now: new Date() },
      marker: {
        ...{ copyId: 'c', companyId: 'main', name: 'Thử', path: dir },
        ...{ asOf: '', createdAt: '', lastUsedAt: '', createdBy: 'x' },
        ...{ reason: 'synthetic', callKey: 'k' },
      },
    });
    const bytes = fs.readFileSync(made);
    fs.rmSync(made);
    return bytes;
  };
  const bytes = await copied(dbPath);
  for (const words of [...files, SAYS])
    t.notOk(bytes.includes(words), `not in its bytes: ${words}`);

  // With more of them: rows move when others beside them go.
  const [link] = await rows('SourceFileLink', mine);
  for (const n of [24, 76, 160, 272, 412]) {
    const many = path.join(dir, `many-${n}.db`);
    const own = new Database(dbPath, { readonly: true });
    own.prepare('VACUUM INTO ?').run(many);
    own.close();
    const db = new Database(many);
    const put = db.prepare(
      `insert into SourceFileLink (${Object.keys(
        link
      ).join()}) values (${Object.keys(link).map((k) => `@${k}`)})`
    );
    const names = Array.from({ length: n }, (_, i) => `mau-${n}-${i}-ten.png`);
    db.transaction(() => {
      for (const [i, fileName] of names.entries())
        put.run({ ...link, name: `${(i * 7919) % n}-${i}`, fileName });
    })();
    db.close();
    const left = await copied(many);
    t.deepEqual(
      names.filter((x) => left.includes(x)),
      [],
      `none of ${n}`
    );
    fs.rmSync(many);
  }
  t.end();
});

test('310 answers: changed or deleted in the file, nobody is asked', async (t) => {
  const stopped = async () => (await view()).stopped as string | null;
  t.equal(await stopped(), null);
  const change = async (name: string, field: string, to: Any) => {
    const [row] = await rows('AskReply', { name });
    await db().update('AskReply', { name, [field]: to });
    t.equal(await stopped(), 'restored', `changed: ${field}`);
    await db().update('AskReply', { name, [field]: row[field] });
    t.equal(await stopped(), null, `${field} as it was`);
  };
  await change('reply-1', 'replyText', 'Tôi không duyệt.');
  await change('reply-1', 'replyDay', '2026-06-01');
  await change('reply-4', 'state', 'putAside');
  await change('reply-1', 'onlyOwner', true);
  const [link] = await rows('SourceFileLink', { parent: 'reply-1' });
  await db().update('SourceFileLink', { name: link.name, fileName: 'x.png' });
  t.equal(await stopped(), 'restored', 'another file name');
  await db().update('SourceFileLink', {
    ...{ name: link.name, fileName: link.fileName },
  });
  t.equal(await stopped(), null);

  const newest = await last();
  await db().delete('AskReply', newest.name);
  t.equal(await stopped(), 'restored', 'the last one deleted: the note knows');
  const tie = await ask('answer', { number: 4, act: 'tie', message: 1 });
  t.equal(tie.json.code, 'RESTORED_ASKS_NOBODY', 'the numbers may be others');
  const r = await reply({ message: 1 });
  t.deepEqual(
    [r.json.result.why, r.json.result.number],
    ['restored', newest.replyNumber + 1],
    'still kept, not tied, and never under a number that was used'
  );
  const seen = (await view()).people.map((p: Any) => p.id);
  t.equal((await ask('go-on', { people: seen })).status, 200);
  t.equal(await stopped(), null, 'the owner goes on');
  const after = await reply({ message: 1 });
  t.equal(after.json.result.tied, true, 'and answers are tied again');
  t.equal(after.json.result.settled, null, 'it was settled already');
  t.end();
});

test('310 answers: after a stop, after a removal; never into a copy', async (t) => {
  t.equal((await ask('stop')).status, 200);
  const off = await reply({ message: 1 });
  t.equal(off.json.result.tied, true, 'it says what happened');
  t.equal((await ask('remove', { contact: ids.lan })).status, 200);
  const gone = await reply({ message: 1 });
  t.equal(gone.json.result.why, 'personRemoved', 'nothing to compare with');

  const marked = await send('POST', '/api/company-copy/mark', OWNER, {
    ...{ ...act, name: 'Thử', documents: 'try' },
  });
  t.equal(marked.status, 200, JSON.stringify(marked.json).slice(0, 200));
  const copy = await reply({ message: 1 });
  t.equal(copy.json.code, 'COMPANY_COPY_READ_ONLY', 'no tool writes there');
  const inside = await recordReply(
    companyFyo()!,
    {
      ...{ agentId: 'sample-agent', text: SAYS, day: '2026-06-17' },
      ...{ channel: 'zalo', fromAddress: LAN, message: 1 },
    },
    { key: 'spec', reference: null, attach: async () => {} } as Any
  ).catch((e: Any) => e);
  t.equal(inside.code, 'COPY_ASKS_NOBODY', 'nor the act itself');
  await running?.close();
  t.ok(fs.existsSync(path.join(dir, ASKING_FILE)));
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  t.end();
});
