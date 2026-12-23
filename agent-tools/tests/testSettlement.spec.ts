/**
 * Settling invoices from an amount on the party's account (Spike 06 WP8.3):
 * create_draft_settlement, and `against` on create_draft_journal_entry, over
 * the core's journal-line reference (WP10). Synthetic data only.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { approvalHash, loadProjected } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { sourceHashOf } from '../batches';
import { AgentToolError } from '../errors';
import * as helpersModule from '../helpers';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-settle-0123456789';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const who = { agentId: 'settle-agent', reason: 'settlement test' };
let seq = 0;
const k = (label: string) => `settle-${label}-${++seq}`;

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}

async function fails(
  tool: string,
  input: Record<string, unknown>
): Promise<Any> {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}

async function decide(id: string) {
  const out = await handleApprovalsRequest(
    {
      method: 'POST',
      id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
}

/** Request, approve and post one document. */
async function post(schemaName: string, name: string) {
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName,
    name,
  });
  await decide(req.approval.id);
  return run('submit_document', {
    idempotencyKey: k('s'),
    ...who,
    schemaName,
    name,
  });
}

async function cancel(schemaName: string, name: string) {
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName,
    name,
    action: 'cancel',
  });
  await decide(req.approval.id);
  return run('cancel_document', {
    idempotencyKey: k('c'),
    ...who,
    schemaName,
    name,
  });
}

const invoiceRow = async (schemaName: string, name: string) =>
  (
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['outstandingAmount', 'grandTotal'],
      filters: { name },
    })) as { outstandingAmount: string; grandTotal: string }[]
  )[0];
const outstanding = async (schemaName: string, name: string) =>
  Number((await invoiceRow(schemaName, name)).outstandingAmount);
/** Paid, PartlyPaid or Unpaid, from the stored outstanding. */
const status = async (schemaName: string, name: string) => {
  const r = await invoiceRow(schemaName, name);
  const left = Number(r.outstandingAmount);
  return left === 0
    ? 'Paid'
    : left === Number(r.grandTotal)
    ? 'Unpaid'
    : 'PartlyPaid';
};
const partyOutstanding = async (party: string) =>
  Number(
    (
      await fyo.db.getAllRaw('Party', {
        fields: ['outstandingAmount'],
        filters: { name: party },
      })
    )[0].outstandingAmount
  );
/** The party's live ledger balance on an account, debit − credit. */
async function ledger(party: string, account: string) {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit'],
    filters: { party, account, reverted: false },
  })) as { debit: string; credit: string }[];
  return rows.reduce((s, r) => s + Number(r.debit) - Number(r.credit), 0);
}

async function sale(
  party: string,
  date: string,
  quantity: number,
  rate: string
) {
  const d = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party,
    date,
    items: [{ item: 'Settle Service', quantity, rate, tax: 'GST-18' }],
  });
  await post('SalesInvoice', d.name);
  return { name: d.name as string, total: d.grandTotal as string };
}

/** The view API's document view of an invoice: its settledBy list. */
async function settledBy(schemaName: string, name: string) {
  const out = await handleViewRequest(
    {
      method: 'GET',
      route: 'document',
      params: { schemaName, name },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (out.payload as any).document.settledBy as string[];
}

let paidInvoice = '';
let openInvoice = '';

const je = (date: string, lines: Record<string, unknown>[], remark = 'je') =>
  run('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date,
    userRemark: remark,
    lines,
  });

test('setup: parties, an item, the approver token', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const [name, role] of [
    ['Settle Customer', 'Customer'],
    ['Other Customer', 'Customer'],
    ['Settle Bank', 'Supplier'],
  ]) {
    await run('create_party', { idempotencyKey: k('p'), ...who, name, role });
  }
  await run('create_item', {
    idempotencyKey: k('i'),
    ...who,
    name: 'Settle Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: 'GST-18',
    rate: '100',
  });
  t.pass('ready');
});

test('an advance and a final receipt settle two invoices; cancelling reopens them', async (t) => {
  const c = 'Settle Customer';
  const a = await sale(c, '2026-06-01', 5, '100'); // 590.00
  const b = await sale(c, '2026-06-02', 2, '100'); // 236.00
  t.deepEqual([a.total, b.total], ['590.00', '236.00']);
  // The advance and the final receipt were booked on account, as a bank line is.
  const adv = await je(
    '2026-05-20',
    [
      { account: 'Cash', debit: '500' },
      { account: 'Debtors', credit: '500', party: c },
    ],
    'advance'
  );
  await post('JournalEntry', adv.name);
  const fin = await je(
    '2026-06-10',
    [
      { account: 'Cash', debit: '326' },
      { account: 'Debtors', credit: '326', party: c },
    ],
    'final receipt'
  );
  await post('JournalEntry', fin.name);
  t.deepEqual(
    [
      await status('SalesInvoice', a.name),
      await status('SalesInvoice', b.name),
      await partyOutstanding(c),
    ],
    ['Unpaid', 'Unpaid', 0],
    'before: both Unpaid, though the party owes nothing'
  );
  const ledgerBefore = await ledger(c, 'Debtors');

  const s = await run('create_draft_settlement', {
    idempotencyKey: k('st'),
    ...who,
    party: c,
    date: '2026-06-30',
    invoices: [
      { schemaName: 'SalesInvoice', name: a.name },
      { schemaName: 'SalesInvoice', name: b.name },
    ],
  });
  t.equal(s.status, 'Draft');
  t.deepEqual(
    s.accounts.map((l: Any) => [
      l.account,
      l.debit,
      l.credit,
      l.party,
      l.against?.name ?? null,
    ]),
    [
      ['Debtors', '826.00', '0.00', c, null],
      ['Debtors', '0.00', '590.00', c, a.name],
      ['Debtors', '0.00', '236.00', c, b.name],
    ],
    'one line on account, one against each invoice; nets to zero on Debtors'
  );
  t.deepEqual(
    s.settles.map((x: Any) => [x.name, x.amount, x.outstandingAfterPosting]),
    [
      [a.name, '590.00', '0.00'],
      [b.name, '236.00', '0.00'],
    ]
  );
  t.deepEqual(s.onAccount, [
    { account: 'Debtors', available: '826.00', used: '826.00', left: '0.00' },
  ]);
  t.ok(
    s.userRemark.includes(a.name) && s.userRemark.includes(b.name),
    'the remark names the invoices'
  );
  t.equal(
    await status('SalesInvoice', a.name),
    'Unpaid',
    'a draft settles nothing'
  );

  // `party` on every line is output only (lead r9 item 2): with the shape
  // before it (party only on `against` lines), the draft's approval hash and
  // batch source hash are the same.
  const hashes = async () => [
    approvalHash(await loadProjected(fyo, 'JournalEntry', s.name), 'submit'),
    await sourceHashOf(fyo, 'JournalEntry', s.name),
  ];
  const now = await hashes();
  const serialize = helpersModule.serializeJournalEntry;
  (helpersModule as Any).serializeJournalEntry = async (...args: Any[]) => {
    const out: Any = await (serialize as Any)(...args);
    out.accounts = out.accounts.map(({ party, ...l }: Any) =>
      l.against ? { ...l, party } : l
    );
    return out;
  };
  try {
    const old = await handleViewRequest(
      {
        method: 'GET',
        route: 'document',
        params: { schemaName: 'JournalEntry', name: s.name },
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    );
    t.deepEqual(
      (old.payload as Any).document.accounts.map((l: Any) => l.party ?? null),
      [null, c, c],
      'the old shape: no party on the on-account line'
    );
    t.deepEqual(await hashes(), now, 'the same hashes as with the old shape');
  } finally {
    (helpersModule as Any).serializeJournalEntry = serialize;
  }
  t.ok(
    now.every((h) => /^[0-9a-f]{64}$/.test(String(h))),
    'both are sha256'
  );

  const posted = await post('JournalEntry', s.name);
  t.equal(posted.status, 'Submitted');
  t.deepEqual(
    [
      await status('SalesInvoice', a.name),
      await status('SalesInvoice', b.name),
    ],
    ['Paid', 'Paid'],
    'posted: both Paid'
  );
  t.deepEqual(
    [
      await settledBy('SalesInvoice', a.name),
      await settledBy('SalesInvoice', b.name),
    ],
    [[s.name], [s.name]],
    'the view API names the settlement on each invoice'
  );
  t.deepEqual(
    [await ledger(c, 'Debtors'), await partyOutstanding(c)],
    [ledgerBefore, 0],
    "the party's ledger and outstanding are unchanged: no money moved"
  );
  const view = (await run('get_trial_balance', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  })) as Any;
  t.ok(
    view.totals.debit === view.totals.credit,
    'the trial balance still balances'
  );

  // Its cancel isn't approved (issue 328), and the core refuses it as well.
  const asked = await fails('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'SalesInvoice',
    name: a.name,
    action: 'cancel',
  });
  t.equal(asked.details.reason, 'INVOICE_SETTLED_BY_JOURNAL_ENTRY');
  const refused = await fails('cancel_document', {
    idempotencyKey: k('c'),
    ...who,
    schemaName: 'SalesInvoice',
    name: a.name,
  });
  t.deepEqual(
    [refused.code, refused.details.coreCode, refused.details.field],
    ['CONFLICT', 'INVOICE_SETTLED_BY_JOURNAL_ENTRY', 'name'],
    'a settled invoice cannot be cancelled: cancel the settlement first'
  );
  t.ok(refused.message.includes(s.name), 'the refusal names the settlement');
  t.equal(await status('SalesInvoice', a.name), 'Paid', 'still Paid');

  await cancel('JournalEntry', s.name);
  t.deepEqual(
    [
      await outstanding('SalesInvoice', a.name),
      await outstanding('SalesInvoice', b.name),
    ],
    [590, 236],
    'cancelling the settlement reopens both'
  );
  t.deepEqual(
    await settledBy('SalesInvoice', a.name),
    [],
    'and no longer names it'
  );
  t.deepEqual(
    [await status('SalesInvoice', a.name), await partyOutstanding(c)],
    ['Unpaid', 0]
  );
});

test('it never invents a credit: INSUFFICIENT_ON_ACCOUNT, drafts included', async (t) => {
  const c = 'Other Customer';
  const a = await sale(c, '2026-07-01', 3, '100'); // 354.00
  const b = await sale(c, '2026-07-02', 1, '100'); // 118.00
  openInvoice = b.name;
  const adv = await je('2026-07-03', [
    { account: 'Cash', debit: '354' },
    { account: 'Debtors', credit: '354', party: c },
  ]);
  await post('JournalEntry', adv.name);

  const both = await fails('create_draft_settlement', {
    idempotencyKey: k('st'),
    ...who,
    party: c,
    date: '2026-07-31',
    invoices: [
      { schemaName: 'SalesInvoice', name: a.name },
      { schemaName: 'SalesInvoice', name: b.name },
    ],
  });
  t.deepEqual(
    [
      both.code,
      both.details.settlementCode,
      both.details.available,
      both.details.requested,
    ],
    ['BUSINESS_RULE_VIOLATION', 'INSUFFICIENT_ON_ACCOUNT', '354.00', '472.00'],
    'more than is on account: refused, with the figures'
  );

  const first = await run('create_draft_settlement', {
    idempotencyKey: k('st'),
    ...who,
    party: c,
    date: '2026-07-31',
    invoices: [{ schemaName: 'SalesInvoice', name: a.name }],
  });
  t.equal(first.onAccount[0].left, '0.00', 'the advance covers one invoice');
  const second = await fails('create_draft_settlement', {
    idempotencyKey: k('st'),
    ...who,
    party: c,
    date: '2026-07-31',
    invoices: [{ schemaName: 'SalesInvoice', name: b.name }],
  });
  t.deepEqual(
    [
      second.details.settlementCode,
      second.details.draftSettlements,
      second.details.available,
    ],
    ['INSUFFICIENT_ON_ACCOUNT', '354.00', '0.00'],
    'an unposted settlement draft already takes the amount'
  );

  await run('discard_draft', {
    idempotencyKey: k('d'),
    ...who,
    schemaName: 'JournalEntry',
    name: first.name,
  });
  const again = await run('create_draft_settlement', {
    idempotencyKey: k('st'),
    ...who,
    party: c,
    date: '2026-07-31',
    invoices: [{ schemaName: 'SalesInvoice', name: a.name }],
  });
  t.equal(again.onAccount[0].available, '354.00', 'a discarded draft frees it');
  await run('discard_draft', {
    idempotencyKey: k('d'),
    ...who,
    schemaName: 'JournalEntry',
    name: again.name,
  });
});

test('partial settlement only when partial payments are enabled', async (t) => {
  const c = 'Other Customer';
  const name = openInvoice;
  const input = () => ({
    idempotencyKey: k('st'),
    ...who,
    party: c,
    date: '2026-07-31',
    invoices: [{ schemaName: 'SalesInvoice', name, amount: '100' }],
  });
  const off = await fails('create_draft_settlement', input());
  t.deepEqual(
    [off.code, off.details.field],
    ['VALIDATION_ERROR', 'invoices[0].amount'],
    'partial payments off: refused'
  );
  t.ok(off.message.includes('partial payments are disabled'));

  await run('update_accounting_settings', {
    idempotencyKey: k('set'),
    ...who,
    enablePartialPayment: true,
  });
  const on = await run('create_draft_settlement', input());
  t.deepEqual(
    [on.settles[0].amount, on.settles[0].outstandingAfterPosting],
    ['100.00', '18.00'],
    'partial payments on: settles part'
  );
  // Through a batch: its summary names what the settlement settles.
  const batch = await run('request_batch_approval', {
    idempotencyKey: k('rb'),
    ...who,
    documents: [{ schemaName: 'JournalEntry', name: on.name }],
  });
  t.deepEqual(
    batch.batch.summary.settles,
    [
      {
        schemaName: 'JournalEntry',
        name: on.name,
        invoice: { schemaName: 'SalesInvoice', name },
        party: c,
        amount: '100.00',
      },
    ],
    'the batch summary lists the invoice it settles'
  );
  t.ok(batch.batch.summary.balanced, 'and balances');
  await decide(batch.batch.id);
  const sb = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: batch.batch.id,
  });
  t.equal(sb.posted, 1, 'posted from the batch');
  t.deepEqual(
    [
      await outstanding('SalesInvoice', name),
      await status('SalesInvoice', name),
    ],
    [18, 'PartlyPaid'],
    'posted: partly paid'
  );
  await run('update_accounting_settings', {
    idempotencyKey: k('set'),
    ...who,
    enablePartialPayment: false,
  });
});

test("a bank fee on the bank's supplier account settles its purchase invoice", async (t) => {
  const bank = 'Settle Bank';
  const pinv = await run('create_draft_purchase_invoice', {
    idempotencyKey: k('pi'),
    ...who,
    party: bank,
    date: '2026-08-01',
    items: [{ item: 'Settle Service', quantity: 1, rate: '50', tax: 'GST-18' }],
  });
  await post('PurchaseInvoice', pinv.name);
  // The fee left the bank and was booked on the bank's payable, on account.
  const fee = await je(
    '2026-08-02',
    [
      { account: 'Creditors', debit: '59', party: bank },
      { account: 'Cash', credit: '59' },
    ],
    'bank fee'
  );
  await post('JournalEntry', fee.name);
  t.equal(
    await status('PurchaseInvoice', pinv.name),
    'Unpaid',
    'before: Unpaid'
  );

  const s = await run('create_draft_settlement', {
    idempotencyKey: k('st'),
    ...who,
    party: bank,
    date: '2026-08-31',
    invoices: [{ schemaName: 'PurchaseInvoice', name: pinv.name }],
  });
  t.deepEqual(
    s.accounts.map((l: Any) => [
      l.account,
      l.debit,
      l.credit,
      l.against?.name ?? null,
    ]),
    [
      ['Creditors', '0.00', '59.00', null],
      ['Creditors', '59.00', '0.00', pinv.name],
    ],
    'payable: the amount on account is credited, the invoice line debited'
  );
  await post('JournalEntry', s.name);
  t.deepEqual(
    [await status('PurchaseInvoice', pinv.name), await partyOutstanding(bank)],
    ['Paid', 0],
    'posted: Paid'
  );
});

test('`against` on create_draft_journal_entry settles at once', async (t) => {
  const c = 'Settle Customer';
  const inv = await sale(c, '2026-09-01', 1, '100'); // 118.00
  const receipt = await je(
    '2026-09-05',
    [
      { account: 'Cash', debit: '118' },
      {
        account: 'Debtors',
        credit: '118',
        party: c,
        against: { schemaName: 'SalesInvoice', name: inv.name },
      },
    ],
    'receipt for one invoice'
  );
  t.deepEqual(
    receipt.accounts[1].against,
    { schemaName: 'SalesInvoice', name: inv.name },
    'the draft shows it'
  );
  await post('JournalEntry', receipt.name);
  t.equal(
    await status('SalesInvoice', inv.name),
    'Paid',
    'posted: Paid, with no second document'
  );
  paidInvoice = inv.name;

  const other = await sale('Other Customer', '2026-09-02', 1, '100');
  const wrongParty = await fails('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date: '2026-09-06',
    lines: [
      { account: 'Cash', debit: '118' },
      {
        account: 'Debtors',
        credit: '118',
        party: c,
        against: { schemaName: 'SalesInvoice', name: other.name },
      },
    ],
  });
  t.deepEqual(
    [wrongParty.code, wrongParty.details.coreCode, wrongParty.details.field],
    ['VALIDATION_ERROR', 'JOURNAL_REFERENCE_PARTY', 'lines'],
    "another party's invoice: the core's refusal, as VALIDATION_ERROR"
  );
  const tooMuch = await fails('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date: '2026-09-06',
    lines: [
      { account: 'Cash', debit: '500' },
      {
        account: 'Debtors',
        credit: '500',
        party: 'Other Customer',
        against: { schemaName: 'SalesInvoice', name: other.name },
      },
    ],
  });
  t.deepEqual(
    [tooMuch.code, tooMuch.details.coreCode],
    ['BUSINESS_RULE_VIOLATION', 'JOURNAL_REFERENCE_EXCEEDS_OUTSTANDING'],
    'more than the outstanding: a rule of the books'
  );
});

test('at posting, the amount on account is checked again (verifier r12 R1)', async (t) => {
  const c = 'Gone Customer';
  for (const name of [c, 'Gone Customer 2']) {
    await run('create_party', {
      idempotencyKey: k('p'),
      ...who,
      name,
      role: 'Customer',
    });
  }
  const settleable = async (c: string, date: string) => {
    const inv = await sale(c, date, 1, '100'); // 118.00
    const adv = await je(
      date,
      [
        { account: 'Cash', debit: '118' },
        { account: 'Debtors', credit: '118', party: c },
      ],
      'advance, later cancelled'
    );
    await post('JournalEntry', adv.name);
    const st = await run('create_draft_settlement', {
      idempotencyKey: k('st'),
      ...who,
      party: c,
      date,
      invoices: [{ schemaName: 'SalesInvoice', name: inv.name }],
    });
    return { inv: inv.name, adv: adv.name as string, st: st.name as string };
  };

  // Single approval: approved, then the advance is cancelled, then submit.
  const one = await settleable(c, '2026-11-02');
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'JournalEntry',
    name: one.st,
  });
  await decide(req.approval.id);
  await cancel('JournalEntry', one.adv);
  const refused = await fails('submit_document', {
    idempotencyKey: k('s'),
    ...who,
    schemaName: 'JournalEntry',
    name: one.st,
  });
  t.deepEqual(
    [
      refused.code,
      refused.details.settlementCode,
      refused.details.available,
      refused.details.requested,
    ],
    ['BUSINESS_RULE_VIOLATION', 'INSUFFICIENT_ON_ACCOUNT', '0.00', '118.00'],
    'submit_document: refused, the advance is gone'
  );
  t.deepEqual(
    [
      await status('SalesInvoice', one.inv),
      (await fyo.db.get('JournalEntry', one.st)).submitted,
    ],
    ['Unpaid', false],
    'the invoice stays Unpaid, the settlement a draft'
  );
  const used = await run('get_approval', { id: req.approval.id });
  t.deepEqual(
    [used.status, used.effectiveStatus],
    ['approved', 'approved'],
    'and its approval unused'
  );

  // Through a batch (another party: the first draft still holds its own).
  const two = await settleable('Gone Customer 2', '2026-11-03');
  const rb = await run('request_batch_approval', {
    idempotencyKey: k('rb'),
    ...who,
    documents: [{ schemaName: 'JournalEntry', name: two.st }],
  });
  await decide(rb.batch.id);
  await cancel('JournalEntry', two.adv);
  const sb = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: rb.batch.id,
  });
  t.deepEqual(
    [sb.posted, sb.stoppedAt?.name, sb.stoppedAt?.code],
    [0, two.st, 'BUSINESS_RULE_VIOLATION'],
    'submit_batch: stops at it, nothing posted'
  );
  t.equal(await status('SalesInvoice', two.inv), 'Unpaid');
});

test('a settlement and a payment for one invoice: the second to post is refused (lead r2 note)', async (t) => {
  const c = 'Race Customer';
  await run('create_party', {
    idempotencyKey: k('p'),
    ...who,
    name: c,
    role: 'Customer',
  });
  const inv = await sale(c, '2026-11-10', 1, '100'); // 118.00
  const adv = await je(
    '2026-11-10',
    [
      { account: 'Cash', debit: '118' },
      { account: 'Debtors', credit: '118', party: c },
    ],
    'advance'
  );
  await post('JournalEntry', adv.name);
  const st = await run('create_draft_settlement', {
    idempotencyKey: k('st'),
    ...who,
    party: c,
    date: '2026-11-11',
    invoices: [{ schemaName: 'SalesInvoice', name: inv.name }],
  });
  const pay = await run('create_draft_payment', {
    idempotencyKey: k('pay'),
    ...who,
    invoiceType: 'SalesInvoice',
    invoice: inv.name,
    amount: '118.00',
    date: '2026-11-11',
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
  });
  // Both drafted and the settlement approved while the invoice was open; the
  // payment posts first.
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName: 'JournalEntry',
    name: st.name,
  });
  await decide(req.approval.id);
  await post('Payment', pay.payment.name);
  t.equal(
    await status('SalesInvoice', inv.name),
    'Paid',
    'the payment pays it'
  );
  const late = await fails('submit_document', {
    idempotencyKey: k('s'),
    ...who,
    schemaName: 'JournalEntry',
    name: st.name,
  });
  t.deepEqual(
    [late.code, late.details.coreCode],
    ['BUSINESS_RULE_VIOLATION', 'JOURNAL_REFERENCE_EXCEEDS_OUTSTANDING'],
    'the settlement is then refused by the core: the invoice is paid'
  );
  t.deepEqual(
    [
      await outstanding('SalesInvoice', inv.name),
      (await fyo.db.get('JournalEntry', st.name)).submitted,
    ],
    [0, false],
    'paid once, the settlement stays a draft'
  );
});

test('create_draft_settlement: input is checked', async (t) => {
  const c = 'Settle Customer';
  const draft = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party: c,
    date: '2026-10-01',
    items: [
      { item: 'Settle Service', quantity: 1, rate: '100', tax: 'GST-18' },
    ],
  });
  const other = await sale('Other Customer', '2026-10-02', 1, '100');
  const bad = await fails('create_draft_settlement', {
    idempotencyKey: k('st'),
    ...who,
    party: c,
    date: '2026-10-31',
    invoices: [
      { schemaName: 'SalesInvoice', name: draft.name },
      { schemaName: 'SalesInvoice', name: other.name },
      { schemaName: 'SalesInvoice', name: paidInvoice },
      { schemaName: 'SalesInvoice', name: draft.name },
      { schemaName: 'PurchaseInvoice', name: 'PINV-X' },
      { schemaName: 'SalesInvoice', name: 'SINV-NOPE' },
    ],
  });
  t.equal(bad.code, 'VALIDATION_ERROR');
  t.deepEqual(
    bad.details.issues.map((i: Any) => i.field),
    [
      'invoices[0].name',
      'invoices[1].name',
      'invoices[2].name',
      'invoices[3].name',
      'invoices[4].schemaName',
      'invoices[5].name',
    ],
    'a draft, another party, nothing outstanding, twice, mixed types, missing: each named'
  );
  const party = await fails('create_draft_settlement', {
    idempotencyKey: k('st'),
    ...who,
    party: 'Nobody At All',
    date: '2026-10-31',
    invoices: [{ schemaName: 'SalesInvoice', name: other.name }],
  });
  t.deepEqual([party.code, party.details.field], ['VALIDATION_ERROR', 'party']);
});

closeTestFyo(fyo, __filename);
