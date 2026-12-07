/**
 * Pacioli (#65 P2, lead r121; plan-65 §2–§3): the till's rules for a
 * cashier's sign-in, through the server.
 *
 * - The till's routes and views take a live cashier of the company
 *   (authorizeTill); everything else still refuses one.
 * - A cashier acts only in a session they opened: another's session, its
 *   view and its receipts are 403 (writes: SESSION_NOT_YOURS; views:
 *   FORBIDDEN; both details.reason TILL_SESSION_NOT_YOURS).
 * - The approver in a cashier's session may close or discard, never price,
 *   sell or take a return: 403 SESSION_CASHIER_ONLY (TILL_SESSION_CASHIER_ONLY).
 * - Who acted is the server's for a cashier: the body's openedBy /
 *   draftedBy / closedBy are ignored; the session records cashierLogin and
 *   closedByLogin, its free text the cashier's fullName, and the call log
 *   till:cashier:<id>. The batch is drafted by cashier:<id> (the session's,
 *   whoever closes it), and the approver can decide it.
 * - The till's session list is a cashier's own only.
 * - A revoked cashier's next request is 401; their open session is the
 *   approver's to close.
 * - Two companies: a cashier works in their own company's till only.
 *
 * A synthetic VND company; all names and figures are made up (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { recordClosingCount } from 'models/inventory/Point of Sale/tillSessionCore';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { hashRequest } from '../../agent-tools/store';
import { companies } from '../companies';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-till-cashiers-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const MAIN_TOKEN = 'main-approver-token-for-till-rules-0123456789';
const MAIN_AGENT = 'main-agent-token-for-till-rules-0123456789ab';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
let running: RunningServer;
let seq = 0;
const key = () => `till-rules-${++seq}-abcdefgh`;

type Answer = { status: number; json: Any };
async function call(
  method: string,
  p: string,
  token?: string | null,
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<Answer> {
  const res = await fetch(`${running.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: Any = {};
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: res.status, json };
}
const code = (r: Answer) => r.json?.error?.code ?? r.json?.code;
const reason = (r: Answer) => r.json?.details?.reason ?? r.json?.error?.details?.reason;
const openedBy = (r: Answer) => r.json?.details?.openedBy ?? r.json?.error?.details?.openedBy;
/** The refusal's words (lead r138: a code never in them). */
const words = (r: Answer) => String(typeof r.json?.error === 'string' ? r.json.error : r.json?.error?.message);
const till = (token: string, parts: string, body: Record<string, unknown>, headers?: Record<string, string>) =>
  call('POST', `/api/till/sessions${parts}`, token, body, headers);
const view = (token: string, p: string) => call('GET', `/api/view/${p}`, token);
const tool = (name: string, input: Record<string, unknown>) =>
  call('POST', `/api/agent-tools/${name}`, MAIN_AGENT, {
    idempotencyKey: key(),
    agentId: 'till-rules-agent',
    reason: 'till rules test',
    ...input,
  });
const approverAct = { approverId: 'owner-1', reason: '#65 P2 test' };
const mainFyo = () => companies().find((c) => c.id === 'main')!.fyo()!;
const callLog = async (tool: string) =>
  (
    (await mainFyo().db.getAllRaw('AgentToolCall', {
      fields: ['agentId'],
      filters: { tool },
    })) as Any[]
  ).map((r) => r.agentId as string);

const lan = { id: '', token: '', name: 'Nguyễn Thị Lan' };
const LAN_SALE_KEY = 'till-rules-lan-sale-1-abcdefgh';
let LAN_OPEN: Record<string, unknown> = {};
const minh = { id: '', token: '', name: 'Trần Văn Minh' };
const n = { lanSession: '', lanSale: '', lanSale2: '', minhSession: '', minhSale: '', ownerSession: '', ownerNext: '', plain: '' };
const sale = (draftedBy: string, idempotencyKey = key()) => ({
  idempotencyKey,
  customer: 'TC Khách',
  draftedBy,
  lines: [{ item: 'TC Dịch Vụ', quantity: 1, rate: '50000' }],
  payments: [{ method: 'Cash', amount: '50000' }],
  expectedGrandTotal: '50000',
});
const open = (tillName: string, openedBy: string) => ({
  idempotencyKey: key(),
  till: tillName,
  openedBy,
  openingCount: [{ denomination: '100000', count: 1 }],
});

test('setup: main (VND), a customer, a service, three tills; two cashiers', async (t) => {
  LAN_OPEN = { ...open('Quầy 1', 'Someone Else'), idempotencyKey: 'till-rules-lan-open-1-abcdefgh' };
  process.env.PACIOLI_APPROVER_TOKEN = MAIN_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = MAIN_AGENT;
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Cửa Hàng Quầy', country: 'Vietnam' },
  });
  const fyo = mainFyo();
  const acc = async (code: string) =>
    ((await fyo.db.getAllRaw('Account', { fields: ['name'], filters: { accountNumber: code } })) as Any[])[0].name;
  await tool('create_party', { name: 'TC Khách', role: 'Customer', defaultAccount: await acc('131') });
  await tool('create_item', {
    name: 'TC Dịch Vụ',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await acc('5111'),
    expenseAccount: await acc('632'),
    tax: null,
  });
  await fyo.doc.getNewDoc('Location', { name: 'TC Kho' }).sync();
  for (const name of ['Quầy 1', 'Quầy 2', 'Quầy 3'])
    await fyo.doc
      .getNewDoc('POSProfile', { name, inventory: 'TC Kho', posUI: 'Classic', itemVisibility: 'Non-Inventory Items' })
      .sync();
  for (const c of [lan, minh]) {
    const made = await call('POST', '/api/till/cashiers', MAIN_TOKEN, { ...approverAct, fullName: c.name });
    c.id = made.json.cashier.id;
    c.token = made.json.token;
  }
  t.ok(lan.id && minh.id, `cashiers ${lan.id}, ${minh.id}`);
});

test('a cashier opens and sells: who acted is the server\'s (cashierLogin, fullName, till:cashier:<id>)', async (t) => {
  const opened = await till(lan.token, '', LAN_OPEN);
  t.equal(opened.status, 200, `opened (${JSON.stringify(opened.json).slice(0, 200)})`);
  n.lanSession = opened.json.session.name;
  const s = await view(lan.token, `till-sessions/${n.lanSession}`);
  t.deepEqual(
    [s.status, s.json.session.cashier, s.json.session.cashierLogin],
    [200, lan.name, lan.id],
    "the session: the cashier's fullName (the body's openedBy ignored), cashierLogin their id"
  );
  const sold = await till(lan.token, `/${n.lanSession}/sales`, sale('Not Lan', LAN_SALE_KEY));
  t.equal(sold.status, 200, `sold (${JSON.stringify(sold.json).slice(0, 200)})`);
  n.lanSale = sold.json.sale.invoice;
  const second = await till(lan.token, `/${n.lanSession}/sales`, sale('Not Lan'));
  n.lanSale2 = second.json.sale.invoice;
  t.deepEqual(
    [(await callLog('till_open')).includes(`till:cashier:${lan.id}`), (await callLog('till_sale')).filter((a) => a === `till:cashier:${lan.id}`).length],
    [true, 2],
    'the call log names the cashier on the open and on each sale'
  );
  const discarded = await till(lan.token, `/${n.lanSession}/sales/${n.lanSale2}/discard`, {
    idempotencyKey: key(),
    discardedBy: 'Not Lan',
    reason: 'wrong item',
  });
  t.deepEqual(
    [discarded.status, discarded.json.sale?.discarded?.by],
    [200, lan.name],
    'Lan discards a sale of her own session; by is her name'
  );
  const receipt = await view(lan.token, `till-receipt/${n.lanSale}`);
  t.equal(receipt.status, 200, 'her own sale\'s receipt');

  // #73 (lead r128, S2-9): takings per method while open; who is signed in.
  const open = (await view(lan.token, `till-sessions/${n.lanSession}`)).json.session;
  t.deepEqual(
    [
      open.takings.map((r: Any) => [r.method, r.type, Number(r.taken), Number(r.refunded), Number(r.net)]),
      Number(open.takingsTotal),
    ],
    [[['Cash', 'Cash', 50000, 0, 50000]], 50000],
    'open: one sale in cash, the discarded one not counted; takingsTotal 50,000'
  );
  const listed = (await view(lan.token, 'till-sessions')).json.sessions.find(
    (r: Any) => r.name === n.lanSession
  );
  t.equal(Number(listed.takingsTotal), 50000, 'the sessions list: the same takings');
  const asLan = (await view(lan.token, 'tills')).json.signedIn;
  const session = (await call('GET', '/api/session', lan.token)).json;
  t.deepEqual(
    [asLan.role, asLan.cashier],
    ['cashier', session.cashier],
    'tills: signed in as the cashier, as /api/session says'
  );
  t.deepEqual(
    (await view(MAIN_TOKEN, 'tills')).json.signedIn,
    { role: 'approver' },
    'tills: the approver signed in'
  );
});

test('another cashier: refused in that session, its view and its receipts; their list is their own', async (t) => {
  const opened = await till(minh.token, '', open('Quầy 2', 'x'));
  n.minhSession = opened.json.session.name;
  const sold = await till(minh.token, `/${n.minhSession}/sales`, sale('x'));
  n.minhSale = sold.json.sale.invoice;
  const writes = [
    await till(minh.token, `/${n.lanSession}/sales`, sale('x')),
    await till(minh.token, `/${n.lanSession}/price`, { customer: 'TC Khách', lines: [{ item: 'TC Dịch Vụ', quantity: 1 }] }),
    await till(minh.token, `/${n.lanSession}/sales/${n.lanSale}/discard`, { idempotencyKey: key(), reason: 'x' }),
    await till(minh.token, `/${n.lanSession}/returns`, { idempotencyKey: key(), returnAgainst: n.lanSale, lines: [] }),
    await till(minh.token, `/${n.lanSession}/close-preview`, { closingCount: [] }),
    await till(minh.token, `/${n.lanSession}/close`, { idempotencyKey: key(), closingCount: [] }),
  ];
  t.deepEqual(
    writes.map((w) => [w.status, code(w), reason(w)]),
    writes.map(() => [403, 'SESSION_NOT_YOURS', 'TILL_SESSION_NOT_YOURS']),
    "Minh's every write in Lan's session: 403 SESSION_NOT_YOURS"
  );
  const one = await view(minh.token, `till-sessions/${n.lanSession}`);
  const rec = await view(minh.token, `till-receipt/${n.lanSale}`);
  t.deepEqual(
    [
      [one.status, code(one), reason(one)],
      [rec.status, code(rec), reason(rec)],
    ],
    [
      [403, 'FORBIDDEN', 'TILL_SESSION_NOT_YOURS'],
      [403, 'FORBIDDEN', 'TILL_SESSION_NOT_YOURS'],
    ],
    "Lan's session view and her sale's receipt: 403, the same reason"
  );
  // lead r138: the words name who opened it, another cashier by full name;
  // the code stays in details.reason, never in the words.
  t.deepEqual(
    [writes[0], one].map((w) => [openedBy(w), words(w).includes(lan.name), /TILL_|SESSION_NOT/.test(words(w))]),
    [
      ['cashier', true, false],
      ['cashier', true, false],
    ],
    "the refusal names Lan, who opened it (openedBy cashier), and carries no code in its words"
  );
  const list = await view(minh.token, 'till-sessions');
  const all = await view(MAIN_TOKEN, 'till-sessions');
  t.deepEqual(
    [
      list.json.sessions.map((s: Any) => s.name),
      [n.lanSession, n.minhSession].every((s) => all.json.sessions.some((x: Any) => x.name === s)),
    ],
    [[n.minhSession], true],
    "till-sessions: Minh's own only; the approver's, all"
  );
  const tills = await view(minh.token, 'tills');
  const items = await view(minh.token, 'till-items');
  t.deepEqual([tills.status, items.status], [200, 200], 'the tills and items views take a cashier');
});

test("idempotency keys are the actor's and the session's (tools-dev's read, lead r121c)", async (t) => {
  const invoices = async () => (await mainFyo().db.getAllRaw('SalesInvoice', { fields: ['name'] })).length;
  const before = await invoices();
  // An open names no session: Minh with Lan's open key and body is told
  // apart only by who he is (not handed Lan's session).
  const openAgain = await till(minh.token, '', LAN_OPEN);
  t.deepEqual(
    [openAgain.status, code(openAgain), openAgain.json.session?.name],
    [409, 'IDEMPOTENCY_CONFLICT', undefined],
    "another cashier reusing Lan's open key: 409, not her session"
  );
  // Minh, in his own session, with Lan's key and Lan's very body.
  const stolen = await till(minh.token, `/${n.minhSession}/sales`, sale('Not Lan', LAN_SALE_KEY));
  t.deepEqual(
    [stolen.status, code(stolen), stolen.json.sale?.invoice, await invoices()],
    [409, 'IDEMPOTENCY_CONFLICT', undefined, before],
    "another cashier reusing a completed key: 409, not Lan's sale replayed, nothing made"
  );
  // A key whose first call failed (the total wasn't as shown): Minh can't rerun it as his.
  const failedKey = 'till-rules-lan-failed-1-abcdefgh';
  const bad = { ...sale('Not Lan', failedKey), expectedGrandTotal: '1' };
  const first = await till(lan.token, `/${n.lanSession}/sales`, bad);
  const rerun = await till(minh.token, `/${n.minhSession}/sales`, bad);
  const [record] = (await mainFyo().db.getAllRaw('AgentToolCall', {
    fields: ['agentId', 'status'],
    filters: { name: failedKey },
  })) as Any[];
  t.deepEqual(
    [first.status, [rerun.status, code(rerun)], await invoices(), [record.agentId, record.status]],
    [409, [409, 'IDEMPOTENCY_CONFLICT'], before, [`till:cashier:${lan.id}`, 'failed']],
    "another cashier reusing a failed key: 409, nothing made, Lan's record as it was"
  );
  // Lan's own key in another session of hers: not that session's sale.
  const other = await till(lan.token, '', open('Quầy 3', 'x'));
  const elsewhere = await till(lan.token, `/${other.json.session.name}/sales`, sale('Not Lan', LAN_SALE_KEY));
  t.deepEqual(
    [other.status, elsewhere.status, code(elsewhere), await invoices()],
    [200, 409, 'IDEMPOTENCY_CONFLICT', before],
    'the same cashier, her key in another session of hers: 409, nothing made'
  );
  await till(lan.token, `/${other.json.session.name}/close`, { idempotencyKey: key(), closingCount: [{ denomination: '100000', count: 1 }] });
  const again = await till(lan.token, `/${n.lanSession}/sales`, sale('Not Lan', LAN_SALE_KEY));
  t.deepEqual(
    [again.status, again.json.replayed, again.json.sale?.invoice],
    [200, true, n.lanSale],
    'Lan retrying her own key: replayed, as before'
  );
});

test('the approver in a cashier\'s session: never prices, sells or takes a return; may discard', async (t) => {
  const refused = [
    await till(MAIN_TOKEN, `/${n.lanSession}/sales`, sale('Owner')),
    await till(MAIN_TOKEN, `/${n.lanSession}/price`, { customer: 'TC Khách', lines: [{ item: 'TC Dịch Vụ', quantity: 1 }] }),
    await till(MAIN_TOKEN, `/${n.lanSession}/returns`, { idempotencyKey: key(), returnAgainst: n.lanSale, lines: [] }),
  ];
  t.deepEqual(
    refused.map((w) => [w.status, code(w), reason(w)]),
    refused.map(() => [403, 'SESSION_CASHIER_ONLY', 'TILL_SESSION_CASHIER_ONLY']),
    "sale, price, return in Lan's session: 403 SESSION_CASHIER_ONLY"
  );
  const one = await view(MAIN_TOKEN, `till-sessions/${n.lanSession}`);
  const rec = await view(MAIN_TOKEN, `till-receipt/${n.lanSale}`);
  t.deepEqual([one.status, rec.status], [200, 200], 'the approver reads every session and receipt');
});

test('Lan closes: closedByLogin, her name; the batch drafted by cashier:<id>, the approver decides it', async (t) => {
  const closed = await till(lan.token, `/${n.lanSession}/close`, {
    idempotencyKey: key(),
    closedBy: 'Not Lan',
    closingCount: [
      { denomination: '100000', count: 1 },
      { denomination: '50000', count: 1 },
    ],
  });
  t.equal(closed.status, 200, `closed (${JSON.stringify(closed.json).slice(0, 300)})`);
  const s = await view(MAIN_TOKEN, `till-sessions/${n.lanSession}`);
  t.deepEqual(
    [s.json.session.closedBy, s.json.session.closedByLogin],
    [lan.name, lan.id],
    'closedBy her name, closedByLogin her id'
  );
  const batch = closed.json.batch.id as string;
  // #80: closing is not posting. Both roles can see why the till waits;
  // only the approver receives the batch link, never its contents here.
  for (const tk of [MAIN_TOKEN, lan.token, minh.token]) {
    const q = (await view(tk, 'tills')).json.tills.find((x: Any) => x.name === 'Quầy 1');
    t.deepEqual(
      [q.openSession, q.waitingSession],
      [null, {
        name: n.lanSession,
        status: 'closingRequested',
        ...(tk === MAIN_TOKEN ? { batch } : {}),
      }],
      '#80: the closing wait is visible, with a batch link only for the approver'
    );
  }
  const cashierDecision = await call('POST', `/api/approvals/${batch}/decide`, minh.token, {
    decision: 'approve', approverId: 'cashier', approverKind: 'human', reason: 'not allowed',
  });
  t.equal(cashierDecision.status, 403, '#80: the waiting summary grants no cashier approval authority');
  const [row] = (await mainFyo().db.getAllRaw('AgentApprovalBatch', {
    fields: ['draftedBy', 'requestReason'],
    filters: { name: batch },
  })) as Any[];
  t.equal(row.draftedBy, `cashier:${lan.id}`, 'the batch: draftedBy cashier:<id>');
  t.equal(
    row.requestReason,
    `Till session ${n.lanSession}, closed by ${lan.name} (${lan.id})`,
    "lead r123b: the reason names her, by name and id (she closed her own session)"
  );
  const decided = await call('POST', `/api/approvals/${batch}/decide`, MAIN_TOKEN, {
    decision: 'approve',
    approverId: 'owner-1',
    approverKind: 'human',
    reason: 'counted',
  });
  t.equal(decided.status, 200, `the approver decides it (not a self-approval) (${JSON.stringify(decided.json).slice(0, 200)})`);
  for (const tk of [MAIN_TOKEN, lan.token, minh.token]) {
    const q = (await view(tk, 'tills')).json.tills.find((x: Any) => x.name === 'Quầy 1');
    t.deepEqual(
      [q.openSession, q.waitingSession],
      [null, { name: n.lanSession, status: 'approved', ...(tk === MAIN_TOKEN ? { batch } : {}) }],
      '#80: approved but not posted still waits; only the approver receives its posting link'
    );
  }
  const notPosted = await till(minh.token, '', open('Quầy 1', 'x'));
  t.deepEqual([notPosted.status, code(notPosted)], [409, 'SESSION_OPEN'], '#80: approval alone still refuses another opening');
  t.ok(words(notPosted).includes(`${n.lanSession} (approved, not posted yet)`) && !words(notPosted).includes('(approved)'), `#73 (lead r88): the session's state in words, never its raw status (${words(notPosted)})`);
  t.ok((await callLog('till_close')).includes(`till:cashier:${lan.id}`), 'the call log names her on the close');
  // Posted (the till's batch posts from the approval route), her sale is a
  // return's source anywhere (Q2): Minh, in his own session, reads it.
  const posted = await call('POST', `/api/approvals/${batch}/post`, MAIN_TOKEN, { postedBy: 'owner-1' });
  t.equal(posted.status, 200, `the batch posts (${JSON.stringify(posted.json).slice(0, 160)})`);
  // #73: posted, the takings keep their shape and agree with the section.
  const after = (await view(MAIN_TOKEN, `till-sessions/${n.lanSession}`)).json.session;
  t.deepEqual(
    [
      after.status,
      after.takings.map((r: Any) => [r.method, Number(r.net)]),
      after.section.byMethod.map((r: Any) => [r.method, Number(r.taken) - Number(r.refunded)]),
    ],
    ['posted', [['Cash', 50000]], [['Cash', 50000]]],
    'posted: takings per method as while open, equal to the batch section'
  );
  // verifier-2 r107: the Cash method has no account of its own; its row
  // reads the session's cash account, as the section's byMethod does.
  const listedAfter = (await view(MAIN_TOKEN, 'till-sessions')).json.sessions.find(
    (r: Any) => r.name === n.lanSession
  );
  t.deepEqual(
    [
      after.takings.map((r: Any) => r.account),
      listedAfter.takings.map((r: Any) => r.account),
      after.section.byMethod.map((r: Any) => r.account),
    ],
    [[after.cashAccount], [after.cashAccount], [after.cashAccount]],
    "the Cash row's account: the session's cash account, in the view and the list, as in the section"
  );

  // #73 (core-dev-2's d800af6c; lead r128/r129): the opening is measured
  // against the till's last close. Lan's was Quầy 1's first session.
  t.deepEqual(
    [after.expectedFrom, after.expectedAtOpen, after.openingDifference, typeof after.ledgerAtOpen],
    [null, null, null, 'string'],
    "a till's first session: nothing to measure against (null, not 0); the ledger balance as information"
  );
  const tills = (await view(MAIN_TOKEN, 'tills')).json.tills as Any[];
  const q1 = tills.find((x) => x.name === 'Quầy 1');
  t.equal(q1.waitingSession, null, '#80: posting clears the wait');
  t.deepEqual(
    [q1.lastClose.session, Number(q1.lastClose.closingTotal), Number(q1.lastClose.cashOut), Number(q1.lastClose.expected)],
    [n.lanSession, 150000, 0, 150000],
    "tills: Quầy 1's last close, Lan's session: 150,000 counted, nothing out, 150,000 left"
  );
  t.equal(
    tills.find((x) => x.name === 'Quầy 2')?.lastClose ?? null,
    null,
    'a till with no closed session: lastClose null'
  );
  const next = await till(MAIN_TOKEN, '', {
    ...open('Quầy 1', 'Owner'),
    openingCount: [
      { denomination: '100000', count: 1 },
      { denomination: '50000', count: 1 },
    ],
  });
  t.equal(next.status, 200, `the next session opens on Quầy 1 (${JSON.stringify(next.json).slice(0, 200)})`);
  const o = next.json.session;
  n.ownerSession = o.name;
  t.deepEqual(
    [o.expectedFrom, Number(o.expectedAtOpen), Number(o.openingDifference), o.lastClose?.session],
    [n.lanSession, 150000, 0, n.lanSession],
    'the open route: measured against Lan\'s close, 150,000: no difference'
  );
  const nv = (await view(MAIN_TOKEN, `till-sessions/${o.name}`)).json.session;
  t.deepEqual(
    [nv.expectedFrom, Number(nv.expectedAtOpen), Number(nv.openingDifference)],
    [n.lanSession, 150000, 0],
    'its session view: the same, through openingOf'
  );
  const source = await view(minh.token, `till-return-source?session=${n.minhSession}&invoice=${n.lanSale}`);
  t.deepEqual(
    [source.status, Boolean(source.json.customer ?? source.json.source?.customer)],
    [200, true],
    "a posted sale of another session: its return source answers a cashier (Q2)"
  );
  const notHers = await view(minh.token, `till-return-source?session=${n.lanSession}&invoice=${n.lanSale}`);
  t.deepEqual([notHers.status, reason(notHers)], [403, 'TILL_SESSION_NOT_YOURS'], "…but only for his own session");
});

test("lead r138: a cashier in a session the owner opened: the words say the owner opened it", async (t) => {
  const asks = [
    await till(lan.token, `/${n.ownerSession}/sales`, sale('x')),
    await view(lan.token, `till-sessions/${n.ownerSession}`),
  ];
  t.deepEqual(
    asks.map((a) => [a.status, reason(a), openedBy(a)]),
    [
      [403, 'TILL_SESSION_NOT_YOURS', 'owner'],
      [403, 'TILL_SESSION_NOT_YOURS', 'owner'],
    ],
    "Lan's sale in the owner's session, and its view: 403, the same reason, openedBy owner"
  );
  t.deepEqual(
    asks.map((a) => [
      /^The owner opened till session /.test(words(a)),
      words(a).includes('Ask the owner to close it before you open yours.'),
      /another cashier|TILL_|SESSION_NOT/.test(words(a)),
    ]),
    [
      [true, true, false],
      [true, true, false],
    ],
    'the words: the owner opened it, ask them to close it; not "another cashier", no code'
  );
});

test('verifier-2 r107: a close that takes cash out; the next opening is measured against what it left', async (t) => {
  const [bank] = (await mainFyo().db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
    limit: 1,
  })) as Any[];
  const closed = await till(MAIN_TOKEN, `/${n.ownerSession}/close`, {
    idempotencyKey: key(),
    closedBy: 'Owner',
    closingCount: [
      { denomination: '100000', count: 1 },
      { denomination: '50000', count: 1 },
    ],
    cashOut: { account: bank.name, amount: '100000' },
  });
  t.equal(closed.status, 200, `the owner's session closes, 100,000 out to the bank (${JSON.stringify(closed.json).slice(0, 200)})`);
  const batch = closed.json.batch.id as string;
  const decided = await call('POST', `/api/approvals/${batch}/decide`, MAIN_TOKEN, {
    decision: 'approve',
    approverId: 'owner-1',
    approverKind: 'human',
    reason: 'counted',
  });
  const posted = await call('POST', `/api/approvals/${batch}/post`, MAIN_TOKEN, { postedBy: 'owner-1' });
  t.deepEqual([decided.status, posted.status], [200, 200], 'approved and posted');
  const q1 = ((await view(MAIN_TOKEN, 'tills')).json.tills as Any[]).find((x) => x.name === 'Quầy 1');
  t.deepEqual(
    [q1.lastClose.session, Number(q1.lastClose.closingTotal), Number(q1.lastClose.cashOut), Number(q1.lastClose.expected)],
    [n.ownerSession, 150000, 100000, 50000],
    "Quầy 1's last close: 150,000 counted, 100,000 out, 50,000 left"
  );
  const next = await till(MAIN_TOKEN, '', {
    ...open('Quầy 1', 'Owner'),
    openingCount: [{ denomination: '50000', count: 1 }],
  });
  const o = next.json.session;
  t.deepEqual(
    [next.status, o.expectedFrom, Number(o.expectedAtOpen), Number(o.openingDifference)],
    [200, n.ownerSession, 50000, 0],
    'the next opening, 50,000 counted: measured against the 50,000 left, not the 150,000 counted'
  );
  n.ownerNext = o.name;
});

test("verifier-2 r109 (lead r141): a Cash method with an account of its own: its rows still read the session's cash account, where the payment posts", async (t) => {
  const fyo = mainFyo();
  const session = (await view(MAIN_TOKEN, `till-sessions/${n.ownerNext}`)).json.session;
  const cashAccount = session.cashAccount as string;
  const [own] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Cash', isGroup: false, name: ['!=', cashAccount] },
    limit: 1,
  })) as Any[];
  t.ok(own?.name, `another Cash account to give the method: ${own?.name}`);
  const method = await fyo.doc.getDoc('PaymentMethod', 'Cash');
  const before = (method.account as string) ?? null;
  await method.setAndSync('account', own.name);
  try {
    const sold = await till(MAIN_TOKEN, `/${n.ownerNext}/sales`, sale('Owner'));
    t.equal(sold.status, 200, `a cash sale in the owner's open session (${JSON.stringify(sold.json).slice(0, 200)})`);
    const pays = (await fyo.db.getAllRaw('Payment', {
      fields: ['paymentAccount', 'paymentMethod'],
      filters: { tillSession: n.ownerNext },
    })) as Any[];
    const view1 = (await view(MAIN_TOKEN, `till-sessions/${n.ownerNext}`)).json.session;
    const listed = (await view(MAIN_TOKEN, 'till-sessions')).json.sessions.find((r: Any) => r.name === n.ownerNext);
    const cashRow = (rows: Any[]) => rows.filter((r) => r.type === 'Cash').map((r) => r.account);
    t.deepEqual(
      [cashRow(view1.takings), cashRow(listed.takings), cashRow(view1.expected)],
      [[cashAccount], [cashAccount], [cashAccount]],
      `the Cash row's account is the session's ${cashAccount}, not the method's ${own.name}: takings in the view and the list, and the open session's expected`
    );
    t.deepEqual(
      pays.map((p) => [p.paymentMethod, p.paymentAccount]),
      [['Cash', cashAccount]],
      `its payment is to ${cashAccount}, as the rows say`
    );
  } finally {
    await (await fyo.doc.getDoc('PaymentMethod', 'Cash')).setAndSync('account', before);
  }
});

test("a cashier reads no draft or other invoice through the till (verifier-2 r93)", async (t) => {
  const plain = await tool('create_draft_sales_invoice', {
    party: 'TC Khách',
    date: '2026-03-01',
    items: [{ item: 'TC Dịch Vụ', quantity: 3, rate: '777000', tax: null }],
  });
  const draft = plain.json.result.name as string;
  const asks = [
    await view(lan.token, `till-return-source?session=${n.lanSession}&invoice=${draft}`),
    await view(lan.token, `till-return-source?session=${n.lanSession}&invoice=${n.minhSale}`),
    await view(lan.token, `till-return-source?session=${n.lanSession}&invoice=SINV-9999`),
  ];
  t.deepEqual(
    asks.map((a) => [a.status, code(a), a.json.customer ?? a.json.lines ?? null]),
    asks.map(() => [404, 'NOT_FOUND', null]),
    'a draft, an unposted till sale, an unknown name: one 404, no customer, no lines'
  );
  t.equal(
    String(asks[0].json.error).replace(draft, '<name>'),
    String(asks[2].json.error).replace('SINV-9999', '<name>'),
    "the draft's refusal reads as an unknown name's (nothing confirmed)"
  );
  const receipt = await view(lan.token, `till-receipt/${draft}`);
  t.deepEqual(
    [receipt.status, reason(receipt)],
    [403, 'TILL_SESSION_NOT_YOURS'],
    "a cashier's receipt of a plain invoice (no till session): 403"
  );
  t.deepEqual(
    [/is not a sale made at the till/.test(words(receipt)), /another cashier|TILL_/.test(words(receipt))],
    [true, false],
    'its words (lead r138): not a till sale, not "another cashier"'
  );
  const owner = await view(MAIN_TOKEN, `till-return-source?session=${n.lanSession}&invoice=${draft}`);
  t.equal(owner.status, 200, "the approver's view, as before");
});

test('a cashier returns till sales only, any session\'s (lead r122b); a non-till invoice is an unknown name', async (t) => {
  // A posted sales invoice made by the agent, not at a till.
  const plain = await tool('create_draft_sales_invoice', {
    party: 'TC Khách',
    date: '2026-03-02',
    items: [{ item: 'TC Dịch Vụ', quantity: 2, rate: '888000', tax: null }],
  });
  n.plain = plain.json.result.name as string;
  const req = await tool('request_approval', { schemaName: 'SalesInvoice', name: n.plain });
  await call('POST', `/api/approvals/${req.json.result.approval.id as string}/decide`, MAIN_TOKEN, {
    decision: 'approve',
    approverId: 'owner-1',
    approverKind: 'human',
    reason: 'checked',
  });
  const sub = await tool('submit_document', { schemaName: 'SalesInvoice', name: n.plain });
  t.equal(sub.status, 200, `the non-till invoice is posted (${JSON.stringify(sub.json).slice(0, 120)})`);

  // Minh's second session (the third till), so his first stays empty for
  // the revoke below.
  const opened = await till(minh.token, '', open('Quầy 3', 'x'));
  t.equal(opened.status, 200, 'Minh opens a second session');
  const mine = opened.json.session.name as string;
  const src = (session: string, invoice: string, token = minh.token) =>
    view(token, `till-return-source?session=${session}&invoice=${invoice}`);
  const unknownView = await src(mine, 'SINV-9999');
  const plainView = await src(mine, n.plain);
  t.deepEqual(
    [plainView.status, code(plainView), plainView.json.customer ?? plainView.json.source ?? null],
    [404, 'NOT_FOUND', null],
    'a posted non-till invoice: 404 for a cashier, nothing shown'
  );
  t.equal(
    String(plainView.json.error).replace(n.plain, '<name>'),
    String(unknownView.json.error).replace('SINV-9999', '<name>'),
    "…in an unknown name's words"
  );
  const ret = (invoice: string) =>
    till(minh.token, `/${mine}/returns`, {
      idempotencyKey: key(),
      draftedBy: 'x',
      returnAgainst: invoice,
      lines: [{ item: 'TC Dịch Vụ', quantity: 1 }],
      refundMethod: 'Cash',
    });
  const unknownWrite = await ret('SINV-9999');
  const plainWrite = await ret(n.plain);
  t.deepEqual(
    [plainWrite.status, code(plainWrite)],
    [unknownWrite.status, code(unknownWrite)],
    `its return at the till: refused as an unknown name (${unknownWrite.status} ${code(unknownWrite)})`
  );
  t.equal(
    JSON.stringify(plainWrite.json).replace(n.plain, '<name>'),
    JSON.stringify(unknownWrite.json).replace('SINV-9999', '<name>'),
    '…in the same words'
  );
  t.equal((await src(mine, n.plain, MAIN_TOKEN)).status, 200, "the approver's view of it, as before");

  const noSession = await src('POS-SESSION-9999', n.lanSale);
  t.deepEqual(
    [noSession.status, code(noSession), noSession.json.customer ?? null],
    [404, 'NOT_FOUND', null],
    'an unknown session named with a posted till sale: 404 (verifier-2 r94 note 1)'
  );

  const back = await ret(n.lanSale);
  t.deepEqual(
    [back.status, Boolean(back.json.sale?.receipt)],
    [200, true],
    `Minh returns Lan's posted till sale in his own session (${JSON.stringify(back.json).slice(0, 160)})`
  );

  const own = await till(minh.token, `/${mine}/sales`, sale('x'));
  const ownBack = await ret(own.json.sale.invoice as string);
  t.deepEqual(
    [ownBack.status, code(ownBack)],
    [409, 'RETURN_SOURCE_NOT_POSTED'],
    "his own session's unposted sale: the till's words (discard it instead), not a 404"
  );

  // The owed pin (verifier-2 r94): a posted till sale marked cancelled.
  await mainFyo().db.update('SalesInvoice', { name: n.lanSale, cancelled: true });
  const cancelledView = await src(mine, n.lanSale);
  const cancelledWrite = await ret(n.lanSale);
  await mainFyo().db.update('SalesInvoice', { name: n.lanSale, cancelled: false });
  t.deepEqual(
    [cancelledView.status, code(cancelledView), cancelledView.json.customer ?? null, cancelledWrite.status, code(cancelledWrite)],
    [404, 'NOT_FOUND', null, unknownWrite.status, code(unknownWrite)],
    'a cancelled till sale: 404, nothing shown; its return refused as an unknown name'
  );
  const closed = await till(minh.token, `/${mine}/close`, { idempotencyKey: key(), closingCount: [{ denomination: '100000', count: 1 }] });
  t.equal(closed.status, 200, 'Minh closes his second session');
  // Its batch posted, his return is a posted till invoice, but a return:
  // no return's source.
  const batch = closed.json.batch.id as string;
  await call('POST', `/api/approvals/${batch}/decide`, MAIN_TOKEN, {
    decision: 'approve',
    approverId: 'owner-1',
    approverKind: 'human',
    reason: 'counted',
  });
  const posted = await call('POST', `/api/approvals/${batch}/post`, MAIN_TOKEN, { postedBy: 'owner-1' });
  t.equal(posted.status, 200, `its batch posts (${JSON.stringify(posted.json).slice(0, 120)})`);
  const ofReturn = await src(mine, back.json.sale.invoice as string);
  t.deepEqual([ofReturn.status, code(ofReturn)], [404, 'NOT_FOUND'], 'a posted till return is no return source: 404');
});

test("the approver closes a cashier's session: the batch's reason says so, and whose sales; draftedBy stays the cashier's (lead r123b)", async (t) => {
  const opened = await till(lan.token, '', open('Quầy 3', 'x'));
  t.equal(opened.status, 200, 'Lan opens on the third till');
  const mine = opened.json.session.name as string;
  const sold = await till(lan.token, `/${mine}/sales`, sale('x'));
  t.equal(sold.status, 200, 'she sells');
  const closed = await till(MAIN_TOKEN, `/${mine}/close`, {
    idempotencyKey: key(),
    closedBy: 'Owner',
    closingCount: [{ denomination: '100000', count: 1 }, { denomination: '50000', count: 1 }],
  });
  t.equal(closed.status, 200, `the approver closes it (${JSON.stringify(closed.json).slice(0, 120)})`);
  const [row] = (await mainFyo().db.getAllRaw('AgentApprovalBatch', {
    fields: ['draftedBy', 'requestReason'],
    filters: { name: String(closed.json.batch?.id) },
  })) as Any[];
  t.deepEqual(
    [row?.requestReason, row?.draftedBy],
    [`Till session ${mine}, closed by Owner, the sales of cashier ${lan.name} (${lan.id})`, `cashier:${lan.id}`],
    "the reason: closed by the approver's text, the cashier's sales by name and id; draftedBy unchanged (#11)"
  );
});

test('a revoked cashier: 401 from the next request; the approver discards in and closes the open session', async (t) => {
  await call('POST', `/api/till/cashiers/${minh.id}/revoke`, MAIN_TOKEN, approverAct);
  const next = await till(minh.token, `/${n.minhSession}/sales`, sale('x'));
  t.deepEqual([next.status, code(next)], [401, 'cashier_token_invalid'], "Minh's next request: 401 (the server, at the token)");
  const discard = await till(MAIN_TOKEN, `/${n.minhSession}/sales/${n.minhSale}/discard`, {
    idempotencyKey: key(),
    discardedBy: 'Owner',
    reason: 'left open',
  });
  t.deepEqual([discard.status, discard.json.sale?.discarded?.by], [200, 'Owner'], "the approver discards in Minh's session, by its own name");
  const closed = await till(MAIN_TOKEN, `/${n.minhSession}/close`, {
    idempotencyKey: key(),
    closedBy: 'Owner',
    closingCount: [{ denomination: '100000', count: 1 }],
  });
  t.equal(closed.status, 200, `the approver closes it (${JSON.stringify(closed.json).slice(0, 200)})`);
  t.equal(
    closed.json.closed?.closedBy,
    'Owner',
    'nothing left to post, so it closes: closed by the approver (not the session\'s cashier, who drafts its batch)'
  );
  const s = await view(MAIN_TOKEN, `till-sessions/${n.minhSession}`);
  t.deepEqual(
    [s.json.session.cashierLogin, s.json.session.closedBy, s.json.session.closedByLogin],
    [minh.id, 'Owner', null],
    "Minh's session, closed by the approver: closedByLogin empty, closedBy the approver's text"
  );
});

test('owner-run, as before; the agent token and other routes still refused', async (t) => {
  const opened = await till(MAIN_TOKEN, '', open('Quầy 2', 'Owner Desk'));
  t.equal(opened.status, 200, 'the approver opens its own session');
  n.ownerSession = opened.json.session.name;
  const sold = await till(MAIN_TOKEN, `/${n.ownerSession}/sales`, sale('Owner Desk'));
  const s = await view(MAIN_TOKEN, `till-sessions/${n.ownerSession}`);
  t.deepEqual(
    [sold.status, s.json.session.cashier, s.json.session.cashierLogin, (await callLog('till_sale')).includes('till:Owner Desk')],
    [200, 'Owner Desk', null, true],
    "owner-run: the body's free text, no cashierLogin, the call log till:<text>"
  );
  // The approver's own retry replays as before, and so does a record
  // stored before the scope (hashed without #who / #session).
  const ownerKey = 'till-rules-owner-sale-1-abcdefgh';
  const ownerBody = sale('Owner Desk', ownerKey);
  const made = await till(MAIN_TOKEN, `/${n.ownerSession}/sales`, ownerBody);
  const retry = await till(MAIN_TOKEN, `/${n.ownerSession}/sales`, ownerBody);
  const { idempotencyKey: _k, ...rest } = ownerBody;
  void _k;
  await mainFyo().db.update('AgentToolCall', {
    name: ownerKey,
    requestHash: hashRequest('till_sale', { idempotencyKey: ownerKey, ...rest }),
  });
  const legacy = await till(MAIN_TOKEN, `/${n.ownerSession}/sales`, ownerBody);
  t.deepEqual(
    [
      [retry.status, retry.json.replayed, retry.json.sale?.invoice === made.json.sale?.invoice],
      [legacy.status, legacy.json.replayed, legacy.json.sale?.invoice === made.json.sale?.invoice],
    ],
    [
      [200, true, true],
      [200, true, true],
    ],
    "the approver's retry replays; a record hashed the old way still replays for the approver"
  );
  const plainBack = await till(MAIN_TOKEN, `/${n.ownerSession}/returns`, {
    idempotencyKey: key(),
    draftedBy: 'Owner Desk',
    returnAgainst: n.plain,
    lines: [{ item: 'TC Dịch Vụ', quantity: 1 }],
    refundMethod: 'Cash',
  });
  t.equal(plainBack.status, 200, `the approver still returns a non-till invoice at its own till (${JSON.stringify(plainBack.json).slice(0, 160)})`);
  const lanIn = await till(lan.token, `/${n.ownerSession}/sales`, sale('x'));
  t.deepEqual([lanIn.status, code(lanIn)], [403, 'SESSION_NOT_YOURS'], "a cashier in the owner's session: not hers");
  const agent = await till(MAIN_AGENT, '', open('Quầy 1', 'agent'));
  const agentView = await view(MAIN_AGENT, 'till-sessions');
  t.deepEqual(
    [
      [agent.status, code(agent)],
      [agentView.status, code(agentView)],
    ],
    [
      [403, 'FORBIDDEN'],
      [403, 'FORBIDDEN'],
    ],
    'the agent token: refused at the till and its views, as before'
  );
  const approvals = await call('GET', '/api/approvals', lan.token);
  const tb = await view(lan.token, 'trial-balance?from=2026-01-01&to=2026-12-31');
  const cashiers = await call('GET', '/api/till/cashiers', lan.token);
  t.deepEqual(
    [approvals, tb, cashiers].map((r) => [r.status, code(r)]),
    [
      [403, 'CASHIER_NOT_ALLOWED'],
      [403, 'CASHIER_NOT_ALLOWED'],
      [403, 'CASHIER_NOT_ALLOWED'],
    ],
    'a cashier on approvals, a non-till view and the cashiers list: CASHIER_NOT_ALLOWED'
  );
});

test('a rate left out is the item\'s, as till-items shows it (lead r122c): price and sale, a quantity of 1', async (t) => {
  await tool('update_item', { name: 'TC Dịch Vụ', rate: '100000' });
  const items = await view(MAIN_TOKEN, 'till-items?search=TC');
  const shown = (items.json.items as Any[]).find((i) => i.item === 'TC Dịch Vụ')?.rate;
  t.equal(shown, '100000.00', "till-items: the item's rate");
  const line = { item: 'TC Dịch Vụ', quantity: 1 };
  const priced = await till(MAIN_TOKEN, `/${n.ownerSession}/price`, { customer: 'TC Khách', lines: [line] });
  t.deepEqual(
    [priced.status, priced.json.priced?.lines?.[0]?.rate, priced.json.priced?.grandTotal],
    [200, shown, '100000.00'],
    `price, rate left out, quantity 1: till-items' rate (${JSON.stringify(priced.json).slice(0, 160)})`
  );
  const sold = await till(MAIN_TOKEN, `/${n.ownerSession}/sales`, {
    idempotencyKey: key(),
    customer: 'TC Khách',
    draftedBy: 'Owner Desk',
    lines: [line],
    payments: [{ method: 'Cash', amount: '100000' }],
    expectedGrandTotal: '100000',
  });
  const [row] = (await mainFyo().db.getAllRaw('SalesInvoiceItem', {
    fields: ['rate'],
    filters: { parent: String(sold.json.sale?.invoice) },
  })) as Any[];
  t.deepEqual(
    [sold.status, Number(row?.rate)],
    [200, 100000],
    `the sale, rate left out: sold at it (${JSON.stringify(sold.json).slice(0, 160)})`
  );
  const two = await till(MAIN_TOKEN, `/${n.ownerSession}/price`, {
    customer: 'TC Khách',
    lines: [line, { item: 'TC Dịch Vụ', quantity: 2, rate: '90000' }],
  });
  t.deepEqual(
    two.json.priced?.lines?.map((l: Any) => l.rate),
    ['100000.00', '90000.00'],
    'a rate given is kept; the line without one takes the item\'s'
  );
});

test('#80: before requesting and after rejection, only the approver reads the closing batch', async (t) => {
  const fyo = mainFyo();
  const tillName = 'Quầy chờ';
  await fyo.doc.getNewDoc('POSProfile', {
    name: tillName, inventory: 'TC Kho', posUI: 'Classic', itemVisibility: 'Non-Inventory Items',
  }).sync();
  const opened = await till(lan.token, '', open(tillName, 'x'));
  t.equal(opened.status, 200, 'the synthetic till opens');
  const session = opened.json.session.name as string;
  const unknown = await till(lan.token, `/${session}/price`, {
    customer: 'No such customer', lines: [{ item: 'TC Dịch Vụ', quantity: 1 }],
  });
  t.deepEqual(
    [unknown.status, code(unknown), reason(unknown)],
    [400, 'CUSTOMER_UNKNOWN', 'CUSTOMER_UNKNOWN'],
    '#80 (lead r160): an unknown customer is refused by its own code, not the core\'s words'
  );
  const bothName = 'Sample both party';
  await fyo.doc.getNewDoc('Party', { name: bothName, role: 'Both' }).sync();
  const [both] = (await fyo.db.getAllRaw('Party', {
    fields: ['name', 'role', 'defaultAccount'], filters: { name: bothName },
  })) as Any[];
  t.deepEqual(
    [both.name, both.role, !!both.defaultAccount],
    [bothName, 'Both', false],
    '#80: the customer exists, with no receivable account'
  );
  const missingAccount = await till(lan.token, `/${session}/price`, {
    customer: bothName, lines: [{ item: 'TC Dịch Vụ', quantity: 1 }],
  });
  t.deepEqual(
    [missingAccount.status, code(missingAccount), reason(missingAccount)],
    [409, 'CUSTOMER_NO_RECEIVABLE', 'CUSTOMER_NO_RECEIVABLE'],
    '#80 (lead r160): an existing customer without an account: another code, told apart from an unknown one'
  );
  const sold = await till(lan.token, `/${session}/sales`, sale('x'));
  t.equal(sold.status, 200, 'a sale makes a nonempty closing');
  const closingCount = [
    { denomination: '100000', count: 1 },
    { denomination: '50000', count: 1 },
  ];
  // Pin the core's counted-but-not-yet-requested state through the HTTP view.
  await recordClosingCount(fyo, { session, closingCount, by: lan.name });
  const waiting = async (token: string) =>
    (await view(token, 'tills')).json.tills.find((q: Any) => q.name === tillName).waitingSession;
  t.deepEqual(
    await waiting(MAIN_TOKEN),
    { name: session, status: 'closingRequested', batch: null },
    'before the request, the approver gets an explicit null batch'
  );
  const requested = await till(MAIN_TOKEN, `/${session}/close`, {
    idempotencyKey: key(), closingCount, closedBy: 'Owner',
  });
  t.equal(requested.status, 200, 'the approver requests the counted closing');
  const batch = requested.json.batch.id as string;
  const rejected = await call('POST', `/api/approvals/${batch}/decide`, MAIN_TOKEN, {
    decision: 'reject', approverId: 'owner-1', approverKind: 'human', reason: 'check the count',
  });
  t.equal(rejected.status, 200, 'the closing is rejected');
  t.deepEqual(
    await waiting(lan.token),
    { name: session, status: 'rejected' },
    'after rejection, the cashier gets the name and status with no batch key'
  );
  t.deepEqual(
    await waiting(MAIN_TOKEN),
    { name: session, status: 'rejected', batch },
    'after rejection, the approver gets the rejected batch id'
  );
});

test('lead r160: the customer refusals by code, worded for who asks (a cashier, the owner), the till default named', async (t) => {
  const fyo = mainFyo();
  const bothName = 'Sample both party'; // the #80 test's: a party with no receivable account
  const tills = { cashier: 'Quầy khách 1', owner: 'Quầy khách 2' };
  for (const name of Object.values(tills))
    await fyo.doc.getNewDoc('POSProfile', {
      name, inventory: 'TC Kho', posUI: 'Classic', itemVisibility: 'Non-Inventory Items', posCustomer: bothName,
    }).sync();
  const cashierOpen = await till(lan.token, '', open(tills.cashier, 'x'));
  const ownerOpen = await till(MAIN_TOKEN, '', open(tills.owner, 'Owner'));
  t.deepEqual([cashierOpen.status, ownerOpen.status], [200, 200], 'a cashier\'s session and an owner-run one, each till defaulting to a customer with no account');
  const as = {
    cashier: { token: lan.token, session: cashierOpen.json.session.name as string },
    owner: { token: MAIN_TOKEN, session: ownerOpen.json.session.name as string },
  };
  const price = (who: keyof typeof as, customer: string) =>
    till(as[who].token, `/${as[who].session}/price`, { customer, lines: [{ item: 'TC Dịch Vụ', quantity: 1 }] });
  const shape = (r: Answer) => {
    const d = r.json?.details ?? r.json?.error?.details ?? {};
    return [r.status, code(r), d.reason, d.field, d.customer, d.tillDefault];
  };
  for (const who of ['cashier', 'owner'] as const) {
    const none = await price(who, '  ');
    const unknown = await price(who, 'No such customer');
    const noAccount = await price(who, bothName);
    const fine = await price(who, 'TC Khách');
    t.deepEqual(
      [shape(none), shape(unknown), shape(noAccount), fine.status],
      [
        [400, 'CUSTOMER_REQUIRED', 'CUSTOMER_REQUIRED', 'customer', '', false],
        [400, 'CUSTOMER_UNKNOWN', 'CUSTOMER_UNKNOWN', 'customer', 'No such customer', false],
        [409, 'CUSTOMER_NO_RECEIVABLE', 'CUSTOMER_NO_RECEIVABLE', 'customer', bothName, true],
        200,
      ],
      `${who}: no customer, an unknown one, one without a receivable account (the till's default): three codes; a good one prices`
    );
    const said = [unknown, noAccount].map(words);
    t.equal(words(none), 'Choose a customer.', `${who}: no customer, at a till with a default: just "Choose a customer."`);
    t.deepEqual(
      said.map((w) => [/ask the owner/.test(w), /set_till_settings|update_party_account|create_party/.test(w), /Value missing/.test(w)]),
      who === 'cashier'
        ? [[true, false, false], [true, false, false]]
        : [[false, true, false], [false, true, false]],
      `${who}: ${who === 'cashier' ? 'asked to ask the owner, no tool names' : 'told what sets it (the agent\'s tools), never to ask the owner'}; never the core's message`
    );
    t.ok(
      /default customer/.test(said[1]) && !/default customer/.test(said[0]),
      `${who}: the till's default is named only when it is the customer refused (${said[1]})`
    );
  }
  // A till with no default customer: the empty case says so, by who asks.
  const bare = { cashier: 'Quầy khách 3', owner: 'Quầy khách 4' };
  for (const name of Object.values(bare))
    await fyo.doc.getNewDoc('POSProfile', { name, inventory: 'TC Kho', posUI: 'Classic', itemVisibility: 'Non-Inventory Items' }).sync();
  const bareCashier = await till(lan.token, '', open(bare.cashier, 'x'));
  const bareOwner = await till(MAIN_TOKEN, '', open(bare.owner, 'Owner'));
  const noneAt = async (token: string, session: string) =>
    till(token, `/${session}/price`, { lines: [{ item: 'TC Dịch Vụ', quantity: 1 }] });
  const [cNone, oNone] = [
    await noneAt(lan.token, bareCashier.json.session?.name),
    await noneAt(MAIN_TOKEN, bareOwner.json.session?.name),
  ];
  t.deepEqual(
    [cNone, oNone].map((r) => [shape(r)[0], shape(r)[1], /ask the owner/.test(words(r)), /set_till_settings/.test(words(r))]),
    [
      [400, 'CUSTOMER_REQUIRED', true, false],
      [400, 'CUSTOMER_REQUIRED', false, true],
    ],
    'no customer at a till with no default: the cashier is told to ask the owner; the owner, what sets one (set_till_settings)'
  );
  const before = ((await fyo.db.getAllRaw('SalesInvoice', { fields: ['name'], filters: { tillSession: as.cashier.session } })) as Any[]).length;
  const sold = await till(lan.token, `/${as.cashier.session}/sales`, { ...sale('x'), customer: bothName });
  const after = ((await fyo.db.getAllRaw('SalesInvoice', { fields: ['name'], filters: { tillSession: as.cashier.session } })) as Any[]).length;
  t.deepEqual(
    [shape(sold), after - before],
    [[409, 'CUSTOMER_NO_RECEIVABLE', 'CUSTOMER_NO_RECEIVABLE', 'customer', bothName, true], 0],
    'a sale is refused the same way, and drafts nothing'
  );
});

test("#73 (lead r155): the batch the approver decides shows the opening as measured; null for a till's first session", async (t) => {
  const fyo = mainFyo();
  const tillName = 'Quầy đếm';
  await fyo.doc.getNewDoc('POSProfile', {
    name: tillName, inventory: 'TC Kho', posUI: 'Classic', itemVisibility: 'Non-Inventory Items',
  }).sync();
  const count = (hundreds: number, fifties: number) => [
    ...(hundreds ? [{ denomination: '100000', count: hundreds }] : []),
    ...(fifties ? [{ denomination: '50000', count: fifties }] : []),
  ];
  const tillOf = (b: Answer) => b.json?.batch?.summary?.till ?? null;
  const opening = (b: Answer) => {
    const s = tillOf(b);
    return s && [s.expectedFrom, s.expectedAtOpen === null ? null : Number(s.expectedAtOpen), s.openingDifference === null ? null : Number(s.openingDifference)];
  };

  // Lan's session: the till's first. 100,000 in, a 50,000 cash sale, 150,000 counted.
  const first = await till(lan.token, '', open(tillName, 'x'));
  const a = first.json.session?.name as string;
  const soldA = await till(lan.token, `/${a}/sales`, sale('x'));
  const closedA = await till(lan.token, `/${a}/close`, { idempotencyKey: key(), closedBy: 'x', closingCount: count(1, 1) });
  const batchA = closedA.json.batch?.id as string;
  t.deepEqual(
    [first.status, soldA.status, closedA.status, typeof batchA],
    [200, 200, 200, 'string'],
    `the first session opens, sells and closes into a batch (${JSON.stringify(closedA.json).slice(0, 160)})`
  );
  const viewA = await call('GET', `/api/approvals/${batchA}`, MAIN_TOKEN);
  t.deepEqual(
    [viewA.status, tillOf(viewA)?.session, opening(viewA)],
    [200, a, [null, null, null]],
    "the first session's batch: nothing to measure against, all null (not 0)"
  );
  const decided = await call('POST', `/api/approvals/${batchA}/decide`, MAIN_TOKEN, {
    decision: 'approve', approverId: 'owner-1', approverKind: 'human', reason: 'counted',
  });
  const posted = await call('POST', `/api/approvals/${batchA}/post`, MAIN_TOKEN, { postedBy: 'owner-1' });
  t.deepEqual([decided.status, posted.status], [200, 200], 'approved and posted: 150,000 left in the till');

  // Her next session opens 50,000 over what her close left (Minh's
  // sign-in was revoked above).
  const second = await till(lan.token, '', { ...open(tillName, 'x'), openingCount: count(2, 0) });
  const b = second.json.session?.name as string;
  t.deepEqual(
    [second.status, second.json.session?.expectedFrom, Number(second.json.session?.openingDifference)],
    [200, a, 50000],
    `the next session opens 200,000 against the 150,000 left: 50,000 over (${JSON.stringify(second.json).slice(0, 160)})`
  );
  const soldB = await till(lan.token, `/${b}/sales`, sale('x'));
  const closedB = await till(lan.token, `/${b}/close`, { idempotencyKey: key(), closedBy: 'x', closingCount: count(2, 1) });
  const batchB = closedB.json.batch?.id as string;
  t.deepEqual([soldB.status, closedB.status, typeof batchB], [200, 200, 'string'], 'it sells and closes into a batch');
  const viewB = await call('GET', `/api/approvals/${batchB}`, MAIN_TOKEN);
  t.deepEqual(
    [viewB.status, tillOf(viewB)?.session, opening(viewB)],
    [200, b, [a, 150000, 50000]],
    "its batch: measured against her first close, 150,000 expected, 50,000 over, as the approver decides it"
  );
  const sessionView = (await view(MAIN_TOKEN, `till-sessions/${b}`)).json.session;
  t.deepEqual(
    [sessionView.expectedFrom, sessionView.expectedAtOpen, sessionView.openingDifference],
    [tillOf(viewB).expectedFrom, tillOf(viewB).expectedAtOpen, tillOf(viewB).openingDifference],
    'the same strings as the session view gives'
  );
  const listed = (await call('GET', '/api/approvals?kind=batch&status=pending', MAIN_TOKEN)).json.batches?.find(
    (x: Any) => x.id === batchB
  );
  t.deepEqual(
    listed && [listed.summary.till.expectedFrom, Number(listed.summary.till.openingDifference)],
    [a, 50000],
    'the batch list gives it too'
  );
  const asCashier = await call('GET', `/api/approvals/${batchB}`, lan.token);
  t.deepEqual(
    [asCashier.status, JSON.stringify(asCashier.json).includes('openingDifference')],
    [403, false],
    'the batch view stays the approver\'s: a cashier is refused, with no section'
  );
});

test("two companies: a cashier works in their own company's till only", async (t) => {
  const made = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: 'acme-vn',
    companyName: 'Công ty Quầy Hai',
    country: 'Vietnam',
  });
  const acmeToken = made.json.approverToken as string;
  const c = await call('POST', '/api/till/cashiers', acmeToken, { ...approverAct, fullName: 'Phạm Thu Hà' });
  const ha = c.json.token as string;
  const named = await till(ha, `/${n.ownerSession}/sales`, sale('x'), { 'x-pacioli-company': 'main' });
  const routed = await till(ha, `/${n.lanSession}/close-preview`, { closingCount: [] });
  const list = await view(ha, 'till-sessions');
  const unknown = await till(`pacioli-cashier-${'0'.repeat(64)}`, '', open('Quầy 1', 'x'));
  t.deepEqual(
    [
      [named.status, code(named)],
      [routed.status, code(routed)],
      [list.status, list.json.sessions.length],
      [unknown.status, code(unknown)],
    ],
    [
      [403, 'company_mismatch'],
      [404, 'SESSION_NOT_FOUND'],
      [200, 0],
      [401, 'cashier_token_invalid'],
    ],
    "acme's cashier: naming main is 403; main's session name is not found in acme (her token routes to acme); her list is acme's (none); an unknown cashier token is 401"
  );
});

test('till rules: close', async (t) => {
  await running.close();
  fs.rmSync(dir, { recursive: true, force: true });
  if (saved.approver === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = saved.approver;
  if (saved.agent === undefined) delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  else process.env.PACIOLI_AGENT_TOOL_TOKEN = saved.agent;
  t.pass('closed');
});
