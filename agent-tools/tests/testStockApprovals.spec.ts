/**
 * Pacioli (#18, lead core2-task r7): stock documents go through the approval
 * core like the others: a PurchaseReceipt, a Shipment and StockMovements
 * (Material Receipt, Material Transfer) are drafted, approved
 * (request_approval → decideApproval) and posted (submit_document); a stock
 * change without an approval is refused by the gate and writes nothing; a
 * change after approval is stale; a cancel needs its own approval.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { stockBalance, stockLedger, stockValueTie } from 'models/inventory/stockReads';

const APPROVER_TOKEN = 'test-approver-token-stock-approvals-01';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

function harness(fyo: Fyo, prefix: string) {
  let seq = 0;
  const who = { agentId: 'st-agent', reason: 'stock approval test' };
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, { idempotencyKey: `${prefix}-${tool}-${++seq}`, ...who, ...input });
  const refused = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      return err as AgentToolError;
    }
    throw new Error('not refused');
  };
  const approve = async (schemaName: string, name: string, action?: string) => {
    const req = await write('request_approval', { schemaName, name, ...(action ? { action } : {}) });
    await decideApproval(
      fyo,
      req.approval.id,
      { decision: 'approve', approverId: 'human-1', approverKind: 'human', reason: 'checked' },
      APPROVER_TOKEN
    );
    return req.approval;
  };
  return { read, write, refused, approve };
}

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const { write, refused, approve } = harness(fyo, 'st-us');
const day = (d: string) => new Date(`${d}T00:00:00`);

const sles = async (referenceName: string) =>
  (await fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['item', 'location', 'quantity'],
    filters: { referenceName },
  })) as Any[];
const ales = async (referenceName: string) =>
  (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName, reverted: false },
  })) as Any[];

async function draft(schemaName: string, values: Any, items: Any[]) {
  const doc = fyo.doc.getNewDoc(schemaName, values);
  for (const i of items) {
    await doc.append('items', { ...i });
  }
  await doc.sync();
  return doc;
}

test('stock: setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, { country: 'United States', companyName: 'Ferrowind Stock Co', fiscalYearStart: '2026-01-01' });
  await setupInstance(':memory:', options, fyo);
  await fyo.doc.getNewDoc('Party', { name: 'Stock Supplier', role: 'Supplier' }).sync();
  await fyo.doc.getNewDoc('Party', { name: 'Stock Customer', role: 'Customer' }).sync();
  await fyo.doc.getNewDoc('Item', { name: 'Valve', rate: 40, for: 'Both', trackItem: true }).sync();
  for (const name of ['Main Store', 'Back Store']) {
    await fyo.doc.getNewDoc('Location', { name }).sync();
  }
  const settings = await fyo.doc.getDoc('InventorySettings');
  t.ok(settings.stockInHand && settings.stockReceivedButNotBilled && settings.costOfGoodsSold, 'inventory accounts set by the setup');
});

test('stock: a receipt is refused without an approval, then posted with one', async (t) => {
  const pr = await draft('PurchaseReceipt', { party: 'Stock Supplier', date: day('2026-02-02') }, [
    { item: 'Valve', location: 'Main Store', quantity: 10, rate: 30 },
  ]);
  const direct = await refused(() => (pr as Any).submit());
  t.ok(/has no submit approval/.test(direct.message), `pr.submit() with no approval: refused (${direct.message.slice(0, 70)})`);
  t.deepEqual([(await sles(pr.name!)).length, (await ales(pr.name!)).length], [0, 0], 'nothing written to either ledger');
  const tool = await refused(() => write('submit_document', { schemaName: 'PurchaseReceipt', name: pr.name }));
  t.ok(tool instanceof AgentToolError, `submit_document with no approval: refused (${tool.code})`);

  await approve('PurchaseReceipt', pr.name!);
  await write('submit_document', { schemaName: 'PurchaseReceipt', name: pr.name });
  t.deepEqual((await sles(pr.name!)).map((r) => [r.location, r.quantity]), [['Main Store', 10]], 'approved: 10 in at Main Store');
  t.equal((await ales(pr.name!)).length, 2, 'and its stock in hand / received-not-billed entry');
});

test('stock: a change after approval is stale', async (t) => {
  const shp = await draft('Shipment', { party: 'Stock Customer', date: day('2026-02-05') }, [
    { item: 'Valve', location: 'Main Store', quantity: 4, rate: 40 },
  ]);
  await approve('Shipment', shp.name!);
  const doc = await fyo.doc.getDoc('Shipment', shp.name!, { skipDocumentCache: true });
  await ((doc.items as Doc[])[0]).set('quantity', 5);
  await doc.sync();
  const stale = await refused(() => write('submit_document', { schemaName: 'Shipment', name: shp.name }));
  t.equal(stale.code, 'APPROVAL_STALE', 'quantity changed after approval: APPROVAL_STALE');
  await approve('Shipment', shp.name!);
  await write('submit_document', { schemaName: 'Shipment', name: shp.name });
  t.deepEqual((await sles(shp.name!)).map((r) => [r.location, r.quantity]), [['Main Store', -5]], 'approved again: 5 out');
});

test('stock: stock movements are gated: a material receipt and a transfer', async (t) => {
  const receipt = await draft('StockMovement', { movementType: 'MaterialReceipt', date: day('2026-02-06') }, [
    { item: 'Valve', toLocation: 'Back Store', quantity: 3, rate: 30 },
  ]);
  const direct = await refused(() => (receipt as Any).submit());
  t.ok(/has no submit approval/.test(direct.message), 'a material receipt with no approval: refused by the gate');
  t.equal((await sles(receipt.name!)).length, 0, 'no stock ledger entry written');
  await approve('StockMovement', receipt.name!);
  await write('submit_document', { schemaName: 'StockMovement', name: receipt.name });
  t.deepEqual((await sles(receipt.name!)).map((r) => [r.location, r.quantity]), [['Back Store', 3]], 'approved: 3 in at Back Store');

  const transfer = await draft('StockMovement', { movementType: 'MaterialTransfer', date: day('2026-02-07') }, [
    { item: 'Valve', fromLocation: 'Main Store', toLocation: 'Back Store', quantity: 2, rate: 30 },
  ]);
  await approve('StockMovement', transfer.name!);
  await write('submit_document', { schemaName: 'StockMovement', name: transfer.name });
  t.deepEqual(
    (await sles(transfer.name!)).map((r) => [r.location, r.quantity]).sort(),
    [['Back Store', 2], ['Main Store', -2]],
    'a transfer: 2 from Main Store to Back Store'
  );
  t.equal((await ales(transfer.name!)).length, 0, 'a transfer posts nothing to the accounting ledger');

  const noCancel = await refused(() => write('cancel_document', { schemaName: 'StockMovement', name: transfer.name }));
  t.ok(noCancel instanceof AgentToolError, `cancelling without a cancel approval: refused (${noCancel.code})`);
  await approve('StockMovement', transfer.name!, 'cancel');
  await write('cancel_document', { schemaName: 'StockMovement', name: transfer.name });
  t.equal(await fyo.getValue('StockMovement', transfer.name!, 'cancelled'), true, 'with one: cancelled');
});

test('stock: a stock draft can be discarded', async (t) => {
  const d = await draft('StockMovement', { movementType: 'MaterialIssue', date: day('2026-02-09') }, [
    { item: 'Valve', fromLocation: 'Back Store', quantity: 1, rate: 30 },
  ]);
  const out = await write('discard_draft', { schemaName: 'StockMovement', name: d.name });
  t.deepEqual(
    [out.discarded?.name, await fyo.db.exists('StockMovement', d.name!), (await fyo.db.getAllRaw('StockMovementItem', { fields: ['name'], filters: { parent: d.name! } })).length],
    [d.name, false, 0],
    'discard_draft deletes a stock movement draft and its lines'
  );
});

test('stock: the reads (stock ledger, stock balance, the tie)', async (t) => {
  const bal = await stockBalance(fyo, { asOf: '2026-02-28' });
  t.deepEqual(
    bal.rows.map((r) => [r.location, r.quantity, r.value.round(2)]),
    [['Back Store', 3, '90.00'], ['Main Store', 5, '150.00']],
    '28 February: Main Store 10 − 5 = 5 (the transfer cancelled), Back Store 3; 30 each'
  );
  t.equal(bal.total.round(2), '240.00', 'stock value 240');
  const ledger = await stockLedger(fyo, { toDate: '2026-02-28', item: 'Valve', location: 'Main Store' });
  t.deepEqual(
    ledger.map((r) => [r.date, r.quantity, r.balanceQuantity, r.balanceValue.round(2)]),
    [
      ['2026-02-02', 10, 10, '300.00'],
      ['2026-02-05', -5, 5, '150.00'],
    ],
    'Main Store: in 10, out 5 (the cancelled transfer leaves no live entry)'
  );
  const tie = await stockValueTie(fyo, '2026-02-28');
  t.deepEqual(
    [tie.stockValue.round(2), tie.ledger.round(2), tie.difference.round(2), tie.ties],
    ['240.00', '240.00', '0.00', true],
    'the tie: 240 in stock = 240 on stock in hand (the receipt 300, the material receipt 90, less the shipment 150)'
  );
});

test('stock: an approval signs what will post (verifier-2 r20)', async (t) => {
  const settings = await fyo.doc.getDoc('InventorySettings');
  // 1. The valuation moves after approval: a receipt back-dated before the
  // stock the shipment would have taken.
  const shp = await draft('Shipment', { party: 'Stock Customer', date: day('2026-03-20') }, [
    { item: 'Valve', location: 'Main Store', quantity: 1, rate: 40 },
  ]);
  const signed = await approve('Shipment', shp.name!);
  t.deepEqual(
    (signed.snapshot?.posting ?? []).map((r: Any) => [r.account, r.debit, r.credit]),
    [['Cost of Goods Sold', '30.00', '0.00'], [String(settings.stockInHand), '0.00', '30.00']],
    'the approval signs the cost at approval: 30 (FIFO), Cost of Goods Sold / stock in hand'
  );
  const back = await draft('PurchaseReceipt', { party: 'Stock Supplier', date: day('2026-01-15') }, [
    { item: 'Valve', location: 'Main Store', quantity: 10, rate: 50 },
  ]);
  await approve('PurchaseReceipt', back.name!);
  await write('submit_document', { schemaName: 'PurchaseReceipt', name: back.name });
  const stale = await refused(() => write('submit_document', { schemaName: 'Shipment', name: shp.name }));
  t.equal(stale.code, 'APPROVAL_STALE', 'a receipt back-dated to 15 January moves the cost: APPROVAL_STALE');
  // Posted outward values are not re-costed: the 5 February shipment took
  // 5 at 30 (150) from the 2 February receipt, and it recorded that lot.
  // #63 (lead core2-task r47, "by the record"): its replay takes that lot
  // again, so the back-dated 15 January receipt is left whole (10 at 50)
  // and the next unit out costs 50. (Before #63 the replay took the head,
  // 5 of 15 January, and left the 100 on that layer: 70.)
  const again = await approve('Shipment', shp.name!);
  t.equal(again.snapshot?.posting?.[0]?.debit, '50.00', 'approved again at 50 (the 15 January layer, whole: the posted shipment took the 2 February lot)');
  await write('submit_document', { schemaName: 'Shipment', name: shp.name });
  t.equal(
    (await ales(shp.name!)).reduce((a, r) => a + Number(r.debit), 0),
    50,
    'posted at 50, what was signed'
  );
  const tie = await stockValueTie(fyo, '2026-03-31');
  t.ok(tie.ties, `the tie still holds (${tie.stockValue.round(2)})`);

  // 2. An account moves after approval.
  const shp2 = await draft('Shipment', { party: 'Stock Customer', date: day('2026-03-21') }, [
    { item: 'Valve', location: 'Main Store', quantity: 1, rate: 40 },
  ]);
  await approve('Shipment', shp2.name!);
  const cogs = settings.costOfGoodsSold as string;
  await settings.set('costOfGoodsSold', 'Travel Expenses');
  await settings.sync();
  const moved = await refused(() => write('submit_document', { schemaName: 'Shipment', name: shp2.name }));
  t.equal(moved.code, 'APPROVAL_STALE', 'Cost of Goods Sold set to Travel Expenses after approval: APPROVAL_STALE');
  await settings.set('costOfGoodsSold', cogs);
  await settings.sync();
  await write('submit_document', { schemaName: 'Shipment', name: shp2.name });
  t.ok((await ales(shp2.name!)).some((r) => r.account === cogs), 'the setting back: posts as approved');

  // 3. A material issue's adjustment account moves after approval.
  const issue = await draft('StockMovement', { movementType: 'MaterialIssue', date: day('2026-03-22') }, [
    { item: 'Valve', fromLocation: 'Back Store', quantity: 1, rate: 30 },
  ]);
  await approve('StockMovement', issue.name!);
  const adj = settings.stockIssueAdjustment as string;
  await settings.set('stockIssueAdjustment', 'Travel Expenses');
  await settings.sync();
  const movedIssue = await refused(() => write('submit_document', { schemaName: 'StockMovement', name: issue.name }));
  t.equal(movedIssue.code, 'APPROVAL_STALE', 'the issue adjustment account changed after approval: APPROVAL_STALE');
  await settings.set('stockIssueAdjustment', adj);
  await settings.sync();
});

test('cleanup', async () => {
  await fyo.close();
});
