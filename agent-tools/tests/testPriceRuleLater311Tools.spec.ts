/**
 * Issue 311 through the agent's tools: sales drafted before price rules were
 * turned on are approved, posted, paid and cancelled at the price that was
 * approved. Names and amounts are made up.
 */
import setupInstance from 'setup/setupInstance';
import { resolveSetupWizardOptions } from 'server/core';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval, getApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-price-rule-later-311';
const WHO = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const DAY = '2026-03-02';
let seq = 0;

async function company() {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: 'Later Rule Co',
      bankName: 'Bank',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  const tool = async (name: string, input: Record<string, unknown> = {}) =>
    (
      await invokeAgentTool(fyo, name, {
        idempotencyKey: `later311-${++seq}-abcdefgh`,
        agentId: 'agent-1',
        reason: 'test',
        ...input,
      })
    ).result as Any;
  const leaf = async (filters: Record<string, unknown>) =>
    (
      await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { ...filters, isGroup: false } as Any,
        orderBy: 'name',
        order: 'asc',
      })
    )[0].name as string;
  await tool('create_party', { name: 'Buyer', role: 'Customer' });
  await tool('create_item', {
    name: 'Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await leaf({ rootType: 'Income' }),
    expenseAccount: await leaf({ rootType: 'Expense' }),
    tax: null,
  });
  const sale = async () =>
    (
      await tool('create_draft_sales_invoice', {
        party: 'Buyer',
        date: DAY,
        items: [{ item: 'Service', quantity: 2, rate: '100.00', tax: null }],
      })
    ).name as string;
  const ask = async (schemaName: string, name: string, action = 'submit') =>
    (await tool('request_approval', { schemaName, name, action })).approval
      .id as string;
  const approve = (id: string) => decideApproval(fyo, id, WHO, TOKEN);
  const read = async (name: string) =>
    (
      await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['submitted', 'cancelled', 'grandTotal', 'outstandingAmount'],
        filters: { name },
      })
    ).map((r) => [
      !!r.submitted,
      !!r.cancelled,
      Number(r.grandTotal),
      Number(r.outstandingAmount),
    ])[0];
  return { fyo, tool, leaf, sale, ask, approve, read };
}

test('311: price rules turned on while sales wait, or are owed', async (t) => {
  const b = await company();
  const S = 'SalesInvoice';
  const [approved, waiting, later, owed, wrong] = [
    await b.sale(),
    await b.sale(),
    await b.sale(),
    await b.sale(),
    await b.sale(),
  ];
  const batched = [await b.sale(), await b.sale()];
  await b.approve(await b.ask(S, approved));
  const pending = await b.ask(S, waiting);
  for (const name of [owed, wrong]) {
    await b.approve(await b.ask(S, name));
    await b.tool('submit_document', { schemaName: S, name });
  }
  const { batch } = await b.tool('request_batch_approval', {
    documents: batched.map((name) => ({ schemaName: S, name })),
  });

  await b.tool('update_accounting_settings', { enablePricingRule: true });
  await b.tool('create_pricing_rule', {
    title: 'Service at 90',
    items: [{ item: 'Service' }],
    discount: { kind: 'rate', value: '90' },
  });

  const post = (name: string) =>
    b.tool('submit_document', { schemaName: S, name });
  await post(approved);
  t.deepEqual(
    await b.read(approved),
    [true, false, 200, 200],
    'approved before: posts at the approved price'
  );
  t.equal(
    (await getApproval(b.fyo, pending))!.status,
    'pending',
    'one that waits still does'
  );
  await b.approve(pending);
  await post(waiting);
  t.deepEqual(await b.read(waiting), [true, false, 200, 200], 'and posts');
  await b.approve(await b.ask(S, later));
  await post(later);
  t.deepEqual(await b.read(later), [true, false, 200, 200], 'asked for since');
  await decideBatch(b.fyo, batch.id, WHO, TOKEN);
  const out = await b.tool('submit_batch', { batchId: batch.id });
  t.deepEqual([out.posted, out.complete], [2, true], 'and a batch');

  const { payment } = await b.tool('create_draft_payment', {
    invoiceType: S,
    invoice: owed,
    amount: '200.00',
    date: DAY,
    paymentMethod: 'Cash',
    cashAccount: await b.leaf({ accountType: 'Cash' }),
  });
  await b.approve(await b.ask('Payment', payment.name));
  await b.tool('submit_document', {
    schemaName: 'Payment',
    name: payment.name,
  });
  t.deepEqual(await b.read(owed), [true, false, 200, 0], 'one owed is paid');
  await b.approve(await b.ask(S, wrong, 'cancel'));
  await b.tool('cancel_document', { schemaName: S, name: wrong });
  t.equal((await b.read(wrong))[1], true, 'and one is cancelled');

  const next = await b.sale();
  t.equal((await b.read(next))[2], 180, 'a new sale has the rule');
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await b.fyo.close();
});
