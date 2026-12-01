/**
 * Shape 3: the master-data accounts an invoice posts to are signed
 * (models/baseModels/Invoice/postedAccounts.ts). A change to the discount
 * account (AccountingSettings) or a loyalty program's expense account after
 * an approval makes the approval stale; posted, the invoice uses the
 * account its approval signed.
 *
 * A synthetic US company; drafts made through the models (the agent tools
 * do not draft discounts or redemptions yet), approved and posted through
 * the agent tools. All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-posted-accounts-0123';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
const who = { agentId: 'pa-agent', reason: 'posted accounts test' };
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, { idempotencyKey: `pa-${tool}-${++seq}`, ...who, ...input });
const approve = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
async function refusal(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    return e instanceof AgentToolError ? e.code : String(e);
  }
  return 'accepted';
}
async function approved(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(fyo, req.approval.id, approve, APPROVER_TOKEN);
  return req.approval;
}
const submit = (name: string) =>
  write('submit_document', { schemaName: 'SalesInvoice', name });
async function rowsOf(name: string) {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Any[];
  const out: Record<string, string> = {};
  for (const r of rows) {
    out[r.account] = fyo
      .pesa(String(r.debit))
      .sub(fyo.pesa(String(r.credit)))
      .round(2);
  }
  return out;
}
async function account(name: string, parentAccount: string) {
  const rootType = await fyo.getValue('Account', parentAccount, 'rootType');
  await fyo.doc
    .getNewDoc('Account', { name, parentAccount, rootType, isGroup: false })
    .sync();
}
async function draft(party: string, date: string, values: Record<string, unknown> = {}) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, { date });
  await doc.set('party', party);
  await doc.set('account', 'Debtors');
  await doc.append('items', { item: 'Survey Kit', quantity: 1, rate: fyo.pesa(400) });
  for (const [k, v] of Object.entries(values)) await doc.set(k, v as Any);
  await doc.sync();
  return doc;
}

test('setup: a US company with two discount and two loyalty expense accounts', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Quillmark Surveys Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const n of ['Discount Given A', 'Discount Given B', 'Loyalty Expense A', 'Loyalty Expense B']) {
    await account(n, 'Indirect Expenses');
  }
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync({ enableDiscounting: true, discountAccount: 'Discount Given A' });
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, { name: 'Survey Kit', rate: 400, for: 'Both', incomeAccount: 'Sales' })
    .sync();
  // #57: the program runs until a year from today. The core zeroes a
  // party's points once its program ended before today
  // (isLoyaltyProgramExpiredAndMaxed), and the invoices are in 2026.
  const yearOn = new Date();
  yearOn.setFullYear(yearOn.getFullYear() + 1);
  const lp = fyo.doc.getNewDoc(ModelNameEnum.LoyaltyProgram, {
    name: 'Quillmark Points',
    isEnabled: true,
    fromDate: new Date('2026-01-01'),
    toDate: yearOn,
    conversionFactor: 1,
    expenseAccount: 'Loyalty Expense A',
  });
  await lp.append('collectionRules', { tierName: 'Base', collectionFactor: 0.5, minimumTotalSpent: 1 });
  await lp.sync();
  for (const name of ['Harrow Field Ltd', 'Ostend Mapping LLC']) {
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Customer' }).sync();
  }
  const member = await fyo.doc.getDoc(ModelNameEnum.Party, 'Ostend Mapping LLC');
  await member.setAndSync('loyaltyProgram', 'Quillmark Points');
  t.pass('ready');
});

test('the discount account changed after approval: stale; posts to the signed one', async (t) => {
  await write('set_party_contact', {
    party: 'Harrow Field Ltd',
    address: { addressLine1: '1 Survey Row', city: 'Springfield', state: 'Illinois', postalCode: '62701', country: 'United States' },
  });
  const doc = await draft('Harrow Field Ltd', '2026-07-01', {
    setDiscountAmount: true,
    discountAmount: fyo.pesa(10),
  });
  t.equal(doc.discountAccount, 'Discount Given A', 'stored on the draft');
  const first = await approved('SalesInvoice', doc.name!);
  t.equal(first.snapshot.discountAccount, 'Discount Given A', 'the approval signs it');

  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('discountAccount', 'Discount Given B');
  t.equal(
    await refusal(() => submit(doc.name!)),
    'APPROVAL_STALE',
    'changed in AccountingSettings after approval: stale, nothing posted'
  );
  t.deepEqual(await rowsOf(doc.name!), {}, 'no ledger rows');

  const second = await approved('SalesInvoice', doc.name!);
  t.equal(second.snapshot.discountAccount, 'Discount Given B', 'approved again with B');
  const out = await submit(doc.name!);
  t.equal(out.status, 'Unpaid', 'posts');
  const rows = await rowsOf(doc.name!);
  t.deepEqual(
    [rows['Discount Given B'], rows['Discount Given A']],
    ['10.00', undefined],
    'the discount posts to the signed account, B'
  );

  // After posting: the setting and the party's address change, then a
  // payment re-saves the posted invoice (its formulas run again). What it
  // was posted with stays (verifier-2 r8: the stored-as-submitted guard).
  await settings.setAndSync('discountAccount', 'Discount Given A');
  await write('set_party_contact', {
    party: 'Harrow Field Ltd',
    address: { addressLine1: '9 Moved Avenue', city: 'Peoria', state: 'Illinois', postalCode: '61602', country: 'United States' },
  });
  const pay = await write('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: doc.name,
    amount: '390.00',
    date: '2026-07-05',
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
  });
  await approved('Payment', pay.payment.name);
  await write('submit_document', { schemaName: 'Payment', name: pay.payment.name });
  // And a re-save of the posted invoice itself, which runs its formulas
  // (fyo re-saves submitted invoices, e.g. when a return or payment
  // updates them).
  const resaved = await fyo.doc.getDoc('SalesInvoice', doc.name!, { skipDocumentCache: true });
  await resaved.sync();
  const posted = await fyo.doc.getDoc('SalesInvoice', doc.name!, { skipDocumentCache: true });
  t.ok((posted.outstandingAmount as Any)?.isZero(), 'paid in full');
  t.equal(posted.discountAccount, 'Discount Given B', 'its stored discount account does not follow the setting');
  t.equal(
    JSON.parse(posted.partyAddressSnapshot as string).addressLine1,
    '1 Survey Row',
    'its party address does not follow the party'
  );
});

test('the loyalty expense account changed after approval: stale; posts to the signed one', async (t) => {
  // Points first: 0.5 × 400 = 200.
  const earn = await draft('Ostend Mapping LLC', '2026-07-02');
  t.equal(earn.loyaltyExpenseAccount ?? null, null, 'no redemption: no account stored');
  await approved('SalesInvoice', earn.name!);
  await submit(earn.name!);
  t.equal(
    await fyo.getValue('Party', 'Ostend Mapping LLC', 'loyaltyPoints'),
    200,
    '200 points earned'
  );

  const redeem = await draft('Ostend Mapping LLC', '2026-07-03', {
    redeemLoyaltyPoints: true,
    loyaltyPoints: 50,
  });
  t.equal(redeem.loyaltyExpenseAccount, 'Loyalty Expense A', 'stored on the draft');
  const first = await approved('SalesInvoice', redeem.name!);
  t.deepEqual(
    [
      first.snapshot.loyaltyProgram,
      first.snapshot.redeemLoyaltyPoints,
      first.snapshot.loyaltyPoints,
      first.snapshot.loyaltyExpenseAccount,
    ],
    ['Quillmark Points', true, '50', 'Loyalty Expense A'],
    'the approval signs the redemption and its account'
  );

  const lp = await fyo.doc.getDoc(ModelNameEnum.LoyaltyProgram, 'Quillmark Points');
  await lp.setAndSync('expenseAccount', 'Loyalty Expense B');
  t.equal(
    await refusal(() => submit(redeem.name!)),
    'APPROVAL_STALE',
    "the program's expense account changed after approval: stale"
  );

  const second = await approved('SalesInvoice', redeem.name!);
  t.equal(second.snapshot.loyaltyExpenseAccount, 'Loyalty Expense B', 'approved again with B');
  const out = await submit(redeem.name!);
  t.equal(out.status, 'Unpaid', 'posts');
  const rows = await rowsOf(redeem.name!);
  t.deepEqual(
    [rows['Loyalty Expense B'], rows['Loyalty Expense A']],
    ['50.00', undefined],
    'the redemption posts to the signed account, B'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
