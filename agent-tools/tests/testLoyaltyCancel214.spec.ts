/**
 * agent r214 (core-dev-2's r168 sweep):
 * (2) get_customer_loyalty's entries carry `redeemedValue`, what a
 *     redemption took off its invoice as it posts (loyaltyAmountOf, rounded
 *     to the currency's unit); null for points earned. The loyalty page's
 *     "Redeemed" row shows it instead of the invoice total (ui-dev, after).
 * (3) #82 S4 2 (Product/UX): cancelling a redeeming invoice says what its
 *     program is now (`loyaltyProgram` in cancel_document's result): back on
 *     when its use limit had switched it off; off when switched off by hand;
 *     on, one use back, otherwise.
 * Synthetic company (the fixture).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-r214-0123456789ab';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

let seq = 0;
const run = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  run(tool, {
    idempotencyKey: `r214-${tool}-${++seq}`,
    agentId: 'loyalty-agent',
    reason: 'loyalty test (synthetic)',
    ...input,
  });

async function approve(name: string, action: 'submit' | 'cancel') {
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name,
    ...(action === 'cancel' ? { action } : {}),
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'Owner (synthetic)',
      approverKind: 'human',
      reason: 'checked (synthetic)',
    },
    APPROVER_TOKEN
  );
}

/** A posted sales invoice; its name. */
async function posted(
  party: string,
  rate: string,
  extra: Record<string, unknown> = {}
) {
  const inv = await write('create_draft_sales_invoice', {
    party,
    date: '2026-10-05',
    items: [{ item: 'Beans (synthetic)', quantity: 1, rate, tax: null }],
    ...extra,
  });
  await approve(inv.name, 'submit');
  await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  return inv.name as string;
}

async function cancel(name: string) {
  await approve(name, 'cancel');
  return write('cancel_document', { schemaName: 'SalesInvoice', name });
}

async function program(name: string, pointValue: number, maximumUse?: number) {
  await write('create_loyalty_program', {
    name,
    fromDate: '2020-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue,
    expiryDays: 365,
    expenseAccount: expense,
    ...(maximumUse ? { maximumUse } : {}),
  });
}

async function customer(name: string, prog: string) {
  await write('create_party', { name, role: 'Customer' });
  await write('set_customer_loyalty_program', { party: name, program: prog });
}

let expense = '';

test('setup: an item and an expense account', async (t) => {
  expense = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      limit: 1,
    })) as Any[]
  )[0].name;
  await write('create_item', {
    name: 'Beans (synthetic)',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Service',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  t.end();
});

test('(2) get_customer_loyalty: a redemption entry carries redeemedValue (rounded as it posts); an earned one null', async (t) => {
  await program('Club (synthetic)', 0.015);
  await customer('Buyer A (synthetic)', 'Club (synthetic)');
  const earned = await posted('Buyer A (synthetic)', '1000.00');
  const used = await posted('Buyer A (synthetic)', '20.00', {
    redeemLoyaltyPoints: 333,
  });
  const out = await run('get_customer_loyalty', {
    party: 'Buyer A (synthetic)',
  });
  const by = (invoice: string, sign: number) =>
    (out.entries as Any[]).find(
      (e) => e.invoice === invoice && Math.sign(e.points) === sign
    );
  t.deepEqual(
    [by(earned, 1)?.points, by(earned, 1)?.redeemedValue],
    [1000, null],
    'earned: redeemedValue null'
  );
  t.deepEqual(
    [
      by(used, -1)?.points,
      by(used, -1)?.redeemedValue,
      by(used, -1)?.invoiceTotal,
    ],
    [-333, '5.00', '15.00'],
    'redeemed 333 × 0.015 = 4.995 → 5.00, as the invoice took it off (20.00 → 15.00); invoiceTotal stays the invoice’s'
  );
  t.end();
});

test('(3) a cancel: a program its use limit switched off is switched back on', async (t) => {
  await program('Limited (synthetic)', 0.01, 2);
  await customer('Buyer B (synthetic)', 'Limited (synthetic)');
  await posted('Buyer B (synthetic)', '1000.00');
  await posted('Buyer B (synthetic)', '50.00', { redeemLoyaltyPoints: 100 });
  const second = await posted('Buyer B (synthetic)', '50.00', {
    redeemLoyaltyPoints: 100,
  });
  const out = await cancel(second);
  t.deepEqual(
    out.loyaltyProgram,
    {
      name: 'Limited (synthetic)',
      enabledBefore: false,
      enabled: true,
      used: 1,
      maximumUse: 2,
      message:
        'Loyalty program Limited (synthetic) is switched back on: its use limit had switched it off, and one use came back (1 of 2 used).',
    },
    'switched back on, one use back'
  );
  t.end();
});

test('(3) a cancel: a program switched off by hand stays off (#82 S4 2)', async (t) => {
  await program('Paused (synthetic)', 0.01);
  await customer('Buyer C (synthetic)', 'Paused (synthetic)');
  await posted('Buyer C (synthetic)', '1000.00');
  const used = await posted('Buyer C (synthetic)', '50.00', {
    redeemLoyaltyPoints: 100,
  });
  await write('update_loyalty_program', {
    name: 'Paused (synthetic)',
    enabled: false,
  });
  const out = await cancel(used);
  t.deepEqual(
    out.loyaltyProgram,
    {
      name: 'Paused (synthetic)',
      enabledBefore: false,
      enabled: false,
      used: 0,
      maximumUse: null,
      message:
        "Loyalty program Paused (synthetic) stays switched off: it wasn't switched off by its use limit, so the cancel doesn't switch it on. One use came back (0 used, no limit). If the owner wants it running again, switch it on with update_loyalty_program.",
    },
    'stays off, said so'
  );
  t.end();
});

test('(3) a cancel: a program on stays on; an invoice that redeemed nothing says nothing of it', async (t) => {
  await program('Open (synthetic)', 0.01);
  await customer('Buyer D (synthetic)', 'Open (synthetic)');
  const earned = await posted('Buyer D (synthetic)', '1000.00');
  const used = await posted('Buyer D (synthetic)', '50.00', {
    redeemLoyaltyPoints: 100,
  });
  t.equal(
    (await cancel(used)).loyaltyProgram?.message,
    'Loyalty program Open (synthetic) stays on; one use came back (0 used, no limit).',
    'on: stays on'
  );
  t.equal(
    'loyaltyProgram' in (await cancel(earned)),
    false,
    'no redemption: no loyaltyProgram'
  );
  t.end();
});

test('cleanup: testLoyaltyCancel214', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(fyo, __filename);
  t.end();
});
