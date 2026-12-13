/**
 * Pacioli (#125): the tools' side. A sale posted with a 10% line
 * discount while discounting was on; discounting switched off with
 * update_accounting_settings; then create_draft_credit_note for the whole
 * sale, approved and posted. The note follows the sale's discounting as
 * posted: it credits the customer 900 and reverses the 100 Discounts
 * debit (before: Cr Debtors 1,000, the discount never reversed).
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-x125-discount-01';
const HUMAN = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `x125-${tool}-${++seq}`,
    agentId: 'x125-agent',
    reason: 'x125 test',
    ...input,
  });
async function post(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(
    fyo,
    req.approval.id,
    { decision: 'approve', ...HUMAN },
    APPROVER_TOKEN
  );
  return write('submit_document', { schemaName, name });
}
async function ledger(name: string): Promise<Record<string, number>> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Any[];
  const out: Record<string, number> = {};
  for (const r of rows) {
    out[r.account] =
      (out[r.account] ?? 0) + fyo.pesa(r.debit).sub(fyo.pesa(r.credit)).float;
  }
  return out;
}

test('setup: a US company, a customer, a service, discounting on', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Discount Return Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_party', { name: 'DR Customer', role: 'Customer' });
  await write('create_item', {
    name: 'DR Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  await write('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: 'Discounts',
  });
  t.pass('ready');
});

test('#125: a credit note made after discounting is switched off credits what was charged', async (t) => {
  // The tools take a discount only from a pricing rule; the draft is the
  // core's own, with a 10% line discount, then approved and posted.
  const draft = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'DR Customer',
    account: 'Debtors',
    date: parseCalendarDate('2026-03-10'),
    items: [
      {
        item: 'DR Service',
        quantity: 1,
        rate: fyo.pesa(1000),
        itemDiscountPercent: 10,
      },
    ],
  });
  await draft.runFormulas();
  await draft.sync();
  const inv = { name: draft.name as string };
  await post('SalesInvoice', inv.name);
  t.deepEqual(
    await ledger(inv.name),
    { Debtors: 900, Discounts: 100, Sales: -1000 },
    'the sale: Dr Debtors 900, Dr Discounts 100, Cr Sales 1,000'
  );

  await write('update_accounting_settings', { enableDiscounting: false });
  const note = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: inv.name,
    date: '2026-03-20',
  });
  await post('SalesInvoice', note.name);
  t.deepEqual(
    await ledger(note.name),
    { Debtors: -900, Discounts: -100, Sales: 1000 },
    'the note: Dr Sales 1,000, Cr Discounts 100, Cr Debtors 900'
  );
  const [sale] = (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['outstandingAmount'],
    filters: { name: inv.name },
  })) as Any[];
  t.equal(Number(sale.outstandingAmount), 0, 'the sale owes 0');
  const [cn] = (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['outstandingAmount', 'grandTotal'],
    filters: { name: note.name },
  })) as Any[];
  t.deepEqual(
    [Number(cn.grandTotal), Number(cn.outstandingAmount)],
    [-900, 0],
    'the note: −900, no unallocated credit'
  );
});

closeTestFyo(fyo, __filename);
