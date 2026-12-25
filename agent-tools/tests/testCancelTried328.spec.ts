/**
 * Issue 328: a cancel is tried when it is asked for, as far as the gate, and
 * again when it is approved, by the code that cancels later. One that would be
 * refused is never approved, the trial leaves nothing behind, and no refusal
 * tells anybody to reject it: waiting is shorter than asking again. One that
 * was rejected can be asked for again, and then cancels as after a first yes
 * (the rest of that: testCancelAskedAgain328.spec.ts).
 *
 * All names and figures are made up.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { withDbTransaction } from 'models/dbTransaction';
import test, { Test } from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval, getApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-cancel-tried-328';
const HUMAN = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const STORE = 'CT Store';
const WAIT =
  "Nothing was approved. Don't reject it for this: put that right first, then approve this same request.";

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const write = async (tool: string, input: Record<string, unknown> = {}) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `ct328-${++seq}-abcdefgh`,
      agentId: 'ct-agent',
      reason: 'cancel test',
      ...input,
    })
  ).result as Any;
/** The refusal, which never tells anybody to reject. */
async function refused(t: Test, fn: () => Promise<unknown>): Promise<Any> {
  try {
    await fn();
  } catch (err) {
    if (!(err instanceof AgentToolError)) throw err;
    t.notOk(
      /reject/i.test(err.message.replace("Don't reject it for this", '')),
      'it doesn’t say to reject'
    );
    return err;
  }
  t.fail('not refused');
  return { message: '', details: {} };
}
const decide = (id: string, decision: 'approve' | 'reject' = 'approve') =>
  decideApproval(fyo, id, { decision, ...HUMAN }, TOKEN);
/** A draft's number, wherever its tool's answer has it. */
const nameIn = (out: Any): string =>
  out.name ??
  Object.values(out as Record<string, Any>).find((v) => v?.name)?.name;
const post = async (schemaName: string, name: string) => {
  const { approval } = await write('request_approval', { schemaName, name });
  await decide(approval.id);
  await write('submit_document', { schemaName, name });
  return name;
};
const ask = async (schemaName: string, name: string) =>
  (await write('request_approval', { schemaName, name, action: 'cancel' }))
    .approval.id as string;
/** Asked for again after `rejected`, with what is different now. */
const askAgain = async (schemaName: string, name: string, rejected: string) =>
  (
    await write('request_approval', {
      schemaName,
      name,
      action: 'cancel',
      rejected,
      reason: 'the way is clear now',
    })
  ).approval.id as string;
const undo = (schemaName: string, name: string) =>
  write('cancel_document', { schemaName, name });
const cancel = async (schemaName: string, name: string) => {
  await decide(await ask(schemaName, name));
  return undo(schemaName, name);
};
const goods = (name: string) =>
  write('create_item', {
    name,
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    tax: null,
    trackItem: true,
    rate: '20.00',
  });
const receive = async (item: string, date = '2026-01-10', quantity = 100) =>
  post(
    'PurchaseReceipt',
    (
      await write('create_draft_purchase_receipt', {
        party: 'CT Supplier',
        date,
        items: [{ item, quantity, location: STORE, rate: '10.00' }],
      })
    ).name
  );
const ship = async (item: string, date = '2026-01-12', quantity = 10) =>
  post(
    'Shipment',
    (
      await write('create_draft_shipment', {
        party: 'CT Customer',
        date,
        items: [{ item, quantity, location: STORE, rate: '20.00' }],
      })
    ).name
  );
const bill = async (shipment: string) =>
  post(
    'SalesInvoice',
    (
      await write('draft_invoice_from_shipment', {
        shipment,
        date: '2026-01-20',
      })
    ).name
  );
const leaf = async (filters: Record<string, unknown>) =>
  (
    await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { ...filters, isGroup: false } as Any,
      orderBy: 'name',
      order: 'asc',
    })
  )[0].name as string;

/** Every table's rows but the approvals' own, to compare the books. */
async function books(of: Fyo) {
  const out: Record<string, string> = {};
  for (const [name, schema] of Object.entries(of.schemaMap)) {
    if (!schema || schema.isAbstract || name.startsWith('Agent')) continue;
    out[name] = schema.isSingle
      ? JSON.stringify(
          await of.db.getSingleValues({ fieldname: 'name', parent: name })
        )
      : JSON.stringify(await of.db.getAllRaw(name, { fields: ['*'] }));
  }
  return out;
}
/** What the document posted and took back, in the ledger and in stock. */
async function entriesOf(name: string) {
  const out: unknown[] = [];
  for (const [table, fields] of [
    ['AccountingLedgerEntry', 'account party debit credit reverted'],
    ['StockLedgerEntry', 'item location quantity rate'],
  ])
    out.push(
      (
        (await fyo.db.getAllRaw(table, {
          fields: fields.split(' '),
          filters: { referenceName: name },
        })) as Any[]
      )
        .map((row) => JSON.stringify(row))
        .sort()
    );
  return out;
}
/** The same after a first yes, tried and undone again. */
async function afterFirstYes(schemaName: string, name: string) {
  let entries: unknown[] = [];
  const undone = new Error('only tried');
  await withDbTransaction(fyo, async () => {
    await cancel(schemaName, name);
    entries = await entriesOf(name);
    throw undone;
  }).catch((e) => {
    if (e !== undone) throw e;
  });
  return entries;
}
const moved = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(b).filter((name) => a[name] !== b[name]);
/** The document the server would go on using. */
const inMemory = async (schemaName: string, name: string) =>
  JSON.stringify((await fyo.doc.getDoc(schemaName, name)).getValidDict());

/** Runs `fn` while the end of `schemaName`'s cancel, after the gate, fails. */
async function failingAfterCancel<T>(
  schemaName: string,
  fn: () => Promise<T>
): Promise<T> {
  const model = fyo.doc.models[schemaName]!.prototype as Any;
  const own = Object.getOwnPropertyDescriptor(model, 'afterCancel');
  const real = model.afterCancel;
  model.afterCancel = async function (this: Any) {
    await real.call(this);
    throw new ValidationError('Made up: refused after the gate');
  };
  try {
    return await fn();
  } finally {
    if (own) Object.defineProperty(model, 'afterCancel', own);
    else delete model.afterCancel;
  }
}

test('328: setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Cancel Tried Co',
      fiscalYearStart: '2026-01-01',
    }),
    fyo
  );
  await write('update_inventory_settings', { valuationMethod: 'FIFO' });
  await write('create_party', { name: 'CT Customer', role: 'Customer' });
  await write('create_party', { name: 'CT Supplier', role: 'Supplier' });
  await write('create_location', { name: STORE });
  await goods('CT Gear');
  t.end();
});

test('328: a shipment with a posted invoice: refused when asked for', async (t) => {
  await receive('CT Gear');
  const s = await ship('CT Gear');
  const inv = await bill(s);
  const err = await refused(t, () => ask('Shipment', s));
  t.equal(err.code, 'BUSINESS_RULE_VIOLATION');
  t.equal(
    err.message,
    `name: cancelling Shipment ${s} would be refused. Shipment ${s} has a posted SalesInvoice made from it (${inv}); cancelling it would leave that invoice billing goods taken back. No approval was requested. First cancel SalesInvoice ${inv} (request_approval { schemaName: "SalesInvoice", name: "${inv}", action: "cancel" }), then ask again.`
  );
  t.deepEqual(err.details.inTheWay, [
    { schemaName: 'SalesInvoice', name: inv, status: 'posted' },
  ]);
  t.equal(err.details.action, 'cancel');
  t.equal(
    (
      await fyo.db.getAllRaw('AgentApproval', {
        filters: { referenceName: s, action: 'cancel' } as Any,
      })
    ).length,
    0,
    'no approval was made'
  );
  await cancel('SalesInvoice', inv);
  await cancel('Shipment', s);
  t.pass('the way out: the invoice first, then the shipment');
  t.end();
});

test('328: invoiced after the cancel was asked for: not approved, then the same request is', async (t) => {
  const s = await ship('CT Gear');
  const id = await ask('Shipment', s);
  const inv = await bill(s);
  const before = await books(fyo);
  const err = await refused(t, () => decide(id));
  t.equal(
    err.message,
    `Approval ${id} can't be approved: cancelling Shipment ${s} would be refused. Shipment ${s} has a posted SalesInvoice made from it (${inv}); cancelling it would leave that invoice billing goods taken back. Nothing was approved. Don't reject it for this: cancel SalesInvoice ${inv} (request_approval { schemaName: "SalesInvoice", name: "${inv}", action: "cancel" }), then approve this same request.`
  );
  t.deepEqual(
    [err.details.action, err.details.reason, err.details.postingRefused],
    [
      'cancel',
      'CONFLICT',
      {
        message: `Shipment ${s} has a posted SalesInvoice made from it (${inv}); cancelling it would leave that invoice billing goods taken back.`,
      },
    ],
    'for the page: the reason without the tools’ names'
  );
  t.equal((await getApproval(fyo, id))!.status, 'pending', 'it still waits');
  t.deepEqual(moved(before, await books(fyo)), [], 'nothing changed');
  await cancel('SalesInvoice', inv);
  await decide(id);
  await undo('Shipment', s);
  t.pass('the same request, once its invoice is gone');
  t.end();
});

test('328: a credit note whose goods’ return is still a draft', async (t) => {
  const s = await ship('CT Gear');
  const inv = await bill(s);
  const note = (
    await write('create_draft_credit_note', {
      invoiceType: 'SalesInvoice',
      invoice: inv,
      date: '2026-01-21',
      returnReason: 'made up',
    })
  ).name as string;
  await post('SalesInvoice', note);
  const waiting = await ask('SalesInvoice', note);
  await write('draft_stock_return_for_note', {
    invoiceType: 'SalesInvoice',
    note,
  });
  const [back] = (await fyo.db.getAllRaw('Shipment', {
    fields: ['name', 'submitted'],
    filters: { returnAgainst: s },
  })) as Any[];
  const step = `discard the draft Shipment ${back.name} (discard_draft { schemaName: "Shipment", name: "${back.name}" })`;
  const atAsking = await refused(t, () => ask('SalesInvoice', note));
  t.ok(
    atAsking.message.startsWith(
      `name: cancelling SalesInvoice ${note} would be refused. Cannot cancel `
    ) &&
      atAsking.message.endsWith(
        `No approval was requested. First ${step}, then ask again.`
      ),
    `the core's own check, at asking: ${atAsking.message}`
  );
  const atDecision = await refused(t, () => decide(waiting));
  t.ok(
    atDecision.message.endsWith(
      `Don't reject it for this: ${step}, then approve this same request.`
    ),
    atDecision.message
  );
  t.deepEqual(atDecision.details.inTheWay, [
    { schemaName: 'Shipment', name: back.name, status: 'draft' },
  ]);
  await write('discard_draft', { schemaName: 'Shipment', name: back.name });
  await decide(waiting);
  await undo('SalesInvoice', note);
  t.pass('the way out: the draft is discarded, then the same request');
  t.end();
});

test('328: each kind of document: approved, cancelled later, and nothing before', async (t) => {
  await goods('CT Other');
  const cash = await leaf({ accountType: 'Cash' });
  const cost = await leaf({ rootType: 'Expense' });
  const receipt = await receive('CT Other');
  const move = await post(
    'StockMovement',
    nameIn(
      await write('create_draft_stock_movement', {
        movementType: 'MaterialReceipt',
        date: '2026-01-11',
        items: [
          { item: 'CT Other', quantity: 1, toLocation: STORE, rate: '10.00' },
        ],
      })
    )
  );
  const shipped = await ship('CT Other', '2026-01-12', 2);
  const inv = await bill(shipped);
  const payment = await post(
    'Payment',
    nameIn(
      await write('create_draft_payment', {
        invoiceType: 'SalesInvoice',
        invoice: inv,
        amount: '40.00',
        date: '2026-01-21',
        cashAccount: cash,
        paymentMethod: 'Cash',
      })
    )
  );
  const entry = await post(
    'JournalEntry',
    nameIn(
      await write('create_draft_journal_entry', {
        date: '2026-01-20',
        lines: [
          { account: cost, debit: '5.00' },
          { account: cash, credit: '5.00' },
        ],
      })
    )
  );
  const bought = await post(
    'PurchaseInvoice',
    nameIn(
      await write('create_draft_purchase_invoice', {
        party: 'CT Supplier',
        date: '2026-01-15',
        items: [{ item: 'CT Other', quantity: 1, rate: '10.00', tax: null }],
      })
    )
  );
  for (const [schemaName, name] of [
    ['PurchaseInvoice', bought],
    ['JournalEntry', entry],
    ['Payment', payment],
    ['SalesInvoice', inv],
    ['Shipment', shipped],
    ['StockMovement', move],
    ['PurchaseReceipt', receipt],
  ]) {
    const yes = await afterFirstYes(schemaName, name);
    const first = await ask(schemaName, name);
    await decide(first, 'reject');
    const before = await books(fyo);
    const memory = await inMemory(schemaName, name);
    const id = await askAgain(schemaName, name, first);
    t.deepEqual(moved(before, await books(fyo)), [], `${schemaName}: asking`);
    await decide(id);
    t.equal((await getApproval(fyo, id))!.status, 'approved');
    t.deepEqual(
      moved(before, await books(fyo)),
      ['ApproverAction'],
      `${schemaName}: approving leaves only the decision's own log entry`
    );
    t.equal(await inMemory(schemaName, name), memory, 'nor in memory');
    await undo(schemaName, name);
    t.ok(
      (await fyo.doc.getDoc(schemaName, name)).cancelled,
      `${schemaName}: cancelled`
    );
    t.deepEqual(
      await entriesOf(name),
      yes,
      `${schemaName}: what it took back is as after a first yes`
    );
    t.ok(JSON.stringify(yes).length > 20, 'and that is something');
    t.equal((await getApproval(fyo, first))!.status, 'rejected');
  }
  t.end();
});

test('328: refused after the gate, halfway: nothing is left behind', async (t) => {
  await goods('CT Half');
  await receive('CT Half');
  const s = await ship('CT Half');
  const id = await ask('Shipment', s);
  t.ok(id, 'asking stops at the gate, so it can’t find this one');
  const before = await books(fyo);
  const memory = await inMemory('Shipment', s);
  const err = await failingAfterCancel('Shipment', () =>
    refused(t, () => decide(id))
  );
  t.equal(
    err.message,
    `Approval ${id} can't be approved: cancelling Shipment ${s} would be refused. Made up: refused after the gate. ${WAIT}`
  );
  t.equal(err.details.reason, 'CANCEL_WOULD_REFUSE');
  t.deepEqual(
    moved(before, await books(fyo)),
    [],
    'ledger, stock, every table'
  );
  t.equal(await inMemory('Shipment', s), memory, 'the document in memory');
  const record = (await getApproval(fyo, id))!;
  t.deepEqual(
    [record.status, record.approverId, record.consumedAt],
    ['pending', null, null],
    'the approval as before'
  );

  // The next document: its number follows, and its cost is the right one.
  const next = await ship('CT Half', '2026-01-13', 5);
  t.equal(
    Number(next.split('-').pop()),
    Number(s.split('-').pop()) + 1,
    'the next number'
  );
  const ledger = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit'],
    filters: { referenceName: next },
  })) as Any[];
  t.deepEqual(
    ledger.map((r) => Number(r.debit) + Number(r.credit)),
    [50, 50],
    '5 at 10.00'
  );
  await undo('Shipment', next).then(
    () => t.fail('cancelled without an approval'),
    (e: Any) => t.equal(e.code, 'APPROVAL_REQUIRED', 'the gate is as it was')
  );
  await decide(id);
  await undo('Shipment', s);
  t.ok((await fyo.doc.getDoc('Shipment', s)).cancelled, 'cancelled in the end');
  t.end();
});

test('328: rejected, then the way is cleared: a shipment with a posted invoice', async (t) => {
  const s = await ship('CT Gear');
  const id = await ask('Shipment', s);
  await failingAfterCancel('Shipment', () => decide(id, 'reject'));
  t.equal((await getApproval(fyo, id))!.status, 'rejected', 'tries nothing');
  const inv = await bill(s);
  try {
    await ask('Shipment', s);
    t.fail('asked again');
  } catch (err) {
    t.equal(
      (err as AgentToolError).code,
      'APPROVAL_REJECTED',
      'the rejection is read first, then what stands in the way'
    );
  }
  const err = await refused(t, () => askAgain('Shipment', s, id));
  t.deepEqual(err.details.inTheWay, [
    { schemaName: 'SalesInvoice', name: inv, status: 'posted' },
  ]);
  await cancel('SalesInvoice', inv);
  await decide(await askAgain('Shipment', s, id));
  await undo('Shipment', s);
  t.ok((await fyo.doc.getDoc('Shipment', s)).cancelled, 'cancelled');
  t.end();
});

test('328: rejected, then the way is cleared: goods of the receipt used later', async (t) => {
  await goods('CT Late');
  const r = await receive('CT Late');
  const id = await ask('PurchaseReceipt', r);
  const s = await ship('CT Late');
  await decide(id, 'reject');
  const err = await refused(t, () => askAgain('PurchaseReceipt', r, id));
  t.deepEqual(
    err.details.cancelFirst.map((d: Any) => d.name),
    [s],
    'what goes first'
  );
  await cancel('Shipment', s);
  await decide(await askAgain('PurchaseReceipt', r, id));
  await undo('PurchaseReceipt', r);
  t.ok((await fyo.doc.getDoc('PurchaseReceipt', r)).cancelled, 'cancelled');
  t.end();
});

test('331: a rejected draft: change it, or make it again', async (t) => {
  const make = async () =>
    (
      await write('create_draft_shipment', {
        party: 'CT Customer',
        date: '2026-01-14',
        items: [
          { item: 'CT Gear', quantity: 1, location: STORE, rate: '20.00' },
        ],
      })
    ).name as string;
  const name = await make();
  const { approval } = await write('request_approval', {
    schemaName: 'Shipment',
    name,
  });
  await decide(approval.id, 'reject');
  try {
    await write('request_approval', { schemaName: 'Shipment', name });
    t.fail('asked again');
  } catch (err) {
    t.ok(
      (err as Error).message.endsWith(
        'Tell the Human why it was rejected. Change the draft before asking again; only if the Human says nothing in it is wrong, discard it and make it again.'
      ),
      (err as Error).message
    );
  }
  await write('discard_draft', { schemaName: 'Shipment', name });
  await post('Shipment', await make());
  t.pass('made again, it is approved and posted');
  t.end();
});

closeTestFyo(fyo, __filename);
