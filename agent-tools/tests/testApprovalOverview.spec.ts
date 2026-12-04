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
  const p = await overviewOf(await ask('Payment', n.pay));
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

test('close', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(fyo, __filename);
  t.end();
});
