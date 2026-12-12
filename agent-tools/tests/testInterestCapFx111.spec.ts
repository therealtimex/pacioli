/**
 * Task fx111 (#111 follow-up): the interest cap leaves out the exchange
 * differences Pacioli posted itself, and shows them as their own rows.
 *
 * A synthetic Vietnamese company on the default TT133 chart, where 635 and
 * 515 have no sub-accounts and are the exchange-loss and exchange-gain
 * accounts. A related party, so the cap shows. In 2026:
 * - a USD purchase invoice at 25,000 paid at 25,400: Pacioli's realised
 *   loss of 400,000 on 635 (the payment's generated exchange line);
 * - USD bought into a USD bank account at 25,000, revalued at 25,600 on
 *   31 December: Pacioli's revaluation gain of 600,000 on 515;
 * - loan interest 50,000,000 and an exchange loss of 1,000,000 entered by
 *   hand on 635, deposit interest 3,000,000 by hand on 515: these count;
 * - a second USD invoice paid at a loss and the payment cancelled, and a
 *   third one's payment left as a draft: neither is left out.
 * All data is made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-fx111-0123456789';
const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
const who = { agentId: 'fx111-agent', reason: 'fx111 test' };
let seq = 0;
const code = new Map<string, string>();
const acc = (c: string) => code.get(c)!;

async function write(tool: string, args: Record<string, unknown>) {
  return (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `fx111-${tool}-${++seq}`,
      ...who,
      ...args,
    })
  ).result as Any;
}
async function read(tool: string, args: Record<string, unknown>) {
  return (await invokeAgentTool(fyo, tool, args)).result as Any;
}
async function post(documents: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== documents.length)
    throw new Error(`posted ${String(out.posted)} of ${documents.length}`);
}
async function cancel(schemaName: string, name: string) {
  const req = await write('request_approval', {
    schemaName,
    name,
    action: 'cancel',
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'cancel checked',
    },
    APPROVER_TOKEN
  );
  return write('cancel_document', { schemaName, name });
}
async function journal(date: string, lines: Record<string, string>[]) {
  const je = await write('create_draft_journal_entry', { date, lines });
  const name = (je.name ?? je.draft?.name) as string;
  await post([{ schemaName: 'JournalEntry', name }]);
  return name;
}
async function usdInvoice(date: string, usd: string) {
  const pi = await write('create_draft_purchase_invoice', {
    party: 'Pacific Parts Inc',
    date,
    payableAccount: acc('331'),
    exchangeRate: '25000',
    items: [{ item: 'Parts', quantity: 1, rate: usd, tax: null }],
  });
  await post([{ schemaName: 'PurchaseInvoice', name: pi.name }]);
  return pi.name as string;
}
function payDraft(invoice: string, date: string, usd: string, rate: string) {
  return write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice,
    amount: usd,
    exchangeRate: rate,
    date,
    cashAccount: acc('1121-02'),
    paymentMethod: 'Cash',
  });
}
const rowsOf = (out: Any): Record<string, string> =>
  Object.fromEntries(
    ((out.interestCap?.rows ?? []) as Any[]).map((r) => [r.id, r.value])
  );
const capFor = () =>
  read('get_cit_return', {
    year: 2026,
    interestAccounts: ['635'],
    interestIncomeAccounts: ['515'],
  });
const R188_ROWS = [
  'profit',
  'interestExpense',
  'interestIncome',
  'netInterest',
  'depreciation',
  'base',
  'cap',
  'over',
];

const docs: Record<string, string> = {};

test('setup: a VN company on the default chart, a related party, USD', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Công ty TNHH Tỷ Giá Thử',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  for (const [c, parent, name, currency] of [
    ['1121-02', '1121', 'Ngân hàng B (VND)', null],
    ['1122-03', '1122', 'Ngân hàng B (USD)', 'USD'],
  ] as const) {
    const out = await createSubAccount(fyo, {
      parent,
      code: c,
      name,
      ...(currency ? { currency } : {}),
    });
    code.set(c, out.name);
  }
  const settings = fyo.singles.AccountingSettings!;
  t.deepEqual(
    [settings.exchangeLossAccount, settings.exchangeGainAccount],
    [acc('635'), acc('515')],
    'the default chart: 635 and 515 are the exchange accounts'
  );
  await write('create_party', {
    name: 'Pacific Parts Inc',
    role: 'Supplier',
    currency: 'USD',
  });
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Công ty mẹ (mẫu)',
      role: 'Both',
      relatedParty: 'a',
    })
    .sync();
  await write('create_item', {
    name: 'Parts',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: acc('5113'),
    expenseAccount: acc('632'),
    tax: null,
  });
  t.end();
});

test('hand entries only: r188’s rows and figures, nothing left out', async (t) => {
  await journal('2026-03-31', [
    { account: acc('635'), debit: '50000000' },
    { account: acc('1121-02'), credit: '50000000' },
  ]);
  await journal('2026-06-30', [
    { account: acc('1121-02'), debit: '3000000' },
    { account: acc('515'), credit: '3000000' },
  ]);
  // An exchange loss entered by hand: Pacioli can't tell it from interest.
  await journal('2026-07-15', [
    { account: acc('635'), debit: '1000000' },
    { account: acc('1121-02'), credit: '1000000' },
  ]);
  const out = await capFor();
  t.deepEqual(
    (out.interestCap.rows as Any[]).map((r) => r.id),
    R188_ROWS,
    'no difference of Pacioli’s: the rows are r188’s'
  );
  const r = rowsOf(out);
  t.deepEqual(
    [r.interestExpense, r.interestIncome, r.netInterest],
    ['51000000.00', '3000000.00', '48000000.00'],
    'the hand exchange loss counts as before'
  );
  t.equal(out.interestCap.exchangeDifferences, undefined);
  t.end();
});

test('realised and revaluation differences are left out, and shown', async (t) => {
  // Realised: 1,000 USD owed at 25,000, paid at 25,400: a loss of 400,000.
  docs.pi1 = await usdInvoice('2026-04-01', '1000.00');
  const pay = await payDraft(docs.pi1, '2026-05-10', '1000.00', '25400');
  docs.pay1 = pay.journalEntry.name;
  await post([{ schemaName: 'JournalEntry', name: docs.pay1 }]);

  // Revaluation: 1,000 USD bought at 25,000, restated at 25,600.
  await journal('2026-08-01', [
    { account: acc('1122-03'), foreignDebit: '1000', exchangeRate: '25000' },
    { account: acc('1121-02'), credit: '25000000' },
  ]);
  const reval = await write('create_draft_revaluation', {
    date: '2026-12-31',
    rates: [{ currency: 'USD', rate: '25600' }],
  });
  t.equal(reval.net, '600000', 'a revaluation gain of 600,000');
  docs.reval = reval.journalEntry.name;
  await post([{ schemaName: 'JournalEntry', name: docs.reval }]);

  // Cancelled: 100 USD paid at 25,300 (a loss of 30,000), then cancelled.
  docs.pi2 = await usdInvoice('2026-09-01', '100.00');
  const pay2 = await payDraft(docs.pi2, '2026-09-10', '100.00', '25300');
  await post([{ schemaName: 'JournalEntry', name: pay2.journalEntry.name }]);
  await cancel('JournalEntry', pay2.journalEntry.name);

  // A draft: 100 USD at 25,900, never posted.
  docs.pi3 = await usdInvoice('2026-10-01', '100.00');
  const draft = await payDraft(docs.pi3, '2026-10-10', '100.00', '25900');
  t.ok(
    (draft.journalEntry.accounts as Any[]).some((l) => l.isExchangeDifference),
    'the draft has a generated exchange line'
  );

  // The next year: 100 USD owed from November, paid in January at 25,800.
  docs.pi4 = await usdInvoice('2026-11-01', '100.00');
  const pay4 = await payDraft(docs.pi4, '2027-01-05', '100.00', '25800');
  await post([{ schemaName: 'JournalEntry', name: pay4.journalEntry.name }]);

  const out = await capFor();
  t.deepEqual(
    (out.interestCap.rows as Any[]).map((r) => r.id),
    [
      'profit',
      'interestAccountsTotal',
      'exchangeLosses',
      'interestExpense',
      'interestIncomeAccountsTotal',
      'exchangeGains',
      'interestIncome',
      'netInterest',
      'depreciation',
      'base',
      'cap',
      'over',
    ],
    'the left-out rows sit above the interest they come off'
  );
  const r = rowsOf(out);
  t.deepEqual(
    [r.interestAccountsTotal, r.exchangeLosses, r.interestExpense],
    ['51400000.00', '400000.00', '51000000.00'],
    '635: 50m interest + 1m by hand + 400k Pacioli’s; the 400k left out'
  );
  t.deepEqual(
    [r.interestIncomeAccountsTotal, r.exchangeGains, r.interestIncome],
    ['3600000.00', '600000.00', '3000000.00'],
    '515: 3m interest + 600k revaluation; the 600k left out'
  );
  t.equal(r.netInterest, '48000000.00', 'net interest: 51m − 3m');
  const n = (v: string) => BigInt(v.replace(/\.00$/, ''));
  t.equal(
    n(r.base),
    n(r.profit) + n(r.netInterest) + n(r.depreciation),
    'the base takes the interest without the differences'
  );
  t.deepEqual(
    out.interestCap.exchangeDifferences,
    {
      losses: '400000.00',
      gains: '600000.00',
      entries: [docs.pay1, docs.reval].sort(),
    },
    'the entries left out: the posted payment and the revaluation only'
  );
  t.ok(
    /^Exchange differences Pacioli posted on payments, transfers and revaluations \(2 entries\) are left out: they aren't interest\./.test(
      String(out.interestCap.exchangeNote)
    ),
    String(out.interestCap.exchangeNote)
  );
  t.equal(
    (out.interestCap.rows as Any[]).find((x) => x.id === 'interestExpense')
      .accounts[0],
    '635',
    'the interest row still names the account it read'
  );
  t.end();
});

test('a ticked 635 alone: only the loss side is left out', async (t) => {
  const out = await read('get_cit_return', {
    year: 2026,
    interestAccounts: ['635'],
  });
  const ids = (out.interestCap.rows as Any[]).map((r) => r.id);
  t.ok(ids.includes('exchangeLosses'));
  t.notOk(ids.includes('exchangeGains'), 'no 515 ticked: no gains row');
  t.deepEqual(out.interestCap.exchangeDifferences, {
    losses: '400000.00',
    gains: '0.00',
    entries: [docs.pay1],
  });
  t.end();
});

test('cleanup', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(fyo, __filename);
});
