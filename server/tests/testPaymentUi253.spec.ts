/**
 * Issue 253, step 3: POST /api/ui/drafts/payment. A person drafts the money
 * received or paid on one posted invoice, through create_draft_payment; what
 * the form can't show is refused by the server, by what the invoice is.
 * Synthetic companies and figures (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { setPeriodLock } from 'models/closing/periodLock';
import { RunningServer, startServer } from 'server/app';
import { getFyo } from 'server/core';
import test from 'tape';
import { exemptBooksRule } from 'tests/booksSound';
import { invoiceOf, unpack } from 'tests/fixtures/open-amounts/use';

const APPROVER_TOKEN = 'pay-253-approver-token-0123456789ab';
const AGENT_TOKEN = 'pay-253-agent-token-0123456789abcdef';
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-253-'));
let server: RunningServer | undefined;
let seq = 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function http(route: string, token: string, body: Any) {
  const res = await fetch(`${server!.url}${route}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Any };
}

async function ok(tool: string, input: Any) {
  const res = await http(`/api/agent-tools/${tool}`, AGENT_TOKEN, {
    idempotencyKey: `pay-253-${++seq}`,
    agentId: 'books-agent',
    reason: 'issue 253 test',
    ...input,
  });
  if (!res.body.success)
    throw new Error(`${tool}: ${JSON.stringify(res.body).slice(0, 500)}`);
  return res.body.result as Any;
}

/** Through the gate: a request, the person's yes, and the act. */
async function post(schemaName: string, name: string, cancel = false) {
  const { approval } = await ok('request_approval', {
    ...{ schemaName, name, ...(cancel ? { action: 'cancel' } : {}) },
  });
  const res = await http(
    `/api/approvals/${String(approval.id)}/decide`,
    APPROVER_TOKEN,
    {
      ...{ decision: 'approve', approverId: 'human-1', approverKind: 'human' },
      reason: 'Checked',
    }
  );
  if (!res.body.success) throw new Error(JSON.stringify(res.body));
  await ok(cancel ? 'cancel_document' : 'submit_document', {
    ...{ schemaName, name },
  });
}

/** The first leaf account of a type. */
async function leaf(filters: Any): Promise<string> {
  const [row] = (await getFyo()!.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, ...filters },
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  return String(row.name);
}

async function company(country: string) {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  server = await startServer({
    port: 0,
    dbPath: path.join(tmpDir, `${country}.books.db`),
    newCompany: { companyName: `Sample ${country}`, country } as Any,
  });
  await ok('create_item', {
    ...{ name: 'Service', for: 'Both', itemType: 'Service', tax: null },
    incomeAccount: await leaf({ rootType: 'Income' }),
    expenseAccount: await leaf({ rootType: 'Expense' }),
  });
}

async function invoice(
  side: 'sales' | 'purchase',
  party: string,
  rate: string,
  posted = true,
  more: Any = {}
) {
  const { name } = await ok(`create_draft_${side}_invoice`, {
    ...{ party, date: '2026-06-10', ...more },
    items: [{ item: 'Service', quantity: 1, rate, tax: null }],
  });
  if (posted) await post(TYPE[side], name);
  return String(name);
}
const TYPE = { sales: 'SalesInvoice', purchase: 'PurchaseInvoice' };

let cash = '';
/** What is open in the file, as the page would have shown it. */
const openOf = async (b: Any) => {
  const [row] = (await getFyo()!.db.getAllRaw(b.invoiceType ?? 'SalesInvoice', {
    fields: ['outstandingAmount'],
    filters: { name: b.invoice },
  })) as Any[];
  return row ? String(row.outstandingAmount) : '0';
};
const pay = async (body: Any, token = APPROVER_TOKEN) =>
  http('/api/ui/drafts/payment', token, {
    open: await openOf(body),
    ...{ idempotencyKey: `ui-pay-253-${++seq}`, draftedBy: 'Lan Nguyen' },
    ...{ invoiceType: 'SalesInvoice', date: '2026-06-20', cashAccount: cash },
    ...{ paymentMethod: 'Cash', ...body },
  });
const documentOf = async (schemaName: string, name: string) => {
  const res = await fetch(
    `${server!.url}/api/view/document/${schemaName}/${name}`,
    { headers: { authorization: `Bearer ${APPROVER_TOKEN}` } }
  );
  return ((await res.json()) as Any).document;
};
/** What the invoice's page is told: null where the route refuses. */
const payHere = async (schemaName: string, name: string) => {
  const document = await documentOf(schemaName, name);
  if (!('payHere' in document)) throw new Error('no payHere');
  return document.payHere;
};
const payments = async () =>
  ((await getFyo()!.db.getAllRaw('Payment')) as Any[]).length;

test('a company in dollars: cents, a write-off, the same Save twice', async (t) => {
  await company('United States');
  cash = await leaf({ accountType: 'Cash' });
  await ok('create_party', { name: 'An', role: 'Customer' });
  const name = await invoice('sales', 'An', '1000');
  const body = {
    ...{ invoice: name, amount: '1000.00', writeoff: '28.65' },
    open: '1000.00',
    idempotencyKey: 'ui-pay-253-the-same',
  };
  const here = await payHere('SalesInvoice', name);
  t.equal(here.open, '1000.00');
  t.ok(here.accounts.includes(cash), 'the cash account is offered');
  const first = await pay(body);
  t.equal(first.status, 200, JSON.stringify(first.body).slice(0, 400));
  const doc = (await getFyo()!.doc.getDoc(
    'Payment',
    first.body.draft.payment.name
  )) as Any;
  t.notOk(doc.submitted, 'a draft only');
  t.deepEqual(
    [doc.amount.float, doc.writeoff.float, doc.amountPaid.float],
    [1000, 28.65, 971.35],
    'settled, let go, received'
  );
  const again = await pay(body);
  t.ok(again.body.replayed, 'the same Save');
  t.equal(again.body.draft.payment.name, first.body.draft.payment.name);
  t.equal(await payments(), 1, 'one draft');

  const refused = async (more: Any, status: number, says: RegExp) => {
    const res = await pay({ invoice: name, amount: '1000.00', ...more });
    t.equal(res.status, status, JSON.stringify(res.body).slice(0, 300));
    t.ok(says.test(JSON.stringify(res.body)), String(says));
  };
  await refused({ amount: '1000.01' }, 400, /exceeds the outstanding/);
  await refused({ writeoff: '1000.00' }, 400, /WRITE_OFF_WHOLE/);
  await refused({ exchangeRate: '1.1' }, 400, /not on this form/);
  await refused({ agentId: 'x' }, 400, /set by the server/);
  // What the form said was open: compared, and never the tool's field.
  await refused({ open: '900.00' }, 400, /OPEN_AMOUNT_CHANGED/);
  await refused({ open: '1000.00 USD' }, 400, /OPEN_AMOUNT_CHANGED/);
  await refused({ open: undefined }, 400, /open: is required/);
  await refused({ invoice: 'SINV-none' }, 400, /does not exist/);
  t.equal((await pay({ invoice: name }, AGENT_TOKEN)).status, 403, 'an agent');
  t.equal((await pay({ invoice: name }, 'nobody')).status, 401);
  t.equal(await payments(), 1, 'nothing more was saved');

  // A copy that is only read refuses the draft, so its page offers none.
  const mark = await http('/api/company-copy/mark', APPROVER_TOKEN, {
    ...{ name: 'To look at', documents: 'read', reason: 'x' },
    ...{ approverId: 'human-1', approverKind: 'human' },
  });
  t.equal(mark.status, 200, JSON.stringify(mark.body).slice(0, 300));
  t.equal(await payHere('SalesInvoice', name), null, 'a copy, read only');
  const inCopy = await pay({ invoice: name, amount: '1000.00' });
  t.equal(inCopy.body.code, 'COMPANY_COPY_READ_ONLY');
  await server!.close();
});

test('a Vietnamese company: refused by what the invoice is', async (t) => {
  await company('Vietnam');
  cash = await leaf({ accountType: 'Cash' });
  for (const [name, role] of [
    ['Bình', 'Customer'],
    ['Cung', 'Supplier'],
    ['Far Co', 'Supplier'],
  ])
    await ok('create_party', { name, role });
  await ok('create_party', {
    name: 'Abroad',
    role: 'Customer',
    currency: 'USD',
  });
  await ok('set_party_foreign_contractor', {
    ...{ party: 'Far Co', foreignContractor: true },
  });
  const refused = async (more: Any, says: RegExp) => {
    const before = await payments();
    const type = more.invoiceType ?? 'SalesInvoice';
    t.equal(await payHere(type, more.invoice), null, 'not offered either');
    const res = await pay({ amount: '100000', ...more });
    t.equal(res.status, 400, JSON.stringify(res.body).slice(0, 300));
    t.ok(says.test(String(res.body.error)), String(says));
    t.equal(await payments(), before, 'nothing saved');
  };
  const draft = await invoice('sales', 'Bình', '100000', false);
  await refused({ invoice: draft }, /is a draft: post it first/);
  await post('SalesInvoice', draft);
  const paid = await pay({ invoice: draft, amount: '100000' });
  t.equal(paid.status, 200, JSON.stringify(paid.body).slice(0, 300));
  await post('Payment', paid.body.draft.payment.name);
  await refused({ invoice: draft }, /has nothing open/);

  const gone = await invoice('sales', 'Bình', '100000');
  await post('SalesInvoice', gone, true);
  await refused({ invoice: gone }, /is cancelled/);

  const abroad = await invoice('sales', 'Abroad', '100', true, {
    exchangeRate: '25500',
    receivableAccount: await leaf({ name: ['like', '131%'] }),
  });
  await refused({ invoice: abroad, amount: '100' }, /is in USD/);

  const back = await invoice('sales', 'Bình', '100000');
  const { name: note } = await ok('create_draft_credit_note', {
    ...{ invoiceType: 'SalesInvoice', invoice: back, date: '2026-06-12' },
    ...{ returnReason: 'x', lines: [{ item: 'Service', quantity: 1 }] },
  });
  await post('SalesInvoice', note);
  await refused({ invoice: note }, /credit or debit note/);

  const bills = { invoiceType: 'PurchaseInvoice' };
  const far = await invoice('purchase', 'Far Co', '100000');
  await refused({ ...bills, invoice: far }, /foreign contractor/);
  const ours = await invoice('purchase', 'Cung', '100000');
  const out = await pay({ ...bills, invoice: ours });
  t.equal(out.status, 400, 'no amount');
  const letGo = { ...bills, invoice: ours, amount: '100000', writeoff: '1000' };
  t.ok(/writeoff: not on this form/.test((await pay(letGo)).body.error));
  const money = await pay({
    ...{ ...bills, invoice: ours, amount: '100000' },
  });
  t.equal(money.status, 200, JSON.stringify(money.body).slice(0, 300));
  t.equal(money.body.draft.payment.paymentType, 'Pay');

  // Paid in cash from 5 million đồng on: said on the draft's page.
  t.notOk(
    (await documentOf('Payment', money.body.draft.payment.name)).cashCost
  );
  const big = await invoice('purchase', 'Cung', '6000000');
  const inCash = await pay({ ...bills, invoice: big, amount: '6000000' });
  const page = await documentOf('Payment', inCash.body.draft.payment.name);
  t.ok(page.cashCost, 'what cash may cost');

  // A closed month: as for the agent, a draft is kept, and can't be asked for.
  const last = await invoice('sales', 'Bình', '100000');
  await setPeriodLock(getFyo()!, {
    ...{ lockDate: '2026-06-30', approverId: 'human-1' },
    ...{ approverKind: 'human', reason: 'June is filed' },
  } as Any);
  const closed = { invoice: last, amount: '100000', date: '2026-06-30' };
  const res = await pay(closed);
  t.equal(res.status, 200);
  const asked = await http('/api/approvals/request', APPROVER_TOKEN, {
    ...{ schemaName: 'Payment', name: res.body.draft.payment.name },
    ...{ draftedBy: 'Lan Nguyen', reason: 'x' },
  });
  t.notOk(asked.body.success);
  t.equal(asked.body.code, 'PERIOD_LOCKED', JSON.stringify(asked.body));
});

test('issue 420: an old file, open by 177.87275, from its page to the draft', async (t) => {
  await server!.close();
  server = await startServer({
    ...{ port: 0, dbPath: unpack('v370', 'pay253'), newCompany: {} },
  });
  exemptBooksRule(getFyo()!, 'R4', 'an open amount that is wrong on purpose');
  cash = 'Cash';
  const { name } = (await invoiceOf(getFyo()!, 'part 1')) as Any;
  const { open } = await payHere('SalesInvoice', name);
  t.equal(open, '177.87275', 'said exactly');
  const body = { invoice: name, open, amount: '177.87', date: '2026-12-28' };
  const res = await pay(body);
  t.equal(res.status, 200, JSON.stringify(res.body).slice(0, 400));
  t.ok(res.body.draft.countsAsPaid, 'counts as paid in full');
  await post('Payment', res.body.draft.payment.name);
  t.equal(Number(await openOf(body)), 0, 'nothing stays open');
  t.equal(await payHere('SalesInvoice', name), null);
});

test('teardown', async (t) => {
  await server?.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  t.pass('closed');
});
