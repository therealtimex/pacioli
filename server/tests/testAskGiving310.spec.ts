/**
 * Issue 310: the agent's questions, the message it is handed, and what became
 * of it. Who may be asked about what; hours, limits and the stop, read when a
 * message is given out; never the same one twice.
 *
 * Synthetic company, made-up people. Nothing is ever sent: the channel here is
 * a list in memory.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { RunningServer, startServer } from 'server/app';
import test, { Test } from 'tape';
import { recordPayrollRun } from 'models/payroll/payrollRun';
import { aboutFor } from '../../agent-tools/asking/about';
import {
  GivenOut,
  giveOut,
  reportMessage,
} from '../../agent-tools/asking/giving';
import {
  approvedPerson,
  checkedQuestion,
} from '../../agent-tools/asking/questions';
import { readMessages, writeMessage } from '../../agent-tools/asking/messages';
import { readyFor } from '../../agent-tools/asking/sentence';
import { ensureRedactionKey } from '../../agent-tools/secretInputs';
import { writtenAnew } from '../../agent-tools/tests/writtenAnew310';
import { ASKING_FILE } from '../askingNote';
import { companyFyo } from '../companies';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const OWNER = 'sample-approver-token-of-giving-0123456789';
const AGENT = 'sample-agent-token-of-giving-0123456789abcd';
const act = { approverId: 'Sample Owner', reason: 'synthetic test' };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-give-'));
const noteFile = path.join(dir, ASKING_FILE);
const dbFile = path.join(dir, 'pacioli.books.db');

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
  return { status: res.status, json: (await res.json()) as Any };
}
const ask = (what: string, body: Any = {}) =>
  send('POST', `/api/asking/${what}`, OWNER, { ...act, ...body });
const view = async () => (await send('GET', '/api/asking', OWNER)).json as Any;
const setLimits = async (t: Test, more: Any, how = 'limits') => {
  const limits = { ...(await view()).limits, ...more };
  const r = await ask(how, { limits });
  t.equal(r.status, 200, `${how} ${JSON.stringify(more)}`);
};
let seq = 0;
const tool = (name: string, input: Any = {}, key = `give-${++seq}-key`) =>
  send('POST', `/api/agent-tools/${name}`, AGENT, {
    idempotencyKey: key,
    agentId: 'sample-agent',
    reason: 'synthetic',
    ...input,
  });
const list = async () =>
  (await send('POST', '/api/agent-tools/list_questions', AGENT, {})).json
    .result as Any;
async function made(name: string, input: Any): Promise<Any> {
  const r = await tool(name, input);
  if (r.status !== 200) throw new Error(`${name}: ${JSON.stringify(r.json)}`);
  return r.json.result;
}
const codeOf = (r: { json: Any }) => [
  r.json.code,
  r.json.details?.why ?? r.json.details?.fault ?? r.json.details?.field,
];
const db = () => companyFyo()!.db;
const rows = (table: string, filters: Any = {}) =>
  db().getAllRaw(table, { fields: ['*'], filters }) as Promise<Any[]>;

/* ---- handing out at a time of the spec's choice ---- */

const channel: { address: string; text: string }[] = [];
let handle: Any;
const take = (person: string, at: string, more: Any = {}, call?: Any) => {
  handle = call ?? {
    key: 'spec',
    reference: null,
    attach: async (schemaName: string, name: string) => {
      handle.attached = { schemaName, name };
    },
  };
  return giveOut(
    companyFyo()!,
    { agentId: 'sample-agent', person, channel: 'zalo', ...more },
    handle,
    new Date(at)
  );
};
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => ['given out'],
    (e: Any) => [e.code, e.details?.why ?? e.details?.limit]
  );
const report = (number: number, outcome: Any, at: string) =>
  reportMessage(
    companyFyo()!,
    { agentId: 'sample-agent', number, outcome },
    new Date(at)
  );
const deliver = (g: GivenOut) =>
  channel.push({ address: g.address, text: g.text });

/* ---- the company ---- */

const MINH = 'Cty Minh An Mẫu';
const NCC = 'Nhà Cung Cấp Mẫu';
const PHONES = {
  lan: '+84900111222',
  nam: '+84900333444',
  hung: '+84900555666',
};
const ids: Record<string, string> = {};
const docs: Record<string, string> = {};
const lines: Record<string, string> = {};
let bank = '';
let otherBank = '';

async function approve(t: Test, who: Any): Promise<string> {
  const { status, json } = await ask('enter', { channel: 'zalo', ...who });
  t.equal(status, 200, JSON.stringify(json).slice(0, 200));
  const contact = json.entered.id as string;
  const done = await ask('approve', { contact, mark: json.mark });
  t.equal(done.status, 200, JSON.stringify(done.json).slice(0, 200));
  return contact;
}
async function post(schemaName: string, name: string) {
  const { approval } = await made('request_approval', { schemaName, name });
  const done = await send(
    'POST',
    `/api/approvals/${approval.id as string}/decide`,
    OWNER,
    { decision: 'approve', approverKind: 'human', ...act }
  );
  if (done.status !== 200) throw new Error(JSON.stringify(done.json));
  await made('submit_document', { schemaName, name });
}
async function bankLine(account: string, amount: string, text: string) {
  const n = ++seq;
  const { statement } = await made('import_bank_statement', {
    account,
    content: `Date,Description,Reference,Amount\n2026-06-10,${text},R-${n},${amount}`,
    mapping: {
      date: 'Date',
      description: 'Description',
      reference: 'Reference',
      amount: 'Amount',
    },
  });
  const [line] = await rows('BankStatementLine', { statement });
  return line.name as string;
}

test('310 giving: a company with documents and bank lines', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath: dbFile,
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
    ['Khách Khác Mẫu', 'Customer', '131'],
    [NCC, 'Supplier', '331'],
  ]) {
    await made('create_party', { name, role });
    const party = await fyo.doc.getDoc('Party', name);
    await party.setAndSync({ defaultAccount: await code(account) });
  }
  await made('create_item', {
    name: 'Dịch vụ mẫu',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await code('5113'),
    expenseAccount: await code('6422'),
    tax: null,
    rate: '1250000',
  });
  const items = [
    { item: 'Dịch vụ mẫu', quantity: 1, rate: '1250000', tax: null },
  ];
  const date = '2026-06-05';
  const sale = async (party: string) =>
    (await made('create_draft_sales_invoice', { party, date, items }))
      .name as string;
  const bill = async (supplierReference?: string) =>
    (
      await made('create_draft_purchase_invoice', {
        party: NCC,
        date,
        items,
        ...(supplierReference ? { supplierReference } : {}),
      })
    ).name as string;
  docs.sale = await sale(MINH);
  await post('SalesInvoice', docs.sale);
  docs.sale2 = await sale(MINH);
  await post('SalesInvoice', docs.sale2);
  docs.saleDraft = await sale(MINH);
  docs.otherSale = await sale('Khách Khác Mẫu');
  await post('SalesInvoice', docs.otherSale);
  docs.bill = await bill('ABC-0012345');
  await post('PurchaseInvoice', docs.bill);
  docs.billDraft = await bill('ABC-0012346');
  docs.billNoNumber = await bill();

  const accounts = (await rows('Account', {
    accountType: 'Bank',
    isGroup: false,
  })) as { name: string }[];
  bank = accounts[0].name;
  otherBank = (accounts[1] ?? accounts[0]).name;
  t.notEqual(bank, otherBank, 'two bank accounts');
  lines.plain = await bankLine(bank, '-3100000', 'CHI CHO CONG TY VIEC MAU');
  lines.twin = await bankLine(bank, '-3100000', 'CHI MOT VIEC KHAC');
  lines.pay = await bankLine(bank, '-9000000', 'TRA LUONG THANG 5');
  lines.other = await bankLine(otherBank, '-200000', 'CHI KHAC');
  t.end();
});

test('310 giving: nobody while questions are off', async (t) => {
  ids.lan = await approve(t, {
    person: 'Lan Mẫu',
    party: MINH,
    address: PHONES.lan,
    language: 'vi',
  });
  ids.nam = await approve(t, {
    person: 'Nam Mẫu',
    party: NCC,
    address: PHONES.nam,
    language: 'en',
  });
  ids.hung = await approve(t, {
    person: 'Hùng Mẫu',
    accounts: [{ account: bank, end: '6789' }],
    address: PHONES.hung,
    language: 'vi',
  });
  const about = { type: 'SalesInvoice', name: docs.sale };
  const no = await tool('write_question', {
    person: ids.lan,
    about,
    ready: 'whatFor',
  });
  t.deepEqual(codeOf(no), ['ASKING_STOPPED', 'switchedOff']);
  await setLimits(t, { perDay: 3 }, 'start');
  t.end();
});

const write = (person: string, type: string, name: string, more: Any = {}) =>
  tool('write_question', {
    person,
    about: { type, name },
    ...('sentence' in more
      ? {}
      : { ready: type === 'SalesInvoice' ? 'anythingWrong' : 'whatFor' }),
    ...more,
  });

test('310 giving: only about their own transactions', async (t) => {
  const refused: [string, string, string, string][] = [
    ['lan', 'SalesInvoice', docs.otherSale, 'otherParty'],
    ['lan', 'PurchaseInvoice', docs.bill, 'otherParty'],
    ['lan', 'SalesInvoice', docs.saleDraft, 'draft'],
    ['lan', 'SalesInvoice', 'SINV-9999', 'missing'],
    ['lan', 'BankStatementLine', lines.plain, 'partyLine'],
    ['nam', 'PurchaseInvoice', docs.billNoNumber, 'draft'],
    ['hung', 'SalesInvoice', docs.sale, 'companyPerson'],
    ['hung', 'BankStatementLine', lines.other, 'otherAccount'],
    ['hung', 'BankStatementLine', lines.pay, 'pay'],
    ['hung', 'BankStatementLine', 'no-line', 'missing'],
  ];
  for (const [who, type, name, why] of refused)
    t.deepEqual(
      codeOf(await write(ids[who], type, name)),
      ['NOT_THEIR_TRANSACTION', why],
      `${who}: ${why}`
    );
  const stranger = await write('ASK-00000000', 'SalesInvoice', docs.sale);
  t.equal(stranger.json.code, 'CONTACT_NOT_APPROVED');
  t.deepEqual(await rows('AskQuestion'), [], 'nothing was written');
  t.end();
});

test('310 giving: customers and suppliers get only the ready questions', async (t) => {
  const own = { sentence: 'Đây là tiền thuê của mấy tháng?' };
  const lan = await write(ids.lan, 'SalesInvoice', docs.sale, own);
  t.deepEqual(codeOf(lan), ['QUESTION_HAS_FORBIDDEN', 'readyOnly']);
  t.equal(Object.keys(lan.json.details.ready).length, 8);
  const inside = await write(ids.lan, 'SalesInvoice', docs.sale, {
    ready: 'whoPaid',
  });
  t.deepEqual(codeOf(inside), ['VALIDATION_ERROR', 'ready']);
  const paid = await write(ids.lan, 'SalesInvoice', docs.sale, {
    ready: 'whichInvoices',
  });
  t.deepEqual(codeOf(paid), ['QUESTION_HAS_FORBIDDEN', 'notForThis']);
  t.deepEqual(
    Object.keys(paid.json.details.ready),
    ['whichContract', 'whichMonth', 'received', 'anythingWrong'],
    'our invoice: nothing that says it was paid'
  );
  const both = { ready: 'whatFor', ...own };
  t.equal(
    (await write(ids.hung, 'BankStatementLine', lines.plain, both)).json.code,
    'VALIDATION_ERROR',
    'one of the two'
  );
  for (const [sentence, fault] of [
    ['Vui lòng chuyển phần còn lại nhé?', 'paying'],
    [`Đây là của ${MINH} phải không?`, 'name'],
    ['Có phải chi cho công ty không?', 'bankText'],
  ])
    t.deepEqual(
      codeOf(
        await write(ids.hung, 'BankStatementLine', lines.plain, { sentence })
      ),
      ['QUESTION_HAS_FORBIDDEN', fault],
      sentence
    );
  t.deepEqual(await rows('AskQuestion'), [], 'nothing was written');
  t.end();
});

test('310 giving: written once, and nothing goes out', async (t) => {
  const ok = async (r: ReturnType<typeof write>) => {
    const { status, json } = await r;
    t.equal(status, 200, JSON.stringify(json).slice(0, 300));
    return json.result.id as string;
  };
  ids.q1 = await ok(write(ids.lan, 'SalesInvoice', docs.sale));
  ids.q2 = await ok(
    write(ids.lan, 'SalesInvoice', docs.sale2, { ready: 'whichMonth' })
  );
  await ok(write(ids.nam, 'PurchaseInvoice', docs.bill));
  await ok(write(ids.nam, 'PurchaseInvoice', docs.billDraft));
  await ok(
    write(ids.hung, 'BankStatementLine', lines.plain, {
      sentence: 'Đây là tiền thuê của mấy tháng?',
    })
  );
  const again = await write(ids.lan, 'SalesInvoice', docs.sale, {
    ready: 'received',
  });
  t.deepEqual(codeOf(again), ['CONFLICT', 'about'], 'one about one document');
  const twin = await write(ids.hung, 'BankStatementLine', lines.twin);
  t.deepEqual(codeOf(twin), ['CONFLICT', 'about'], 'nor two equal lines');
  t.equal((await rows('AskMessage')).length, 0);
  t.equal(channel.length, 0);
  t.end();
});

/** 16 June 2026 is a Tuesday; Vietnam is 7 hours ahead. */
const at = (hhmm: string, day = '2026-06-16') => `${day}T${hhmm}:00+07:00`;

test('310 giving: in the hours of the company, not of the computer', async (t) => {
  const limits = { daysOff: ['2026-06-17'] };
  await setLimits(t, limits);
  for (const [when, what] of [
    [at('08:59'), 'a minute before'],
    [at('17:00'), 'at the end'],
    [at('10:00', '2026-06-17'), 'a day off'],
    [at('10:00', '2026-06-20'), 'a Saturday'],
  ])
    t.equal((await refusal(take(ids.lan, when)))[0], 'OUTSIDE_HOURS', what);
  const settings = await companyFyo()!.doc.getDoc('SystemSettings');
  const before = settings.timeZone as string;
  await settings.setAndSync('timeZone', 'America/Los_Angeles');
  t.equal(
    (await refusal(take(ids.lan, at('10:00'))))[0],
    'OUTSIDE_HOURS',
    'ten in Vietnam is the evening before in Los Angeles'
  );
  await settings.setAndSync('timeZone', before || 'Asia/Ho_Chi_Minh');
  t.deepEqual(
    [await refusal(take(ids.lan, at('10:00'), { channel: 'email' }))],
    [['NOT_YOUR_CHANNEL', undefined]]
  );
  t.equal((await rows('AskMessage')).length, 0, 'none of it counted');
  t.end();
});

test('310 giving: the message, and where its address is', async (t) => {
  const g = await take(ids.lan, at('09:00'));
  deliver(g);
  t.deepEqual(
    [g.number, g.address, g.channel, g.givenOutBefore, g.questions],
    [1, PHONES.lan, 'zalo', false, [ids.q1, ids.q2]]
  );
  t.equal(g.goodUntil, '2026-06-16T02:10:00.000Z', 'ten minutes');
  t.equal(g.goodUntilHere, '2026-06-16T09:10:00', 'as the owner reads it');
  t.equal(
    g.text,
    [
      'Kính gửi anh/chị Lan Mẫu,',
      'Đây là trợ lý kế toán tự động của Cửa Hàng Mẫu. Chúng tôi muốn hỏi về:',
      `1. Hóa đơn của chúng tôi ${docs.sale} ngày 05/06/2026, 1.250.000 VND\nThông tin ở đây có gì sai hoặc chưa đủ không?`,
      `2. Hóa đơn của chúng tôi ${docs.sale2} ngày 05/06/2026, 1.250.000 VND\nKhoản này là của tháng nào hoặc kỳ nào?`,
      'Vui lòng trả lời ngay trong cuộc trò chuyện này.',
      'Đây không phải là yêu cầu thanh toán và không xác nhận công nợ của bên nào. Trả lời của anh/chị không phải là phê duyệt.',
      'Tin nhắn số 1',
    ].join('\n\n')
  );
  const note = JSON.parse(fs.readFileSync(noteFile, 'utf8')) as Any;
  t.equal(JSON.stringify(note).includes('"lastMessage":1'), true, 'the note');
  const [m] = await rows('AskMessage');
  t.notOk(JSON.stringify(m).includes(PHONES.lan), 'the message has no address');
  t.deepEqual(
    (await rows('AskQuestion', { person: ids.lan })).map((q) => q.state),
    ['givenOut', 'givenOut']
  );
  t.end();
});

test('310 giving: the same one again, and never a second', async (t) => {
  const first = channel[0].text;
  const same = await take(ids.lan, at('09:05'), { number: 1 });
  t.deepEqual(
    [same.number, same.text === first, same.givenOutBefore],
    [1, true, true]
  );
  const resumed = await take(
    ids.lan,
    at('09:06'),
    {},
    {
      reference: { schemaName: 'AskMessage', name: 'message-1' },
    }
  );
  t.deepEqual(
    [resumed.number, resumed.givenOutBefore],
    [1, true],
    'a call broken off after the commit'
  );
  t.deepEqual(
    [
      await refusal(take(ids.lan, at('09:05'))),
      await refusal(take(ids.lan, at('08:59'), { number: 1 })),
      await refusal(take(ids.lan, at('09:10'), { number: 1 })),
      await refusal(take(ids.nam, at('09:05'), { number: 1 })),
    ],
    [
      ['OUTCOME_UNKNOWN', undefined],
      ['ASKING_STOPPED', 'clock'],
      ['MESSAGE_EXPIRED', 'time'],
      ['NOT_FOUND', undefined],
    ],
    'without a report; the clock moved back; too late; somebody else’s'
  );
  // What it says isn't in the books any more.
  await db().update('SalesInvoice', { name: docs.sale, cancelled: true });
  t.deepEqual(await refusal(take(ids.lan, at('09:05'), { number: 1 })), [
    'MESSAGE_EXPIRED',
    'changed',
  ]);
  await db().update('SalesInvoice', { name: docs.sale, cancelled: false });
  // Still theirs and still to be asked, but it says another day.
  const [{ date }] = await rows('SalesInvoice', { name: docs.sale });
  await db().update('SalesInvoice', { name: docs.sale, date: '2026-06-04' });
  t.deepEqual(
    await refusal(take(ids.lan, at('09:05'), { number: 1 })),
    ['MESSAGE_EXPIRED', 'changed'],
    'the text isn’t what the books say now'
  );
  await db().update('SalesInvoice', { name: docs.sale, date });
  t.equal((await rows('AskMessage')).length, 1);
  t.end();
});

test('310 giving: a stop, a removal and tighter hours hold at once', async (t) => {
  const again = () => refusal(take(ids.lan, at('09:05'), { number: 1 }));
  t.equal((await ask('stop')).status, 200);
  t.deepEqual(await again(), ['ASKING_STOPPED', 'switchedOff']);
  t.deepEqual(await refusal(take(ids.nam, at('09:05'))), [
    'ASKING_STOPPED',
    'switchedOff',
  ]);
  await setLimits(t, { from: '09:30' }, 'start');
  t.equal((await again())[0], 'OUTSIDE_HOURS');
  await setLimits(t, { from: '09:00' });
  t.deepEqual(await again(), ['given out']);
  t.end();
});

test('310 giving: each message counts, whatever became of it', async (t) => {
  await report(1, 'failed', at('09:07'));
  t.deepEqual(
    (await rows('AskQuestion', { person: ids.lan })).map((q) => q.state),
    ['open', 'open'],
    'not sent: open again'
  );
  t.deepEqual(await refusal(take(ids.lan, at('09:08'), { number: 1 })), [
    'OUTCOME_REPORTED',
    undefined,
  ]);
  t.deepEqual(await refusal(report(1, 'sent', at('09:08'))), [
    'OUTCOME_REPORTED',
    undefined,
  ]);
  t.deepEqual(
    await refusal(take(ids.lan, at('11:00'))),
    ['DAY_LIMIT', 'person'],
    'one a day, though it failed'
  );
  // The same telephone, approved for another of the company's customers.
  const twoNames = await approve(t, {
    person: 'Lan Mẫu',
    party: 'Khách Khác Mẫu',
    address: '0900 111 222',
    language: 'vi',
  });
  t.equal((await write(twoNames, 'SalesInvoice', docs.otherSale)).status, 200);
  t.deepEqual(
    await refusal(take(twoNames, at('11:00'))),
    ['DAY_LIMIT', 'person'],
    'one address is one person'
  );
  const nam = await take(ids.nam, at('11:00'));
  deliver(nam);
  t.match(nam.text, /Your invoice ABC-0012345 of 5 June 2026, 1,250,000 VND/);
  t.match(
    nam.text,
    /Your invoice ABC-0012346 of 5 June 2026, our number/,
    'a draft without its amount'
  );
  await report(2, 'sent', at('11:01'));
  const hung = await take(ids.hung, at('11:02'));
  deliver(hung);
  t.match(
    hung.text,
    /3\.100\.000 VND chi ngày 10\/06\/2026, tài khoản của chúng tôi có số cuối 6789\nĐây là tiền thuê của mấy tháng\?/
  );
  t.notOk(/VIEC MAU/.test(hung.text), 'nothing of the bank’s text');
  await report(3, 'unknown', at('11:03'));
  t.deepEqual(
    await refusal(take(ids.lan, at('12:00'))),
    ['DAY_LIMIT', 'person'],
    'the person’s limit first'
  );
  await setLimits(t, { perPerson: 2 });
  t.deepEqual(await refusal(take(ids.lan, at('12:00'))), ['DAY_LIMIT', 'day']);
  await setLimits(t, { perPerson: 1 });
  t.deepEqual(
    await refusal(take(ids.hung, at('10:00', '2026-06-18'))),
    ['OUTCOME_UNKNOWN', undefined],
    'also two days later'
  );
  t.end();
});

test('310 giving: another address in the place of an earlier one', async (t) => {
  ids.nam = await approve(t, {
    person: 'Nam Mẫu',
    party: NCC,
    address: '+84900333445',
    language: 'en',
    replaces: ids.nam,
  });
  const about = { party: NCC, date: '2026-06-05', supplierReference: 'ABC-6' };
  docs.next = (
    await made('create_draft_purchase_invoice', {
      ...about,
      items: [{ item: 'Dịch vụ mẫu', quantity: 1, rate: '1250000', tax: null }],
    })
  ).name as string;
  const q = await write(ids.nam, 'PurchaseInvoice', docs.next);
  t.equal(q.status, 200, JSON.stringify(q.json).slice(0, 200));
  t.deepEqual(
    await refusal(take(ids.nam, at('13:00'))),
    ['DAY_LIMIT', 'person'],
    'a new address is no second person'
  );
  t.deepEqual(
    codeOf(await write(ids.nam, 'PurchaseInvoice', docs.bill)),
    ['CONFLICT', 'about'],
    'nor asked again about the same bill'
  );
  await tool('withdraw_question', { question: q.json.result.id });
  t.end();
});

test('310 giving: only the owner settles what nobody knows', async (t) => {
  const { unsettled } = (await send('GET', '/api/asking/switch', OWNER)).json;
  t.equal(unsettled, 1);
  t.deepEqual(await refusal(report(3, 'sent', at('12:00'))), [
    'OUTCOME_REPORTED',
    undefined,
  ]);
  t.equal((await ask('settle', { number: 3, outcome: 'maybe' })).status, 400);
  const done = await ask('settle', { number: 3, outcome: 'sent' });
  t.equal(done.status, 200, JSON.stringify(done.json));
  const twice = await ask('settle', { number: 3, outcome: 'failed' });
  t.equal(twice.json.code, 'OUTCOME_REPORTED', 'once');
  const { messages } = await view();
  t.deepEqual(
    messages.map((m: Any) => [m.number, m.person, m.outcome]),
    [
      [3, 'Hùng Mẫu', 'sent'],
      [2, 'Nam Mẫu', 'sent'],
      [1, 'Lan Mẫu', 'failed'],
    ]
  );
  const [logged] = await rows('ApproverAction', {
    action: 'settle_ask_message',
  });
  t.deepEqual(JSON.parse(logged.detail), {
    number: 3,
    outcome: 'sent',
    contact: ids.hung,
    person: 'Hùng Mẫu',
  });
  t.end();
});

test('310 giving: a mark that goes is not in the bytes either', async (t) => {
  const fyo = companyFyo()!;
  const key = await ensureRedactionKey(fyo);
  const read = async () =>
    (await readMessages(fyo, 1)).all.find((m) => m.name === 'message-3')!;
  const m3 = await read();
  const write = (addressMark: string) =>
    writtenAnew(fyo, () => writeMessage(fyo, key, { ...m3, addressMark }));
  t.deepEqual(await write(m3.addressMark), [], 'nothing goes');
  t.deepEqual(await write(''), ['AskMessage']);
  t.notOk(fs.readFileSync(dbFile).includes(m3.addressMark));
  await write(m3.addressMark);
  t.deepEqual(await read(), m3, 'back');
  t.end();
});

test('310 giving: a message moved, deleted or made up stops everything', async (t) => {
  const blocked = async (what: string) =>
    t.deepEqual(
      await refusal(take(ids.lan, at('10:00', '2026-06-18'))),
      ['RESTORED_ASKS_NOBODY', 'restored'],
      what
    );
  const [m3] = await rows('AskMessage', { name: 'message-3' });
  const change = (values: Any) =>
    db().update('AskMessage', { name: 'message-3', ...values });
  for (const values of [
    { givenOutAt: '2026-06-15T04:02:00.000Z' },
    { addressMark: 'x' },
    { outcome: 'failed' },
  ]) {
    await change(values);
    await blocked(`changed: ${Object.keys(values)[0]}`);
    await change({
      givenOutAt: m3.givenOutAt,
      addressMark: m3.addressMark,
      outcome: m3.outcome,
    });
  }
  const noteNow = fs.readFileSync(noteFile, 'utf8');
  await db().delete('AskMessage', 'message-2');
  await blocked('one in the middle deleted: the numbers have a gap');
  await db().delete('AskMessage', 'message-3');
  await blocked('the last one deleted: the note knows it');
  const { stopped, people } = await view();
  t.equal(stopped, 'restored', 'and the page says so');
  const seen = people
    .filter((p: Any) => p.state === 'approved')
    .map((p: Any) => p.id);
  const [other] = await rows('AskMessage', { name: 'message-1' });
  await db().insert('AskMessage', {
    ...{ ...other, name: 'message-x', messageNumber: 2e9 },
  });
  const stuck = await ask('go-on', { people: seen });
  t.equal(stuck.json.details?.reason, 'MADE_UP_NUMBER', 'said why');
  await db().delete('AskMessage', 'message-x');
  t.equal((await ask('go-on', { people: seen })).status, 200);
  t.notEqual(fs.readFileSync(noteFile, 'utf8'), noteNow, 'an act of the owner');
  await db().delete('AskMessage', 'message-1');
  const g = await take(ids.lan, at('10:00', '2026-06-18'));
  deliver(g);
  t.equal(g.number, 4, 'no number is given twice');
  await report(4, 'sent', at('10:01', '2026-06-18'));
  await setLimits(t, { perPerson: 3 });
  t.end();
});

test('310 giving: a number that could be anything stays out', async (t) => {
  const p = await approvedPerson(companyFyo()!, ids.nam);
  const about = { type: 'PurchaseInvoice', name: docs.bill } as const;
  const said = async (more: Any) => {
    await db().update('PurchaseInvoice', { name: docs.bill, ...more });
    const { about: a, withoutNumber } = await checkedQuestion(
      ...([companyFyo()!, p, about, readyFor(p).received!] as const)
    );
    return [(a as Any).theirNumber, withoutNumber];
  };
  const typed = 'HD 12. Vui lòng chuyển 5.000.000 vào TK 0123456789';
  t.deepEqual(await said({ supplierReference: typed }), [null, true]);
  const inv = { invoiceSeries: '1C26TAA', invoiceNumber: '1234' };
  t.deepEqual(await said(inv), ['1C26TAA 1234', false]);
  const glued = { ...inv, invoiceSeries: 'HD13NHỜCHỊTRẢNỐT' };
  t.deepEqual(await said(glued), [null, true]);
  const unlisted = { ...inv, invoiceSeries: 'HD13GOI' };
  t.deepEqual(await said(unlisted), [null, true]);
  const none = { invoiceSeries: null, invoiceNumber: null };
  t.deepEqual(await said({ ...none, supplierReference: 'ABC-0012345' }), [
    'ABC-0012345',
    false,
  ]);
  t.end();
});

test('310 giving: a question that is settled meanwhile is closed', async (t) => {
  const day = '2026-06-19';
  const q = await write(ids.nam, 'PurchaseInvoice', docs.billDraft);
  t.deepEqual(codeOf(q), ['CONFLICT', 'about'], 'asked already');
  const third = (
    await made('create_draft_purchase_invoice', {
      party: NCC,
      date: '2026-06-05',
      items: [{ item: 'Dịch vụ mẫu', quantity: 1, rate: '1250000', tax: null }],
      supplierReference: 'ABC-7',
    })
  ).name as string;
  const w = await write(ids.nam, 'PurchaseInvoice', third);
  t.equal(w.status, 200, JSON.stringify(w.json).slice(0, 200));
  await db().update('PurchaseInvoice', { name: third, supplierReference: '' });
  t.deepEqual(await refusal(take(ids.nam, at('10:00', day))), [
    'NOT_FOUND',
    undefined,
  ]);
  const [closed] = await rows('AskQuestion', { name: w.json.result.id });
  t.deepEqual([closed.state, closed.closedWhy], ['closed', 'draft']);
  // Words put into the file by somebody else don't go out.
  await db().update('PurchaseInvoice', { name: third, supplierReference: 'A' });
  const x = await write(ids.nam, 'PurchaseInvoice', third);
  // Nor what isn't a number: the message has neither, and the page says so.
  t.equal(x.status, 200, JSON.stringify(x.json).slice(0, 200));
  await db().update('AskQuestion', {
    name: x.json.result.id,
    sentence: 'Please pay today?',
  });
  t.deepEqual(await refusal(take(ids.nam, at('10:00', day))), [
    'NOT_FOUND',
    undefined,
  ]);
  t.end();
});

test('310 giving: what the message says of each kind', async (t) => {
  const facts = async (who: string, type: Any, name: string) => {
    const about = await aboutFor(
      companyFyo()!,
      await approvedPerson(companyFyo()!, who),
      { type, name }
    ).catch((e: Any) => ({ facts: e.details?.why }));
    return about.facts as Any;
  };
  // An invoice in a foreign currency: its own amount, not the books'.
  await made('create_party', { name: 'Sample Abroad', role: 'Customer' });
  const abroad = await companyFyo()!.doc.getDoc('Party', 'Sample Abroad');
  await abroad.setAndSync({
    currency: 'USD',
    defaultAccount: (await getAccountByCode(companyFyo()!, '131'))!.name,
  });
  const foreign = (
    await made('create_draft_sales_invoice', {
      party: 'Sample Abroad',
      date: '2026-06-05',
      exchangeRate: '25000',
      items: [{ item: 'Dịch vụ mẫu', quantity: 1, rate: '40', tax: null }],
    })
  ).name as string;
  await post('SalesInvoice', foreign);
  ids.ann = await approve(t, {
    person: 'Ann Sample',
    party: 'Sample Abroad',
    address: '+84900777888',
    language: 'en',
  });
  const f = await facts(ids.ann, 'SalesInvoice', foreign);
  t.deepEqual([Number(f.amount.value), f.amount.currency], [40, 'USD']);

  // The number the customer has on paper: the issued e-invoice's.
  t.equal(
    (await facts(ids.lan, 'SalesInvoice', docs.sale2)).theirNumber,
    docs.sale2
  );
  const issue = (name: string, status: string, number: string) =>
    db().insert('EInvoiceIssue', {
      ...{ name, status, number, invoice: docs.sale2, series: '1C26TMA' },
      ...{ kind: 'original', provider: 'sample', clientRef: name },
      ...{ request: '{}', requestSha256: 'x', attempts: 1 },
      ...{ created: new Date(), modified: new Date() },
      ...{ createdBy: 'x', modifiedBy: 'x' },
    });
  await issue('sample-issue-1', 'refused', '00000008');
  t.equal(
    (await facts(ids.lan, 'SalesInvoice', docs.sale2)).theirNumber,
    docs.sale2,
    'a refused one is no number'
  );
  await issue('sample-issue-2', 'issued', '00000009');
  t.equal(
    (await facts(ids.lan, 'SalesInvoice', docs.sale2)).theirNumber,
    '1C26TMA 00000009'
  );

  // A payment, and the bank line that it explains.
  const paid = (
    await made('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: docs.sale2,
      date: '2026-06-10',
      amount: '1250000',
      cashAccount: bank,
      paymentMethod: 'Bank',
      referenceId: 'R-1',
      clearanceDate: '2026-06-10',
    })
  ).payment.name as string;
  t.equal(await facts(ids.lan, 'Payment', paid), 'draft');
  await post('Payment', paid);
  const p = await facts(ids.lan, 'Payment', paid);
  t.deepEqual(
    [p.documentKind, p.theirNumber, Number(p.amount.value)],
    ['theirPayment', null, 1250000]
  );
  await db().update('SalesInvoice', { name: docs.sale2, currency: 'USD' });
  t.equal(
    (await facts(ids.lan, 'Payment', paid)).amount,
    null,
    'paid in another currency: they don’t know the books’ amount'
  );
  await db().update('SalesInvoice', { name: docs.sale2, currency: 'VND' });
  const line = async (amount: string, text: string) =>
    facts(ids.hung, 'BankStatementLine', await bankLine(bank, amount, text));
  t.equal(await line('1250000', 'NHAN TIEN'), 'candidate');
  for (const text of ['NOP BHXH T5', 'CO TUC 2025', 'ZUS 05', 'HOA HONG'])
    t.equal(await line('-81000', text), 'pay', text);
  for (const text of ['BOI THUONG HOP DONG', 'NH TMCP NGOAI THUONG'])
    t.equal((await line('-82000', text)).direction, 'out', text);
  const matched = await bankLine(bank, '-88000', 'CHI MAU');
  await db().update('BankStatementLine', {
    name: matched,
    status: 'Reconciled',
  });
  t.equal(await facts(ids.hung, 'BankStatementLine', matched), 'explained');
  t.equal(
    await line('-77000', 'Zelle payment to Sample Abroad'),
    'knownParty',
    'the other side is in the books'
  );
  t.equal((await line('-4321000', 'CHI TIEN')).direction, 'out');
  const code = async (c: string) =>
    (await getAccountByCode(companyFyo()!, c))!.name;
  const [payable, expense] = [await code('3341'), await code('6422')];
  const entry = (
    await made('create_draft_journal_entry', {
      entryType: 'Journal Entry',
      date: '2026-05-31',
      userRemark: 'sample',
      lines: [
        { account: expense, debit: '4321000' },
        { account: payable, credit: '4321000' },
      ],
    })
  ).name as string;
  await post('JournalEntry', entry);
  await db().insert('PayrollMapping', {
    ...{ name: 'sample', columns: [], keepEmployeeTotals: false },
    ...{ payableAccount: payable, expenseAccount: expense },
    ...{ created: new Date(), modified: new Date() },
    ...{ createdBy: 'x', modifiedBy: 'x' },
  });
  await recordPayrollRun(companyFyo()!, {
    ...{ mapping: 'sample', period: '2026-05', runLabel: 'A', employees: 2 },
    payDate: '2026-05-31',
    columns: [{ column: 'net', kind: 'net', total: '4321000' }] as Any,
    ...{ journalEntry: entry, netPayment: null, sheetSha256: 'a'.repeat(64) },
  });
  t.equal(
    await line('-4321000', 'CHI TIEN LAN HAI'),
    'pay',
    'the amount of a payroll run, under other words'
  );
  t.end();
});

test('310 giving: a person removed while a message is on its way', async (t) => {
  const day = '2026-06-22';
  const sale = (
    await made('create_draft_sales_invoice', {
      party: 'Sample Abroad',
      date: '2026-06-05',
      exchangeRate: '25000',
      items: [{ item: 'Dịch vụ mẫu', quantity: 1, rate: '40', tax: null }],
    })
  ).name as string;
  await post('SalesInvoice', sale);
  const q = await write(ids.ann, 'SalesInvoice', sale);
  t.equal(q.status, 200, JSON.stringify(q.json).slice(0, 200));
  const g = await take(ids.ann, at('10:00', day));
  t.match(g.text, /40\.00 USD/, 'in the invoice’s currency');
  t.equal((await ask('remove', { contact: ids.ann })).status, 200);
  t.deepEqual(
    await refusal(take(ids.ann, at('10:01', day), { number: g.number })),
    ['CONTACT_NOT_APPROVED', undefined],
    'the same number after the removal'
  );
  // The same address again, for somebody else: still one that may be on its way.
  const again = await approve(t, {
    person: 'Ann Sample',
    party: 'Sample Abroad',
    address: '0900 777 888',
    language: 'en',
  });
  t.deepEqual(await refusal(take(again, at('10:02', day))), [
    'OUTCOME_UNKNOWN',
    undefined,
  ]);
  await report(g.number, 'failed', at('10:03', day));
  ids.gone = `message-${g.number}`;
  const [after] = await rows('AskQuestion', { name: q.json.result.id });
  t.deepEqual(
    [after.state, after.closedWhy],
    ['closed', 'personRemoved'],
    'nobody is left to ask'
  );
  t.end();
});

test('310 giving: through the tools, and what the log keeps', async (t) => {
  // The tools go by this computer's clock, and the last minute of a day is in
  // nobody's hours: shortly before midnight the company is somewhere else.
  const settings = companyFyo()!.singles.SystemSettings!;
  const zone = settings.timeZone as string;
  const late = new Date(Date.now() + 7 * 3_600_000).getUTCHours() === 23;
  if (late) await settings.setAndSync('timeZone', 'America/Los_Angeles');
  await setLimits(t, {
    from: '00:00',
    to: '23:59',
    weekdays: [1, 2, 3, 4, 5, 6, 7],
    daysOff: [],
    perDay: 20,
  });
  const [gone] = await rows('AskMessage', { name: ids.gone });
  t.equal(gone.addressMark, '', 'the mark of a removed person is forgotten');
  t.ok(
    (await rows('AskMessage', { person: ids.lan })).every((m) => m.addressMark),
    'nobody else’s'
  );
  t.equal((await view()).stopped, null, 'and it is sealed again');
  const other = (await list()).people.find(
    (p: Any) => p.party === 'Khách Khác Mẫu'
  );
  t.deepEqual(
    [other.address, other.addressEnd],
    [undefined, '1222'],
    'the list has no address'
  );
  const key = 'give-the-same-key';
  const input = { person: other.id, channel: 'zalo' };
  const one = await tool('take_question_message', input, key);
  t.equal(one.status, 200, JSON.stringify(one.json).slice(0, 300));
  const { number, text, address } = one.json.result;
  t.equal(address, PHONES.lan);
  const two = await tool('take_question_message', input, key);
  t.deepEqual(
    [two.json.result.number, two.json.result.text, two.json.result.address],
    [number, text, address],
    'the same key: the same message'
  );
  t.deepEqual(
    [two.json.result.givenOutBefore, two.json.idempotency.replayed],
    [true, true]
  );
  const [logged] = await rows('AgentToolCall', { name: key });
  t.equal(logged.status, 'completed');
  t.equal(JSON.parse(logged.response).number, number);
  for (const secret of [address, 'Kính gửi'])
    t.notOk(JSON.stringify(logged).includes(secret), `not kept: ${secret}`);
  t.equal((await ask('stop')).status, 200);
  const three = await tool('take_question_message', input, key);
  t.equal(three.json.code, 'ASKING_STOPPED', 'the same key after a stop');
  const said = await tool('report_question_message', {
    number,
    outcome: 'sent',
  });
  t.equal(said.status, 200, 'what happened can be told after a stop');
  await setLimits(t, {}, 'start');
  const four = await tool('take_question_message', input, key);
  t.equal(four.json.code, 'OUTCOME_REPORTED', 'the same key after the report');
  if (late) await settings.setAndSync('timeZone', zone || 'Asia/Ho_Chi_Minh');
  t.end();
});

test('310 giving: a clock that was years ahead', async (t) => {
  const then = '2041-06-18T10:00:00+07:00';
  // Noon tomorrow: after what the tools gave out just now.
  const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const now = `${day}T12:00:00+07:00`;
  const q = await write(ids.nam, 'PurchaseInvoice', docs.next);
  t.equal(q.status, 200, JSON.stringify(q.json).slice(0, 200));
  const g = await take(ids.nam, then);
  t.deepEqual(await refusal(take(ids.lan, now)), ['ASKING_STOPPED', 'clock']);
  const { stopped, people } = await view();
  t.equal(stopped, 'clock', 'the page says it');
  const seen = people
    .filter((p: Any) => p.state === 'approved')
    .map((p: Any) => p.id);
  t.equal((await ask('go-on', { people: seen })).status, 200);
  t.equal((await view()).stopped, null, 'the owner’s word ends it');
  t.deepEqual(
    await refusal(take(ids.nam, now, { number: g.number })),
    ['ASKING_STOPPED', 'clock'],
    'that message isn’t good for years'
  );
  t.deepEqual(await refusal(take(ids.hung, now)), ['NOT_FOUND', undefined]);
  t.end();
});

test('310 giving: a removal closes what was open, and end', async (t) => {
  const late = await write(ids.hung, 'BankStatementLine', lines.twin);
  t.deepEqual(codeOf(late), ['CONFLICT', 'about'], 'its twin was asked about');
  t.equal((await ask('remove', { contact: ids.lan })).status, 200);
  t.notOk(
    (await rows('AskQuestion', { person: ids.lan })).some(
      (q) => q.state === 'open'
    )
  );
  const marked = await send('POST', '/api/company-copy/mark', OWNER, {
    ...{ ...act, name: 'Thử', documents: 'try' },
  });
  t.equal(marked.status, 200, JSON.stringify(marked.json).slice(0, 200));
  t.deepEqual(
    await refusal(take(ids.nam, at('10:00', '2026-06-23'))),
    ['COPY_ASKS_NOBODY', undefined],
    'from a copy nothing is given out'
  );
  await running?.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  t.end();
});
