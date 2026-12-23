/**
 * Issue 208: a cancel that would leave goods worth less than nothing is
 * refused when its approval is asked, and when the Human decides, in the
 * core's words. One approved before the goods went out is refused at the
 * cancel itself, and can be asked for again once the way is clear.
 *
 * 5 received at 10 each and 12 at 1 each, then 10 go out, at a cost that
 * counts on the first 5. All names and figures are made up (rule 9).
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-stock-worth-01';
const HUMAN = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};

function harness(fyo: Fyo, prefix: string) {
  let seq = 0;
  const who = { agentId: 'sw-agent', reason: 'stock worth test' };
  const read = async (tool: string, input: Record<string, unknown> = {}) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `${prefix}-${tool}-${++seq}`,
      ...who,
      ...input,
    });
  const refused = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      if (err instanceof AgentToolError) return err;
      throw err;
    }
    throw new Error('not refused');
  };
  /** Request, the Human's decision, submit. */
  const post = async (schemaName: string, name: string) => {
    const req = await write('request_approval', { schemaName, name });
    await decideApproval(
      fyo,
      req.approval.id,
      { decision: 'approve', ...HUMAN },
      APPROVER_TOKEN
    );
    return write('submit_document', { schemaName, name });
  };
  const receipt = (date: string, quantity: number, rate: string) =>
    write('create_draft_purchase_receipt', {
      party: 'SW Supplier',
      date,
      items: [{ item: 'SW Gear', quantity, location: 'SW Store', rate }],
    });
  const shipment = (date: string, quantity: number) =>
    write('create_draft_shipment', {
      party: 'SW Customer',
      date,
      items: [{ item: 'SW Gear', quantity, location: 'SW Store' }],
    });
  /** Rows a refusal must not write. */
  const rows = async () => {
    const out: Record<string, number> = {};
    for (const schema of [
      'AgentApproval',
      'AgentApprovalBatch',
      'AccountingLedgerEntry',
      'StockLedgerEntry',
    ])
      out[schema] = (
        await fyo.db.getAllRaw(schema, { fields: ['name'] })
      ).length;
    return out;
  };
  return { read, write, refused, post, receipt, shipment, rows };
}

/** A US company with one stock item, under `method`. */
async function setup(fyo: Fyo, h: ReturnType<typeof harness>, method: string) {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: `Stock Worth ${method} Co`,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await h.write('update_inventory_settings', { valuationMethod: method });
  await h.write('create_party', { name: 'SW Customer', role: 'Customer' });
  await h.write('create_party', { name: 'SW Supplier', role: 'Supplier' });
  await h.write('create_location', { name: 'SW Store' });
  await h.write('create_item', {
    name: 'SW Gear',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    tax: null,
    trackItem: true,
  });
}

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const h = harness(fyo, 'sw');
const RECEIPT = 'PurchaseReceipt';
const cancelOf = (schemaName: string, name: string) => ({
  schemaName,
  name,
  action: 'cancel',
});
const ask = (schemaName: string, name: string) =>
  h.write('request_approval', cancelOf(schemaName, name));
const approve = (id: string) =>
  decideApproval(fyo, id, { decision: 'approve', ...HUMAN }, APPROVER_TOKEN);
const cancelled = async (schemaName: string, name: string) =>
  !!Number(await fyo.getValue(schemaName, name, 'cancelled'));
let first = '';
let sale = '';

test('a company with two receipts', async (t) => {
  await setup(fyo, h, 'FIFO');
  first = (await h.receipt('2026-01-10', 5, '10.00')).name;
  await h.post(RECEIPT, first);
  const second = await h.receipt('2026-01-11', 12, '1.00');
  await h.post(RECEIPT, second.name);
  t.ok(first, `${first} and ${String(second.name)} posted`);
});

test('a cancel asked for, and one approved, before the goods went out', async (t) => {
  // Asked for while it could still be done.
  const pending = (await ask(RECEIPT, first)).approval.id as string;
  sale = (await h.shipment('2026-01-12', 10)).name;
  await h.post('Shipment', sale);
  const atDecision = await h.refused(() => approve(pending));
  t.ok(
    atDecision.code === 'BUSINESS_RULE_VIOLATION' &&
      atDecision.message.includes('less than nothing') &&
      atDecision.message.endsWith(
        "Nothing was approved. Don't reject it for this: put that right first, then approve this same request."
      ),
    `the decision: ${atDecision.message}`
  );

  const before = await h.rows();
  const atRequest = await h.refused(() => ask(RECEIPT, first));
  t.deepEqual(
    [atRequest.code, atRequest.details?.field, atRequest.details?.reason],
    ['BUSINESS_RULE_VIOLATION', 'name', 'STOCK_WORTH_BELOW_ZERO'],
    'the request is refused'
  );
  t.ok(
    atRequest.message.includes(`First cancel Shipment ${sale}`) &&
      atRequest.message.endsWith('No approval was requested.'),
    atRequest.message
  );
  t.deepEqual(await h.rows(), before, 'nothing was written');
});

test('approved, then refused at the cancel, then asked for again', async (t) => {
  const undo = (await ask('Shipment', sale)).approval.id as string;
  await approve(undo);
  await h.write('cancel_document', { schemaName: 'Shipment', name: sale });
  const good = (await ask(RECEIPT, first)).approval.id as string;
  await approve(good);
  // The goods go out between the approval and the cancel.
  const again = (await h.shipment('2026-01-13', 10)).name as string;
  await h.post('Shipment', again);
  const atCancel = await h.refused(() =>
    h.write('cancel_document', { schemaName: RECEIPT, name: first })
  );
  t.ok(
    atCancel.message.includes('less than nothing') &&
      atCancel.message.includes(`First cancel Shipment ${again}`),
    `${atCancel.code}: ${atCancel.message}`
  );
  t.notOk(await cancelled(RECEIPT, first), 'the receipt stays posted');

  await approve((await ask('Shipment', again)).approval.id as string);
  await h.write('cancel_document', { schemaName: 'Shipment', name: again });
  await approve((await ask(RECEIPT, first)).approval.id as string);
  await h.write('cancel_document', { schemaName: RECEIPT, name: first });
  t.ok(await cancelled(RECEIPT, first), 'asked for again, it goes through');
});

test('an approval of goods whose cost the carried value changes has to be asked for again', async (t) => {
  await h.write('create_item', {
    name: 'SW Bolt',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    tax: null,
    trackItem: true,
  });
  const items = [{ item: 'SW Bolt', quantity: 10, location: 'SW Store' }];
  const lot = await h.write('create_draft_purchase_receipt', {
    party: 'SW Supplier',
    date: '2026-02-10',
    items: [{ ...items[0], rate: '5.00' }],
  });
  await h.post(RECEIPT, lot.name);
  const out = await h.write('create_draft_shipment', {
    party: 'SW Customer',
    date: '2026-02-11',
    items: [{ ...items[0], quantity: 4 }],
  });
  const request = () =>
    h.write('request_approval', { schemaName: 'Shipment', name: out.name });
  await approve((await request()).approval.id as string);
  // As an older version stored them: 10 in at 100, 10 out at 90. The 10.00
  // left goes to the lot above, so 4 of it cost 24.00, not 20.00.
  for (const [i, [quantity, value]] of [
    [10, 100],
    [-10, -90],
  ].entries())
    await fyo.db.insert('StockLedgerEntry', {
      name: `OLD-${i}`,
      date: new Date(2026, 1, 1 + i, 12),
      item: 'SW Bolt',
      location: 'SW Store',
      quantity,
      rate: fyo.pesa(value / quantity),
      value: fyo.pesa(value),
      referenceType: 'StockMovement',
      referenceName: `OLD-${i}`,
      created: new Date(2026, 1, 1 + i, 12),
      createdBy: 'test',
      modified: new Date(2026, 1, 1 + i, 12),
      modifiedBy: 'test',
    });
  const submit = () =>
    h.write('submit_document', { schemaName: 'Shipment', name: out.name });
  const stale = await h.refused(submit);
  t.equal(stale.code, 'APPROVAL_STALE', `${stale.code}: ${stale.message}`);
  await approve((await request()).approval.id as string);
  await submit();
  const posted = (await fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['value'],
    filters: { referenceType: 'Shipment', referenceName: out.name },
  })) as { value: string }[];
  t.deepEqual(
    posted.map((r) => Number(r.value)),
    [-24],
    'asked for again, it posts at 24.00'
  );
  // The old entries have no ledger rows: taken out, with what they changed.
  await approve((await ask('Shipment', out.name)).approval.id as string);
  await h.write('cancel_document', { schemaName: 'Shipment', name: out.name });
  for (const i of [0, 1]) await fyo.db.delete('StockLedgerEntry', `OLD-${i}`);
});

closeTestFyo(fyo, __filename);
