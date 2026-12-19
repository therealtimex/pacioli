/**
 * Issue 237 round 1: duplicate bills and payments as control findings, in a
 * company outside Vietnam (company U of the plan; Vietnam's e-invoice key is
 * in testControlFindings237Vn.spec.ts).
 *
 * - DUPLICATE_BILL exact by the supplier's bill number ("INV-00457" and
 *   "inv 457"), across two supplier records with one tax id; likely (same
 *   supplier, currency and total, seller's dates at most 7 days apart: 7
 *   days is one, 8 is not; transitively); not when the bills name different
 *   receipts; resolved by a cancel.
 * - DUPLICATE_PAYMENT: same supplier and amount, 3 days apart, money on
 *   account; resolved when the supplier's amount on account is back to 0.
 * - Never blocking (check 9): the draft answers, approval views and batch
 *   carry `controlFindings` as information; nothing is refused; an approval
 *   requested before the duplicate appeared keeps its contentHash and posts;
 *   the posting gate, approvals and core never import the module.
 * - Read-only (check 11): reading the log writes no row.
 * - get_period_close_check's reminder; `ready` is unchanged.
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
import fs from 'fs';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval, getApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch, describeBatch, getBatch } from '../batches';
import { fingerprintOf } from '../controls/duplicates';
import { setControlFindingsFaultForTests } from '../controls/findings';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-237-control-findings';
const HUMAN = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const PI = 'PurchaseInvoice';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `t237-${tool}-${++seq}`,
    agentId: 't237-agent',
    reason: '237 test',
    ...input,
  });
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await read(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error(`${tool} did not fail`);
}
const bill = (
  party: string,
  date: string,
  rate: string,
  extra: Record<string, unknown> = {}
) =>
  write('create_draft_purchase_invoice', {
    party,
    date,
    items: [{ item: 'CC Service', quantity: 1, rate, tax: null }],
    ...extra,
  });
async function approve(schemaName: string, name: string, action?: string) {
  const req = await write('request_approval', {
    schemaName,
    name,
    ...(action ? { action } : {}),
  });
  await decideApproval(
    fyo,
    req.approval.id,
    { decision: 'approve', ...HUMAN },
    APPROVER_TOKEN
  );
  return req.approval;
}
async function post(schemaName: string, name: string) {
  await approve(schemaName, name);
  return write('submit_document', { schemaName, name });
}
const log = (
  fromDate: string,
  toDate: string,
  extra: Record<string, unknown> = {}
) => read('get_control_findings', { fromDate, toDate, ...extra });
const names = (f: Any) => f.subject.map((s: Any) => s.name);
const approvalView = async (id: string) =>
  (
    (await handleApprovalsRequest(
      {
        method: 'GET',
        id,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    )) as Any
  ).payload.approval;
const decideHttp = async (id: string) =>
  (await handleApprovalsRequest(
    {
      method: 'POST',
      id,
      action: 'decide',
      body: { decision: 'approve', ...HUMAN },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => fyo }
  )) as Any;
const onAccount = async (party: string, date: string, amount: string) => {
  // A payment out on account (no bill): Cr cash, Dr the payable.
  const doc = fyo.doc.getNewDoc('Payment', {
    party,
    date,
    paymentType: 'Pay',
    paymentMethod: 'Cash',
    account: 'Cash',
    paymentAccount: 'Creditors',
    amount: fyo.pesa(amount),
  });
  await doc.sync();
  await post('Payment', doc.name as string);
  return doc.name as string;
};

test('setup: a US company, suppliers (two records share a tax id), a service', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Controls Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_party', {
    name: 'CC Supplier',
    role: 'Supplier',
    taxId: '98-7654321',
  });
  await write('create_party', {
    name: 'CC Supplier Inc',
    role: 'Supplier',
    taxId: '98-7654321',
  });
  await write('create_party', { name: 'CC Other', role: 'Supplier' });
  // Without a tax id too: never one supplier with CC Other.
  await write('create_party', { name: 'CC Third', role: 'Supplier' });
  await write('create_party', { name: 'CC Cust', role: 'Customer' });
  await write('create_item', {
    name: 'CC Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  await write('create_item', {
    name: 'CC Part',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    tax: null,
    trackItem: true,
  });
  t.pass('ready');
});

let a = '';
let b = '';
let reqA: Any;

test('exact by bill number: "INV-00457" then "inv 457"; the second answer warns, nothing is refused', async (t) => {
  const first = await bill('CC Supplier', '2026-03-02', '120.00', {
    supplierReference: 'INV-00457',
  });
  a = first.name;
  t.notOk('controlFindings' in first, 'the first bill: no key at all');
  reqA = await write('request_approval', { schemaName: PI, name: a });
  const second = await bill('CC Supplier', '2026-03-20', '130.00', {
    supplierReference: 'inv 457',
  });
  b = second.name;
  t.deepEqual(
    second.controlFindings?.map((f: Any) => [
      f.rule,
      f.strength,
      f.others,
      f.matchedBy,
    ]),
    [['DUPLICATE_BILL', 'exact', [a], ['billNumber']]],
    'the second bill is drafted, with an exact finding naming the first (a different total and 18 days apart)'
  );
  t.match(
    second.controlFindings[0].reason.en,
    /look like the same bill: the same supplier’s bill number|look like the same bill: the same supplier's bill number/,
    'its reason in English'
  );
  t.ok(second.controlFindings[0].reason.vi.length > 0, 'and in Vietnamese');
  const upd = await write('update_draft_invoice', {
    schemaName: PI,
    name: a,
    party: 'CC Supplier',
    date: '2026-03-02',
    items: [{ item: 'CC Service', quantity: 1, rate: '120.00', tax: null }],
  });
  t.deepEqual(
    upd.controlFindings?.map((f: Any) => f.others),
    [[b]],
    'update_draft_invoice on the first now warns too'
  );
  t.equal(upd.changed, false, 'and the update changed nothing');
  t.end();
});

test('never blocking: the approval asked before the duplicate keeps its hash and posts; the view warns outside the signed content', async (t) => {
  const before = (await getApproval(fyo, reqA.approval.id))!;
  t.equal(
    before.contentHash,
    reqA.approval.contentHash,
    'the contentHash is the one requested before B existed'
  );
  const view = await approvalView(reqA.approval.id);
  t.deepEqual(
    view.controlFindings?.map((f: Any) => [f.rule, f.others]),
    [['DUPLICATE_BILL', [b]]],
    'the approval view shows the finding'
  );
  t.notOk(
    JSON.stringify(view.snapshot ?? {}).includes('controlFindings'),
    'not in the signed snapshot'
  );
  const decided = await decideHttp(reqA.approval.id);
  t.deepEqual(
    [
      decided.status,
      decided.payload.approval.status,
      decided.payload.approval.controlFindings?.map((f: Any) => f.others),
    ],
    [200, 'approved', [[b]]],
    'the decide answer shows it too'
  );
  const done = await write('submit_document', { schemaName: PI, name: a });
  t.equal(done.name ?? done.document?.name ?? a, a, 'it posts');
  t.equal(
    ((await fyo.db.get(PI, a, ['submitted'])) as Any).submitted,
    true,
    'posted'
  );
  t.end();
});

test('a batch counts its documents with findings and lines each one', async (t) => {
  const c = await bill('CC Other', '2026-03-03', '15.00');
  const req = await write('request_batch_approval', {
    documents: [
      { schemaName: PI, name: b },
      { schemaName: PI, name: c.name },
    ],
  });
  const view = (await describeBatch(fyo, (await getBatch(fyo, req.batch.id))!, {
    items: true,
    checkCurrent: true,
  })) as Any;
  t.deepEqual(
    view.controlFindings,
    { documents: 1 },
    'one document with a finding'
  );
  t.deepEqual(
    view.items.map((i: Any) => [
      i.name,
      i.controlFindings?.map((f: Any) => f.others) ?? null,
    ]),
    [
      [b, [[a]]],
      [c.name, null],
    ],
    'the item line names the other bill; a clean item has no key'
  );
  const without = (await describeBatch(
    fyo,
    (await getBatch(fyo, req.batch.id))!,
    { items: false }
  )) as Any;
  t.notOk('controlFindings' in without, 'not read without the items');
  await decideBatch(
    fyo,
    req.batch.id,
    { decision: 'reject', ...HUMAN },
    APPROVER_TOKEN
  );
  await write('discard_draft', { schemaName: PI, name: c.name });
  t.end();
});

test('the same number under a second supplier record with the same tax id: exact, both records named', async (t) => {
  const x = await bill('CC Supplier Inc', '2026-03-25', '77.00', {
    supplierReference: 'INV 457',
  });
  const f = x.controlFindings?.[0];
  t.deepEqual(
    [f?.strength, [...(f?.others ?? [])].sort()],
    ['exact', [a, b].sort()],
    'joined to both bills by the tax id'
  );
  t.deepEqual(
    f?.suppliers,
    ['CC Supplier', 'CC Supplier Inc'],
    'the draft answer names the two supplier records'
  );
  const out = await log('2026-03-01', '2026-03-31');
  const g = out.findings.find((h: Any) => names(h).includes(x.name));
  t.deepEqual(
    g.suppliers,
    ['CC Supplier', 'CC Supplier Inc'],
    'the finding names the two supplier records'
  );
  t.match(g.reason.en, /supplier may be entered twice/, 'and says so');
  await write('discard_draft', { schemaName: PI, name: x.name });
  // Likely across the two records: no numbers, the same total, 2 days apart.
  const l1 = await bill('CC Supplier', '2026-03-26', '88.00');
  const l2 = await bill('CC Supplier Inc', '2026-03-28', '88.00');
  t.deepEqual(
    l2.controlFindings?.map((f: Any) => [f.strength, f.others]),
    [['likely', [l1.name]]],
    'likely by the shared tax id, though the parties differ'
  );
  for (const n of [l1.name, l2.name])
    await write('discard_draft', { schemaName: PI, name: n });
  t.end();
});

let c1 = '';
let c2 = '';

test('likely: same supplier and total, 7 days apart is one, 8 is not; transitive; different receipts never match', async (t) => {
  c1 = (await bill('CC Other', '2026-04-01', '200.00')).name;
  const late = await bill('CC Other', '2026-04-09', '200.00');
  t.notOk('controlFindings' in late, '8 days apart: no finding');
  const mid = await bill('CC Other', '2026-04-08', '200.00');
  c2 = mid.name;
  t.deepEqual(
    mid.controlFindings?.map((f: Any) => [f.strength, [...f.others].sort()]),
    [['likely', [c1, late.name].sort()]],
    '7 days from the first and 1 from the last: one likely group of three (transitive)'
  );
  await write('discard_draft', { schemaName: PI, name: late.name });
  // Two suppliers, neither with a tax id: never one supplier.
  const o = await bill('CC Other', '2026-04-20', '250.00');
  const th = await bill('CC Third', '2026-04-21', '250.00');
  t.notOk(
    'controlFindings' in th,
    'the same total a day apart from another supplier, neither with a tax id: no finding'
  );
  t.notOk(
    (await log('2026-04-01', '2026-04-30')).findings.some((f: Any) =>
      names(f).includes(th.name)
    ),
    'nor in the period’s log (it reads every supplier)'
  );
  for (const n of [o.name, th.name])
    await write('discard_draft', { schemaName: PI, name: n });
  const r1 = await bill('CC Other', '2026-04-15', '300.00');
  const r2 = await bill('CC Other', '2026-04-16', '300.00');
  t.ok(r2.controlFindings, 'two 300.00 bills a day apart: likely');
  // Two receipts, each bill naming one (written by a helper: this round
  // only reads the link).
  const receipt = async (date: string) =>
    (
      await write('create_draft_purchase_receipt', {
        party: 'CC Other',
        date,
        items: [
          {
            item: 'CC Part',
            quantity: 1,
            rate: '300.00',
            location: (await read('get_inventory_settings')).defaultLocation,
          },
        ],
      })
    ).name as string;
  const g1 = await receipt('2026-04-15');
  const g2 = await receipt('2026-04-16');
  await fyo.db.update(PI, { name: r1.name, backReference: g1 });
  await fyo.db.update(PI, { name: r2.name, backReference: g2 });
  // And two bills made from different purchase orders.
  const order = async (date: string) =>
    (
      await write('create_draft_purchase_order', {
        party: 'CC Other',
        date,
        items: [{ item: 'CC Service', quantity: 1, rate: '400.00', tax: null }],
      })
    ).name as string;
  const o1 = await order('2026-04-17');
  const o2 = await order('2026-04-18');
  const b1 = await bill('CC Other', '2026-04-17', '400.00');
  const b2 = await bill('CC Other', '2026-04-18', '400.00');
  t.ok(b2.controlFindings, 'two 400.00 bills a day apart: likely');
  await fyo.db.update(PI, { name: b1.name, order: o1 });
  await fyo.db.update(PI, { name: b2.name, order: o2 });
  const out = await log('2026-04-01', '2026-04-30');
  t.deepEqual(
    out.findings.map((f: Any) => [f.strength, names(f)]),
    [['likely', [c1, c2]]],
    'naming different receipts, or different orders: no finding; the 200.00 pair stays'
  );
  // One naming a receipt and the other none still match; a cancelled
  // receipt names no bill.
  const s1 = await bill('CC Other', '2026-04-22', '350.00');
  const s2 = await bill('CC Other', '2026-04-23', '350.00');
  const g3 = await receipt('2026-04-22');
  const g4 = await receipt('2026-04-23');
  await fyo.db.update('PurchaseReceipt', { name: g3, backReference: s1.name });
  await fyo.db.update('PurchaseReceipt', {
    name: g4,
    backReference: s2.name,
    cancelled: true,
  });
  t.deepEqual(
    (await log('2026-04-01', '2026-04-30')).findings.map((f: Any) => [
      f.strength,
      names(f),
    ]),
    [
      ['likely', [c1, c2]],
      ['likely', [s1.name, s2.name]],
    ],
    'one bill with a receipt, the other with none (its receipt cancelled): still likely'
  );
  await fyo.db.update('PurchaseReceipt', { name: g4, cancelled: false });
  // The receipts first: a receipt naming a bill holds it.
  for (const n of [g3, g4])
    await write('discard_draft', { schemaName: 'PurchaseReceipt', name: n });
  for (const n of [s1.name, s2.name])
    await write('discard_draft', { schemaName: PI, name: n });
  for (const n of [b1.name, b2.name])
    await write('discard_draft', { schemaName: PI, name: n });
  // The draft orders stay: discard_draft takes no order, and they touch no bill.
  for (const n of [r1.name, r2.name])
    await write('discard_draft', { schemaName: PI, name: n });
  for (const n of [g1, g2])
    await write('discard_draft', { schemaName: 'PurchaseReceipt', name: n });
  t.end();
});

test('resolved by a cancel: listed with status all, its documents named, fingerprint unchanged', async (t) => {
  const open = (await log('2026-04-01', '2026-04-30')).findings[0];
  t.deepEqual(
    [open.facts, open.fingerprint],
    [
      {
        supplier: { party: 'CC Other' },
        currency: 'USD',
        total: '200.00',
        days: 7,
      },
      fingerprintOf(
        'DUPLICATE_BILL/likely',
        [c1, c2],
        [{ party: 'CC Other' }, 'USD', '200.00']
      ),
    ],
    'a likely fingerprint: rule and strength, sorted names, supplier, currency and total'
  );
  await post(PI, c1);
  await post(PI, c2);
  const stillOpen = (await log('2026-04-01', '2026-04-30')).findings[0];
  t.equal(
    stillOpen.fingerprint,
    open.fingerprint,
    'posting changes no fingerprint'
  );
  await approve(PI, c2, 'cancel');
  await write('cancel_document', { schemaName: PI, name: c2 });
  const out = await log('2026-04-01', '2026-04-30');
  t.deepEqual(out.findings, [], 'open (the default): none');
  t.deepEqual(
    out.counts.DUPLICATE_BILL,
    { open: 0, dismissed: 0, resolved: 1 },
    'counted resolved'
  );
  const all = await log('2026-04-01', '2026-04-30', { status: 'all' });
  t.deepEqual(
    all.findings.map((f: Any) => [f.status, f.fingerprint, f.resolvedBy]),
    [['resolved', open.fingerprint, [{ schemaName: PI, name: c2 }]]],
    'status all: resolved by the cancelled bill'
  );
  t.end();
});

test('resolved by a full debit note; a resolved finding is not shown beside its documents', async (t) => {
  const d1 = (await bill('CC Other', '2026-06-01', '60.00')).name;
  const d2 = (await bill('CC Other', '2026-06-03', '60.00')).name;
  await post(PI, d1);
  await post(PI, d2);
  const dn = await write('create_draft_credit_note', {
    returnReason: 'Billed twice (test)',
    invoiceType: PI,
    invoice: d2,
    date: '2026-06-10',
  });
  t.deepEqual(
    (await log('2026-06-01', '2026-06-30')).findings.map(names),
    [[d1, d2]],
    'a draft debit note returns nothing yet: still open'
  );
  await post(PI, dn.name);
  const june = await log('2026-06-01', '2026-06-30', { status: 'all' });
  t.deepEqual(
    june.findings.map((f: Any) => [
      f.status,
      names(f),
      f.subject.map((x: Any) => x.state),
      f.resolvedBy,
    ]),
    [
      [
        'resolved',
        [d1, d2],
        ['posted', 'returned'],
        [{ schemaName: PI, name: dn.name }],
      ],
    ],
    'the second returned in full by its debit note: resolved by it (the note itself is no bill here)'
  );
  const req = await write('request_approval', {
    schemaName: PI,
    name: d1,
    action: 'cancel',
  });
  t.notOk(
    'controlFindings' in (await approvalView(req.approval.id)),
    'the first one’s cancel approval: no finding beside it (resolved)'
  );
  t.end();
});

let p1 = '';
let p2 = '';

test('DUPLICATE_PAYMENT: the bill paid, then the same amount again on account 2 days later', async (t) => {
  const h = await bill('CC Other', '2026-05-04', '500.00');
  await post(PI, h.name);
  const pay = await write('create_draft_payment', {
    invoiceType: PI,
    invoice: h.name,
    amount: '500.00',
    date: '2026-05-05',
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
  });
  p1 = pay.payment?.name ?? pay.name;
  await post('Payment', p1);
  const doc = fyo.doc.getNewDoc('Payment', {
    party: 'CC Other',
    date: '2026-05-07',
    paymentType: 'Pay',
    paymentMethod: 'Cash',
    account: 'Cash',
    paymentAccount: 'Creditors',
    amount: fyo.pesa('500'),
  });
  await doc.sync();
  p2 = doc.name as string;
  const posted = await post('Payment', p2);
  t.deepEqual(
    posted.controlFindings?.map((f: Any) => [f.rule, f.others]) ?? null,
    null,
    'submit_document adds nothing (only the draft tools warn)'
  );
  const out = await log('2026-05-01', '2026-05-31', {
    rules: ['DUPLICATE_PAYMENT'],
  });
  t.deepEqual(
    out.findings.map((f: Any) => [
      f.status,
      names(f),
      f.subject.map((s: Any) => s.unallocated),
      f.facts,
    ]),
    [
      [
        'open',
        [p1, p2].sort(),
        [p1, p2].sort().map((n) => (n === p2 ? '500.00' : '0.00')),
        { party: 'CC Other', amount: '500.00', days: 2 },
      ],
    ],
    'one open finding: 2 days apart, 500.00 of the second on account'
  );
  t.equal(
    out.findings[0].fingerprint,
    fingerprintOf('DUPLICATE_PAYMENT', [p1, p2], ['CC Other', '500.00']),
    'the fingerprint: rule, sorted names, party and amount'
  );
  t.match(out.findings[0].reason.en, /look like one payment made twice/);
  const req = await write('request_approval', {
    schemaName: 'Payment',
    name: p2,
    action: 'cancel',
  });
  const view = await approvalView(req.approval.id);
  t.deepEqual(
    view.controlFindings?.map((f: Any) => f.others),
    [[p1]],
    'the cancel approval of the second shows it'
  );
  t.end();
});

test('resolved when the supplier pays the money on account back; the refund (stored as Pay) never joins', async (t) => {
  // A supplier's refund: the core stores it as "Pay" (the type follows the
  // party's role); Dr cash, Cr the payable. Dated a day after the second.
  const doc = fyo.doc.getNewDoc('Payment', {
    party: 'CC Other',
    date: '2026-05-08',
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: 'Creditors',
    paymentAccount: 'Cash',
    amount: fyo.pesa('500'),
  });
  await doc.sync();
  await post('Payment', doc.name as string);
  const before = await log('2026-05-01', '2026-05-07', {
    rules: ['DUPLICATE_PAYMENT'],
    status: 'all',
  });
  t.deepEqual(
    before.findings.map((f: Any) => f.status),
    ['open'],
    'read to 7 May (before the refund): still open'
  );
  // After the read's end: paid again by a journal entry and refunded, so
  // the amount on account at 31 May stays 0; neither is listed as at then.
  const je = await write('create_draft_journal_entry', {
    date: '2026-06-02',
    entryType: 'Journal Entry',
    lines: [
      { account: 'Creditors', debit: '40.00', party: 'CC Other' },
      { account: 'Cash', credit: '40.00' },
    ],
  });
  await post('JournalEntry', je.name);
  const back = fyo.doc.getNewDoc('Payment', {
    party: 'CC Other',
    date: '2026-06-03',
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: 'Creditors',
    paymentAccount: 'Cash',
    amount: fyo.pesa('40'),
  });
  await back.sync();
  await post('Payment', back.name as string);
  const after = await log('2026-05-01', '2026-05-31', {
    rules: ['DUPLICATE_PAYMENT'],
    status: 'all',
  });
  t.deepEqual(
    after.findings.map((f: Any) => [f.status, names(f), f.resolvedBy]),
    [
      [
        'resolved',
        [p1, p2].sort(),
        [{ schemaName: 'Payment', name: doc.name }],
      ],
    ],
    'read to 31 May: resolved by the refund, which is not one of the pair'
  );
  t.end();
});

test('the log: rule set, population, cannotCheck, filters; refusals', async (t) => {
  const out = await log('2026-03-01', '2026-03-31', { status: 'all' });
  t.deepEqual(
    out.ruleSet.map((r: Any) => [r.rule, r.version, r.settings]),
    [
      ['DUPLICATE_BILL', 1, { likelyDays: 7 }],
      ['DUPLICATE_PAYMENT', 1, { days: 3 }],
      [
        'UNSUPPORTED_MANUAL_JE',
        1,
        {
          periodEndDays: 3,
          postedLateDays: 10,
          roundUnit: { VND: 1000000, other: 1000 },
          minDescription: 10,
          seldomUsedMax: 2,
          lookbackDays: 365,
        },
      ],
      ['UNUSUAL_PAIR', 1, { lookbackDays: 365, minHistoryDays: 90 }],
      [
        'PRICE_CREEP',
        1,
        {
          jumpPercent: 10,
          jumpOf: 3,
          driftPercent: 15,
          driftMinDays: 180,
          lookbackDays: 365,
        },
      ],
    ],
    'versions and settings (round 2 adds three rules)'
  );
  t.deepEqual(
    out.population,
    {
      purchaseInvoices: { examined: 2, drafts: 1 },
      payments: { examined: 0 },
      journalEntries: {
        total: 0,
        classes: [
          { class: 'manual', by: 'agent', count: 0 },
          { class: 'manual', by: 'person', count: 0 },
          { class: 'unknown', count: 0 },
        ],
        manualOrUnknown: { examined: 0, supported: 0, openingEntries: 0 },
      },
      purchaseInvoiceLines: { examined: 1 },
    },
    "March's bills: A posted, B a draft; no journal entry; A's one line"
  );
  t.deepEqual(out.cannotCheck, {}, 'both have a bill number');
  const april = await log('2026-04-01', '2026-04-30');
  t.deepEqual(
    april.cannotCheck,
    { DUPLICATE_BILL: [{ reason: 'noSupplierBillNumber', count: 1 }] },
    'April: the live bill without a number (the cancelled one is not counted)'
  );
  const one = await log('2026-03-01', '2026-05-31', {
    document: b,
    status: 'all',
  });
  t.deepEqual(one.findings.map(names), [[a, b]], 'document: only its findings');
  const rules = await log('2026-03-01', '2026-05-31', {
    rules: ['DUPLICATE_PAYMENT'],
  });
  t.deepEqual(
    rules.findings,
    [],
    'rules: payments only (resolved, so none open)'
  );
  t.deepEqual(
    rules.counts.DUPLICATE_BILL,
    { open: 1, dismissed: 0, resolved: 1 },
    'counts stay whole'
  );
  const bad = await fails('get_control_findings', {
    fromDate: '2026-03-31',
    toDate: '2026-03-01',
  });
  t.equal(bad.code, 'VALIDATION_ERROR', 'toDate before fromDate');
  const rule = await fails('get_control_findings', {
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
    rules: ['SPLIT_PURCHASE'],
  });
  t.equal(rule.code, 'VALIDATION_ERROR', 'a rule that does not exist');
  t.end();
});

test('read-only: reading writes no row; the same books give the same answer', async (t) => {
  const tables = [
    'PurchaseInvoice',
    'Payment',
    'JournalEntry',
    'AgentApproval',
    'AgentToolCall',
  ];
  const count = async () =>
    Promise.all(
      tables.map(async (s) => (fyo.schemaMap[s] ? await fyo.db.count(s) : -1))
    );
  const before = await count();
  const one = await log('2026-01-01', '2026-12-31', { status: 'all' });
  const two = await log('2026-01-01', '2026-12-31', { status: 'all' });
  t.deepEqual(await count(), before, 'no row written');
  t.equal(JSON.stringify(two), JSON.stringify(one), 'byte-identical');
  t.end();
});

test('the close check reminds; ready is unchanged', async (t) => {
  const march = await read('get_period_close_check', {
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
  });
  t.deepEqual(
    march.openControlFindings,
    { count: 1, rules: { DUPLICATE_BILL: 1 } },
    'March: one open finding'
  );
  t.equal(march.ready, false, 'ready is false for its draft (B), as before');
  const jan = await read('get_period_close_check', {
    fromDate: '2026-01-01',
    toDate: '2026-01-31',
  });
  t.notOk('openControlFindings' in jan, 'January: no key');
  t.equal(jan.ready, true, 'and ready');
  const june = await read('get_period_close_check', {
    fromDate: '2026-06-01',
    toDate: '2026-06-30',
  });
  t.deepEqual(
    june.openControlFindings,
    { count: 1, rules: { UNSUPPORTED_MANUAL_JE: 1 } },
    'June: the duplicate bill is resolved, so not counted; the manual entry of 2 June (nothing attached) is'
  );
  t.end();
});

test('payments: 3 days apart is one, 4 is not; a cancelled payment is not examined', async (t) => {
  const x1 = await onAccount('CC Third', '2026-07-01', '70');
  const x2 = await onAccount('CC Third', '2026-07-04', '70');
  await onAccount('CC Third', '2026-07-10', '80');
  await onAccount('CC Third', '2026-07-14', '80');
  const x5 = await onAccount('CC Third', '2026-07-20', '90');
  await approve('Payment', x5, 'cancel');
  await write('cancel_document', { schemaName: 'Payment', name: x5 });
  const july = await log('2026-07-01', '2026-07-31', {
    rules: ['DUPLICATE_PAYMENT'],
  });
  t.deepEqual(
    july.findings.map((f: Any) => [names(f), f.facts.days]),
    [[[x1, x2].sort(), 3]],
    '70.00 three days apart: one; 80.00 four days apart: none'
  );
  t.deepEqual(
    july.population.payments,
    { examined: 4 },
    'the cancelled payment is not examined'
  );
  t.end();
});

test('S2-1: payments out to a customer on the payable account are no supplier payments; nothing is refused', async (t) => {
  // A bank line's refund to a customer, on the payable account (the
  // path testAgentTools pins): Cr cash, Dr Creditors, party a Customer.
  const out = async (date: string) => {
    const doc = fyo.doc.getNewDoc('Payment', {
      party: 'CC Cust',
      date,
      paymentType: 'Receive',
      paymentMethod: 'Cash',
      account: 'Cash',
      paymentAccount: 'Creditors',
      amount: fyo.pesa('30'),
    });
    await doc.sync();
    await post('Payment', doc.name as string);
    return doc.name as string;
  };
  await out('2026-08-03');
  const y2 = await out('2026-08-05');
  const aug = await log('2026-08-01', '2026-08-31', { status: 'all' });
  t.deepEqual(
    [aug.findings, aug.population.payments],
    [[], { examined: 0 }],
    'August: read, with no finding and no payment examined'
  );
  t.ok(
    (await log('2026-01-01', '2026-12-31')).findings,
    'the whole year is read'
  );
  for (const [fromDate, toDate] of [
    ['2026-08-01', '2026-08-31'],
    ['2026-09-01', '2026-09-30'],
  ]) {
    const close = await read('get_period_close_check', { fromDate, toDate });
    t.deepEqual(
      [
        'openControlFindings' in close,
        'controlFindingsUnavailable' in close,
        typeof close.ready,
      ],
      [false, false, 'boolean'],
      `the close check for ${fromDate.slice(0, 7)} answers, with no finding`
    );
  }
  const req = await write('request_approval', {
    schemaName: 'Payment',
    name: y2,
    action: 'cancel',
  });
  const view = await handleApprovalsRequest(
    {
      method: 'GET',
      id: req.approval.id,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => fyo }
  );
  t.deepEqual(
    [
      (view as Any).status,
      'controlFindings' in (view as Any).payload.approval,
      'controlFindingsUnavailable' in (view as Any).payload.approval,
    ],
    [200, false, false],
    'the cancel approval of the second opens, with no finding'
  );
  await decideApproval(
    fyo,
    req.approval.id,
    { decision: 'reject', ...HUMAN },
    APPROVER_TOKEN
  );
  t.end();
});

test('verifier 237 r1 S4-1: a supplier with role Both paid twice on account is one', async (t) => {
  await write('create_party', { name: 'CC Both', role: 'Both' });
  const p1 = await onAccount('CC Both', '2026-10-05', '75.00');
  const p2 = await onAccount('CC Both', '2026-10-07', '75.00');
  const out = await log('2026-10-01', '2026-10-31', {
    rules: ['DUPLICATE_PAYMENT'],
  });
  t.deepEqual(
    out.findings.map((f: Any) => [f.rule, names(f)]),
    [['DUPLICATE_PAYMENT', [p1, p2]]],
    'one finding, both payments (role Both counts as a supplier)'
  );
  t.end();
});

test('the findings code failing never fails its host: each answers as without findings, plus the unavailable line', async (t) => {
  const LINE = 'control findings unavailable: TEST_FAULT';
  // A duplicate of B, so each host would otherwise show a finding.
  const dup = await bill('CC Supplier', '2026-03-04', '15.00', {
    supplierReference: 'INV-00457',
  });
  t.ok(dup.controlFindings, 'before the fault: the finding');
  const req = await write('request_approval', {
    schemaName: PI,
    name: dup.name,
  });
  // A sales invoice: no check reads it (Product/UX 237 r2 S4-1).
  const sale = await write('create_draft_sales_invoice', {
    party: 'CC Cust',
    date: '2026-03-04',
    items: [{ item: 'CC Service', quantity: 1, rate: '15.00', tax: null }],
  });
  const askSale = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: sale.name,
  });
  setControlFindingsFaultForTests(
    Object.assign(new Error('forced (test)'), { code: 'TEST_FAULT' })
  );
  try {
    const drafted = await bill('CC Supplier', '2026-03-05', '15.00', {
      supplierReference: 'INV-00457',
    });
    t.deepEqual(
      [drafted.controlFindings, drafted.controlFindingsUnavailable],
      [undefined, LINE],
      'create_draft_purchase_invoice: the draft, and the line'
    );
    t.ok(
      await fyo.db.exists(PI, drafted.name),
      'the draft is saved all the same'
    );
    const updated = await write('update_draft_invoice', {
      schemaName: PI,
      name: drafted.name,
      party: 'CC Supplier',
      date: '2026-03-06',
      items: [{ item: 'CC Service', quantity: 1, rate: '15.00', tax: null }],
    });
    t.deepEqual(
      [updated.controlFindings, updated.controlFindingsUnavailable],
      [undefined, LINE],
      'update_draft_invoice: the same'
    );
    const view = await approvalView(req.approval.id);
    t.deepEqual(
      [view.contentHash, view.controlFindings, view.controlFindingsUnavailable],
      [req.approval.contentHash, undefined, LINE],
      'the approval view: as without findings, plus the line'
    );
    t.notOk(
      'controlFindingsUnavailable' in (await approvalView(askSale.approval.id)),
      'a sales invoice’s approval: no line (no check reads its type)'
    );
    const batch = await write('request_batch_approval', {
      documents: [{ schemaName: PI, name: drafted.name }],
    });
    const bview = (await describeBatch(
      fyo,
      (await getBatch(fyo, batch.batch.id))!,
      { items: true, checkCurrent: true }
    )) as Any;
    t.deepEqual(
      [
        bview.controlFindings,
        bview.controlFindingsUnavailable,
        bview.controlFindingsNotChecked,
        bview.items[0].controlFindingsUnavailable,
      ],
      [undefined, LINE, { documents: 1, all: true }, LINE],
      'a batch: on the batch (every checked document) and on its item'
    );
    await decideBatch(
      fyo,
      batch.batch.id,
      { decision: 'reject', ...HUMAN },
      APPROVER_TOKEN
    );
    const decided = await decideHttp(req.approval.id);
    t.deepEqual(
      [
        decided.status,
        decided.payload.approval.status,
        decided.payload.approval.controlFindingsUnavailable,
      ],
      [200, 'approved', LINE],
      'the decide answer: the decision is saved and answered, with the line'
    );
    const close = await read('get_period_close_check', {
      fromDate: '2026-03-01',
      toDate: '2026-03-31',
    });
    t.deepEqual(
      [
        'openControlFindings' in close,
        close.controlFindingsUnavailable,
        close.ready,
      ],
      [false, LINE, false],
      'the close check: answered, ready as before, with the line'
    );
    const own = await fails('get_control_findings', {
      fromDate: '2026-03-01',
      toDate: '2026-03-31',
    });
    t.ok(own, 'get_control_findings itself refuses (it is the read)');
  } finally {
    setControlFindingsFaultForTests(null);
  }
  t.end();
});

test('never imported by the posting gate, approvals or core', async (t) => {
  const root = path.join(__dirname, '..', '..');
  const files = [
    'agent-tools/postingGate.ts',
    'agent-tools/approvals.ts',
    'agent-tools/approvalContent.ts',
  ].filter((f) => fs.existsSync(path.join(root, f)));
  const walk = (dir: string): string[] =>
    fs
      .readdirSync(path.join(root, dir), { withFileTypes: true })
      .flatMap((e) =>
        e.isDirectory()
          ? walk(path.join(dir, e.name))
          : e.name.endsWith('.ts')
          ? [path.join(dir, e.name)]
          : []
      );
  const all = [...files, ...walk('models'), ...walk('fyo')];
  const offenders = all.filter((f) =>
    /from ['"][^'"]*controls\/(findings|duplicates)['"]/.test(
      fs.readFileSync(path.join(root, f), 'utf8')
    )
  );
  t.ok(
    files.length >= 2,
    `the gate and approvals are read (${files.join(', ')})`
  );
  t.deepEqual(offenders, [], 'none imports agent-tools/controls');
  t.end();
});

test('teardown', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
  t.end();
});
