/**
 * Issue 310: which drafts an answer stands beside, and whose it is: several
 * drafts for one question, the draft of a bank line, a message noted as not
 * sent, a wrong number from the agent, an address approved later.
 *
 * Synthetic company, made-up people. Nothing is ever sent or received.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { RunningServer, startServer } from 'server/app';
import test, { Test } from 'tape';
import { withAnswersBeside } from '../../agent-tools/asking/besideView';
import { giveOut, reportMessage } from '../../agent-tools/asking/giving';
import { setSourcesDir } from '../../agent-tools/sources/store';
import { companyFyo } from '../companies';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const OWNER = 'sample-approver-token-of-linked-0123456789';
const AGENT = 'sample-agent-token-of-linked-0123456789abc';
const act = { approverId: 'Sample Owner', reason: 'synthetic test' };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-linked-'));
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
const tool = (name: string, input: Any = {}, key = `linked-${++seq}-key`) =>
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
const LATER = '+84900111333';
const HUNG = '+84900555666';
const NCC = 'Nhà Cung Cấp Mẫu';
const ids: Record<string, string> = {};
let bank = '';

async function approve(t: Test, who: Any): Promise<string> {
  const { json } = await ask('enter', {
    ...{ channel: 'zalo', language: 'vi', ...who },
  });
  const contact = json.entered.id as string;
  const done = await ask('approve', { contact, mark: json.mark });
  t.equal(done.status, 200, JSON.stringify(done.json).slice(0, 200));
  return contact;
}
/** From 1 June 2026, 10:00 here: a day later for each message. */
let day = 0;
const now = (minute = 0) => new Date(Date.UTC(2026, 5, day, 3, minute));
const take = async (person: string) => {
  day += 1;
  return giveOut(
    companyFyo()!,
    { agentId: 'sample-agent', person, channel: 'zalo' },
    { key: 'spec', reference: null, attach: async () => {} } as Any,
    now()
  );
};
const report = (number: number, outcome: Any) =>
  reportMessage(
    companyFyo()!,
    { agentId: 'sample-agent', number, outcome },
    now(1)
  );
/** Written, given out and reported; the question's id and message's number. */
async function asked(
  person: string,
  type: string,
  name: string,
  outcome = 'sent'
) {
  const { id } = await made('write_question', {
    ...{ person, ready: type === 'SalesInvoice' ? 'whichContract' : 'whatFor' },
    about: { type, name },
  });
  const { number } = await take(person);
  await report(number, outcome);
  return { id: id as string, number };
}
const answered = async (
  message: number | undefined,
  fromAddress: string,
  more: Any = {}
) =>
  (
    await made('record_question_reply', {
      ...{ message, text: 'Đúng vậy.', day: '2026-06-16', channel: 'zalo' },
      ...{ fromAddress, ...more },
    })
  ).number as number;
const items = [
  { item: 'Dịch vụ mẫu', quantity: 1, rate: '1250000', tax: null },
];
const draft = async () =>
  (
    await made('create_draft_sales_invoice', {
      ...{ party: MINH, date: '2026-06-05', items },
    })
  ).name as string;
async function approved(schemaName: string, name: string, shown?: number[]) {
  const { approval } = await made('request_approval', { schemaName, name });
  const r = await send('POST', `/api/approvals/${approval.id}/decide`, OWNER, {
    ...{ decision: 'approve', approverKind: 'human', ...act },
    ...(shown ? { answersShown: shown } : {}),
  });
  if (r.status !== 200) throw new Error(JSON.stringify(r.json));
  return name;
}
const post = async (
  schemaName: string,
  name: string,
  toldReplies?: number[]
) => {
  const { status, json } = await tool('submit_document', {
    ...{ schemaName, name, ...(toldReplies && { toldReplies }) },
  });
  return status === 200 ? 'posted' : json.details?.toldReplies ?? json;
};
const posted = async () => {
  const name = await approved('SalesInvoice', await draft());
  await post('SalesInvoice', name);
  return name;
};
const link = (question: string, name: string) =>
  made('link_question_draft', {
    question,
    draft: { type: 'SalesInvoice', name },
  });
const beside = async (schemaName: string, name: string) =>
  (
    await withAnswersBeside(companyFyo()!, [{ schemaName, name }], {
      kind: 'approver',
    })
  ).answersBeside?.documents[0]?.answers.map((a) => a.number) ?? [];
const onPage = async (n: number) =>
  (await view()).answers.find((a: Any) => a.number === n);

test('310 linked: a company and two people', async (t) => {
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
  for (const [name, role, account] of [
    [MINH, 'Customer', '131'],
    [NCC, 'Supplier', '331'],
  ]) {
    await made('create_party', { name, role });
    const party = await fyo.doc.getDoc('Party', name);
    await party.setAndSync({ defaultAccount: await code(account) });
  }
  await made('create_item', {
    ...{ name: 'Dịch vụ mẫu', for: 'Both', itemType: 'Service', tax: null },
    incomeAccount: await code('5113'),
    expenseAccount: await code('6422'),
    rate: '1250000',
  });
  const [account] = await rows('Account', {
    ...{ accountType: 'Bank', isGroup: false },
  });
  bank = account.name;
  ids.lan = await approve(t, { person: 'Lan Mẫu', party: MINH, address: LAN });
  ids.hung = await approve(t, {
    ...{ person: 'Hùng Mẫu', address: HUNG },
    accounts: [{ account: bank, end: null }],
  });
  const { limits } = await view();
  const more = { weekdays: [1, 2, 3, 4, 5, 6, 7] };
  const on = await ask('start', { limits: { ...limits, ...more } });
  t.equal(on.status, 200, JSON.stringify(on.json).slice(0, 200));
  t.end();
});

test('310 linked: one question, two drafts, and both stop', async (t) => {
  const q = await asked(ids.lan, 'SalesInvoice', await posted());
  const first = await answered(q.number, LAN);
  const [one, two] = [await draft(), await draft()];
  await link(q.id, one);
  await link(q.id, two);
  t.deepEqual(await beside('SalesInvoice', one), [first], 'beside the first');
  t.deepEqual(await beside('SalesInvoice', two), [first], 'and the second');
  await approved('SalesInvoice', one, [first]);
  await approved('SalesInvoice', two, [first]);
  const late = await answered(q.number, LAN);
  t.deepEqual(await post('SalesInvoice', one), [late], 'linked before another');
  t.deepEqual(await post('SalesInvoice', two), [late]);
  t.equal(await post('SalesInvoice', one, [late]), 'posted');
  t.equal(await post('SalesInvoice', two, [late]), 'posted');
  const [row] = await rows('AskQuestion', { name: q.id });
  t.deepEqual(
    JSON.parse(row.drafts).map((d: Any) => d.name),
    [one, two]
  );
  t.end();
});

test('310 linked: the draft of the bank line that was asked about', async (t) => {
  const { statement } = await made('import_bank_statement', {
    account: bank,
    content:
      'Date,Description,Reference,Amount\n2026-06-10,CHI MOT VIEC,R-1,-310000',
    mapping: {
      ...{ date: 'Date', description: 'Description' },
      ...{ reference: 'Reference', amount: 'Amount' },
    },
  });
  const [{ name: line }] = await rows('BankStatementLine', { statement });
  const q = await asked(ids.hung, 'BankStatementLine', line);
  const n = await answered(q.number, HUNG);
  const make = (key?: string) =>
    tool(
      'create_draft_from_bank_line',
      { line, type: 'JournalEntry', account: '6422' },
      key
    );
  const done = await make('from-the-line');
  t.equal(done.status, 200, JSON.stringify(done.json).slice(0, 300));
  const [{ journalEntry: entry }] = await rows('BankStatementLine', {
    name: line,
  });
  await make('from-the-line');
  await make();
  const [row] = await rows('AskQuestion', { name: q.id });
  t.deepEqual(
    JSON.parse(row.drafts).map((d: Any) => [d.type, d.name]),
    [['JournalEntry', entry]],
    'once, and nobody had to say so'
  );
  t.deepEqual(await beside('JournalEntry', entry), [n]);
  await approved('JournalEntry', entry);
  t.deepEqual(await post('JournalEntry', entry), [n], 'not shown: it stops');
  t.equal(await post('JournalEntry', entry, [n]), 'posted');
  t.end();
});

test('497: a line that somebody was asked about is taken out again', async (t) => {
  const bring = async (amount: string) =>
    (
      await made('import_bank_statement', {
        account: bank,
        content: `Date,Description,Amount\n2026-06-12,NHAP SAI ${amount},${amount}`,
        mapping: { date: 'Date', description: 'Description', amount: 'Amount' },
      })
    ).createdLines[0] as string;
  const check = async () => {
    const { json } = await send(
      'GET',
      '/api/view/period-close?from=2026-06-01&to=2026-06-30',
      OWNER
    );
    return json.periodClose.removedBankLines?.count ?? 0;
  };
  const before = await check();
  const line = await bring('-500');
  const q = await asked(ids.hung, 'BankStatementLine', line);
  const n = await answered(q.number, HUNG);
  const other = await bring('-700');
  const { id } = await made('write_question', {
    ...{ person: ids.hung, ready: 'whatFor' },
    about: { type: 'BankStatementLine', name: other },
  });
  await made('withdraw_question', { question: id });
  const out = await made('remove_bank_line', { lines: [line, other] });
  t.deepEqual(out.asked, [q.id], 'the one that was asked is named');
  // Every page that tells of the questions still opens.
  t.ok(await onPage(n), 'its answer is on the page');
  const { json } = await send(
    'POST',
    '/api/agent-tools/list_questions',
    AGENT,
    {}
  );
  const listed = json.result.questions as Any[];
  t.deepEqual(
    [q.id, id].map((x) => listed.find((l) => l.id === x)?.state),
    ['asked', 'closed']
  );
  t.equal(await check(), before + 2, 'and so does the month end');
  t.end();
});

test('310 linked: answered, though noted as not sent', async (t) => {
  const about = await posted();
  const q = await asked(ids.lan, 'SalesInvoice', about, 'failed');
  const state = async () => {
    const [row] = await rows('AskQuestion', { name: q.id });
    return [row.state, row.message];
  };
  t.deepEqual((await state())[0], 'open', 'to be asked again');
  const n = await answered(q.number, LAN);
  t.equal((await onPage(n)).why, 'messageFailed');
  const tied = { number: n, act: 'tie', message: q.number };
  t.equal((await ask('answer', tied)).status, 200);
  t.deepEqual(await state(), ['asked', `message-${q.number}`]);
  const [m] = await rows('AskMessage', { messageNumber: q.number });
  t.deepEqual([m.outcome, m.outcomeBy], ['sent', `reply-${n}`]);
  await take(ids.lan).then(
    () => t.fail('asked twice'),
    (e: Any) => t.equal(e.code, 'NOT_FOUND', 'nothing left to ask')
  );
  const name = await draft();
  await link(q.id, name);
  t.deepEqual(await beside('SalesInvoice', name), [n]);

  // In a new message by then: that one says what becomes of the question.
  const again = await asked(ids.lan, 'SalesInvoice', await posted(), 'failed');
  const second = await take(ids.lan);
  const from = await answered(again.number, LAN);
  await ask('answer', { number: from, act: 'tie', message: again.number });
  const [row] = await rows('AskQuestion', { name: again.id });
  t.deepEqual(
    [row.state, row.message],
    ['givenOut', `message-${second.number}`]
  );
  await report(second.number, 'sent');
  t.end();
});

test('310 linked: the agent named the wrong message', async (t) => {
  const [a, b] = [
    await asked(ids.lan, 'SalesInvoice', await posted()),
    await asked(ids.lan, 'SalesInvoice', await posted()),
  ];
  const name = await draft();
  await link(b.id, name);
  await approved('SalesInvoice', name);
  const n = await answered(a.number, LAN);
  t.equal((await onPage(n)).state, 'tied', 'the address is right');
  t.equal((await ask('answer', { number: n, act: 'untie' })).status, 200);
  t.deepEqual(
    [(await onPage(n)).state, (await onPage(n)).why],
    ['unmatched', 'untied']
  );
  await ask('answer', { number: n, act: 'tie', message: b.number });
  const shown = await onPage(n);
  t.deepEqual(
    [shown.fromOther, shown.newAddress],
    [false, false],
    'still Lan’s'
  );
  t.deepEqual(await post('SalesInvoice', name), [n], 'and now it stops');
  t.end();
});

test('310 linked: its address was approved after the message', async (t) => {
  const q = await asked(ids.lan, 'SalesInvoice', await posted());
  const before = await answered(q.number, LATER);
  t.equal((await onPage(before)).person, null, 'nobody’s yet');
  ids.later = await approve(t, {
    ...{ person: 'Lan Mẫu', party: MINH, address: LATER, replaces: ids.lan },
  });
  const after = await answered(q.number, LATER);
  const stranger = await answered(q.number, '+84900888999');
  for (const n of [before, after, stranger]) {
    const { fits } = await onPage(n);
    t.equal(fits.includes(q.number), n !== stranger, `it may fit: ${n}`);
    const tie = { number: n, act: 'tie', message: q.number };
    t.equal((await ask('answer', tie)).status, 200);
    const shown = await onPage(n);
    t.deepEqual(
      [shown.fromOther, shown.newAddress],
      n === stranger ? [true, false] : [false, true],
      `${n}: another address, and whether it is approved`
    );
  }
  const { answersBeside } = await withAnswersBeside(
    companyFyo()!,
    [
      {
        schemaName: 'SalesInvoice',
        name: (await onPage(after)).documents[0].name,
      },
    ],
    { kind: 'approver' }
  );
  t.deepEqual(
    answersBeside!.documents[0].answers.map((a) => [a.fromOther, a.newAddress]),
    [
      [false, true],
      [false, true],
      [true, false],
    ]
  );
  t.end();
});

test('310 linked: approved only for that person, and only while it is', async (t) => {
  const [OLD, NEW] = ['+84900222001', '+84900222002'];
  const HOA = { person: 'Hoa Mẫu', party: MINH };
  const old = await approve(t, { ...HOA, address: OLD });
  const first = await asked(old, 'SalesInvoice', await posted());
  const byItself = await answered(first.number, OLD);
  const waiting = await answered(undefined, OLD);
  const now = await approve(t, { ...HOA, address: NEW, replaces: old });
  const second = await asked(now, 'SalesInvoice', await posted());
  const flags = async (n: number) => {
    const a = await onPage(n);
    const { answersBeside } = await withAnswersBeside(
      companyFyo()!,
      [{ schemaName: 'SalesInvoice', name: a.documents[0].name }],
      { kind: 'approver' }
    );
    const b = answersBeside!.documents[0].answers.find((x) => x.number === n)!;
    t.deepEqual(
      [b.fromOther, b.newAddress],
      [a.fromOther, a.newAddress],
      `${n}: whoever approves is told the same`
    );
    return [a.person, a.fromOther, a.newAddress];
  };
  const tie = async (n: number, message: number, fits: boolean) => {
    t.equal((await onPage(n)).fits.includes(message), fits, `${n}: fits`);
    t.equal(
      (await ask('answer', { number: n, act: 'tie', message })).status,
      200
    );
  };
  // The address that the owner took away, matched to the later message.
  await tie(waiting, second.number, false);
  t.deepEqual(await flags(waiting), ['Hoa Mẫu', true, false]);
  await ask('answer', { number: byItself, act: 'untie' });
  await tie(byItself, second.number, false);
  t.deepEqual(await flags(byItself), ['Hoa Mẫu', true, false]);
  // The new one, to the earlier message.
  const later = await answered(undefined, NEW);
  await tie(later, first.number, true);
  t.deepEqual(await flags(later), ['Hoa Mẫu', false, true]);

  // Somebody else in their place: another name, the same customer.
  const NAM = '+84900222003';
  await approve(t, { ...HOA, person: 'Nam Mẫu', address: NAM, replaces: now });
  t.deepEqual(
    await flags(later),
    ['Hoa Mẫu', true, false],
    'and not after the owner took it away'
  );
  const nams = await answered(undefined, NAM);
  await tie(nams, second.number, false);
  const [who, ...rest] = await flags(nams);
  t.notEqual(who, 'Hoa Mẫu', 'never under the other one’s name');
  t.deepEqual(rest, [true, false]);
  t.end();
});

test('310 linked: a text in the place of a bill’s number stays here', async (t) => {
  const nam = await approve(t, {
    ...{ person: 'Nam Mẫu', party: NCC, address: '+84900444555' },
  });
  const typed = 'HD 12. Vui lòng chuyển vào TK 0123456789';
  const { name } = await made('create_draft_purchase_invoice', {
    ...{ party: NCC, date: '2026-06-05', items, supplierReference: typed },
  });
  await made('write_question', {
    ...{ person: nam, ready: 'received' },
    about: { type: 'PurchaseInvoice', name },
  });
  const { number, text } = await take(nam);
  t.notOk(/HD 12|0123456789|chuyển/.test(text), text);
  t.ok(text.includes(name), 'named by our number and its day');
  await report(number, 'sent');
  const { messages } = await view();
  t.deepEqual(
    messages.map((m: Any) => m.withoutNumber).filter((x: Any) => x.length),
    [[name]],
    'and the owner’s page says so'
  );
  t.end();
});

test('310 linked: a file that an open approval has stays', async (t) => {
  const contentBase64 = Buffer.concat([
    Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'),
    Buffer.alloc(32, 3),
  ]).toString('base64');
  const png = {
    fileName: 'hop-dong.png',
    mediaType: 'image/png',
    contentBase64,
  };
  const n = await answered(1, '+84900888999', { files: [png] });
  const name = await draft();
  await made('attach_source', { schemaName: 'SalesInvoice', name, ...png });
  await approved('SalesInvoice', name);
  await ask('answer', { number: n, act: 'putAside' });
  const [{ sha256 }] = await rows('SourceFileLink', { parent: `reply-${n}` });
  // Taken off the draft: only the approval names it now.
  await db().delete(
    'SourceFileLink',
    (
      await rows('SourceFileLink', { parent: name })
    )[0].name
  );
  const no = await ask('remove-answer', { number: n });
  t.deepEqual([no.status, no.json.details?.reason], [409, 'FILE_IN_APPROVAL']);
  t.ok(fs.existsSync(path.join(dir, 'sources', sha256)));
  const [row] = await rows('AskReply', { replyNumber: n });
  t.equal(row.replyText, 'Đúng vậy.', 'and its text');
  await made('discard_draft', { schemaName: 'SalesInvoice', name }).catch(
    () => undefined
  );
  t.end();
});

test('310 linked: end', async (t) => {
  t.equal((await view()).stopped, null, 'all sealed');
  await running!.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
