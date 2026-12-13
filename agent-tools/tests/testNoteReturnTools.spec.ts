/**
 * Pacioli (#61 part 2, lead r99/r101): a credit or debit note's goods
 * return, through the tools. The rule is the core's
 * (models/inventory/invoiceReturnStock.ts, pinned by
 * testInvoiceReturnStock); these pins are the tools' side:
 *
 * - create_draft_credit_note takes a stock item now (it refused one until
 *   #61 part 2): the note moves no stock.
 * - draft_stock_return_for_note: one draft return per source, latest
 *   first, each a stock document (isReturn, returnAgainst); `notReturned`
 *   and `warnings` (OTHER_RETURNS) as the core gives them; the drafts go
 *   through approval and post.
 * - Refusals on `note`, the core's code in details.linkCode:
 *   ALREADY_RETURNED and NOT_POSTED → CONFLICT, NOT_FOUND → NOT_FOUND,
 *   NOTHING_TO_RETURN and an invoice that is no note → BUSINESS_RULE_VIOLATION;
 *   nothing drafted.
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { AgentCallStore } from '../store';
import { draftStockReturnForNote } from '../tools/stockLinks';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-note-returns-01';
const HUMAN = { approverId: 'human-1', approverKind: 'human' as const, reason: 'checked' };
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `note-returns-${tool}-${++seq}`,
    agentId: 'note-returns-agent',
    reason: 'note returns test',
    ...input,
  });
const refused = async (tool: string, input: Record<string, unknown>) => {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} was not refused`);
};
async function post(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(fyo, req.approval.id, { decision: 'approve', ...HUMAN }, APPROVER_TOKEN);
  return write('submit_document', { schemaName, name });
}
/** Stock returns drafted so far (a refusal must draft none). */
const returns = async () => {
  let n = 0;
  for (const schema of ['Shipment', 'PurchaseReceipt'])
    n += ((await fyo.db.getAllRaw(schema, { fields: ['name', 'returnAgainst'] })) as Any[]).filter(
      (r) => r.returnAgainst
    ).length;
  return n;
};
const qty = (d: Any) => d.items.map((l: Any) => Math.abs(Number(l.quantity)));

/** A posted invoice, then its goods in two parts (6, then 4), each posted. */
async function deliveredInTwo(side: 'sales' | 'purchase', date: string) {
  const sales = side === 'sales';
  const inv = await write(`create_draft_${side}_invoice`, {
    party: sales ? 'NR Customer' : 'NR Supplier',
    date: `2026-${date}`,
    items: [{ item: 'NR Gear', quantity: 10, rate: sales ? '30.00' : '10.00', tax: null }],
  });
  await post(sales ? 'SalesInvoice' : 'PurchaseInvoice', inv.name);
  const tool = sales ? 'draft_shipment_from_invoice' : 'draft_receipt_from_invoice';
  const schemaName = sales ? 'Shipment' : 'PurchaseReceipt';
  const sources: string[] = [];
  for (const [d, q] of [['10', 6], ['12', 4]] as const) {
    const t = await write(tool, { invoice: inv.name, date: `2026-03-${d}`, location: 'NR Store' });
    if (q !== Number(t.items[0].quantity)) {
      await write('update_draft_stock_document', {
        schemaName,
        name: t.name,
        party: sales ? 'NR Customer' : 'NR Supplier',
        date: `2026-03-${d}`,
        items: [{ item: 'NR Gear', quantity: q, location: 'NR Store', ...(sales ? {} : { rate: '10.00' }) }],
      });
    }
    await post(schemaName, t.name);
    sources.push(t.name);
  }
  return { invoice: inv.name as string, sources };
}

test('setup: a US company, a customer, a supplier, a stock item, a service, stock on hand', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Note Returns Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_party', { name: 'NR Customer', role: 'Customer' });
  await write('create_party', { name: 'NR Supplier', role: 'Supplier' });
  await write('create_location', { name: 'NR Store' });
  await write('create_item', {
    name: 'NR Gear',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    tax: null,
    trackItem: true,
  });
  await write('create_item', {
    name: 'NR Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  const opening = await write('create_draft_purchase_receipt', {
    party: 'NR Supplier',
    date: '2026-01-05',
    items: [{ item: 'NR Gear', quantity: 40, location: 'NR Store', rate: '10.00' }],
  });
  await post('PurchaseReceipt', opening.name);
  t.pass('ready');
});

let sales: { invoice: string; sources: string[] };
let note = '';
test('a credit note for 5 of 10 shipped 6 then 4: two draft returns, latest first, and they post', async (t) => {
  sales = await deliveredInTwo('sales', '03-01');
  const n = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: sales.invoice,
    date: '2026-03-20',
    lines: [{ item: 'NR Gear', quantity: 5 }],
  });
  note = n.name;
  t.ok(note, `create_draft_credit_note takes the stock item (${note})`);
  await post('SalesInvoice', note);

  const out = await write('draft_stock_return_for_note', { invoiceType: 'SalesInvoice', note });
  t.deepEqual(
    out.drafts.map((d: Any) => [d.schemaName, d.status, d.isReturn, d.returnAgainst, qty(d)]),
    [
      ['Shipment', 'Draft', true, sales.sources[1], [4]],
      ['Shipment', 'Draft', true, sales.sources[0], [1]],
    ],
    'two draft returns: 4 against the 12 March shipment, then 1 against the 10 March one'
  );
  t.deepEqual([out.notReturned, out.warnings], [[], []], 'nothing left unreturned, no warning');
  t.ok(/request_approval/.test(out.next), 'next: request_approval');

  // A call resumed after a crash (its first draft attached): the note's
  // drafts, found by backReference; nothing drafted again.
  const before = await returns();
  const resumed = (await draftStockReturnForNote.run(
    { fyo, store: new AgentCallStore(fyo) },
    { invoiceType: 'SalesInvoice', note, agentId: 'note-returns-agent', reason: 'resumed' } as Any,
    {
      key: 'note-returns-resumed',
      reference: { schemaName: 'Shipment', name: out.drafts[0].name },
      attach: async () => undefined,
    } as Any
  )) as Any;
  t.deepEqual(
    [resumed.result.resumed, resumed.result.drafts.map((d: Any) => d.name), await returns()],
    [true, out.drafts.map((d: Any) => d.name), before],
    'resumed: the same two drafts, latest source first as the first run gave them, none made again'
  );
  // verifier-2 r85 note 1 (lead r105): not known on a resumed call: null,
  // never [] (which would read as "everything goes back, no warning").
  t.deepEqual(
    [resumed.result.notReturned, resumed.result.warnings, /resumed/.test(resumed.result.next)],
    [null, null, true],
    'resumed: notReturned and warnings null, and next says why'
  );

  const batch = await write('request_batch_approval', {
    documents: out.drafts.map((d: Any) => ({ schemaName: d.schemaName, name: d.name })),
  });
  await decideBatch(fyo, batch.batch.id, { decision: 'approve', ...HUMAN }, APPROVER_TOKEN);
  await write('submit_batch', { batchId: batch.batch.id });
  const posted = await Promise.all(
    out.drafts.map(async (d: Any) => Number(await fyo.getValue('Shipment', d.name, 'submitted')))
  );
  t.deepEqual(posted, [1, 1], 'both posted through one batch approval');
});

test('resumed after a redraft: latest source first, not by name (verifier-2 r85 note 1)', async (t) => {
  // 6 then 4 shipped; a note for 5 drafts 4 (12 March) then 1 (10 March).
  // The 4 discarded and drafted again takes a later name than the 1: name
  // order would put the 1 first, latest-first puts the 4 first.
  const d = await deliveredInTwo('sales', '03-01');
  const n = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: d.invoice,
    date: '2026-03-22',
    lines: [{ item: 'NR Gear', quantity: 5 }],
  });
  await post('SalesInvoice', n.name);
  const first = await write('draft_stock_return_for_note', { invoiceType: 'SalesInvoice', note: n.name });
  await write('discard_draft', { schemaName: 'Shipment', name: first.drafts[0].name });
  const again = await write('draft_stock_return_for_note', { invoiceType: 'SalesInvoice', note: n.name });
  t.deepEqual(
    again.drafts.map((x: Any) => [x.returnAgainst, qty(x)]),
    [[d.sources[1], [4]]],
    'the 4 drafted again, against the 12 March shipment'
  );
  t.ok(again.drafts[0].name > first.drafts[1].name, 'and it takes a later name than the 1');
  const resumed = (await draftStockReturnForNote.run(
    { fyo, store: new AgentCallStore(fyo) },
    { invoiceType: 'SalesInvoice', note: n.name, agentId: 'note-returns-agent', reason: 'resumed' } as Any,
    {
      key: 'note-returns-resumed-3',
      reference: { schemaName: 'Shipment', name: again.drafts[0].name },
      attach: async () => undefined,
    } as Any
  )) as Any;
  t.deepEqual(
    resumed.result.drafts.map((x: Any) => [x.name, x.returnAgainst]),
    [
      [again.drafts[0].name, d.sources[1]],
      [first.drafts[1].name, d.sources[0]],
    ],
    'resumed: the 12 March return first, then the 10 March one (not by name)'
  );
});

test('the same note again: CONFLICT (ALREADY_RETURNED) on note, nothing drafted', async (t) => {
  const before = await returns();
  const err = await refused('draft_stock_return_for_note', { invoiceType: 'SalesInvoice', note });
  t.deepEqual(
    [err.code, err.details?.field, err.details?.linkCode],
    ['CONFLICT', 'note', 'ALREADY_RETURNED'],
    'CONFLICT, linkCode ALREADY_RETURNED'
  );
  t.equal(await returns(), before, 'nothing drafted');
});

test('refusals: an unknown note, a draft note, an invoice that is no note, a services-only note', async (t) => {
  const before = await returns();
  const unknown = await refused('draft_stock_return_for_note', { invoiceType: 'SalesInvoice', note: 'SINV-9999' });
  t.deepEqual(
    [unknown.code, unknown.details?.field, unknown.details?.linkCode],
    ['NOT_FOUND', 'note', 'NOT_FOUND'],
    'unknown: NOT_FOUND'
  );
  const draftNote = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: sales.invoice,
    date: '2026-03-21',
    lines: [{ item: 'NR Gear', quantity: 1 }],
  });
  const notPosted = await refused('draft_stock_return_for_note', { invoiceType: 'SalesInvoice', note: draftNote.name });
  t.deepEqual(
    [notPosted.code, notPosted.details?.linkCode],
    ['CONFLICT', 'NOT_POSTED'],
    'a draft note: CONFLICT (NOT_POSTED)'
  );
  await write('discard_draft', { schemaName: 'SalesInvoice', name: draftNote.name });
  const noNote = await refused('draft_stock_return_for_note', { invoiceType: 'SalesInvoice', note: sales.invoice });
  t.deepEqual(
    [noNote.code, noNote.details?.linkCode],
    ['BUSINESS_RULE_VIOLATION', 'VALIDATION_ERROR'],
    'an invoice that returns none: BUSINESS_RULE_VIOLATION'
  );
  const svc = await write('create_draft_sales_invoice', {
    party: 'NR Customer',
    date: '2026-04-01',
    items: [{ item: 'NR Service', quantity: 2, rate: '50.00', tax: null }],
  });
  await post('SalesInvoice', svc.name);
  const svcNote = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: svc.name,
    date: '2026-04-02',
  });
  await post('SalesInvoice', svcNote.name);
  const nothing = await refused('draft_stock_return_for_note', { invoiceType: 'SalesInvoice', note: svcNote.name });
  t.deepEqual(
    [nothing.code, nothing.details?.field, nothing.details?.linkCode],
    ['BUSINESS_RULE_VIOLATION', 'note', 'NOTHING_TO_RETURN'],
    'a services-only note: BUSINESS_RULE_VIOLATION (NOTHING_TO_RETURN)'
  );
  t.equal(await returns(), before, 'nothing drafted by any of them');
});

test('shipped 1 of 4, credited 3: 1 drafted, 2 in notReturned with its words', async (t) => {
  const inv = await write('create_draft_sales_invoice', {
    party: 'NR Customer',
    date: '2026-05-01',
    items: [{ item: 'NR Gear', quantity: 4, rate: '30.00', tax: null }],
  });
  await post('SalesInvoice', inv.name);
  const sh = await write('draft_shipment_from_invoice', { invoice: inv.name, date: '2026-05-02', location: 'NR Store' });
  await write('update_draft_stock_document', {
    schemaName: 'Shipment',
    name: sh.name,
    party: 'NR Customer',
    date: '2026-05-02',
    items: [{ item: 'NR Gear', quantity: 1, location: 'NR Store' }],
  });
  await post('Shipment', sh.name);
  const n = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: inv.name,
    date: '2026-05-03',
    lines: [{ item: 'NR Gear', quantity: 3 }],
  });
  await post('SalesInvoice', n.name);
  const out = await write('draft_stock_return_for_note', { invoiceType: 'SalesInvoice', note: n.name });
  t.deepEqual(
    out.drafts.map((d: Any) => [d.returnAgainst, qty(d)]),
    [[sh.name, [1]]],
    'the 1 shipped is drafted back'
  );
  t.deepEqual(
    out.notReturned.map((r: Any) => [r.item, r.quantity, typeof r.message === 'string' && r.message.length > 0]),
    [['NR Gear', 2, true]],
    'the other 2 in notReturned, with a message'
  );
  // verifier-2 r85's case: the same call resumed must not say "nothing
  // left unreturned".
  const resumed = (await draftStockReturnForNote.run(
    { fyo, store: new AgentCallStore(fyo) },
    { invoiceType: 'SalesInvoice', note: n.name, agentId: 'note-returns-agent', reason: 'resumed' } as Any,
    {
      key: 'note-returns-resumed-2',
      reference: { schemaName: 'Shipment', name: out.drafts[0].name },
      attach: async () => undefined,
    } as Any
  )) as Any;
  t.deepEqual(
    [
      resumed.result.drafts.map((d: Any) => [d.returnAgainst, qty(d)]),
      resumed.result.notReturned,
      resumed.result.warnings,
      /get_stock_ledger/.test(resumed.result.next),
    ],
    [[[sh.name, [1]]], null, null, true],
    'resumed: the 1 drafted; notReturned null (its 2 not lost as "nothing"), warnings null; next points to get_stock_ledger'
  );
});

test('a return made by hand against a source: drafted, with OTHER_RETURNS naming it', async (t) => {
  const inv = await write('create_draft_sales_invoice', {
    party: 'NR Customer',
    date: '2026-06-01',
    items: [{ item: 'NR Gear', quantity: 4, rate: '30.00', tax: null }],
  });
  await post('SalesInvoice', inv.name);
  const sh = await write('draft_shipment_from_invoice', { invoice: inv.name, date: '2026-06-02', location: 'NR Store' });
  await post('Shipment', sh.name);
  // By hand, from the shipment (the Desk's way): a draft return of 1.
  const shipment = (await fyo.doc.getDoc('Shipment', sh.name, { skipDocumentCache: true })) as Any;
  const hand = (await shipment.getReturnDoc()) as Any;
  await hand.set('date', new Date('2026-06-03T00:00:00'));
  await hand.items[0].set('quantity', -1);
  await hand.sync();
  const n = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: inv.name,
    date: '2026-06-04',
    lines: [{ item: 'NR Gear', quantity: 2 }],
  });
  await post('SalesInvoice', n.name);
  const out = await write('draft_stock_return_for_note', { invoiceType: 'SalesInvoice', note: n.name });
  t.deepEqual(out.drafts.map((d: Any) => qty(d)), [[2]], "the note's 2 drafted");
  t.deepEqual(
    out.warnings.map((w: Any) => [w.code, w.returns.map((r: Any) => [r.name, r.returnAgainst, r.quantity, r.posted])]),
    [['OTHER_RETURNS', [[hand.name, sh.name, 1, false]]]],
    'warnings: OTHER_RETURNS names the hand return (a draft) and its 1'
  );
  t.ok(String(out.warnings[0]?.message).includes(hand.name), 'its message names it');
});

test('a debit note for 5 of 10 received 6 then 4: receipt returns, latest first', async (t) => {
  const purchase = await deliveredInTwo('purchase', '03-02');
  const n = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'PurchaseInvoice',
    invoice: purchase.invoice,
    date: '2026-03-25',
    lines: [{ item: 'NR Gear', quantity: 5 }],
  });
  await post('PurchaseInvoice', n.name);
  const out = await write('draft_stock_return_for_note', { invoiceType: 'PurchaseInvoice', note: n.name });
  t.deepEqual(
    out.drafts.map((d: Any) => [d.schemaName, d.returnAgainst, qty(d)]),
    [
      ['PurchaseReceipt', purchase.sources[1], [4]],
      ['PurchaseReceipt', purchase.sources[0], [1]],
    ],
    'two receipt returns: 4 against the 12 March receipt, then 1 against the 10 March one'
  );
});

test('resumed: the source date first, then entered (verifier-2 r86 note)', async (t) => {
  // Shipped 3 on 5 September, then 3 on 3 September, then 3 on 5 September:
  // the earlier-dated one entered between two later-dated ones, so entry
  // order alone isn't latest first. The run gives the second 5 September
  // shipment, the first one, then the 3 September one; a resumed call the
  // same.
  const stock = await write('create_draft_purchase_receipt', {
    party: 'NR Supplier',
    date: '2026-09-01',
    items: [{ item: 'NR Gear', quantity: 9, location: 'NR Store', rate: '10.00' }],
  });
  await post('PurchaseReceipt', stock.name);
  const inv = await write('create_draft_sales_invoice', {
    party: 'NR Customer',
    date: '2026-09-02',
    items: [{ item: 'NR Gear', quantity: 9, rate: '30.00', tax: null }],
  });
  await post('SalesInvoice', inv.name);
  const shipped: string[] = [];
  for (const d of ['05', '03', '05']) {
    const s = await write('draft_shipment_from_invoice', {
      invoice: inv.name,
      date: `2026-09-${d}`,
      location: 'NR Store',
    });
    if (Number(s.items[0].quantity) !== 3) {
      await write('update_draft_stock_document', {
        schemaName: 'Shipment',
        name: s.name,
        party: 'NR Customer',
        date: `2026-09-${d}`,
        items: [{ item: 'NR Gear', quantity: 3, location: 'NR Store' }],
      });
    }
    await post('Shipment', s.name);
    shipped.push(s.name);
  }
  const n = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: inv.name,
    date: '2026-09-20',
    lines: [{ item: 'NR Gear', quantity: 9 }],
  });
  await post('SalesInvoice', n.name);
  const out = await write('draft_stock_return_for_note', { invoiceType: 'SalesInvoice', note: n.name });
  const order = [shipped[2], shipped[0], shipped[1]];
  t.deepEqual(
    out.drafts.map((x: Any) => x.returnAgainst),
    order,
    'the run: the later 5 September shipment, the earlier one, then 3 September (entered between them)'
  );
  const resumed = (await draftStockReturnForNote.run(
    { fyo, store: new AgentCallStore(fyo) },
    { invoiceType: 'SalesInvoice', note: n.name, agentId: 'note-returns-agent', reason: 'resumed' } as Any,
    {
      key: 'note-returns-resumed-4',
      reference: { schemaName: 'Shipment', name: out.drafts[1].name },
      attach: async () => undefined,
    } as Any
  )) as Any;
  t.deepEqual(
    [resumed.result.resumed, resumed.result.drafts.map((x: Any) => x.name)],
    [true, out.drafts.map((x: Any) => x.name)],
    "resumed: the same drafts in the run's order (date, then entered), not by entry alone"
  );
});

closeTestFyo(fyo, __filename);
