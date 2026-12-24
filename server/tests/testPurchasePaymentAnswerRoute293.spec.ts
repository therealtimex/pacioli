/**
 * Issue 293, part 2: an answer about a purchase bill, over HTTP on a running
 * server, for each kind of sign-in (testPurchasePaymentAnswers293 pins the
 * rules, but not that the route is there).
 *
 * The owner, a named approver and, with the owner's key, a Delegate can
 * answer; a viewer, a cashier, the agent key and no key can't, and leave
 * nothing behind. No figure of a return changes.
 *
 * Synthetic names and amounts only (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import { getFyo } from 'server/core';
import test from 'tape';
import { pinClock } from 'tests/pinClock';

pinClock('2026-09-15T10:00:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-purchase-answer-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const OWNER_KEY = 'purchase-answer-approver-key-QRSTUVWXYZqrstuvwxyz';
const AGENT = 'purchase-answer-agent-token-QRSTUVWXYZqrstuvwxyz';
const ROUTE = '/api/approvals/purchase-payment-answer';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
  claim: process.env.PACIOLI_SETUP_CLAIM_FILE,
};
const signIn = { approver: '', viewer: '', cashier: '' };
const APPROVER = 'Người Duyệt Thử';
let running: RunningServer | undefined;
let bill = '';
let entry = '';
let seq = 0;

type Answer = { status: number; json: Any };
async function call(
  method: string,
  p: string,
  token: string | null,
  body?: unknown
): Promise<Answer> {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: Any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    // not JSON
  }
  return { status: res.status, json };
}
async function ok(method: string, p: string, token: string, body?: unknown) {
  const r = await call(method, p, token, body);
  if (r.status >= 300)
    throw new Error(`${method} ${p}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
}
const tool = async (name: string, input: Any) =>
  (
    await ok('POST', `/api/agent-tools/${name}`, AGENT, {
      idempotencyKey: `purchase-answer-route-${++seq}`,
      agentId: 'agent',
      reason: 'purchase answer route test',
      ...input,
    })
  ).result as Any;
const owner = { approverId: 'Chủ Hộ', approverKind: 'human', reason: 'thử' };
const answer = (token: string | null, value: string, more: Any = {}) =>
  call('POST', ROUTE, token, {
    about: 'payment',
    answer: value,
    bills: [{ invoice: bill, day: '2026-08-05' }],
    payment: { schemaName: 'JournalEntry', name: entry },
    approverId: 'Chủ Hộ',
    approverKind: 'human',
    ...more,
  });
const setOff = { papers: 'Biên bản bù trừ 01', day: '2026-08-20' };
const read = async () =>
  (
    await ok('POST', '/api/agent-tools/get_vat_return', AGENT, {
      period: '2026-08',
    })
  ).result as Any;
/** The bill's answer and who gave it, as an agent reads it. */
const said = async () => {
  const row = ((await read()).notByBank.answered ?? []).find(
    (r: Any) => r.bill === bill
  );
  return row ? `${row.answer} ${row.by} ${row.kind}` : null;
};
/** The return without the lists: its figures. */
const figures = async () => {
  const { notByBank: _lists, ...rest } = await read();
  return JSON.stringify(rest);
};
let before = '';

test('setup: a company, a bill paid from an account that doesn’t say, the sign-ins', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER_KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: {
      companyName: 'Công ty Thử Đường Dẫn',
      country: 'Vietnam',
      fiscalYearStart: '2026-01-01',
    },
  });
  await ok('POST', '/api/approvals/settings', OWNER_KEY, {
    ...owner,
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  });
  const post = async (schemaName: string, name: string) => {
    const { batch } = await tool('request_batch_approval', {
      documents: [{ schemaName, name }],
    });
    await ok('POST', `/api/approvals/${batch.id}/decide`, OWNER_KEY, {
      ...owner,
      decision: 'approve',
    });
    await tool('submit_batch', { batchId: batch.id });
    return name;
  };
  const accounts = (await getFyo().db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
    filters: { isGroup: false },
  })) as Any[];
  const acc = (number: string) =>
    accounts.find((a) => String(a.accountNumber).startsWith(number))!.name;
  await tool('create_party', { name: 'Nhà cung cấp Thử', role: 'Supplier' });
  await tool('create_item', {
    name: 'Giấy in Thử',
    itemType: 'Service',
    for: 'Purchases',
    incomeAccount: acc('511'),
    expenseAccount: acc('642'),
    tax: null,
  });
  const drafted = await tool('create_draft_purchase_invoice', {
    party: 'Nhà cung cấp Thử',
    date: '2026-08-05',
    dueDate: '2026-09-10',
    items: [
      { item: 'Giấy in Thử', quantity: 1, rate: '5000000', tax: 'VAT-10-IN' },
    ],
  });
  bill = await post('PurchaseInvoice', drafted.name);
  entry = await post(
    'JournalEntry',
    (
      await tool('create_draft_journal_entry', {
        date: '2026-08-20',
        lines: [
          {
            account: acc('331'),
            party: 'Nhà cung cấp Thử',
            debit: '5500000',
            against: { schemaName: 'PurchaseInvoice', name: bill },
          },
          { account: acc('3388'), credit: '5500000' },
        ],
      })
    ).name
  );
  for (const [kind, fullName] of [
    ['approver', APPROVER],
    ['viewer', 'Người Xem Thử'],
  ] as const)
    signIn[kind] = (
      await ok('POST', '/api/approvals/credentials', OWNER_KEY, {
        ...owner,
        kind,
        fullName,
      })
    ).token;
  signIn.cashier = (
    await ok('POST', '/api/till/cashiers', OWNER_KEY, {
      ...owner,
      fullName: 'Thu Ngân Thử',
    })
  ).token;
  const { notByBank } = await read();
  t.deepEqual(
    notByBank.toCheck.map((r: Any) => [r.bill, r.reason]),
    [[bill, 'otherAccount']],
    'the return asks how the bill was paid'
  );
  t.equal(await said(), null, 'nobody has answered');
  before = await figures();
});

test('a viewer, a cashier, the agent key and no key can’t answer', async (t) => {
  for (const [who, token, status] of [
    ['viewer', signIn.viewer, 403],
    ['cashier', signIn.cashier, 403],
    ['agent key', AGENT, 403],
    ['no key', null, 401],
  ] as const) {
    const r = await answer(token, 'cash');
    t.equal(r.status, status, `${who}: ${status} (${JSON.stringify(r.json)})`);
    t.equal(await said(), null, `${who}: nothing was saved`);
  }
  const asTool = await call(
    'POST',
    '/api/agent-tools/answer_purchase_payment',
    AGENT,
    { idempotencyKey: 'x-293', agentId: 'agent', reason: 'thử' }
  );
  t.ok(asTool.status >= 400, 'and there is no such agent tool');
});

test('the owner, a Delegate and a named approver', async (t) => {
  const delegate = { approverId: 'Delegate Thử', approverKind: 'delegate' };
  const own = await answer(OWNER_KEY, 'cash');
  t.deepEqual(
    [own.status, own.json.changed, await said()],
    [200, true, 'cash Chủ Hộ human'],
    `the owner (${JSON.stringify(own.json)})`
  );
  const other = await answer(OWNER_KEY, 'bank', delegate);
  t.deepEqual(
    [other.status, await said()],
    [200, 'bank Delegate Thử delegate'],
    'a Delegate, as a Delegate'
  );
  const no = await answer(OWNER_KEY, 'setOffGoods', { ...delegate, ...setOff });
  t.ok(
    no.status >= 400 && JSON.stringify(no.json).includes('NEEDS_PERSON'),
    'a set-off isn’t a Delegate’s to answer'
  );
  const named = await answer(signIn.approver, 'setOffGoods', {
    ...setOff,
    approverId: undefined,
    approverKind: undefined,
  });
  t.deepEqual(
    [named.status, await said()],
    [200, `setOffGoods ${APPROVER} human`],
    'a named approver, whose name is their sign-in’s'
  );
  const as = await answer(signIn.approver, 'undone');
  t.deepEqual(
    [as.status, await said()],
    [400, `setOffGoods ${APPROVER} human`],
    'not in somebody else’s name'
  );
  t.equal(await figures(), before, 'no figure of the return has changed');
  const back = await answer(signIn.approver, 'undone', {
    approverId: APPROVER,
  });
  t.deepEqual([back.status, await said()], [200, null], 'and taken back');
});

test('teardown', async (t) => {
  if (running) await running.close();
  for (const [k, v] of [
    ['PACIOLI_APPROVER_TOKEN', saved.approver],
    ['PACIOLI_AGENT_TOOL_TOKEN', saved.agent],
    ['PACIOLI_SETUP_CLAIM_FILE', saved.claim],
  ] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(dir, { recursive: true, force: true });
  t.pass('environment restored');
});
