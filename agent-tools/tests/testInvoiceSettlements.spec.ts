/**
 * Pacioli (#69, lead r127/r128; Product/UX S1-2): an invoice's document
 * view says how it came to owe what it owes.
 *
 * - `settlements`: payments, credit notes (what each took off it, derived;
 *   lead r128), journal lines, oldest first.
 * - `waitingPayments`: drafts that would settle it, with their approval.
 * - `stillOwed`, `owedTies` (the base grand total less every settlement is
 *   what it owes), `daysOverdue` (as at `asOf`).
 * - `history`: drafted, each approval requested / decided / posted.
 *
 * `owedTies` is pinned on every case:
 * - a payment, a credit note and a journal line together;
 * - the note cancelled;
 * - a note larger than what was left, with a refund (the derivation's hard
 *   case), on the invoice and on the note;
 * - a foreign invoice, in its currency.
 *
 * A synthetic US company. All names and figures are made up (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-invoice-settlements-1';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `settlements-${tool}-${++seq}`,
    agentId: 'settlements-agent',
    reason: 'settlements test',
    ...input,
  });
const approve = (id: string) =>
  decideApproval(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
async function post(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await approve(req.approval.id);
  await write('submit_document', { schemaName, name });
  return req.approval.id as string;
}
const view = async (
  schemaName: string,
  name: string,
  query: Record<string, string> = {}
) =>
  (
    (await handleViewRequest(
      {
        method: 'GET',
        route: 'document',
        params: { schemaName, name },
        query,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    )) as Any
  ).payload;
const svc = (quantity: number, rate: string) => ({
  item: 'ST Service',
  quantity,
  rate,
  tax: null,
});
const sale = async (
  party: string,
  date: string,
  quantity: number,
  rate: string,
  extra: Record<string, unknown> = {}
) =>
  (
    await write('create_draft_sales_invoice', {
      party,
      date,
      items: [svc(quantity, rate)],
      ...extra,
    })
  ).name as string;
const pay = async (
  invoice: string,
  date: string,
  amount: string,
  extra: Record<string, unknown> = {}
) =>
  await write('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice,
    date,
    amount,
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
    ...extra,
  });
const note = async (invoice: string, date: string, quantity: number) =>
  (
    await write('create_draft_credit_note', {
      returnReason: 'Goods returned (test)',
      invoiceType: 'SalesInvoice',
      invoice,
      date,
      lines: [{ item: 'ST Service', quantity }],
    })
  ).name as string;
const rows = (d: Any) =>
  d.settlements.map((x: Any) => [x.kind, x.name, x.method, x.amount]);

const n: Record<string, string> = {};

test('setup: a US company, a customer (and one in EUR), a service', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Settlements Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  const leaf = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { isGroup: false, rootType },
        limit: 1,
      })) as Any[]
    )[0].name as string;
  await write('update_accounting_settings', {
    enablePartialPayment: true,
    exchangeGainAccount: await leaf('Income'),
    exchangeLossAccount: await leaf('Expense'),
  });
  await write('create_party', { name: 'ST Alder', role: 'Customer' });
  await write('create_party', {
    name: 'ST Euro',
    role: 'Customer',
    currency: 'EUR',
  });
  await write('create_item', {
    name: 'ST Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  t.pass('ready');
});

test('a draft owes nothing yet: no settlements, stillOwed, owedTies and daysOverdue null', async (t) => {
  n.inv = await sale('ST Alder', '2026-03-01', 10, '100.00', {
    dueDate: '2026-03-31',
  });
  const d = (await view('SalesInvoice', n.inv)).document;
  t.deepEqual(
    [d.settlements, d.waitingPayments, d.stillOwed, d.owedTies, d.daysOverdue],
    [[], [], null, null, null],
    'a draft'
  );
});

test('a payment, a credit note and a journal line: each what it took off; they tie; one payment waits in a batch', async (t) => {
  n.invAsk = await post('SalesInvoice', n.inv);
  n.p1 = (await pay(n.inv, '2026-03-05', '300.00')).payment.name;
  await post('Payment', n.p1);
  n.cn = await note(n.inv, '2026-03-10', 2);
  await post('SalesInvoice', n.cn);
  const je = await write('create_draft_journal_entry', {
    date: '2026-03-12',
    entryType: 'Journal Entry',
    lines: [
      { account: 'Cash', debit: '100.00' },
      {
        account: 'Debtors',
        credit: '100.00',
        party: 'ST Alder',
        against: { schemaName: 'SalesInvoice', name: n.inv },
      },
    ],
  });
  n.je = je.name;
  await post('JournalEntry', n.je);
  n.p2 = (await pay(n.inv, '2026-03-15', '150.00')).payment.name;
  const batch = await write('request_batch_approval', {
    documents: [{ schemaName: 'Payment', name: n.p2 }],
  });
  n.batch = batch.batch.id;

  const out = await view('SalesInvoice', n.inv, { asOf: '2026-04-10' });
  const d = out.document;
  t.deepEqual(
    rows(d),
    [
      ['payment', n.p1, 'Cash', '300.00'],
      ['creditNote', n.cn, null, '200.00'],
      ['journal', n.je, null, '100.00'],
    ],
    'oldest first: the payment, the credit note (200.00 of 1,000.00 left 700.00), the journal line'
  );
  t.deepEqual(
    [d.stillOwed, d.outstandingAmount, d.owedTies],
    ['400.00', '400.00', true],
    '1,000.00 − 300.00 − 200.00 − 100.00 = 400.00, as outstanding: ties'
  );
  t.deepEqual(
    d.waitingPayments,
    [
      {
        date: '2026-03-15',
        kind: 'payment',
        schemaName: 'Payment',
        name: n.p2,
        method: 'Cash',
        amount: '150.00',
        approval: {
          id: n.batch,
          kind: 'batch',
          status: 'pending',
          effectiveStatus: 'pending',
        },
      },
    ],
    'the draft payment waits, in its pending batch'
  );
  t.deepEqual(
    [d.dueDate, d.daysOverdue],
    ['2026-03-31', 10],
    'due 31 March, as at 10 April: 10 days overdue'
  );
  t.equal(
    (await view('SalesInvoice', n.inv, { asOf: '2026-03-31' })).document
      .daysOverdue,
    null,
    'on its due date: not overdue (null)'
  );
  const bad = await handleViewRequest(
    {
      method: 'GET',
      route: 'document',
      params: { schemaName: 'SalesInvoice', name: n.inv },
      query: { asOf: '10/04/2026' },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  t.equal(bad.status, 400, 'asOf not YYYY-MM-DD: refused');

  t.deepEqual(
    out.history.map((h: Any) => [h.event, h.ref, h.by]),
    [
      ['drafted', null, 'settlements-agent'],
      ['requested', n.invAsk, 'settlements-agent'],
      ['approved', n.invAsk, 'human-1'],
      ['posted', n.invAsk, 'settlements-agent'],
    ],
    'history: drafted by the agent, requested, approved, posted'
  );
  t.equal(
    out.history[1].effectiveStatus,
    'posted',
    'each request with its effective status'
  );

  await decideBatch(
    fyo,
    n.batch,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  t.deepEqual(
    (await view('SalesInvoice', n.inv)).document.waitingPayments[0].approval,
    {
      id: n.batch,
      kind: 'batch',
      status: 'approved',
      effectiveStatus: 'approved',
    },
    'approved, not posted yet: still waiting, its batch approved'
  );
});

test('D1 (a) (lead r162): a waiting draft gives its newest approval, open or not: rejected, stale, a newer batch; null only when never asked', async (t) => {
  const inv = await sale('ST Alder', '2026-05-04', 1, '80.00');
  await post('SalesInvoice', inv);
  const p = (await pay(inv, '2026-05-05', '30.00')).payment.name as string;
  const waiting = async () =>
    (await view('SalesInvoice', inv)).document.waitingPayments.map((w: Any) => [
      w.name,
      w.approval,
    ]);
  t.deepEqual(await waiting(), [[p, null]], 'never sent for approval: null');

  const first = (
    await write('request_approval', { schemaName: 'Payment', name: p })
  ).approval.id as string;
  await decideApproval(
    fyo,
    first,
    {
      decision: 'reject',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'wrong day',
    },
    APPROVER_TOKEN
  );
  t.deepEqual(
    await waiting(),
    [
      [
        p,
        {
          id: first,
          kind: 'single',
          status: 'rejected',
          effectiveStatus: 'rejected',
        },
      ],
    ],
    'rejected: given with its status, not null (it was asked)'
  );

  const doc = await fyo.doc.getDoc('Payment', p);
  await doc.setAndSync('date', '2026-05-06');
  const second = (
    await write('request_approval', { schemaName: 'Payment', name: p })
  ).approval.id as string;
  await approve(second);
  await doc.setAndSync('date', '2026-05-07');
  t.deepEqual(
    await waiting(),
    [
      [
        p,
        {
          id: second,
          kind: 'single',
          status: 'approved',
          effectiveStatus: 'stale',
        },
      ],
    ],
    'the newest wins; approved, then the draft changed: stale'
  );

  const batch = (
    await write('request_batch_approval', {
      documents: [{ schemaName: 'Payment', name: p }],
    })
  ).batch.id as string;
  t.deepEqual(
    await waiting(),
    [
      [
        p,
        {
          id: batch,
          kind: 'batch',
          status: 'pending',
          effectiveStatus: 'pending',
        },
      ],
    ],
    'a batch asked after it: the batch, the newer one'
  );
  await decideBatch(
    fyo,
    batch,
    {
      decision: 'reject',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'not this week',
    },
    APPROVER_TOKEN
  );
  t.deepEqual(
    (await waiting())[0][1],
    {
      id: batch,
      kind: 'batch',
      status: 'rejected',
      effectiveStatus: 'rejected',
    },
    'its batch rejected: still the newest, rejected'
  );
});

test('the credit note cancelled: its line goes, the invoice owes it again, still ties', async (t) => {
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: n.cn,
    action: 'cancel',
  });
  await approve(req.approval.id);
  await write('cancel_document', { schemaName: 'SalesInvoice', name: n.cn });
  const d = (await view('SalesInvoice', n.inv)).document;
  t.deepEqual(
    [rows(d).map((r: Any) => r[0]), d.stillOwed, d.owedTies],
    [['payment', 'journal'], '600.00', true],
    'payment and journal line; 600.00 owed; ties'
  );
});

test('a note larger than what was left, then a refund: what it took off, on both sides', async (t) => {
  const inv = await sale('ST Alder', '2026-03-20', 1, '100.00');
  await post('SalesInvoice', inv);
  const p = (await pay(inv, '2026-03-21', '70.00')).payment.name;
  await post('Payment', p);
  const cn = await note(inv, '2026-03-22', 1);
  await post('SalesInvoice', cn);

  const d = (await view('SalesInvoice', inv)).document;
  t.deepEqual(
    [rows(d), d.stillOwed, d.owedTies],
    [
      [
        ['payment', p, 'Cash', '70.00'],
        ['creditNote', cn, null, '30.00'],
      ],
      '0.00',
      true,
    ],
    'the note took 30.00 (what was left), not its 100.00; nothing owed; ties'
  );
  const before = (await view('SalesInvoice', cn)).document;
  t.deepEqual(
    [
      before.appliedToOriginal,
      before.stillOwed,
      before.settlements,
      before.owedTies,
    ],
    [{ name: inv, amount: '30.00' }, '70.00', [], true],
    'the note: 30.00 to its invoice, 70.00 owed back, ties'
  );

  // A refund: create_draft_payment takes no return, so drafted as the till
  // drafts one (Pay, for the note).
  const refundDoc = fyo.doc.getNewDoc('Payment', {
    party: 'ST Alder',
    date: '2026-03-23',
    paymentType: 'Pay',
    paymentMethod: 'Cash',
    account: 'Cash',
    paymentAccount: 'Debtors',
    amount: fyo.pesa('70'),
  });
  await refundDoc.append('for', {
    referenceType: 'SalesInvoice',
    referenceName: cn,
    amount: fyo.pesa('70'),
  });
  await refundDoc.sync();
  const refund = { payment: { name: refundDoc.name as string } };
  await post('Payment', refund.payment.name);
  const after = (await view('SalesInvoice', cn)).document;
  t.deepEqual(
    [after.appliedToOriginal, rows(after), after.stillOwed, after.owedTies],
    [
      { name: inv, amount: '30.00' },
      [['payment', refund.payment.name, 'Cash', '70.00']],
      '0.00',
      true,
    ],
    'refunded: still 30.00 to its invoice (the refund is not counted as applied); 70.00 refunded; ties'
  );
  const again = (await view('SalesInvoice', inv)).document;
  t.deepEqual(
    [rows(again)[1], again.owedTies],
    [['creditNote', cn, null, '30.00'], true],
    'the invoice is unchanged by the refund: 30.00, ties'
  );
});

test('a foreign invoice: journal lines and notes in its currency, as foreignInvoicePosition counts them; ties in EUR', async (t) => {
  const inv = await sale('ST Euro', '2026-03-02', 1, '100.00', {
    exchangeRate: '1.1',
  });
  await post('SalesInvoice', inv);
  // The note first: the core takes one on a foreign invoice only before
  // any settlement.
  const cn = (
    await write('create_draft_credit_note', {
      returnReason: 'Goods returned (test)',
      invoiceType: 'SalesInvoice',
      invoice: inv,
      date: '2026-03-04',
      lines: [{ item: 'ST Service', quantity: 0.1 }],
    })
  ).name as string;
  await post('SalesInvoice', cn);
  const paid = await write('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: inv,
    date: '2026-03-06',
    amount: '40.00',
    exchangeRate: '1.2',
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
  });
  const settlement = (paid.journalEntry ?? paid.draft ?? paid).name as string;
  await post('JournalEntry', settlement);
  const d = (await view('SalesInvoice', inv)).document;
  t.deepEqual(
    d.settlements.map((x: Any) => [x.kind, x.name, x.foreignAmount]),
    [
      ['creditNote', cn, '10.00'],
      ['journal', settlement, '40.00'],
    ],
    'the settlement and the note, each in EUR'
  );
  t.deepEqual(
    [d.foreignOutstanding, d.owedTies],
    ['50.00', true],
    '100.00 − 40.00 − 10.00 = 50.00 EUR owed: ties'
  );

  // Lead r141 (core-dev-2's r93 note): revalued at the month end, the
  // revaluation's line is its own kind, not `journal`; it moves no EUR.
  const [equity] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: true, rootType: 'Equity' },
    limit: 1,
  })) as Any[];
  await write('create_account', {
    name: 'ST Exchange Revaluation',
    parentAccount: equity.name,
    isGroup: false,
  });
  await write('update_accounting_settings', {
    exchangeRevaluationAccount: 'ST Exchange Revaluation',
  });
  const reval = (
    await write('create_draft_revaluation', {
      date: '2026-03-31',
      invoices: true,
      rates: [{ currency: 'EUR', rate: '1.3' }],
    })
  ).journalEntry.name as string;
  // Lead r145: drafted, the restatement waits, with its kind.
  const drafted = (await view('SalesInvoice', inv)).document;
  t.deepEqual(
    [
      drafted.waitingPayments.map((x: Any) => [
        x.kind,
        x.name,
        x.foreignAmount,
      ]),
      drafted.settlements.some((x: Any) => x.name === reval),
    ],
    [[['revaluation', reval, '0.00']], false],
    `drafted: ${reval} waits as a revaluation, 0.00 EUR (lead r146), not yet in settlements`
  );
  await post('JournalEntry', reval);
  const after = (await view('SalesInvoice', inv)).document;
  const revalRow = after.settlements.find((x: Any) => x.name === reval);
  t.deepEqual(
    [
      after.settlements.map((x: Any) => [x.kind, x.name]),
      revalRow?.foreignAmount,
      Number(revalRow?.amount) < 0,
    ],
    [
      [
        ['creditNote', cn],
        ['journal', settlement],
        ['revaluation', reval],
      ],
      '0.00',
      true,
    ],
    `revalued at 1.3: ${reval} is a revaluation row (${revalRow?.amount}, it raised what is owed), 0.00 EUR; the settlement stays journal`
  );
  t.deepEqual(
    after.waitingPayments,
    [],
    'posted: it no longer waits (it moved to settlements, the same kind)'
  );
  t.deepEqual(
    [after.foreignOutstanding, after.owedTies],
    ['50.00', true],
    'still 50.00 EUR owed: ties'
  );
});

test("lead r146: a foreign invoice's waiting rows give foreignAmount; posted, the same row in settlements, the same figures; ties in EUR", async (t) => {
  const inv = await sale('ST Euro', '2026-06-02', 2, '100.00', {
    exchangeRate: '1.1',
  });
  await post('SalesInvoice', inv);
  const cn = (
    await write('create_draft_credit_note', {
      returnReason: 'Goods returned (test)',
      invoiceType: 'SalesInvoice',
      invoice: inv,
      date: '2026-06-04',
      lines: [{ item: 'ST Service', quantity: 0.5 }],
    })
  ).name as string;
  const paid = await pay(inv, '2026-06-06', '80.00', { exchangeRate: '1.2' });
  const je = (paid.journalEntry ?? paid.draft ?? paid).name as string;
  const figures = (x: Any) => [x.kind, x.name, x.amount, x.foreignAmount];
  const waiting = (await view('SalesInvoice', inv)).document;
  t.deepEqual(
    waiting.waitingPayments.map((x: Any) => [x.kind, x.name, x.foreignAmount]),
    [
      ['creditNote', cn, '50.00'],
      ['journal', je, '80.00'],
    ],
    'drafts: the note (its whole total, 50.00 EUR) and the settlement (80.00 EUR) wait, each with foreignAmount'
  );
  t.deepEqual(
    [waiting.settlements, waiting.foreignOutstanding, waiting.owedTies],
    [[], '200.00', true],
    'nothing settled yet: 200.00 EUR owed, ties'
  );
  // The core takes a note on a foreign invoice only before any settlement.
  await post('SalesInvoice', cn);
  await post('JournalEntry', je);
  const posted = (await view('SalesInvoice', inv)).document;
  t.deepEqual(
    [posted.settlements.map(figures), posted.waitingPayments],
    [waiting.waitingPayments.map(figures), []],
    'posted: each the same row in settlements (kind, amount, foreignAmount), nothing waits'
  );
  t.deepEqual(
    [posted.foreignOutstanding, posted.owedTies],
    ['70.00', true],
    '200.00 − 50.00 − 80.00 = 70.00 EUR owed: ties'
  );
});

test('lead r145: each waiting row says what it is (payment, credit note, journal); posted, each lists with the same kind', async (t) => {
  const inv = await sale('ST Alder', '2026-05-04', 5, '100.00');
  await post('SalesInvoice', inv);
  const p = (await pay(inv, '2026-05-06', '50.00')).payment.name as string;
  const cn = await note(inv, '2026-05-07', 1);
  const je = (
    await write('create_draft_journal_entry', {
      date: '2026-05-08',
      entryType: 'Journal Entry',
      lines: [
        { account: 'Cash', debit: '20.00' },
        {
          account: 'Debtors',
          credit: '20.00',
          party: 'ST Alder',
          against: { schemaName: 'SalesInvoice', name: inv },
        },
      ],
    })
  ).name as string;
  const waiting = (await view('SalesInvoice', inv)).document;
  t.deepEqual(
    [
      waiting.waitingPayments.map((x: Any) => [x.kind, x.name, x.amount]),
      waiting.settlements,
    ],
    [
      [
        ['payment', p, '50.00'],
        ['creditNote', cn, '100.00'],
        ['journal', je, '20.00'],
      ],
      [],
    ],
    'drafts: a payment (50.00), a credit note (its whole total, 100.00) and a journal line (20.00) wait, each with its kind'
  );
  await post('Payment', p);
  await post('SalesInvoice', cn);
  await post('JournalEntry', je);
  const posted = (await view('SalesInvoice', inv)).document;
  t.deepEqual(
    [
      posted.settlements.map((x: Any) => [x.kind, x.name, x.amount]),
      posted.waitingPayments,
      [posted.stillOwed, posted.owedTies],
    ],
    [
      [
        ['payment', p, '50.00'],
        ['creditNote', cn, '100.00'],
        ['journal', je, '20.00'],
      ],
      [],
      ['330.00', true],
    ],
    'posted: the same kinds in settlements, nothing waits; 500 − 50 − 100 − 20 = 330.00, ties'
  );
});

// verifier-2 r105: a redemption already lowers the stored totals (grand
// total, base grand total, outstanding), so the points must come off the
// total before them, once.
test('loyalty points redeemed: the row says where they went; ties before and after it is paid in full', async (t) => {
  await write('create_party', { name: 'ST Loyal', role: 'Customer' });
  await write('create_loyalty_program', {
    name: 'ST Club',
    fromDate: '2020-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 0.01,
    expiryDays: 365,
    expenseAccount: 'Cost of Goods Sold',
  });
  await write('set_customer_loyalty_program', {
    party: 'ST Loyal',
    program: 'ST Club',
  });
  await post(
    'SalesInvoice',
    await sale('ST Loyal', '2026-03-01', 10, '100.00')
  );
  const inv = await sale('ST Loyal', '2026-03-02', 2, '100.00', {
    redeemLoyaltyPoints: 500,
  });
  await post('SalesInvoice', inv);
  const before = (await view('SalesInvoice', inv)).document;
  t.deepEqual(
    [rows(before), before.stillOwed, before.owedTies],
    [[['loyalty', null, null, '5.00']], '195.00', true],
    '200.00 − 5.00 of points: 195.00 owed (as stored), ties'
  );
  const p = (await pay(inv, '2026-03-03', '195.00')).payment.name as string;
  await post('Payment', p);
  const after = (await view('SalesInvoice', inv)).document;
  t.deepEqual(
    [rows(after), after.stillOwed, after.owedTies],
    [
      [
        ['loyalty', null, null, '5.00'],
        ['payment', p, 'Cash', '195.00'],
      ],
      '0.00',
      true,
    ],
    'then paid 195.00 in full: nothing owed, ties'
  );
});

test("#69 (lead r164) a redeeming invoice cancelled: its loyalty row isn't listed as if it stood", async (t) => {
  const inv = await sale('ST Loyal', '2026-03-04', 1, '100.00', {
    redeemLoyaltyPoints: 200,
  });
  await post('SalesInvoice', inv);
  const before = (await view('SalesInvoice', inv)).document;
  t.deepEqual(
    rows(before),
    [['loyalty', null, null, '2.00']],
    'posted: the loyalty row, 2.00'
  );
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: inv,
    action: 'cancel',
  });
  await approve(req.approval.id);
  await write('cancel_document', { schemaName: 'SalesInvoice', name: inv });
  const after = (await view('SalesInvoice', inv)).document;
  t.equal(
    Number(await fyo.getValue('SalesInvoice', inv, 'cancelled')),
    1,
    'the invoice is cancelled'
  );
  t.deepEqual(
    rows(after),
    [],
    'cancelled: no loyalty row (the cancel reversed it)'
  );
});

test('close', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(fyo, __filename);
  t.end();
});
