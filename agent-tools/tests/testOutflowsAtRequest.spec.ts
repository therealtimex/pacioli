/**
 * Pacioli (#63, lead r94/r95/r96): a stock draft that valuation would
 * refuse at posting is refused when its approval is asked, not after the
 * Human has decided.
 *
 * The case is the core's (c), under FIFO: 10 received on 10 January and 10
 * on 1 April, then a 1 May shipment of 10 that recorded January's lot. A
 * shipment of 5 back-dated to 1 March has no unheld units then: posting
 * refuses it ("… already used by later outflows, by their record …").
 * Quantity alone allows it (10 on hand on 1 March, never below 0 after), so
 * stockTrace's check at drafting lets it through; that check stays the
 * quantity guard.
 *
 * - request_approval: BUSINESS_RULE_VIOLATION on `name`, in the core's
 *   words, and nothing written (no approval, no ledger or stock row).
 * - The draft says it in `warnings` (create, update, from an order); the
 *   same draft re-dated to 1 April has no warning and is requested.
 * - request_batch_approval: refused on `documents[i].name`; a batch whose
 *   earlier receipt (15 February) covers the shipment is requested, and it
 *   posts.
 * - Moving average: the same steps aren't refused (the core's check is
 *   FIFO only).
 * - A plain quantity shortfall is still stockTrace's VALIDATION_ERROR on
 *   items[0].quantity, at drafting.
 *
 * Synthetic US companies; all names and figures are made up (rule 9).
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-outflows-request-01';
const HUMAN = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};

function harness(fyo: Fyo, prefix: string) {
  let seq = 0;
  const who = { agentId: 'oa-agent', reason: 'outflow request test' };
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
      party: 'OA Supplier',
      date,
      items: [{ item: 'OA Gear', quantity, location: 'OA Store', rate }],
    });
  const shipment = (date: string, quantity: number) =>
    write('create_draft_shipment', {
      party: 'OA Customer',
      date,
      items: [{ item: 'OA Gear', quantity, location: 'OA Store' }],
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
async function setup(
  fyo: Fyo,
  h: ReturnType<typeof harness>,
  method: string
) {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: `Outflow ${method} Co`,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await h.write('update_inventory_settings', { valuationMethod: method });
  await h.write('create_party', { name: 'OA Customer', role: 'Customer' });
  await h.write('create_party', { name: 'OA Supplier', role: 'Supplier' });
  await h.write('create_location', { name: 'OA Store' });
  await h.write('create_item', {
    name: 'OA Gear',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    tax: null,
    trackItem: true,
  });
}

/** 10 on 10 January at 10, 10 on 1 April at 20, then 10 out on 1 May. */
async function history(h: ReturnType<typeof harness>) {
  const jan = await h.receipt('2026-01-10', 10, '10.00');
  await h.post('PurchaseReceipt', jan.name);
  const apr = await h.receipt('2026-04-01', 10, '20.00');
  await h.post('PurchaseReceipt', apr.name);
  const may = await h.shipment('2026-05-01', 10);
  await h.post('Shipment', may.name);
  return may.name as string;
}

/* ------------------------------------------------------------------ */
/* FIFO                                                                 */
/* ------------------------------------------------------------------ */

const fifo = getTestFyo({ postingGate: approvalsPostingGate });
const f = harness(fifo, 'oa-fifo');
let mayShipment = '';

test('FIFO: a company, and the history the back-dated shipment meets', async (t) => {
  await setup(fifo, f, 'FIFO');
  mayShipment = await history(f);
  t.ok(mayShipment, `1 May shipment ${mayShipment} posted, taking January's lot`);
});

let back = '';
test('FIFO: the back-dated shipment is drafted with a warning, and refused at request with nothing written', async (t) => {
  const draft = await f.shipment('2026-03-01', 5);
  back = draft.name;
  t.equal(draft.status, 'Draft', 'drafted (quantity alone allows it)');
  t.deepEqual(
    (draft.warnings ?? []).map((w: Any) => w.code),
    ['NOT_POSTABLE'],
    'the draft warns: NOT_POSTABLE'
  );
  t.ok(
    /already used by later outflows/.test(draft.warnings?.[0]?.message) &&
      String(draft.warnings?.[0]?.message).includes(mayShipment),
    `in the core's words, naming ${mayShipment}`
  );

  const before = await f.rows();
  const err = await f.refused(() =>
    f.write('request_approval', { schemaName: 'Shipment', name: back })
  );
  t.deepEqual(
    [err.code, err.details?.field],
    ['BUSINESS_RULE_VIOLATION', 'name'],
    'request_approval: BUSINESS_RULE_VIOLATION on name'
  );
  t.ok(
    /already used by later outflows/.test(err.message) &&
      err.message.includes(mayShipment) &&
      err.message.includes('is correct, keep it. If the stock still') &&
      !/Date it|re-post/.test(err.message) &&
      err.message.includes('No approval was requested'),
    `in the core's words, with the way out (${err.message.slice(0, 90)}…)`
  );
  t.deepEqual(await f.rows(), before, 'nothing written: no approval, no ledger or stock row');
  t.equal(
    Number(await fifo.getValue('Shipment', back, 'submitted')),
    0,
    'still a draft'
  );
});

test('FIFO: the batch request refuses it on its document', async (t) => {
  const before = await f.rows();
  const err = await f.refused(() =>
    f.write('request_batch_approval', {
      documents: [{ schemaName: 'Shipment', name: back }],
    })
  );
  t.deepEqual(
    [err.code, err.details?.field, (err.details?.issues as Any[])?.[0]?.field],
    ['BUSINESS_RULE_VIOLATION', 'documents', 'documents[0].name'],
    'request_batch_approval: BUSINESS_RULE_VIOLATION, the issue on documents[0].name'
  );
  t.ok(
    /already used by later outflows/.test(err.message) && err.message.includes(back),
    `naming ${back}, in the core's words`
  );
  t.deepEqual(await f.rows(), before, 'nothing written');
});

test('FIFO: a batch whose earlier receipt covers the shipment is requested, and posts', async (t) => {
  const feb = await f.receipt('2026-02-15', 5, '12.00');
  const ship = await f.shipment('2026-03-01', 5);
  // Alone, the shipment can't post (February's receipt isn't posted yet).
  t.equal(ship.warnings?.[0]?.code, 'NOT_POSTABLE', 'alone, it warns');
  const out = await f.write('request_batch_approval', {
    documents: [
      { schemaName: 'PurchaseReceipt', name: feb.name },
      { schemaName: 'Shipment', name: ship.name },
    ],
  });
  t.equal(out.batch.status, 'pending', 'the receipt then the shipment: requested');
  await decideBatch(fifo, out.batch.id, { decision: 'approve', ...HUMAN }, APPROVER_TOKEN);
  await f.write('submit_batch', { batchId: out.batch.id });
  t.deepEqual(
    [
      Number(await fifo.getValue('PurchaseReceipt', feb.name, 'submitted')),
      Number(await fifo.getValue('Shipment', ship.name, 'submitted')),
    ],
    [1, 1],
    'and both post, as the request saw it'
  );
  const out5 = (await fifo.db.getAllRaw('StockLedgerEntry', {
    fields: ['value'],
    filters: { referenceName: ship.name },
  })) as Any[];
  t.equal(
    out5.reduce((a: number, e: Any) => a + Number(e.value), 0),
    -60,
    "the shipment takes February's lot: 5 at 12"
  );
});

test('FIFO: re-dated to 1 April, the same draft has no warning and is requested', async (t) => {
  const updated = await f.write('update_draft_stock_document', {
    schemaName: 'Shipment',
    name: back,
    party: 'OA Customer',
    date: '2026-04-01',
    items: [{ item: 'OA Gear', quantity: 5, location: 'OA Store' }],
  });
  t.notOk('warnings' in updated, 'no warning');
  const req = await f.write('request_approval', { schemaName: 'Shipment', name: back });
  t.equal(req.approval.status, 'pending', 'requested');
});

test('FIFO: a plain quantity shortfall is still refused at drafting (stockTrace)', async (t) => {
  const before = await f.rows();
  const err = await f.refused(() => f.shipment('2026-03-01', 500));
  t.deepEqual(
    [err.code, err.details?.field],
    ['VALIDATION_ERROR', 'items[0].quantity'],
    'VALIDATION_ERROR on items[0].quantity, at drafting'
  );
  t.deepEqual(await f.rows(), before, 'nothing written');
});

test('FIFO: a shipment drafted from an order warns too', async (t) => {
  const so = await f.write('create_draft_sales_order', {
    party: 'OA Customer',
    date: '2026-02-20',
    items: [{ item: 'OA Gear', quantity: 5, rate: '30.00', tax: null }],
  });
  await f.write('confirm_order', { order: so.name, reason: 'accepted' });
  const made = await f.write('draft_shipment_from_order', {
    order: so.name,
    date: '2026-03-01',
    location: 'OA Store',
  });
  t.equal(made.draft.schemaName, 'Shipment', `drafted ${made.draft.name}`);
  t.deepEqual(
    (made.warnings ?? []).map((w: Any) => w.code),
    ['NOT_POSTABLE'],
    'draft_shipment_from_order: the draft warns (NOT_POSTABLE)'
  );
  const inv = await f.write('draft_invoice_from_order', {
    order: so.name,
    date: '2026-03-01',
  });
  t.notOk('warnings' in inv, 'its invoice has no such warning (not a stock document)');
});

closeTestFyo(fifo, __filename);

/* ------------------------------------------------------------------ */
/* Moving average                                                       */
/* ------------------------------------------------------------------ */

const ma = getTestFyo({ postingGate: approvalsPostingGate });
const m = harness(ma, 'oa-ma');

test('moving average: the same back-dated shipment has no warning, is requested, and posts', async (t) => {
  await setup(ma, m, 'MovingAverage');
  await history(m);
  const draft = await m.shipment('2026-03-01', 5);
  t.notOk('warnings' in draft, 'no warning (the core checks FIFO only)');
  const posted = await m.post('Shipment', draft.name);
  t.equal(posted.status, 'Posted', 'requested and posted');
});

closeTestFyo(ma, `${__filename}-ma`);
