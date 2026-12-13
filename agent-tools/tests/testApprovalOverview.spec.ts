/**
 * Pacioli (#70, lead r127/r128; Product/UX S2-1, S2-3): what each approval
 * and batch is about, for the approvals inbox.
 *
 * - **`overview` on every request:** kind, total and currency, parties,
 *   dates, and the count of documents posted. It is read from the signed
 *   snapshots, and is a read shape only.
 * - **The merged list `GET /api/approvals?kind=all`:** singles and batches
 *   together; `waiting` / `decided`, `order`, `limit` / `offset`, `total`,
 *   and `waitingCount`.
 *
 * Each kind is pinned:
 * - a till session's total is its net takings, never its invoices plus
 *   their payments;
 * - mixed types or currencies have no total, only `byType`;
 * - credit notes net within one type.
 *
 * B (S2-2, S2-5): a batch's documents with their date, party, total and
 * currency; a payment's invoices with what each owes now and after it; a
 * cancel's replacement, as the agent names it (checked, unsigned).
 *
 * A synthetic US company. All names and figures are made up (rule 9).
 */
import fs from 'fs';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import ts from 'typescript';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setPurchaseOrderApprovalAbove } from '../selfApproval';
import { handleTillRequest } from '../till/tillHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-approval-overview-01';
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `overview-${tool}-${++seq}`,
    agentId: 'overview-agent',
    reason: 'overview test',
    ...input,
  });
const get = async (query: Record<string, string>, id?: string) =>
  (await handleApprovalsRequest(
    { method: 'GET', id, query, body: undefined, headers: auth },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
const one = async (id: string) => {
  const out = await get({}, id);
  return (out.payload.approval ?? out.payload.batch) as Any;
};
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
const ask = async (schemaName: string, name: string, action?: string) =>
  (
    await write('request_approval', {
      schemaName,
      name,
      ...(action ? { action } : {}),
    })
  ).approval.id as string;
async function post(schemaName: string, name: string) {
  const id = await ask(schemaName, name);
  await approve(id);
  await write('submit_document', { schemaName, name });
  return id;
}
const batch = async (docs: [string, string][]) =>
  (
    await write('request_batch_approval', {
      documents: docs.map(([schemaName, name]) => ({ schemaName, name })),
    })
  ).batch.id as string;
const svc = (quantity: number, rate: string) => ({
  item: 'OV Service',
  quantity,
  rate,
  tax: null,
});
const sale = async (
  party: string,
  date: string,
  quantity: number,
  rate = '100.00',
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
const overviewOf = async (id: string) => (await one(id)).overview as Any;

const n: Record<string, string> = {};

test('setup: a US company, customers (one in EUR), a supplier, a service', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Overview Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('update_accounting_settings', { enablePartialPayment: true });
  for (const name of ['OV Alder', 'OV Birch', 'OV Cedar'])
    await write('create_party', { name, role: 'Customer' });
  await write('create_party', {
    name: 'OV Euro',
    role: 'Customer',
    currency: 'EUR',
  });
  await write('create_party', { name: 'OV Supplier', role: 'Supplier' });
  await write('create_item', {
    name: 'OV Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    rate: '100.00',
    tax: null,
  });
  t.pass('ready');
});

test('a single: each kind, its total and currency, its party and date, posted 0 then 1', async (t) => {
  n.si = await sale('OV Alder', '2026-03-02', 2);
  n.siAsk = await ask('SalesInvoice', n.si);
  t.deepEqual(
    await overviewOf(n.siAsk),
    {
      kind: 'invoice',
      documents: 1,
      postedCount: 0,
      byType: [
        {
          schemaName: 'SalesInvoice',
          isReturn: false,
          paymentType: null,
          count: 1,
          total: '200.00',
          currency: 'USD',
        },
      ],
      total: { amount: '200.00', currency: 'USD' },
      parties: { first: 'OV Alder', more: 0 },
      dateRange: { from: '2026-03-02', to: '2026-03-02' },
    },
    'a sales invoice: kind invoice, 200.00 USD, its customer, its date, not posted'
  );
  await approve(n.siAsk);
  await write('submit_document', { schemaName: 'SalesInvoice', name: n.si });
  t.equal((await overviewOf(n.siAsk)).postedCount, 1, 'posted: postedCount 1');

  const pi = await write('create_draft_purchase_invoice', {
    party: 'OV Supplier',
    date: '2026-03-03',
    items: [svc(1, '50.00')],
  });
  const bill = await overviewOf(await ask('PurchaseInvoice', pi.name));
  t.deepEqual(
    [bill.kind, bill.total, bill.parties],
    [
      'bill',
      { amount: '50.00', currency: 'USD' },
      { first: 'OV Supplier', more: 0 },
    ],
    'a purchase invoice: kind bill'
  );

  const pay = await write('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: n.si,
    date: '2026-03-04',
    amount: '150.00',
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
  });
  n.pay = pay.payment.name;
  n.payAsk = await ask('Payment', n.pay);
  const p = await overviewOf(n.payAsk);
  t.deepEqual(
    [p.kind, p.total, p.byType[0].paymentType, p.dateRange.from],
    ['payment', { amount: '150.00', currency: 'USD' }, 'Receive', '2026-03-04'],
    'a payment: kind payment, its amount, Receive'
  );

  const je = await write('create_draft_journal_entry', {
    date: '2026-03-05',
    entryType: 'Journal Entry',
    lines: [
      { account: 'Cost of Goods Sold', debit: '30.00' },
      { account: 'Cash', credit: '30.00' },
    ],
  });
  const j = await overviewOf(await ask('JournalEntry', je.name));
  t.deepEqual(
    [j.kind, j.total, j.parties],
    ['journal', { amount: '30.00', currency: 'USD' }, { first: null, more: 0 }],
    'a journal entry: its total debit; no party'
  );

  const note = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: n.si,
    date: '2026-03-06',
    lines: [{ item: 'OV Service', quantity: 1 }],
  });
  const cn = await overviewOf(await ask('SalesInvoice', note.name));
  t.deepEqual(
    [cn.kind, cn.byType[0].isReturn, cn.total],
    ['invoice', true, { amount: '-100.00', currency: 'USD' }],
    'a credit note: an invoice, isReturn, its total negative'
  );

  const other = await sale('OV Birch', '2026-03-07', 1, '70.00');
  await post('SalesInvoice', other);
  const c = await overviewOf(await ask('SalesInvoice', other, 'cancel'));
  t.deepEqual(
    [c.kind, c.total, c.parties.first, c.postedCount],
    ['cancel', { amount: '70.00', currency: 'USD' }, 'OV Birch', 0],
    'a cancel: kind cancel, the posted invoice as signed'
  );

  await setPurchaseOrderApprovalAbove(fyo, {
    value: '100.00',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'sign-off above 100',
  });
  const po = await write('create_draft_purchase_order', {
    party: 'OV Supplier',
    date: '2026-03-08',
    items: [svc(3, '60.00')],
  });
  const o = await overviewOf(await ask('PurchaseOrder', po.name, 'confirm'));
  t.deepEqual(
    [o.kind, o.total, o.parties.first],
    ['orderConfirm', { amount: '180.00', currency: 'USD' }, 'OV Supplier'],
    'a purchase order sign-off: kind orderConfirm'
  );
});

test('a batch: the total of one type; parties in order; the date range; credit notes net', async (t) => {
  const a = await sale('OV Birch', '2026-04-03', 1);
  const b = await sale('OV Alder', '2026-04-01', 2);
  const c = await sale('OV Birch', '2026-04-02', 3);
  const d = await sale('OV Cedar', '2026-04-05', 1, '25.50');
  n.a = a;
  n.d = d;
  n.batch = await batch([
    ['SalesInvoice', a],
    ['SalesInvoice', b],
    ['SalesInvoice', c],
    ['SalesInvoice', d],
  ]);
  const ov = await overviewOf(n.batch);
  t.deepEqual(
    [ov.kind, ov.documents, ov.postedCount, ov.total, ov.parties, ov.dateRange],
    [
      'batch',
      4,
      0,
      { amount: '625.50', currency: 'USD' },
      { first: 'OV Birch', more: 2 },
      { from: '2026-04-01', to: '2026-04-05' },
    ],
    '4 sales invoices: 625.50 USD; "OV Birch and 2 more"; 1 to 5 April'
  );

  const note = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: n.si,
    date: '2026-04-06',
    lines: [{ item: 'OV Service', quantity: 1 }],
  });
  const netted = await overviewOf(
    await batch([
      ['SalesInvoice', d],
      ['SalesInvoice', note.name],
    ])
  );
  t.deepEqual(
    [
      netted.total,
      netted.byType.map((x: Any) => [x.isReturn, x.count, x.total]),
    ],
    [
      { amount: '-74.50', currency: 'USD' },
      [
        [false, 1, '25.50'],
        [true, 1, '-100.00'],
      ],
    ],
    'an invoice and a credit note: one type, netted; byType keeps them apart'
  );
});

test('a batch of mixed types or currencies has no total, only byType', async (t) => {
  const pi = await write('create_draft_purchase_invoice', {
    party: 'OV Supplier',
    date: '2026-04-10',
    items: [svc(1, '40.00')],
  });
  const s = await sale('OV Cedar', '2026-04-10', 1);
  const mixed = await overviewOf(
    await batch([
      ['SalesInvoice', s],
      ['PurchaseInvoice', pi.name],
    ])
  );
  t.deepEqual(
    [
      mixed.total,
      mixed.byType.map((x: Any) => [x.schemaName, x.total, x.currency]),
    ],
    [
      null,
      [
        ['SalesInvoice', '100.00', 'USD'],
        ['PurchaseInvoice', '40.00', 'USD'],
      ],
    ],
    'a sale and a bill: no total; each type its own'
  );

  const eur = await sale('OV Euro', '2026-04-11', 1, '80.00', {
    exchangeRate: '1.1',
  });
  const currencies = await overviewOf(
    await batch([
      ['SalesInvoice', s],
      ['SalesInvoice', eur],
    ])
  );
  t.deepEqual(
    [
      currencies.total,
      currencies.byType.map((x: Any) => [x.total, x.currency]),
    ],
    [
      null,
      [
        ['100.00', 'USD'],
        ['80.00', 'EUR'],
      ],
    ],
    'USD and EUR: no total; each currency its own'
  );
  const euro = await overviewOf(await ask('SalesInvoice', eur));
  t.deepEqual(
    euro.total,
    { amount: '80.00', currency: 'EUR' },
    'a foreign invoice alone: its total in its currency'
  );
});

test('a till session: kind tillSession, its total the net takings (not the invoices and their payments)', async (t) => {
  const till = (parts: string[], body: Record<string, unknown>) =>
    handleTillRequest(
      { method: 'POST', parts, body, headers: auth },
      { getFyo: () => fyo }
    ) as Promise<{
      status: number;
      payload: Any;
    }>;
  const key = () => `overview-till-key-${++seq}-abcdefgh`;
  const opened = await till([], {
    idempotencyKey: key(),
    openedBy: 'OV Clerk',
    openingCount: [{ denomination: '20', count: 5 }],
  });
  t.equal(
    opened.status,
    200,
    `opened (${JSON.stringify(opened.payload.error ?? '')})`
  );
  const session = opened.payload.session.name as string;
  for (const [quantity, cash] of [
    [2, '200.00'],
    [1, '100.00'],
  ] as const) {
    const sold = await till([session, 'sales'], {
      idempotencyKey: key(),
      draftedBy: 'OV Clerk',
      customer: 'OV Alder',
      lines: [{ item: 'OV Service', quantity }],
      payments: [{ method: 'Cash', amount: cash }],
    });
    t.equal(
      sold.status,
      200,
      `a sale of ${quantity} (${JSON.stringify(sold.payload.error ?? '')})`
    );
  }
  const closed = await till([session, 'close'], {
    idempotencyKey: key(),
    closingCount: [{ denomination: '20', count: 20 }],
    closedBy: 'OV Clerk',
  });
  t.equal(
    closed.status,
    200,
    `closed (${JSON.stringify(closed.payload.error ?? '')})`
  );
  n.till = closed.payload.batch.id as string;
  const ov = await overviewOf(n.till);
  t.deepEqual(
    [
      ov.kind,
      ov.total,
      ov.byType.map((x: Any) => [x.schemaName, x.count, x.total]),
    ],
    [
      'tillSession',
      { amount: '300.00', currency: 'USD' },
      [
        ['SalesInvoice', 2, '300.00'],
        ['Payment', 2, '300.00'],
      ],
    ],
    'two sales paid in cash: 300.00, not 600.00'
  );
  await decideBatch(
    fyo,
    n.till,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'counted',
    },
    APPROVER_TOKEN
  );
});

test('the merged list: singles and batches, waiting or decided, ordered, paged, counted', async (t) => {
  const all = (await get({ kind: 'all', limit: '500', order: 'asc' })).payload;
  const singles = (await get({ limit: '1000' })).payload.approvals as Any[];
  const batches = (await get({ kind: 'batch', limit: '1000' })).payload
    .batches as Any[];
  t.equal(
    all.total,
    singles.length + batches.length,
    `every single and batch once (${all.total})`
  );
  t.deepEqual(
    [...new Set(all.requests.map((r: Any) => r.kind))].sort(),
    ['batch', 'single'],
    'each row says single or batch'
  );
  t.ok(
    all.requests.every(
      (r: Any) => r.overview && typeof r.overview.kind === 'string'
    ),
    'each row has its overview'
  );
  const at = all.requests.map((r: Any) => r.requestedAt as string);
  t.deepEqual(at, [...at].sort(), 'order=asc: oldest first');
  const desc = (await get({ kind: 'all', limit: '500' })).payload.requests.map(
    (r: Any) => r.id
  );
  t.deepEqual(
    desc,
    [...all.requests.map((r: Any) => r.id)].reverse(),
    'the default: newest first'
  );

  const pending = [...singles, ...batches].filter(
    (r) => r.status === 'pending' && !r.supersededBy
  );
  const waiting = (await get({ kind: 'all', waiting: '1', limit: '500' }))
    .payload;
  t.deepEqual(
    [waiting.total, waiting.waitingCount, all.waitingCount],
    [pending.length, pending.length, pending.length],
    `waiting: the pending ones (${pending.length}), and waitingCount on every answer`
  );
  t.ok(
    waiting.requests.every((r: Any) => r.status === 'pending'),
    'waiting=1: pending only'
  );
  t.ok(
    waiting.requests.some((r: Any) => r.id === n.batch) &&
      !waiting.requests.some((r: Any) => r.id === n.till),
    'the open batch waits; the approved till batch does not'
  );
  const decided = (await get({ kind: 'all', decided: '1', limit: '500' }))
    .payload;
  t.ok(
    decided.total > 0 &&
      decided.requests.every((r: Any) =>
        ['approved', 'rejected'].includes(r.status)
      ),
    `decided=1: approved or rejected only (${decided.total})`
  );
  t.ok(
    decided.requests.some((r: Any) => r.id === n.till),
    'the approved till batch is decided'
  );

  const page = (
    await get({ kind: 'all', order: 'asc', limit: '3', offset: '2' })
  ).payload;
  t.deepEqual(
    [
      page.count,
      page.total,
      page.offset,
      page.limit,
      page.requests.map((r: Any) => r.id),
    ],
    [3, all.total, 2, 3, all.requests.slice(2, 5).map((r: Any) => r.id)],
    'limit 3, offset 2: rows 3 to 5; total before paging'
  );
  const counts = (await get({ kind: 'all', waiting: '1', limit: '0' })).payload;
  t.deepEqual(
    [counts.count, counts.total, counts.waitingCount, counts.requests],
    [0, pending.length, pending.length, []],
    'limit 0: the counts only (the navigation)'
  );
  t.equal(
    (await get({ kind: 'all' })).payload.limit,
    50,
    'the default page is 50'
  );
  const empty = (await get({ kind: 'all', limit: '', offset: '' })).payload;
  t.deepEqual(
    [empty.limit, empty.offset, empty.count],
    [50, 0, Math.min(50, all.total)],
    'limit= and offset= empty: the defaults, not a page of 0 (verifier-2 r101 note 2)'
  );

  // verifier-2 r101: a pending batch superseded waits for no one. The
  // till's re-request sets supersededBy on the batch it replaces (C2).
  const s1 = await sale('OV Alder', '2026-04-20', 1);
  const old = await batch([['SalesInvoice', s1]]);
  const before = (await get({ kind: 'all', limit: '0' })).payload.waitingCount;
  await fyo.db.update('AgentApprovalBatch', {
    name: old,
    supersededBy: n.batch,
  } as Any);
  const ids = async (q: Record<string, string>) =>
    (
      (await get({ kind: 'all', limit: '500', ...q })).payload.requests as Any[]
    ).map((r) => r.id);
  t.deepEqual(
    [
      (await ids({})).includes(old),
      (await ids({ waiting: '1' })).includes(old),
      (await ids({ decided: '1' })).includes(old),
      (await get({ kind: 'all', limit: '0' })).payload.waitingCount,
    ],
    [true, false, false, before - 1],
    'a pending batch superseded: in the full list only; waitingCount one less'
  );

  const both = await get({ kind: 'all', waiting: '1', decided: '1' });
  t.deepEqual(
    [both.status, both.payload.code, both.payload.details?.issues?.[0]?.field],
    [400, 'VALIDATION_ERROR', 'decided'],
    'waiting and decided together: refused'
  );
  const badOrder = await get({ kind: 'all', order: 'oldest' });
  t.deepEqual(
    [badOrder.status, badOrder.payload.code],
    [400, 'VALIDATION_ERROR'],
    'an unknown order: refused'
  );
  const badLimit = await get({ kind: 'all', limit: '501' });
  t.deepEqual(
    [badLimit.status, badLimit.payload.code],
    [400, 'VALIDATION_ERROR'],
    'limit above 500: refused'
  );
});

test("task 70: the inbox's Decided filters, the action filter, waiting=0, and the navigation's count from two reads", async (t) => {
  const reject = (id: string) =>
    decideApproval(
      fyo,
      id,
      {
        decision: 'reject',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'not this one',
      },
      APPROVER_TOKEN
    );
  // Rejected.
  const rejected = await ask(
    'SalesInvoice',
    await sale('OV Birch', '2026-05-02', 1)
  );
  await reject(rejected);
  // Approved, then its draft gone: approved, of no use now (unused).
  const goneDraft = await sale('OV Birch', '2026-05-03', 1);
  const unused = await ask('SalesInvoice', goneDraft);
  await approve(unused);
  await fyo.db.delete('SalesInvoice', goneDraft);
  // A single superseded (as asking again for changed content leaves it).
  const supSingle = await ask(
    'SalesInvoice',
    await sale('OV Cedar', '2026-05-04', 1)
  );
  await fyo.db.update('AgentApproval', {
    name: supSingle,
    status: 'superseded',
  } as Any);
  // A pending batch superseded.
  const supBatch = await batch([
    ['SalesInvoice', await sale('OV Cedar', '2026-05-05', 1)],
  ]);
  await fyo.db.update('AgentApprovalBatch', {
    name: supBatch,
    supersededBy: n.batch,
  } as Any);
  // A cancel waiting.
  const posted = await sale('OV Alder', '2026-05-06', 1);
  await post('SalesInvoice', posted);
  const cancel = await ask('SalesInvoice', posted, 'cancel');

  const list = async (q: Record<string, string>) =>
    (await get({ kind: 'all', limit: '500', ...q })).payload as Any;
  const ids = (a: Any) => (a.requests as Any[]).map((r) => r.id as string);
  const all = await list({});
  const [notWaiting, approved, unusedL, rejectedL, superseded] = [
    await list({ waiting: '0' }),
    await list({ waiting: '0', status: 'approved' }),
    await list({ waiting: '0', status: 'unused' }),
    await list({ waiting: '0', status: 'rejected' }),
    await list({ waiting: '0', status: 'superseded' }),
  ];
  t.deepEqual(
    [
      notWaiting.total,
      notWaiting.requests.some(
        (r: Any) => r.status === 'pending' && !r.supersededBy
      ),
      [rejected, unused, supSingle, supBatch].every((id) =>
        ids(notWaiting).includes(id)
      ),
    ],
    [all.total - all.waitingCount, false, true],
    'waiting=0: every row that does not wait (decided and superseded)'
  );
  t.deepEqual(
    [
      ids(rejectedL).includes(rejected),
      rejectedL.requests.every((r: Any) => r.status === 'rejected'),
    ],
    [true, true],
    'status=rejected: rejected only'
  );
  t.deepEqual(
    [
      ids(unusedL).includes(unused),
      unusedL.requests.every(
        (r: Any) => r.status === 'approved' && r.effectiveStatus === 'unused'
      ),
      ids(approved).includes(unused),
      approved.requests.every(
        (r: Any) => r.status === 'approved' && r.effectiveStatus === 'approved'
      ),
    ],
    [true, true, false, true],
    'status=unused: approved and of no use now; status=approved: approved and still to post (task 70 v2: its badge)'
  );
  t.deepEqual(
    ids(superseded).sort(),
    [
      supSingle,
      supBatch,
      ...ids(superseded).filter((id) => id !== supSingle && id !== supBatch),
    ].sort(),
    'status=superseded: the superseded single and the pending batch superseded'
  );
  t.ok(
    superseded.requests.every(
      (r: Any) =>
        r.status === 'superseded' ||
        (r.kind === 'batch' && r.supersededBy && r.status === 'pending')
    ) && ids(superseded).includes(supBatch),
    'status=superseded: nothing else'
  );
  const cancels = await list({ waiting: '1', action: 'cancel' });
  t.deepEqual(
    [
      ids(cancels).includes(cancel),
      cancels.requests.every((r: Any) => r.action === 'cancel'),
      cancels.total,
    ],
    [true, true, cancels.requests.length],
    'action=cancel with waiting=1: the waiting cancel requests only, filtered before paging'
  );

  // Task 70 v2 (Product/UX S3 1 on v1): the Decided filter finds the rows by
  // the word their badge shows (the effective status; a newer request for
  // the same document: Asked again), not by the stored status.
  // An approved batch another replaced before it posted: its badge says
  // Superseded, so it's under Superseded, not Approved.
  const approvedSup = await batch([
    ['SalesInvoice', await sale('OV Cedar', '2026-05-07', 1)],
  ]);
  await decideBatch(
    fyo,
    approvedSup,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  await fyo.db.update('AgentApprovalBatch', {
    name: approvedSup,
    supersededBy: n.batch,
  } as Any);
  // An approved single whose draft changed and was asked for again: a newer
  // request for the same document.
  const againDraft = await sale('OV Birch', '2026-05-08', 1);
  const againOld = await ask('SalesInvoice', againDraft);
  await approve(againOld);
  await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: againDraft,
    party: 'OV Birch',
    date: '2026-05-08',
    items: [svc(2, '100.00')],
  });
  const againNew = await ask('SalesInvoice', againDraft);
  const shownOf = (r: Any) => {
    const e =
      r.effectiveStatus && r.effectiveStatus !== r.status
        ? r.effectiveStatus
        : r.status;
    return r.askedAgainAs &&
      ['pending', 'approved', 'stale', 'unverifiable'].includes(e)
      ? 'asked-again'
      : e;
  };
  const decidedNow = await list({ waiting: '0' });
  const byShown = new Map<string, string[]>();
  for (const r of decidedNow.requests as Any[])
    byShown.set(shownOf(r), [...(byShown.get(shownOf(r)) ?? []), r.id]);
  const shownWords = [...byShown.keys()].sort();
  const filtered: Record<string, string[]> = {};
  for (const w of shownWords)
    filtered[w] = ids(await list({ waiting: '0', status: w }));
  t.deepEqual(
    shownWords.map((w) => [w, [...filtered[w]].sort()]),
    shownWords.map((w) => [w, [...byShown.get(w)!].sort()]),
    `each Decided filter finds exactly the rows whose badge says it (${shownWords.join(
      ', '
    )})`
  );
  const shownRow = (id: string) =>
    shownOf((decidedNow.requests as Any[]).find((r) => r.id === id) ?? {});
  t.deepEqual(
    [
      shownRow(approvedSup),
      ids(await list({ waiting: '0', status: 'superseded' })).includes(
        approvedSup
      ),
      ids(await list({ waiting: '0', status: 'approved' })).includes(
        approvedSup
      ),
    ],
    ['superseded', true, false],
    'an approved batch replaced before it posted: under Superseded (its badge), not Approved'
  );
  t.ok(
    againNew !== againOld &&
      (filtered[shownRow(againOld)] ?? []).includes(againOld),
    `an approved single asked for again: under its badge's word (${shownRow(
      againOld
    )})`
  );
  const posts = await list({ waiting: '0', status: 'posted' });
  t.ok(
    posts.total > 0 &&
      (posts.requests as Any[]).every((r) => shownOf(r) === 'posted'),
    'status=posted: the posted requests only (Approved keeps those still to post)'
  );
  const page = await get({
    kind: 'all',
    waiting: '0',
    status: 'approved',
    limit: '1',
    offset: '1',
  });
  t.deepEqual(
    [page.payload.count, page.payload.total, page.payload.requests[0]?.id],
    [
      Math.min(1, Math.max(0, approved.total - 1)),
      approved.total,
      ids(approved)[1],
    ],
    'a filter pages as the list does: total before paging'
  );

  // The navigation's count: two reads of names and statuses, nothing loaded.
  const waitingList = await list({ waiting: '1' });
  const db = fyo.db as Any;
  // Every read of the database during the count: which method, which table,
  // which fields and filters.
  const methods = ['getAllRaw', 'get', 'exists', 'getAll'] as const;
  const originals = Object.fromEntries(methods.map((k) => [k, db[k]]));
  const reads: string[] = [];
  for (const k of methods)
    db[k] = function (schema: string, ...rest: Any[]) {
      const o = rest[0] && typeof rest[0] === 'object' ? rest[0] : {};
      reads.push(
        `${k} ${schema} ${JSON.stringify(o.fields ?? null)} ${JSON.stringify(
          o.filters ?? null
        )}`
      );
      return originals[k].call(this, schema, ...rest);
    };
  let counted: Any;
  try {
    counted = (await get({ kind: 'all', waiting: '1', limit: '0' })).payload;
  } finally {
    for (const k of methods) db[k] = originals[k];
  }
  t.deepEqual(
    [counted.total, counted.waitingCount, counted.requests, reads.sort()],
    [
      waitingList.total,
      waitingList.total,
      [],
      [
        'getAllRaw AgentApproval ["name"] {"status":"pending"}',
        'getAllRaw AgentApprovalBatch ["name","supersededBy"] {"status":"pending"}',
      ],
    ],
    `waiting=1&limit=0: the count (${waitingList.total}) from two reads of the waiting rows' names, no record loaded`
  );
  const selfCount = (await get({ kind: 'all', selfApproved: '1', limit: '0' }))
    .payload;
  t.equal(
    selfCount.waitingCount,
    waitingList.total,
    'waitingCount is every waiting request, whatever the filter (selfApproved too)'
  );

  for (const [q, field] of [
    [{ status: 'pending' }, 'status'],
    [{ action: 'post' }, 'action'],
    [{ waiting: 'maybe' }, 'waiting'],
  ] as [Record<string, string>, string][]) {
    const bad = await get({ kind: 'all', ...q });
    t.deepEqual(
      [bad.status, bad.payload.code, bad.payload.details?.issues?.[0]?.field],
      [400, 'VALIDATION_ERROR', field],
      `${JSON.stringify(q)}: refused, naming ${field}`
    );
  }
});

test('the old lists carry the overview too', async (t) => {
  const singles = (await get({})).payload.approvals as Any[];
  const batches = (await get({ kind: 'batch' })).payload.batches as Any[];
  t.ok(
    singles.length > 0 &&
      batches.length > 0 &&
      [...singles, ...batches].every((r) => r.overview),
    'GET /api/approvals and ?kind=batch: each row has overview'
  );
  t.deepEqual(
    singles.find((r) => r.id === n.siAsk)?.overview.total,
    { amount: '200.00', currency: 'USD' },
    'the same overview as the detail'
  );
});

test('#77 (lead r130): viewTypes.ts has no runtime import, so the browser build can import it', async (t) => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'viewTypes.ts'),
    'utf8'
  );
  const froms = src.match(/^\s*(import|export)\b[^;]*?\bfrom\s/gm) ?? [];
  const bare = src.match(/^\s*import\s+['"]/gm) ?? [];
  t.deepEqual(
    [...froms.filter((l) => !/^\s*(import|export)\s+type\b/.test(l)), ...bare],
    [],
    'every import or re-export in its source is `import type` / `export type`'
  );
  const js = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  t.notOk(
    /\brequire\(|\bimport\(/.test(js),
    'its compiled output requires nothing'
  );
});

test('#77 (lead r141): viewTypes.ts typechecks alone under the UI settings: no other source file, no error', async (t) => {
  // A type re-export from the tools (even `export type … from`) passes the
  // pin above, but the UI's vue-tsc would then typecheck the tools and all
  // they import, under its own settings (202 errors on r141's probe).
  const file = path.join(__dirname, '..', 'viewTypes.ts');
  const ui = ts.readConfigFile(
    path.join(__dirname, '..', '..', 'ui', 'tsconfig.json'),
    (f) => ts.sys.readFile(f)
  );
  const options = ts.parseJsonConfigFileContent(
    ui.config,
    ts.sys,
    path.join(__dirname, '..', '..', 'ui')
  ).options;
  const program = ts.createProgram([file], options);
  t.deepEqual(
    program
      .getSourceFiles()
      .filter((f) => !program.isSourceFileDefaultLibrary(f))
      .map((f) => path.relative(path.join(__dirname, '..'), f.fileName)),
    ['viewTypes.ts'],
    'it reads no other source file'
  );
  t.deepEqual(
    ts
      .getPreEmitDiagnostics(program)
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
    [],
    'and has no error under the UI settings (strict)'
  );
});

test('B: a batch lists each document: its date, party, total and currency', async (t) => {
  const out = await get({ items: '1' }, n.batch);
  const items = out.payload.batch.items as Any[];
  t.deepEqual(
    items.map((i: Any) => [
      i.schemaName,
      i.isReturn,
      i.date,
      i.party,
      i.total,
      i.currency,
    ]),
    [
      ['SalesInvoice', false, '2026-04-03', 'OV Birch', '100.00', 'USD'],
      ['SalesInvoice', false, '2026-04-01', 'OV Alder', '200.00', 'USD'],
      ['SalesInvoice', false, '2026-04-02', 'OV Birch', '300.00', 'USD'],
      ['SalesInvoice', false, '2026-04-05', 'OV Cedar', '25.50', 'USD'],
    ],
    'in posting order, each as signed'
  );
  t.deepEqual(
    [items[0].name, items[3].name],
    [n.a, n.d],
    "each item's name is its document's (the page links it)"
  );
  const till = (await get({ items: '1' }, n.till)).payload.batch.items as Any[];
  const pay = till.find((i: Any) => i.schemaName === 'Payment');
  t.deepEqual(
    pay.settles.map((x: Any) => [x.schemaName, x.party, x.thisPayment]),
    [['SalesInvoice', 'OV Alder', pay.total]],
    "a till batch's payment item names the sale it pays"
  );
});

test("B: a payment's invoices: what each owes now, this payment, and after it (never below 0)", async (t) => {
  const detail = await one(n.payAsk);
  t.deepEqual(
    detail.settles,
    [
      {
        schemaName: 'SalesInvoice',
        name: n.si,
        party: 'OV Alder',
        date: '2026-03-02',
        grandTotal: '200.00',
        currency: 'USD',
        status: 'Submitted',
        paymentPosted: false,
        outstandingNow: '200.00',
        thisPayment: '150.00',
        outstandingAfter: '50.00',
        overpayment: null,
      },
    ],
    'the invoice it settles: owes 200.00 now, 50.00 after this 150.00'
  );
  const listed = ((await get({})).payload.approvals as Any[]).find(
    (r) => r.id === n.payAsk
  );
  t.equal(
    listed.settles,
    undefined,
    'the list leaves it out (read live, the detail only)'
  );

  const other = await write('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: n.si,
    date: '2026-03-09',
    amount: '100.00',
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
  });
  await post('Payment', other.payment.name);
  const after = (await one(n.payAsk)).settles[0];
  t.deepEqual(
    [
      after.outstandingNow,
      after.thisPayment,
      after.outstandingAfter,
      after.overpayment,
    ],
    ['100.00', '150.00', '0.00', '50.00'],
    'another payment posted since: owes 100.00 now; after this one 0.00, not -50.00; 50.00 beyond what is owed (verifier-2 r103 note 1)'
  );
});

test('B (verifier-2 r103): a payment posted is not taken off twice, in a single and in a batch', async (t) => {
  const settle = (s: Any) => [
    s.paymentPosted,
    s.outstandingNow,
    s.thisPayment,
    s.outstandingAfter,
  ];
  const owes = async (name: string) =>
    String(
      (
        (await fyo.db.getAllRaw('SalesInvoice', {
          fields: ['outstandingAmount'],
          filters: { name },
        })) as Any[]
      )[0].outstandingAmount
    );
  const pay = (invoice: string, amount: string) =>
    write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice,
      date: '2026-06-02',
      amount,
      cashAccount: 'Cash',
      paymentMethod: 'Cash',
    });

  // A single: 100.00 owed, a payment of 60.00.
  const inv = await sale('OV Birch', '2026-06-01', 1);
  await post('SalesInvoice', inv);
  const p = (await pay(inv, '60.00')).payment.name as string;
  const id = await ask('Payment', p);
  t.deepEqual(
    settle((await one(id)).settles[0]),
    [false, '100.00', '60.00', '40.00'],
    'a single, pending: owes 100.00 now, 40.00 after this 60.00'
  );
  await approve(id);
  await write('submit_document', { schemaName: 'Payment', name: p });
  t.deepEqual(
    [settle((await one(id)).settles[0]), Number(await owes(inv))],
    [[true, '40.00', '60.00', '40.00'], 40],
    'posted: owes 40.00 now, which already counts it; after 40.00, not 0.00'
  );
  // verifier-2 r104: posted, then cancelled, it counts as not posted again
  // (paymentPosted reads the payment: posted and not cancelled).
  const cancel = await write('request_approval', {
    schemaName: 'Payment',
    name: p,
    action: 'cancel',
  });
  await approve(cancel.approval.id);
  await write('cancel_document', { schemaName: 'Payment', name: p });
  t.deepEqual(
    [settle((await one(id)).settles[0]), Number(await owes(inv))],
    [[false, '100.00', '60.00', '40.00'], 100],
    'the payment cancelled: not posted again, owes 100.00; after it 40.00'
  );

  // A batch item: 100.00 owed, a payment of 30.00.
  const inv2 = await sale('OV Birch', '2026-06-01', 1);
  await post('SalesInvoice', inv2);
  const p2 = (await pay(inv2, '30.00')).payment.name as string;
  const b = await batch([['Payment', p2]]);
  const item = async () =>
    ((await get({ items: '1' }, b)).payload.batch.items as Any[])[0].settles[0];
  t.deepEqual(
    settle(await item()),
    [false, '100.00', '30.00', '70.00'],
    'a batch item, pending: owes 100.00 now, 70.00 after this 30.00'
  );
  await decideBatch(
    fyo,
    b,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  await write('submit_batch', { batchId: b });
  t.deepEqual(
    [settle(await item()), Number(await owes(inv2))],
    [[true, '70.00', '30.00', '70.00'], 70],
    'posted: owes 70.00 now; after 70.00, not 40.00'
  );
});

test("B: a cancel names its replacement: checked, shown apart from what's approved, unsigned", async (t) => {
  const old = await sale('OV Cedar', '2026-05-01', 2, '40.00');
  await post('SalesInvoice', old);
  const replacement = await sale('OV Cedar', '2026-05-02', 2, '45.00');
  const other = await sale('OV Alder', '2026-05-02', 1);
  const refusal = async (input: Record<string, unknown>) => {
    try {
      await write('request_approval', input);
    } catch (err) {
      return err as Any;
    }
    throw new Error('not refused');
  };
  const cancel = (r: Record<string, unknown>) => ({
    schemaName: 'SalesInvoice',
    name: old,
    action: 'cancel',
    replacement: r,
  });
  for (const [label, input] of [
    ['another party', cancel({ schemaName: 'SalesInvoice', name: other })],
    [
      'the cancelled document itself',
      cancel({ schemaName: 'SalesInvoice', name: old }),
    ],
    [
      'another type',
      cancel({ schemaName: 'PurchaseInvoice', name: replacement }),
    ],
    [
      'a document that does not exist',
      cancel({ schemaName: 'SalesInvoice', name: 'SINV-9999' }),
    ],
    [
      'on a submit',
      {
        schemaName: 'SalesInvoice',
        name: other,
        replacement: { schemaName: 'SalesInvoice', name: replacement },
      },
    ],
  ] as const) {
    const err = await refusal(input as Any);
    t.deepEqual(
      [err.code, err.details?.field],
      ['VALIDATION_ERROR', 'replacement'],
      `${label}: refused on replacement (${err.message})`
    );
  }
  t.equal(
    (
      await fyo.db.getAllRaw('AgentApproval', {
        fields: ['name'],
        filters: { referenceName: old, action: 'cancel' },
      })
    ).length,
    0,
    'no cancel was requested'
  );

  const req = await write(
    'request_approval',
    cancel({ schemaName: 'SalesInvoice', name: replacement })
  );
  const id = req.approval.id as string;
  const detail = await one(id);
  t.deepEqual(
    [detail.cancels, detail.replacement],
    [
      {
        schemaName: 'SalesInvoice',
        name: old,
        isReturn: false,
        date: '2026-05-01',
        party: 'OV Cedar',
        total: '80.00',
        currency: 'USD',
      },
      {
        schemaName: 'SalesInvoice',
        name: replacement,
        status: 'Draft',
        isReturn: false,
        date: '2026-05-02',
        party: 'OV Cedar',
        total: '90.00',
        currency: 'USD',
      },
    ],
    'the detail: what is cancelled, as signed; the replacement, read live'
  );
  t.equal(
    (await one(n.siAsk)).replacement,
    undefined,
    'a submit has no replacement field'
  );

  const second = await sale('OV Cedar', '2026-05-03', 1, '80.00');
  const again = await write(
    'request_approval',
    cancel({ schemaName: 'SalesInvoice', name: second })
  );
  t.deepEqual(
    [
      again.alreadyRequested,
      again.approval.id,
      (await one(id)).replacement.name,
    ],
    [true, id, second],
    'asked again while pending, naming another: the same request now names it'
  );

  await approve(id);
  // Lead r132 (verifier-2 r103 note 2): the replacement in force at the
  // decision (changed while pending, from the first to `second`) is in the
  // approver action log with the decision.
  const logged = async () =>
    (
      (
        (await handleApprovalsRequest(
          {
            method: 'GET',
            action: 'actions',
            query: {},
            body: undefined,
            headers: auth,
          },
          { getFyo: () => fyo }
        )) as Any
      ).payload.actions as Any[]
    ).filter((a) => a.detail?.approval === id);
  const atDecision = await logged();
  t.deepEqual(
    atDecision.map((a) => [
      a.action,
      a.approverId,
      a.detail.decision,
      a.detail.name,
      a.detail.replacement,
    ]),
    [
      [
        'decide_cancel',
        'human-1',
        'approve',
        old,
        { schemaName: 'SalesInvoice', name: second },
      ],
    ],
    'the decision is logged with the replacement in force then (second, not the first)'
  );
  const signedBefore = (await one(id)).decision.signatureValid;
  const kept = await write(
    'request_approval',
    cancel({ schemaName: 'SalesInvoice', name: replacement })
  );
  t.deepEqual(
    [kept.alreadyRequested, (await one(id)).replacement.name],
    [true, second],
    'once approved, asking again keeps what the approver saw'
  );
  await fyo.db.update('AgentApproval', {
    name: id,
    replacement: JSON.stringify({
      schemaName: 'SalesInvoice',
      name: replacement,
    }),
  } as Any);
  const tampered = await one(id);
  t.deepEqual(
    [signedBefore, tampered.decision.signatureValid, tampered.effectiveStatus],
    [true, true, 'approved'],
    'the replacement is not signed: changing it leaves the signature valid (the pointer, not the decision)'
  );
  t.deepEqual(
    (await logged()).map((a) => a.detail.replacement.name),
    [second],
    'the row changed after: the log still holds the one the approver saw'
  );
});

test('close', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(fyo, __filename);
  t.end();
});
